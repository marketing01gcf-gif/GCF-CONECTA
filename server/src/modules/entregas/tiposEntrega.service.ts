import type { Request } from 'express';
import type { TipoDocumentoEntrega as TipoDb } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { comTrava } from '../../lib/trava';
import { REGIMES, type TipoEntrega } from '../../../../shared/dominio';
import {
  ROTULO_TRIBUTACAO_ENTREGA,
  TRIBUTACOES_ENTREGA,
  ordenarTiposEntrega,
  tributacaoDaRotina,
  type TipoDocumentoEntrega,
  type TributacaoEntrega,
} from '../../../../shared/tiposEntrega';
import { auditar } from '../auditoria/auditoria.service';
import { PADROES_INICIAIS } from '../lotes/padroes.service';

/**
 * Cadastro "Tipos de entrega" (D506 a D509): o que a equipe envia ao cliente, por tributação.
 * Quem edita é o Administrador e o Supervisor. Nada é apagado: o que não se usa é inativado, e as entregas já feitas
 * guardam o nome que o tipo tinha no dia.
 */

const LUCRO: TributacaoEntrega[] = ['LUCRO_PRESUMIDO', 'LUCRO_REAL'];

/**
 * Lista de PARTIDA (pedido do T.I. de 18/12/2026), criada só quando o cadastro está vazio: o que for renomeado ou inativado
 * na tela não volta ao reiniciar. Depois disso, quem manda é o cadastro. "Guia" e "Outro documento" servem às tributações
 * sem lista própria (MEI) e aos impostos que a lista do pedido não cita (ISS, DIFAL).
 */
export const TIPOS_ENTREGA_INICIAIS: { nome: string; natureza: TipoEntrega; tributacoes: readonly TributacaoEntrega[] }[] = [
  { nome: 'Guia ICMS', natureza: 'GUIA', tributacoes: LUCRO },
  { nome: 'Guia PIS', natureza: 'GUIA', tributacoes: LUCRO },
  { nome: 'Guia COFINS', natureza: 'GUIA', tributacoes: LUCRO },
  { nome: 'Guia CBS', natureza: 'GUIA', tributacoes: LUCRO }, // D518
  { nome: 'Guia IBS', natureza: 'GUIA', tributacoes: LUCRO },
  { nome: 'Guia IRPJ', natureza: 'GUIA', tributacoes: LUCRO },
  { nome: 'Guia CSLL', natureza: 'GUIA', tributacoes: LUCRO },
  { nome: 'Guia DAS', natureza: 'GUIA', tributacoes: ['SIMPLES_NACIONAL'] },
  { nome: 'Recibo', natureza: 'RECIBO', tributacoes: ['SIMPLES_NACIONAL'] },
  { nome: 'Comprovante de declaração', natureza: 'DECLARACAO', tributacoes: ['SIMPLES_NACIONAL'] },
  { nome: 'Extrato', natureza: 'EXTRATO', tributacoes: ['SIMPLES_NACIONAL'] },
  { nome: 'Parcelamento SEFAZ', natureza: 'GUIA', tributacoes: ['PARCELAMENTO'] },
  { nome: 'Parcelamento PGFN', natureza: 'GUIA', tributacoes: ['PARCELAMENTO'] },
  { nome: 'Parcelamento Simplificado', natureza: 'GUIA', tributacoes: ['PARCELAMENTO'] },
  { nome: 'Parcelamento Simples Nacional', natureza: 'GUIA', tributacoes: ['PARCELAMENTO'] },
  { nome: 'Parcelamento ISS', natureza: 'GUIA', tributacoes: ['PARCELAMENTO'] },
  { nome: 'Parcelamento RELP', natureza: 'GUIA', tributacoes: ['PARCELAMENTO'] },
  // D411 — além da guia, o parcelamento tem o extrato e o termo
  { nome: 'Extrato do parcelamento', natureza: 'EXTRATO', tributacoes: ['PARCELAMENTO'] },
  { nome: 'Termo do parcelamento', natureza: 'TERMO', tributacoes: ['PARCELAMENTO'] },
  { nome: 'Guia', natureza: 'GUIA', tributacoes: REGIMES },
  { nome: 'Outro documento', natureza: 'OUTRO', tributacoes: REGIMES },
];

/**
 * Roda a cada início do servidor; só faz algo na primeira vez (cadastro vazio). Os padrões de nome da importação que já
 * existem e ainda estão como o sistema criou passam a apontar para o tipo correspondente (D509).
 * Tudo ou nada: se o servidor parar no meio, a lista não fica pela metade, e o próximo início refaz.
 */
export async function garantirTiposEntregaIniciais() {
  if ((await prisma.tipoDocumentoEntrega.count()) > 0) return;
  await prisma.$transaction(async (tx) => {
    for (const [i, t] of TIPOS_ENTREGA_INICIAIS.entries()) {
      await tx.tipoDocumentoEntrega.create({ data: { nome: t.nome, natureza: t.natureza, tributacoes: JSON.stringify(t.tributacoes), ordem: (i + 1) * 10 } });
    }
    for (const p of PADROES_INICIAIS) {
      const tipo = p.tipoCadastrado ? await tx.tipoDocumentoEntrega.findUnique({ where: { nome: p.tipoCadastrado }, select: { id: true } }) : null;
      if (tipo) await tx.padraoNomeDocumento.updateMany({ where: { prefixo: p.prefixo, tipoEntrega: p.tipoEntrega, tipoEntregaId: null }, data: { tipoEntregaId: tipo.id } });
    }
  });
}

