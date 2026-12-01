import type { Request } from 'express';
import type { Prisma, RotinaEmpresa, TipoRotina } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ajustarDiaUtil, diaAposCompetencia, formatarData } from '../../lib/datas';
import { rotuloCompetencia, type Regime } from '../../../../shared/dominio';
import { auditar } from '../auditoria/auditoria.service';
import { gerarSolicitacoes } from '../documentos/documentos.service';
import { emitir } from '../../lib/eventos';
import { notificar, usuariosClienteComCapacidade } from '../notificacoes/notificacoes.service';

export function aplicaNoMes(periodicidade: string, mes: number): boolean {
  if (periodicidade === 'TRIMESTRAL') return mes % 3 === 0;
  if (periodicidade === 'ANUAL') return mes === 12;
  return true;
}

/**
 * Datas da rotina numa competência. Os dias da RotinaEmpresa sobrescrevem os do tipo.
 * - início previsto (= prazo para o cliente enviar documentos): fim de semana → próximo dia útil;
 * - prazo interno: fim de semana → dia útil anterior (mais seguro);
 * - vencimento fiscal: conforme o ajuste configurado no tipo de rotina.
 */
export function calcularDatas(tipo: TipoRotina, re: Pick<RotinaEmpresa, 'diaInicio' | 'diaPrazoInterno' | 'diaVencimento'>, ano: number, mes: number) {
  const d = (dia: number) => diaAposCompetencia(ano, mes, dia, tipo.mesesDefasagem);
  return {
    inicioPrevisto: ajustarDiaUtil(d(re.diaInicio ?? tipo.diaInicio), 'POSTERGAR'),
    prazoInterno: ajustarDiaUtil(d(re.diaPrazoInterno ?? tipo.diaPrazoInterno), 'ANTECIPAR'),
    vencimentoFiscal: ajustarDiaUtil(d(re.diaVencimento ?? tipo.diaVencimento), tipo.ajusteDiaUtil),
  };
}

export interface FiltroAbertura {
  ano: number;
  mes: number;
  empresaIds?: string[] | null;
  regime?: Regime | null;
}

/**
 * Abre a competência: gera RotinaCompetencia (e, a partir da Etapa 3, as
 * solicitações de documento) para as rotinas ativas das empresas ativas.
 * IDEMPOTENTE: executar de novo só cria o que ainda não existe.
 */
export async function abrirCompetencia(req: Request | null, f: FiltroAbertura, usuarioId: string | null) {
  const competencia = await prisma.competencia.upsert({
    where: { ano_mes: { ano: f.ano, mes: f.mes } },
    create: { ano: f.ano, mes: f.mes, abertaPorId: usuarioId },
    update: {},
  });

  const where: Prisma.RotinaEmpresaWhereInput = {
    ativa: true,
    tipoRotina: { ativo: true },
    empresa: {
      ativa: true,
      ...(f.regime ? { regime: f.regime } : {}),
      ...(f.empresaIds?.length ? { id: { in: f.empresaIds } } : {}),
    },
  };
  const rotinas = await prisma.rotinaEmpresa.findMany({
    where,
    include: {
      tipoRotina: true,
      empresa: { select: { responsavelFiscalId: true } },
      documentosExigidos: { where: { ativo: true, obrigatorio: true, tipoDocumento: { ativo: true } }, select: { id: true } },
    },
  });
  const existentes = new Set(
    (
      await prisma.rotinaCompetencia.findMany({
        where: { competenciaId: competencia.id, rotinaEmpresaId: { in: rotinas.map((r) => r.id) } },
        select: { rotinaEmpresaId: true },
      })
    ).map((r) => r.rotinaEmpresaId),
  );

  let criadas = 0;
  let foraDaPeriodicidade = 0;
  const criadasIds: string[] = [];
  for (const re of rotinas) {
    if (existentes.has(re.id)) continue;
    if (!aplicaNoMes(re.tipoRotina.periodicidade, f.mes)) {
      foraDaPeriodicidade++;
      continue;
    }
    const datas = calcularDatas(re.tipoRotina, re, f.ano, f.mes);
    // Com documento obrigatório exigido → começa AGUARDANDO_CLIENTE; sem → PROGRAMADO.
    const statusInicial = re.documentosExigidos.length > 0 ? 'AGUARDANDO_CLIENTE' : 'PROGRAMADO';
    try {
      const rc = await prisma.$transaction(async (tx) => {
        const criada = await tx.rotinaCompetencia.create({
          data: {
            rotinaEmpresaId: re.id,
            empresaId: re.empresaId,
            tipoRotinaId: re.tipoRotinaId,
            competenciaId: competencia.id,
            status: statusInicial,
            responsavelId: re.responsavelId ?? re.empresa.responsavelFiscalId,
            ...datas,
            historico: { create: { de: null, para: statusInicial, ator: 'SISTEMA', usuarioId } },
          },
        });
        await gerarSolicitacoes(tx, criada, usuarioId);
        return criada;
      });
      criadas++;
      criadasIds.push(rc.id);
    } catch (e) {
      // Execução concorrente: a rotina acabou de ser criada por outra requisição.
      if ((e as { code?: string }).code === 'P2002') continue;
      throw e;
    }
  }

  const resultado = {
    competencia: { id: competencia.id, ano: f.ano, mes: f.mes, rotulo: rotuloCompetencia(f) },
    criadas,
    jaExistentes: existentes.size,
    foraDaPeriodicidade,
  };
  await auditar({
    req: req ?? undefined,
    usuarioId,
    acao: 'competencia.aberta',
    entidade: 'Competencia',
    entidadeId: competencia.id,
    depois: { ...resultado, filtro: { regime: f.regime ?? null, empresas: f.empresaIds?.length ?? null } },
  });
  await notificarNovasSolicitacoes(criadasIds, rotuloCompetencia(f));
  emitir('competencia.aberta', { competenciaId: competencia.id, ano: f.ano, mes: f.mes, criadas });
  return { ...resultado, criadasIds };
}

