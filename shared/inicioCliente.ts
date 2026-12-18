// Recortes do Início do cliente — DEFINIÇÃO ÚNICA dos números e das listas (D400).
//
// Cada cartão do Início e a lista que ele abre saem da MESMA função aplicada ao MESMO dado
// (GET /api/cliente/empresas/:id/dashboard), por isso o número do cartão bate com a lista:
//  - "Depende de você" e "Em dia": rotinas da competência escolhida → tela Rotinas (?filtro=);
//  - "Guias para pagar": guias de TODAS as competências sem pagamento informado, inclusive vencidas → Documentos › Guias;
//  - "Próximos prazos": próximos 30 dias (D245: pedidos da equipe, inclusive os vencidos ainda pendentes, e guias a
//    vencer) → Calendário › Próximos prazos.
// Os escopos são diferentes e se sobrepõem (a mesma guia pode estar em "Guias para pagar" e em "Próximos prazos"):
// os números não se somam.
//
// Só apresentação: nenhuma regra muda aqui. "Depende de você" é o `dependeDoCliente` que o servidor já calcula, e o passo
// de cada rotina é o `etapaCliente` do servidor (shared/etapaCliente.ts).

import { ETAPAS_DO_CLIENTE, ROTULO_ETAPA_DO_CLIENTE, type AcaoEtapaDoCliente, type EtapaDoCliente } from './etapaCliente';

/** O que os recortes leem de cada rotina do painel do cliente. */
export interface RotinaDoInicio {
  etapaCliente: { etapa: EtapaDoCliente; acao: AcaoEtapaDoCliente };
  atraso: string | null;
  dependeDoCliente: boolean;
  podeConfirmar: boolean;
  documentosEmAtraso: boolean;
  /** D351 — até quando enviar os documentos */
  prazoEnvio: string | null;
  documentosPendentes?: number;
  entregas: readonly { substituida?: boolean; pagamento?: { status: string; controle: boolean } | null }[];
}

// ─────────── Recortes das rotinas ───────────

/** Entra no "Depende de você": o servidor já decide (enviar documentos, ou confirmar o recebimento por este perfil). */
export const dependeDeVoce = (r: Pick<RotinaDoInicio, 'dependeDoCliente'>) => r.dependeDoCliente;

/** Pagamento informado sem comprovante (dados antigos, de antes da D348): a rotina está "Pago", mas ainda falta o comprovante. */
const faltaComprovante = (r: Pick<RotinaDoInicio, 'entregas'>) => r.entregas.some((e) => !e.substituida && !!e.pagamento?.controle && e.pagamento.status === 'INFORMADO');

/** "Em dia": o escritório está trabalhando, ou já foi paga ou confirmada; sem atraso e sem comprovante faltando. */
export const emDia = (r: Pick<RotinaDoInicio, 'etapaCliente' | 'atraso' | 'entregas'>) =>
  (r.etapaCliente.etapa === 'ESCRITORIO_TRABALHANDO' || r.etapaCliente.etapa === 'CONCLUIDO') && !r.atraso && !faltaComprovante(r);

const instante = (data: string | null) => {
  const t = data ? new Date(data).getTime() : Number.NaN;
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
};

/**
 * Ordem do "Depende de você" (a mesma no Início e na lista): prazo de envio vencido primeiro, depois o prazo mais
 * próximo; sem prazo no fim. Empate: a ordem do servidor (ordem do tipo de rotina).
 */
export function ordenarDependeDeVoce<T extends Pick<RotinaDoInicio, 'documentosEmAtraso' | 'prazoEnvio'>>(lista: readonly T[]): T[] {
  return lista
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const vencido = Number(b.r.documentosEmAtraso) - Number(a.r.documentosEmAtraso);
      if (vencido !== 0) return vencido;
      const ta = instante(a.r.prazoEnvio);
      const tb = instante(b.r.prazoEnvio);
      if (ta !== tb) return ta < tb ? -1 : 1;
      return a.i - b.i;
    })
    .map(({ r }) => r);
}

export type FiltroRotinasCliente = 'todas' | 'depende' | 'atrasadas' | 'em-dia' | EtapaDoCliente;

export interface DefinicaoFiltroRotinas {
  /** Nome do recorte (botão do filtro, título da lista e cartão do Início) */
  rotulo: string;
  /** O que entra neste recorte, em uma frase */
  descricao: string;
  /** Lista vazia, com orientação */
  vazio: string;
  filtrar: (r: RotinaDoInicio) => boolean;
  /** Ordem própria do recorte (sem ela, a ordem do servidor) */
  ordenar?: <T extends RotinaDoInicio>(lista: readonly T[]) => T[];
}

