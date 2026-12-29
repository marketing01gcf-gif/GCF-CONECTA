import type { Request } from 'express';
import type { TipoDocumentoEntrega as TipoDb } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { comTrava } from '../../lib/trava';
import { somarMeses } from '../../lib/datas';
import { REGIMES, chaveCompetencia, parseCompetencia, rotuloCompetencia, type CompetenciaRef, type TipoEntrega } from '../../../../shared/dominio';
import {
  ROTULO_TRIBUTACAO_ENTREGA,
  TRIBUTACOES_ENTREGA,
  ehTipoGeral,
  ordenarTiposEntrega,
  rotuloVigencia,
  sugerirTipoEntrega,
  tiposOferecidos,
  tributacaoDaRotina,
  valeNaCompetencia,
  type TipoDocumentoEntrega,
  type TributacaoEntrega,
} from '../../../../shared/tiposEntrega';
import { auditar } from '../auditoria/auditoria.service';
import { PADROES_INICIAIS } from '../lotes/padroes.service';

/**
 * Cadastro "Tipos de entrega" (D506 a D509, D537 e D538): o que a equipe envia ao cliente, por tributação e competência.
 * Quem edita é o Administrador (D533). Nada é apagado: o que não se usa é inativado, e as entregas já feitas
 * guardam o nome que o tipo tinha no dia.
 */

const LUCRO: TributacaoEntrega[] = ['LUCRO_PRESUMIDO', 'LUCRO_REAL'];
/** O MEI paga o ISS dentro do DAS e não recolhe DIFAL */
const MENOS_MEI: TributacaoEntrega[] = ['SIMPLES_NACIONAL', ...LUCRO];

/**
 * Lista de PARTIDA (pedido do T.I. de 18/12/2026), criada só quando o cadastro está vazio: o que for renomeado ou inativado
 * na tela não volta ao reiniciar. Depois disso, quem manda é o cadastro. "Guia" e "Outro documento" servem ao que não tem nome próprio.
 * D553 — o ISS, o DIFAL e o DAS do MEI ganharam nome; o banco que já tinha a lista recebeu os três pela migration
 * `20261229200000_nomes_das_guias`.
 * D538 — PIS e COFINS acabam na competência 12/2026; CBS e IBS começam na 01/2027 (LC 214/2025). O banco que já tinha a lista
 * recebeu os períodos pela migration `20261223150000_competencia_dos_tipos_de_entrega`.
 */
export const TIPOS_ENTREGA_INICIAIS: { nome: string; natureza: TipoEntrega; tributacoes: readonly TributacaoEntrega[]; competenciaDe?: string; competenciaAte?: string }[] = [
  { nome: 'Guia ICMS', natureza: 'GUIA', tributacoes: LUCRO },
  { nome: 'Guia PIS', natureza: 'GUIA', tributacoes: LUCRO, competenciaAte: '2026-12' },
  { nome: 'Guia COFINS', natureza: 'GUIA', tributacoes: LUCRO, competenciaAte: '2026-12' },
  { nome: 'Guia CBS', natureza: 'GUIA', tributacoes: LUCRO, competenciaDe: '2027-01' }, // D518
  { nome: 'Guia IBS', natureza: 'GUIA', tributacoes: LUCRO, competenciaDe: '2027-01' },
  { nome: 'Guia IRPJ', natureza: 'GUIA', tributacoes: LUCRO },
  { nome: 'Guia CSLL', natureza: 'GUIA', tributacoes: LUCRO },
  { nome: 'Guia DAS', natureza: 'GUIA', tributacoes: ['SIMPLES_NACIONAL'] },
  { nome: 'Recibo', natureza: 'RECIBO', tributacoes: ['SIMPLES_NACIONAL'] },
  { nome: 'Comprovante de declaração', natureza: 'DECLARACAO', tributacoes: ['SIMPLES_NACIONAL'] },
  { nome: 'Extrato', natureza: 'EXTRATO', tributacoes: ['SIMPLES_NACIONAL'] },
  { nome: 'Guia ISS (DAM)', natureza: 'GUIA', tributacoes: MENOS_MEI }, // D553
  { nome: 'Guia DIFAL (DARE)', natureza: 'GUIA', tributacoes: MENOS_MEI },
  { nome: 'DAS-MEI', natureza: 'GUIA', tributacoes: ['MEI'] },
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
      await tx.tipoDocumentoEntrega.create({ data: { ...t, tributacoes: JSON.stringify(t.tributacoes), ordem: (i + 1) * 10 } });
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
  competenciaDe: t.competenciaDe,
  competenciaAte: t.competenciaAte,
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
  competenciaDe: string | null;
  competenciaAte: string | null;
}