const doBanco = (t: TipoDb): TipoDocumentoEntrega => ({
  id: t.id,
  nome: t.nome,
  natureza: t.natureza as TipoEntrega,
  tributacoes: JSON.parse(t.tributacoes) as TributacaoEntrega[],
  ordem: t.ordem,
  ativo: t.ativo,
});

/** Todos os tipos, ativos e inativos, na ordem em que aparecem ao publicar. */
export async function listarTiposEntrega(): Promise<TipoDocumentoEntrega[]> {
  return ordenarTiposEntrega((await prisma.tipoDocumentoEntrega.findMany()).map(doBanco));
}

export interface DadosTipoEntrega {
  nome: string;
  natureza: TipoEntrega;
  tributacoes: TributacaoEntrega[];
  ativo: boolean;
}

/** Cria ou altera um tipo. Uma gravação de cada vez, para a regra "nenhuma tributação sem tipo" valer com duas pessoas. */
export async function salvarTipoEntrega(req: Request, id: string | null, dados: Partial<DadosTipoEntrega>) {
  return comTrava('tipos-entrega', async () => {
    const tipos = await listarTiposEntrega();
    const atual = id ? tipos.find((t) => t.id === id) : undefined;
    if (id && !atual) throw erro.naoEncontrado('Tipo de entrega não encontrado.');
    const novo = { nome: '', natureza: 'GUIA' as TipoEntrega, tributacoes: [] as TributacaoEntrega[], ativo: true, ...atual, ...dados };

    const mesmoNome = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }) === 0;
    if (tipos.some((t) => t.id !== id && mesmoNome(t.nome, novo.nome))) throw erro.conflito('Já existe um tipo de entrega com este nome.');

    // Sem nenhum tipo, quem publica para aquela tributação ficaria sem opção
    const atende = (lista: Pick<TipoDocumentoEntrega, 'ativo' | 'tributacoes'>[], t: TributacaoEntrega) => lista.some((x) => x.ativo && x.tributacoes.includes(t));
    const depois = [...tipos.filter((t) => t.id !== id), novo];
    const semOpcao = TRIBUTACOES_ENTREGA.filter((t) => atende(tipos, t) && !atende(depois, t));
    if (semOpcao.length) {
      throw erro.regra(`${semOpcao.map((t) => ROTULO_TRIBUTACAO_ENTREGA[t]).join(', ')} ficaria sem nenhum tipo para publicar. Cadastre ou ative outro antes.`, 'TRIBUTACAO_SEM_TIPO');
    }

    const gravar = { nome: novo.nome, natureza: novo.natureza, tributacoes: JSON.stringify(TRIBUTACOES_ENTREGA.filter((t) => novo.tributacoes.includes(t))), ativo: novo.ativo };
    const salvo = doBanco(
      atual
        ? await prisma.tipoDocumentoEntrega.update({ where: { id: atual.id }, data: gravar })
        : await prisma.tipoDocumentoEntrega.create({ data: { ...gravar, ordem: Math.max(0, ...tipos.map((t) => t.ordem)) + 10 } }),
    );
    const resumo = (t: TipoDocumentoEntrega) => ({ nome: t.nome, natureza: t.natureza, tributacoes: t.tributacoes, ativo: t.ativo });
    await auditar({ req, acao: atual ? 'tipo_entrega.atualizado' : 'tipo_entrega.criado', entidade: 'TipoDocumentoEntrega', entidadeId: salvo.id, ...(atual ? { antes: resumo(atual) } : {}), depois: resumo(salvo) });
    return salvo;
  });
}

/** O que fica gravado na entrega: a natureza (para o sistema), o tipo do cadastro e o nome dele no dia (D508). */
export interface TipoDaEntrega {
  tipo: TipoEntrega;
  tipoEntregaId: string | null;
  tipoNome: string | null;
}

/** D507 — o tipo escolhido precisa estar ativo e na lista da tributação da rotina. */
export async function tipoOferecidoNaRotina(tipoEntregaId: string, rotinaId: string): Promise<TipoDaEntrega> {
  const [tipo, rotina] = await Promise.all([
    prisma.tipoDocumentoEntrega.findUnique({ where: { id: tipoEntregaId } }),
    prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, select: { tipoRotina: { select: { codigo: true } }, empresa: { select: { regime: true } } } }),
  ]);
  if (!tipo) throw erro.requisicao('Tipo de entrega inválido.');
  const t = doBanco(tipo);
  const tributacao = tributacaoDaRotina({ codigoRotina: rotina.tipoRotina.codigo, regime: rotina.empresa.regime });
  if (!t.ativo || !t.tributacoes.includes(tributacao)) {
    throw erro.regra(`O tipo "${t.nome}" não está na lista de ${ROTULO_TRIBUTACAO_ENTREGA[tributacao]}. Escolha outro tipo.`, 'TIPO_NAO_OFERECIDO');
  }
  return { tipo: t.natureza, tipoEntregaId: t.id, tipoNome: t.nome };
}

/** D509 — o tipo que a importação grava: o do padrão de nome, se ainda estiver ativo; senão, só a natureza. */
export function tipoDoPadrao(p: { tipoEntrega: string; tipoCadastrado?: { id: string; nome: string; natureza: string; ativo: boolean } | null }): TipoDaEntrega {
  const t = p.tipoCadastrado;
  return t?.ativo ? { tipo: t.natureza as TipoEntrega, tipoEntregaId: t.id, tipoNome: t.nome } : { tipo: p.tipoEntrega as TipoEntrega, tipoEntregaId: null, tipoNome: null };
}