const naEtapa = (etapa: EtapaDoCliente) => (r: RotinaDoInicio) => r.etapaCliente.etapa === etapa;

/** Os recortes da tela Rotinas (?filtro=). */
export const FILTROS_ROTINAS_CLIENTE: Readonly<Record<FiltroRotinasCliente, DefinicaoFiltroRotinas>> = {
  todas: {
    rotulo: 'Todas',
    descricao: 'Todas as rotinas da competência, com o passo em que cada uma está.',
    vazio: 'Nada por aqui — ainda não há rotinas nesta competência. Escolha outra competência acima.',
    filtrar: () => true,
  },
  depende: {
    rotulo: 'Depende de você',
    descricao: 'Esperam algo da empresa: enviar documentos ou confirmar o recebimento. O prazo vencido aparece primeiro.',
    vazio: 'Nada por aqui — nenhuma rotina depende de você nesta competência.',
    filtrar: dependeDeVoce,
    ordenar: ordenarDependeDeVoce,
  },
  atrasadas: {
    rotulo: 'Atrasadas',
    descricao: 'Rotinas fora do prazo, por falta de documentos ou no escritório.',
    vazio: 'Nada por aqui — nenhuma rotina atrasada nesta competência.',
    filtrar: (r) => !!r.atraso,
  },
  'em-dia': {
    rotulo: 'Em dia',
    descricao: 'Sem pendência com você e sem atraso: o escritório está trabalhando nelas, ou já foram pagas ou confirmadas.',
    vazio: 'Nada por aqui — nenhuma rotina em dia nesta competência ainda. Escolha "Todas" para acompanhar as demais.',
    filtrar: emDia,
  },
  ENVIAR_DOCUMENTOS: {
    rotulo: ROTULO_ETAPA_DO_CLIENTE.ENVIAR_DOCUMENTOS,
    descricao: 'Rotinas aguardando seus documentos.',
    vazio: 'Nada por aqui — nenhuma rotina aguardando documentos nesta competência.',
    filtrar: naEtapa('ENVIAR_DOCUMENTOS'),
  },
  ESCRITORIO_TRABALHANDO: {
    rotulo: ROTULO_ETAPA_DO_CLIENTE.ESCRITORIO_TRABALHANDO,
    descricao: 'Nada pendente com você: o escritório está preparando.',
    vazio: 'Nada por aqui — o escritório não está preparando nenhuma rotina desta competência agora.',
    filtrar: naEtapa('ESCRITORIO_TRABALHANDO'),
  },
  GUIA_DISPONIVEL: {
    rotulo: ROTULO_ETAPA_DO_CLIENTE.GUIA_DISPONIVEL,
    descricao: 'Guia ou documento para baixar; falta confirmar o recebimento ou informar o pagamento.',
    vazio: 'Nada por aqui — nenhuma guia disponível nesta competência.',
    filtrar: naEtapa('GUIA_DISPONIVEL'),
  },
  CONCLUIDO: {
    rotulo: ROTULO_ETAPA_DO_CLIENTE.CONCLUIDO,
    descricao: 'Pagamento informado, ou recebimento confirmado quando não há guia a pagar.',
    vazio: 'Nada por aqui — nenhuma rotina paga ou confirmada nesta competência ainda.',
    filtrar: naEtapa('CONCLUIDO'),
  },
};

/** Recortes gerais e por passo do cliente, na ordem da tela. */
export const FILTROS_GERAIS: readonly FiltroRotinasCliente[] = ['todas', 'depende', 'atrasadas', 'em-dia'];
export const FILTROS_POR_PASSO: readonly FiltroRotinasCliente[] = ETAPAS_DO_CLIENTE;
const CHAVES_FILTROS: readonly FiltroRotinasCliente[] = [...FILTROS_GERAIS, ...FILTROS_POR_PASSO];

const normalizar = (v: string) => v.trim().toLowerCase().replace(/_/g, '-');

/** Leitura segura do ?filtro= do endereço ("enviar-documentos" também vale). Vazio ou desconhecido → 'todas'. */
export function lerFiltroRotinas(valor: string | null | undefined): FiltroRotinasCliente {
  if (!valor) return 'todas';
  const v = normalizar(valor);
  return CHAVES_FILTROS.find((c) => normalizar(c) === v) ?? 'todas';
}

/** A lista de um recorte, já na ordem dele (o Início mostra os primeiros do "Depende de você" desta mesma lista). */
export function rotinasDoFiltro<T extends RotinaDoInicio>(rotinas: readonly T[], filtro: FiltroRotinasCliente): T[] {
  const f = FILTROS_ROTINAS_CLIENTE[filtro];
  const lista = rotinas.filter((r) => f.filtrar(r));
  return f.ordenar ? f.ordenar(lista) : lista;
}