/** As competências em que a lista pode mudar: o começo de tudo, o início de cada período e o mês seguinte ao fim. */
function trocasDeLista(tipos: Pick<TipoDocumentoEntrega, 'competenciaDe' | 'competenciaAte'>[]): CompetenciaRef[] {
  const chaves = tipos.flatMap((t) => {
    const fim = t.competenciaAte ? parseCompetencia(t.competenciaAte)! : null;
    return [t.competenciaDe, fim && chaveCompetencia(somarMeses(fim.ano, fim.mes, 1))];
  });
  return [{ ano: 2000, mes: 1 }, ...[...new Set(chaves.filter((c): c is string => !!c))].sort().map((c) => parseCompetencia(c)!)];
}

/** Cria ou altera um tipo. Uma gravação de cada vez, para a regra "nenhuma tributação sem tipo" valer com duas pessoas. */
export async function salvarTipoEntrega(req: Request, id: string | null, dados: Partial<DadosTipoEntrega>) {
  return comTrava('tipos-entrega', async () => {
    const tipos = await listarTiposEntrega();
    const atual = id ? tipos.find((t) => t.id === id) : undefined;
    if (id && !atual) throw erro.naoEncontrado('Tipo de entrega não encontrado.');
    const novo = { nome: '', natureza: 'GUIA' as TipoEntrega, tributacoes: [] as TributacaoEntrega[], ativo: true, competenciaDe: null, competenciaAte: null, ...atual, ...dados };
    if (novo.competenciaDe && novo.competenciaAte && novo.competenciaAte < novo.competenciaDe) throw erro.regra('A última competência não pode ser antes da primeira.', 'PERIODO_INVALIDO');

    const mesmoNome = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }) === 0;
    if (tipos.some((t) => t.id !== id && mesmoNome(t.nome, novo.nome))) throw erro.conflito('Já existe um tipo de entrega com este nome.');

    // Sem nenhum tipo, quem publica para aquela tributação ficaria sem opção: em nenhuma competência pode faltar (D537)
    type Regra = Pick<TipoDocumentoEntrega, 'ativo' | 'tributacoes' | 'competenciaDe' | 'competenciaAte'>;
    const atende = (lista: Regra[], t: TributacaoEntrega, c: CompetenciaRef) => lista.some((x) => x.ativo && x.tributacoes.includes(t) && valeNaCompetencia(x, c));
    const depois: Regra[] = [...tipos.filter((t) => t.id !== id), novo];
    const trocas = trocasDeLista([...tipos, novo]);
    for (const [i, c] of trocas.entries()) {
      const semOpcao = TRIBUTACOES_ENTREGA.filter((t) => atende(tipos, t, c) && !atende(depois, t, c));
      if (!semOpcao.length) continue;
      const quando = i > 0 ? ` a partir da competência ${rotuloCompetencia(c)}` : '';
      throw erro.regra(`${semOpcao.map((t) => ROTULO_TRIBUTACAO_ENTREGA[t]).join(', ')} ficaria sem nenhum tipo para publicar${quando}. Cadastre ou ative outro antes.`, 'TRIBUTACAO_SEM_TIPO');
    }

    const gravar = { nome: novo.nome, natureza: novo.natureza, tributacoes: JSON.stringify(TRIBUTACOES_ENTREGA.filter((t) => novo.tributacoes.includes(t))), ativo: novo.ativo, competenciaDe: novo.competenciaDe, competenciaAte: novo.competenciaAte };
    const salvo = doBanco(
      atual
        ? await prisma.tipoDocumentoEntrega.update({ where: { id: atual.id }, data: gravar })
        : await prisma.tipoDocumentoEntrega.create({ data: { ...gravar, ordem: Math.max(0, ...tipos.map((t) => t.ordem)) + 10 } }),
    );
    const resumo = (t: TipoDocumentoEntrega) => ({ nome: t.nome, natureza: t.natureza, tributacoes: t.tributacoes, ativo: t.ativo, competenciaDe: t.competenciaDe, competenciaAte: t.competenciaAte });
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

/** D507 e D537 — o tipo escolhido precisa estar ativo, na lista da tributação e valer na competência da rotina. */
export async function tipoOferecidoNaRotina(tipoEntregaId: string, rotinaId: string): Promise<TipoDaEntrega> {
  const [tipo, rotina] = await Promise.all([
    prisma.tipoDocumentoEntrega.findUnique({ where: { id: tipoEntregaId } }),
    prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, select: { competencia: { select: { ano: true, mes: true } }, tipoRotina: { select: { codigo: true } }, empresa: { select: { regime: true } } } }),
  ]);
  if (!tipo) throw erro.requisicao('Tipo de entrega inválido.');
  const t = doBanco(tipo);
  const tributacao = tributacaoDaRotina({ codigoRotina: rotina.tipoRotina.codigo, regime: rotina.empresa.regime });
  if (!t.ativo || !t.tributacoes.includes(tributacao)) {
    throw erro.regra(`O tipo "${t.nome}" não está na lista de ${ROTULO_TRIBUTACAO_ENTREGA[tributacao]}. Escolha outro tipo.`, 'TIPO_NAO_OFERECIDO');
  }
  if (!valeNaCompetencia(t, rotina.competencia)) {
    throw erro.regra(`O tipo "${t.nome}" não vale na competência ${rotuloCompetencia(rotina.competencia)} (vale ${rotuloVigencia(t)}). Escolha outro tipo.`, 'TIPO_NAO_OFERECIDO');
  }
  return { tipo: t.natureza, tipoEntregaId: t.id, tipoNome: t.nome };
}

