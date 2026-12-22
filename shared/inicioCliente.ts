// Recortes do Início do cliente — DEFINIÇÃO ÚNICA dos números e das listas (D400).
//
// Cada cartão do Início e a lista que ele abre saem da MESMA função aplicada ao MESMO dado
// (GET /api/cliente/empresas/:id/dashboard), por isso o número do cartão bate com a lista:
//  - "Documentos para enviar": pedidos da equipe de TODAS as competências → a lista logo abaixo, no próprio Início (D524);
//  - "Em dia": rotinas da competência mais recente → tela Rotinas (?filtro=);
//  - "Guias para pagar": guias de TODAS as competências, no prazo e sem pagamento informado (a vencida sai: D520) → Documentos › Guias;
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
  /** D520 — guias que venceram sem pagamento: já não estão em `entregas` */
  guiasVencidas?: readonly unknown[];
  entregas: readonly { substituida?: boolean; pagamento?: { status: string; controle: boolean } | null }[];
}

// ─────────── Recortes das rotinas ───────────

/** Entra no "Depende de você": o servidor já decide (enviar documentos, ou confirmar o recebimento por este perfil). */
export const dependeDeVoce = (r: Pick<RotinaDoInicio, 'dependeDoCliente'>) => r.dependeDoCliente;

/** Pagamento informado sem comprovante (dados antigos, de antes da D348): a rotina está "Pago", mas ainda falta o comprovante. */
const faltaComprovante = (r: Pick<RotinaDoInicio, 'entregas'>) => r.entregas.some((e) => !e.substituida && !!e.pagamento?.controle && e.pagamento.status === 'INFORMADO');

/** "Em dia": o escritório está trabalhando, ou já foi paga ou confirmada; sem atraso e sem comprovante faltando. */
export const emDia = (r: Pick<RotinaDoInicio, 'etapaCliente' | 'atraso' | 'entregas' | 'guiasVencidas'>) =>
  (r.etapaCliente.etapa === 'ESCRITORIO_TRABALHANDO' || r.etapaCliente.etapa === 'CONCLUIDO') && !r.atraso && !faltaComprovante(r) && !r.guiasVencidas?.length;

const instante = (data: string | null) => {
  const t = data ? new Date(data).getTime() : Number.NaN;
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
};

/**
 * Ordem do "Depende de você" (tela Rotinas): prazo de envio vencido primeiro, depois o prazo mais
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
    vazio: 'Nada por aqui — ainda não há rotinas nesta competência. Escolha outra competência acima.',
    filtrar: () => true,
  },
  depende: {
    rotulo: 'Depende de você',
    vazio: 'Nada por aqui — nenhuma rotina depende de você nesta competência.',
    filtrar: dependeDeVoce,
    ordenar: ordenarDependeDeVoce,
  },
  atrasadas: {
    rotulo: 'Atrasadas',
    vazio: 'Nada por aqui — nenhuma rotina atrasada nesta competência.',
    filtrar: (r) => !!r.atraso,
  },
  'em-dia': {
    rotulo: 'Em dia',
    vazio: 'Nada por aqui — nenhuma rotina em dia nesta competência ainda. Escolha "Todas" para acompanhar as demais.',
    filtrar: emDia,
  },
  ENVIAR_DOCUMENTOS: {
    rotulo: ROTULO_ETAPA_DO_CLIENTE.ENVIAR_DOCUMENTOS,
    vazio: 'Nada por aqui — nenhuma rotina aguardando documentos nesta competência.',
    filtrar: naEtapa('ENVIAR_DOCUMENTOS'),
  },
  ESCRITORIO_TRABALHANDO: {
    rotulo: ROTULO_ETAPA_DO_CLIENTE.ESCRITORIO_TRABALHANDO,
    vazio: 'Nada por aqui — o escritório não está preparando nenhuma rotina desta competência agora.',
    filtrar: naEtapa('ESCRITORIO_TRABALHANDO'),
  },
  GUIA_DISPONIVEL: {
    rotulo: ROTULO_ETAPA_DO_CLIENTE.GUIA_DISPONIVEL,
    vazio: 'Nada por aqui — nenhuma guia disponível nesta competência.',
    filtrar: naEtapa('GUIA_DISPONIVEL'),
  },
  CONCLUIDO: {
    rotulo: ROTULO_ETAPA_DO_CLIENTE.CONCLUIDO,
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

/** A lista de um recorte, já na ordem dele. */
export function rotinasDoFiltro<T extends RotinaDoInicio>(rotinas: readonly T[], filtro: FiltroRotinasCliente): T[] {
  const f = FILTROS_ROTINAS_CLIENTE[filtro];
  const lista = rotinas.filter((r) => f.filtrar(r));
  return f.ordenar ? f.ordenar(lista) : lista;
}

/** Quantas rotinas em cada recorte (cartões do Início e filtros da lista): as mesmas funções da lista. */
export function contarRotinasPorFiltro(rotinas: readonly RotinaDoInicio[]): Record<FiltroRotinasCliente, number> {
  return Object.fromEntries(CHAVES_FILTROS.map((c) => [c, rotinas.filter((r) => FILTROS_ROTINAS_CLIENTE[c].filtrar(r)).length])) as Record<FiltroRotinasCliente, number>;
}

// ─────────── Guias para pagar ───────────

export interface ResumoGuiasParaPagar<G> {
  guias: G[];
  /** Quantas guias para pagar, de todas as competências (sem o corte da lista) */
  total: number;
  /** Quantas venceram sem pagamento e esperam a nova guia do escritório (D520): fora da lista e do total */
  vencidas: number;
}

/**
 * Guias válidas, no prazo, com controle de pagamento e sem pagamento informado, de QUALQUER competência (o servidor só manda para
 * quem vê guias). A lista do servidor tem no máximo 50; a contagem não tem corte.
 */
export function guiasParaPagar<G>(d: { pagamentos?: readonly G[]; resumo: { pagamentosPendentes?: number; guiasVencidas?: number } } | null | undefined): ResumoGuiasParaPagar<G> {
  return { guias: [...(d?.pagamentos ?? [])], total: d?.resumo.pagamentosPendentes ?? 0, vencidas: d?.resumo.guiasVencidas ?? 0 };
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