/** Um aviso por empresa listando os documentos solicitados na abertura da competência. */
async function notificarNovasSolicitacoes(rotinaIds: string[], rotulo: string) {
  if (rotinaIds.length === 0) return;
  const sols = await prisma.solicitacaoDocumento.findMany({
    where: { rotinaCompetenciaId: { in: rotinaIds } },
    select: { empresaId: true, titulo: true, obrigatorio: true, rotinaCompetencia: { select: { inicioPrevisto: true } } },
  });
  const porEmpresa = new Map<string, typeof sols>();
  for (const s of sols) porEmpresa.set(s.empresaId, [...(porEmpresa.get(s.empresaId) ?? []), s]);
  for (const [empresaId, lista] of porEmpresa) {
    const prazo = lista.map((s) => s.rotinaCompetencia.inicioPrevisto).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
    const titulos = [...new Set(lista.map((s) => `• ${s.titulo}${s.obrigatorio ? '' : ' (opcional)'}`))];
    await notificar(await usuariosClienteComCapacidade(empresaId, 'documento.enviar'), {
      tipo: 'DOCUMENTO_SOLICITADO',
      titulo: `Documentos da competência ${rotulo}`,
      mensagem: `Envie pelo portal os documentos abaixo${prazo ? ` até ${formatarData(prazo)}` : ''}:\n${titulos.join('\n')}`,
      link: `/empresas/${empresaId}/documentos`,
      empresaId,
    });
  }
}

export async function listarCompetencias() {
  const comps = await prisma.competencia.findMany({ orderBy: [{ ano: 'desc' }, { mes: 'desc' }], take: 36 });
  const contagens = await prisma.rotinaCompetencia.groupBy({ by: ['competenciaId', 'status'], _count: { _all: true } });
  return comps.map((c) => {
    const porStatus: Record<string, number> = {};
    for (const g of contagens.filter((x) => x.competenciaId === c.id)) porStatus[g.status] = g._count._all;
    return { ...c, rotulo: rotuloCompetencia(c), porStatus, total: Object.values(porStatus).reduce((a, b) => a + b, 0) };
  });
}

/** Competência mais recente com rotinas (padrão dos painéis). */
export async function competenciaMaisRecente(where: Prisma.RotinaCompetenciaWhereInput = {}) {
  const rc = await prisma.rotinaCompetencia.findFirst({
    where,
    orderBy: [{ competencia: { ano: 'desc' } }, { competencia: { mes: 'desc' } }],
    select: { competencia: true },
  });
  return rc?.competencia ?? null;
}