/** O tipo do cadastro ligado a um padrão de nome da importação. */
export type TipoDoPadraoDeNome = Pick<TipoDb, 'id' | 'nome' | 'natureza' | 'ativo' | 'competenciaDe' | 'competenciaAte'>;

/** D509 e D537 — o tipo que a importação grava: o do padrão de nome, se estiver ativo e valer na competência; senão, só a natureza. */
export function tipoDoPadrao(p: { tipoEntrega: string; tipoCadastrado?: TipoDoPadraoDeNome | null }, competencia: CompetenciaRef): TipoDaEntrega {
  const t = p.tipoCadastrado;
  return t?.ativo && valeNaCompetencia(t, competencia) ? { tipo: t.natureza as TipoEntrega, tipoEntregaId: t.id, tipoNome: t.nome } : { tipo: p.tipoEntrega as TipoEntrega, tipoEntregaId: null, tipoNome: null };
}

/**
 * D553 — o tipo que a importação grava nesta rotina. O padrão de nome não sabe a tributação: SN_DAS diz "Guia DAS", e numa empresa
 * MEI a guia é a "DAS-MEI". Só troca quando a tributação tem uma guia com o nome da rotina; senão, vale o padrão.
 */
export async function tipoDaImportacao(p: Parameters<typeof tipoDoPadrao>[0], rotinaId: string): Promise<TipoDaEntrega> {
  const rotina = await prisma.rotinaCompetencia.findUniqueOrThrow({
    where: { id: rotinaId },
    select: { competencia: { select: { ano: true, mes: true } }, tipoRotina: { select: { codigo: true, nome: true } }, empresa: { select: { regime: true } } },
  });
  const doPadrao = tipoDoPadrao(p, rotina.competencia);
  if (doPadrao.tipo !== 'GUIA' || !doPadrao.tipoEntregaId) return doPadrao;
  const oferecidos = tiposOferecidos(await listarTiposEntrega(), tributacaoDaRotina({ codigoRotina: rotina.tipoRotina.codigo, regime: rotina.empresa.regime }), rotina.competencia);
  if (oferecidos.some((t) => t.id === doPadrao.tipoEntregaId)) return doPadrao;
  const daTributacao = sugerirTipoEntrega(oferecidos, rotina.tipoRotina.nome);
  return daTributacao && !ehTipoGeral(daTributacao) ? { tipo: daTributacao.natureza, tipoEntregaId: daTributacao.id, tipoNome: daTributacao.nome } : doPadrao;
}