/** Quantas rotinas em cada recorte (cartões do Início e filtros da lista): as mesmas funções da lista. */
export function contarRotinasPorFiltro(rotinas: readonly RotinaDoInicio[]): Record<FiltroRotinasCliente, number> {
  return Object.fromEntries(CHAVES_FILTROS.map((c) => [c, rotinas.filter((r) => FILTROS_ROTINAS_CLIENTE[c].filtrar(r)).length])) as Record<FiltroRotinasCliente, number>;
}

/** Ação principal de uma rotina para quem a vê: a mesma no "Depende de você" do Início e na lista. */
export type AcaoRotinaCliente = 'ENVIAR' | 'CONFIRMAR' | 'ABRIR' | 'DETALHES';

/**
 * - ENVIAR: falta documento e o perfil envia documentos;
 * - CONFIRMAR: só com `podeConfirmar`, isto é, depois de abrir a guia (antes disso o servidor recusa);
 * - ABRIR: a guia está disponível e ainda não foi aberta — abrir vem antes de confirmar;
 * - DETALHES: o resto (ex.: o Financeiro numa rotina que espera documentos).
 */
export function acaoDaRotina(r: Pick<RotinaDoInicio, 'etapaCliente' | 'podeConfirmar'>, podeEnviarDocumentos: boolean): AcaoRotinaCliente {
  if (r.etapaCliente.acao === 'ENVIAR_DOCUMENTOS' && podeEnviarDocumentos) return 'ENVIAR';
  if (r.podeConfirmar) return 'CONFIRMAR';
  return r.etapaCliente.acao === 'BAIXAR' ? 'ABRIR' : 'DETALHES';
}

/**
 * Documentos a enviar que NÃO estão no "Depende de você": os de outras competências e os opcionais (inclusive o
 * complemento pedido num envio avulso). Sem este número, o Início diria "nada depende de você" com um pedido esperando.
 * Nulo em `pendencias` = o perfil não vê pedidos.
 */
export function outrosDocumentosPendentes(d: {
  rotinas: readonly Pick<RotinaDoInicio, 'documentosPendentes' | 'dependeDoCliente' | 'etapaCliente'>[];
  painel?: { pendencias: { documentosPendentes: number; complementosSolicitados: number } | null };
}): number {
  const p = d.painel?.pendencias;
  if (!p) return 0;
  const noDependeDeVoce = d.rotinas.filter((r) => dependeDeVoce(r) && r.etapaCliente.etapa === 'ENVIAR_DOCUMENTOS').reduce((n, r) => n + (r.documentosPendentes ?? 0), 0);
  return Math.max(0, p.documentosPendentes + p.complementosSolicitados - noDependeDeVoce);
}

// ─────────── Guias para pagar ───────────

export interface ResumoGuiasParaPagar<G> {
  /** Vencidas primeiro; dentro de cada parte, a ordem do servidor (vencimento) */
  guias: G[];
  /** Quantas guias para pagar, de todas as competências (sem o corte da lista) */
  total: number;
  /** Quantas já venceram sem pagamento informado */
  vencidas: number;
}

/**
 * Guias válidas, com controle de pagamento e sem pagamento informado, de QUALQUER competência (o servidor só manda para
 * quem vê guias). A lista do servidor tem no máximo 50; a contagem não tem corte.
 */
export function guiasParaPagar<G extends { vencida?: boolean }>(d: { pagamentos?: readonly G[]; resumo: { pagamentosPendentes?: number; guiasVencidas?: number } } | null | undefined): ResumoGuiasParaPagar<G> {
  const lista = d?.pagamentos ?? [];
  const guias = [...lista.filter((g) => g.vencida), ...lista.filter((g) => !g.vencida)];
  const vencidas = d?.resumo.guiasVencidas ?? 0;
  return { guias, total: (d?.resumo.pagamentosPendentes ?? 0) + vencidas, vencidas };
}

// ─────────── Próximos prazos ───────────

export interface ResumoProximosPrazos<P> {
  prazos: P[];
  total: number;
  /** Pedidos com o prazo já vencido e ainda pendentes (continuam na lista, pela D245) */
  vencidos: number;
}

export function proximosPrazos<P extends { atrasado?: boolean; concluido: boolean }>(painel: { prazos: readonly P[] } | null | undefined): ResumoProximosPrazos<P> {
  const prazos = [...(painel?.prazos ?? [])];
  return { prazos, total: prazos.length, vencidos: prazos.filter((p) => p.atrasado && !p.concluido).length };
}
