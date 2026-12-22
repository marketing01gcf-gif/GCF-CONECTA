import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { comTrava } from '../../lib/trava';
import { z } from '../../lib/validacao';
import type { Regime } from '../../../../shared/dominio';
import { CODIGO_PARCELAMENTO, foraDaTributacao, MODALIDADES_PARCELAMENTO, ROTULO_MODALIDADE, rotinasDaTributacao, type OpcoesDaTributacao } from '../../../../shared/documentosApuracao';
import { auditar } from '../auditoria/auditoria.service';
import { copiarPadroes } from '../documentos/configuracao.service';

/** D409 — o que a tributação não diz sozinha: quem cadastra marca (a atividade da empresa e os parcelamentos que ela tem). */
export const zOpcoesDaTributacao = z.object({
  icms: z.boolean().optional(),
  iss: z.boolean().optional(),
  estimativaMensal: z.boolean().optional(),
  cbsIbsForaDoDas: z.boolean().optional(),
  parcelamentos: z.array(z.enum(MODALIDADES_PARCELAMENTO)).max(MODALIDADES_PARCELAMENTO.length).optional(),
});

export interface RotinasAplicadas {
  criadas: string[];
  reativadas: string[];
  desativadas: string[];
}

/** O Lucro Real apura por trimestre OU por estimativa mensal (Lei 9.430/1996, arts. 1º e 2º): escolher uma desativa a outra. */
const SUBSTITUI: Record<string, string> = { IRPJ_ESTIMATIVA: 'IRPJ', CSLL_ESTIMATIVA: 'CSLL' };

/**
 * Cria as rotinas que a tributação pede e a empresa ainda não tem. Rotina desativada volta a valer, com o histórico dela;
 * parcelamento não volta: um novo acordo tem outro termo, então nasce outra rotina. Nada é apagado.
 */
export async function aplicarRotinasDaTributacao(
  tx: Tx,
  empresa: { id: string; regime: string },
  opcoes: OpcoesDaTributacao,
  { desativarOutras = false }: { desativarOutras?: boolean } = {},
): Promise<RotinasAplicadas> {
  const pedidas = rotinasDaTributacao(empresa.regime as Regime, opcoes);
  const tipos = new Map((await tx.tipoRotina.findMany({ where: { codigo: { in: pedidas.map((p) => p.codigo) }, ativo: true } })).map((t) => [t.codigo, t]));
  const atuais = await tx.rotinaEmpresa.findMany({ where: { empresaId: empresa.id }, include: { tipoRotina: { select: { codigo: true, nome: true } } } });
  const resultado: RotinasAplicadas = { criadas: [], reativadas: [], desativadas: [] };

  for (const { codigo, modalidade } of pedidas) {
    const tipo = tipos.get(codigo);
    // Tipo desativado no catálogo: o Administrador não quer essa rotina no escritório
    if (!tipo) continue;
    const doTipo = atuais.filter((r) => r.tipoRotina.codigo === codigo);
    if (codigo === CODIGO_PARCELAMENTO && modalidade) {
      if (doTipo.some((r) => r.ativa && r.modalidade === modalidade)) continue;
    } else {
      if (doTipo.some((r) => r.ativa)) continue;
      const parada = doTipo.find((r) => !r.descricao);
      if (parada) {
        await tx.rotinaEmpresa.update({ where: { id: parada.id }, data: { ativa: true } });
        resultado.reativadas.push(tipo.nome);
        continue;
      }
    }
    const descricao = modalidade ? ROTULO_MODALIDADE[modalidade] : null;
    const criada = await tx.rotinaEmpresa.create({ data: { empresaId: empresa.id, tipoRotinaId: tipo.id, descricao, modalidade: modalidade ?? null } });
    await copiarPadroes(tx, criada.id, tipo.id);
    resultado.criadas.push(descricao ? `${tipo.nome} — ${descricao}` : tipo.nome);
  }

  const substituidas = pedidas.map((p) => SUBSTITUI[p.codigo]).filter(Boolean);
  const aDesativar = atuais.filter((r) => r.ativa && (substituidas.includes(r.tipoRotina.codigo) || (desativarOutras && foraDaTributacao(r.tipoRotina.codigo, empresa.regime, opcoes))));
  for (const r of aDesativar) {
    await tx.rotinaEmpresa.update({ where: { id: r.id }, data: { ativa: false } });
    resultado.desativadas.push(r.descricao ? `${r.tipoRotina.nome} — ${r.descricao}` : r.tipoRotina.nome);
  }
  return resultado;
}

/**
 * D518 — ao abrir uma competência de 2027 em diante, as empresas do Lucro Presumido e do Real que nunca tiveram a CBS ou o IBS
 * (cadastradas antes da D409) passam a ter. Rotina que alguém desativou continua desativada: foi uma escolha.
 */
export async function completarCbsIbs(req: Request | null, empresas: Prisma.EmpresaWhereInput, usuarioId: string | null) {
  await comTrava('completar-cbs-ibs', async () => {
    for (const tipo of await prisma.tipoRotina.findMany({ where: { codigo: { in: ['CBS', 'IBS'] }, ativo: true } })) {
      const faltam = await prisma.empresa.findMany({
        where: { AND: [empresas, { regime: { in: ['LUCRO_PRESUMIDO', 'LUCRO_REAL'] }, rotinas: { none: { tipoRotinaId: tipo.id } } }] },
        select: { id: true, regime: true },
      });
      for (const e of faltam) {
        await prisma.$transaction(async (tx) => {
          const criada = await tx.rotinaEmpresa.create({ data: { empresaId: e.id, tipoRotinaId: tipo.id } });
          await copiarPadroes(tx, criada.id, tipo.id);
        });
        await auditar({ req: req ?? undefined, usuarioId, acao: 'rotina_empresa.tributacao', entidade: 'Empresa', entidadeId: e.id, empresaId: e.id, depois: { regime: e.regime, criadas: [tipo.nome], origem: 'ABERTURA_COMPETENCIA' } });
      }
    }
  });
}

/** O botão "Rotinas da tributação" da ficha (Administrador e Supervisor). Uma vez por empresa de cada vez: o clique duplo não repete. */
export async function trazerRotinasDaTributacao(req: Request, empresaId: string, dados: OpcoesDaTributacao & { desativarOutras?: boolean }) {
  return comTrava(`rotinas-tributacao:${empresaId}`, async () => {
    const empresa = await prisma.empresa.findUnique({ where: { id: empresaId }, select: { id: true, regime: true } });
    if (!empresa) throw erro.naoEncontrado('Empresa não encontrada.');
    const { desativarOutras, ...opcoes } = dados;
    const resultado = await prisma.$transaction((tx) => aplicarRotinasDaTributacao(tx, empresa, opcoes, { desativarOutras }));
    await auditar({ req, acao: 'rotina_empresa.tributacao', entidade: 'Empresa', entidadeId: empresaId, empresaId, depois: { regime: empresa.regime, opcoes, ...resultado } });
    return resultado;
  });
}
