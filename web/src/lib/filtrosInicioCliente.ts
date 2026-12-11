/**
 * Recortes do Início do cliente — DEFINIÇÃO ÚNICA dos números e das listas.
 *
 * Cada cartão do Início e a lista que ele abre saem da MESMA função aplicada ao MESMO dado
 * (GET /cliente/empresas/:id/dashboard, mesma chave de cache), por isso o número do cartão bate com a lista:
 *  - "Depende de você" e "Em dia / concluídas": rotinas da competência escolhida → tela Rotinas (?filtro=);
 *  - "Guias para pagar": guias de TODAS as competências sem pagamento informado (inclusive vencidas) → Documentos › Guias;
 *  - "Próximos prazos": próximos 30 dias (D245: pedidos da equipe com prazo, inclusive os vencidos ainda pendentes,
 *    e guias a vencer) → Calendário › Próximos prazos.
 * Os escopos são diferentes e se sobrepõem (a mesma guia pode estar em "Guias para pagar" e em "Próximos prazos"):
 * os números não se somam.
 *
 * Só apresentação: nenhuma regra muda aqui. "Depende de você" é o `dependeDoCliente` que o servidor já calcula
 * (shared/etapaCliente.ts) e o passo de cada rotina é o `etapaCliente` do servidor.
 */
import { useQuery } from '@tanstack/react-query';
import { chaveCompetencia, parseCompetencia } from '@shared/dominio';
import { ETAPAS_DO_CLIENTE, ROTULO_ETAPA_DO_CLIENTE, type EtapaDoCliente } from '@shared/etapaCliente';
import { api, qs } from './api';
import type { Dashboard, GuiaPendente, PainelCliente, RotinaCliente } from './tiposRotinas';

// ─────────── Consulta ───────────

/**
 * A consulta do Início (a mesma do Dashboard.tsx): mesma URL e MESMA chave ['cliente', 'dashboard', empresaId, competencia].
 * A chave segue a convenção [área, recurso, empresaId, ...]: ao trocar de empresa, consultaDeOutraEmpresa a tira do cache.
 * `competencia` indefinida = a competência mais recente com rotinas (decisão do servidor). Pagamentos e painel
 * (prazos, pedidos de nova guia) não dependem da competência: quem só precisa deles chama sem competência.
 */
export function useDashboardCliente(empresaId: string, competencia?: string) {
  return useQuery({
    queryKey: ['cliente', 'dashboard', empresaId, competencia],
    queryFn: () => api.get<Dashboard>(`/cliente/empresas/${empresaId}/dashboard${qs({ competencia })}`),
  });
}

// ─────────── Competência ───────────

/** "2026-11" ou "11/2026" → "2026-11". Vazio ou inválido → undefined (a tela usa a competência mais recente). */
export function lerCompetencia(valor: string | null | undefined): string | undefined {
  if (!valor) return undefined;
  const c = parseCompetencia(valor.trim());
  return c ? chaveCompetencia(c) : undefined;
}

/** Chave AAAA-MM da competência de uma rotina do cliente (a API manda o rótulo "MM/AAAA"). */
export const competenciaDaRotina = (r: Pick<RotinaCliente, 'competencia'>) => lerCompetencia(r.competencia);

// ─────────── Recortes das rotinas ───────────

/** Entra no "Depende de você": o servidor já decide (Enviar documentos; Guia disponível com recebimento a confirmar por este perfil). */
export const dependeDeVoce = (r: Pick<RotinaCliente, 'dependeDoCliente'>) => r.dependeDoCliente;

/** "Em dia / concluídas": passo "Escritório trabalhando" ou "Concluído", e sem atraso (r.atraso vazio). */
export const emDiaOuConcluida = (r: Pick<RotinaCliente, 'etapaCliente' | 'atraso'>) =>
  (r.etapaCliente.etapa === 'ESCRITORIO_TRABALHANDO' || r.etapaCliente.etapa === 'CONCLUIDO') && !r.atraso;

const instante = (data: string | null) => {
  const t = data ? new Date(data).getTime() : Number.NaN;
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
};

/**
 * Ordem do "Depende de você" (a mesma no Início e na lista): prazo de envio vencido primeiro, depois a data de envio
 * (inicioPrevisto, a mais próxima primeiro; sem data no fim). Empate: a ordem do servidor (ordem do tipo de rotina).
 */
export function ordenarDependeDeVoce<T extends Pick<RotinaCliente, 'documentosEmAtraso' | 'inicioPrevisto'>>(lista: readonly T[]): T[] {
  return lista
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const vencido = Number(b.r.documentosEmAtraso) - Number(a.r.documentosEmAtraso);
      if (vencido !== 0) return vencido;
      const ta = instante(a.r.inicioPrevisto);
      const tb = instante(b.r.inicioPrevisto);
      if (ta !== tb) return ta < tb ? -1 : 1;
      return a.i - b.i;
    })
    .map(({ r }) => r);
}

const naEtapa = (etapa: EtapaDoCliente) => (r: Pick<RotinaCliente, 'etapaCliente'>) => r.etapaCliente.etapa === etapa;

export type FiltroRotinasCliente = 'todas' | 'depende' | 'em-dia' | EtapaDoCliente;

export interface DefinicaoFiltroRotinas {
  chave: FiltroRotinasCliente;
  /** Rótulo curto (botão do filtro) */
  rotulo: string;
  /** Título da lista filtrada */
  titulo: string;
  /** O que entra neste recorte, em uma frase */
  descricao: string;
  /** Estado vazio com orientação */
  vazio: string;
  filtrar: (r: RotinaCliente) => boolean;
  /** Ordem própria do recorte (sem ela, a ordem do servidor) */
  ordenar?: (lista: RotinaCliente[]) => RotinaCliente[];
}

/** Os recortes da tela Rotinas (?filtro=). Os textos das etapas são os mesmos dos cartões de hoje (Dashboard.tsx). */
export const FILTROS_ROTINAS_CLIENTE: Readonly<Record<FiltroRotinasCliente, DefinicaoFiltroRotinas>> = {
  todas: {
    chave: 'todas',
    rotulo: 'Todas',
    titulo: 'Todas as rotinas',
    descricao: 'Todas as rotinas da competência, com o passo em que cada uma está.',
    vazio: 'Nada por aqui — ainda não há rotinas nesta competência. Escolha outra competência acima.',
    filtrar: () => true,
  },
  depende: {
    chave: 'depende',
    rotulo: 'Depende de você',
    titulo: 'Depende de você',
    descricao: 'Rotinas que esperam algo da empresa: enviar documentos ou confirmar o recebimento da guia. Prazo de envio vencido aparece primeiro.',
    vazio: 'Nada por aqui — nenhuma rotina depende de você nesta competência.',
    filtrar: dependeDeVoce,
    ordenar: ordenarDependeDeVoce,
  },
  'em-dia': {
    chave: 'em-dia',
    rotulo: 'Em dia / concluídas',
    titulo: 'Em dia / concluídas',
    descricao: 'Rotinas sem pendência com você e sem atraso: o escritório está trabalhando nelas ou já estão concluídas.',
    vazio: 'Nada por aqui — nenhuma rotina em dia ou concluída nesta competência ainda. Toque em "Todas" para acompanhar as demais.',
    filtrar: emDiaOuConcluida,
  },
  ENVIAR_DOCUMENTOS: {
    chave: 'ENVIAR_DOCUMENTOS',
    rotulo: ROTULO_ETAPA_DO_CLIENTE.ENVIAR_DOCUMENTOS,
    titulo: ROTULO_ETAPA_DO_CLIENTE.ENVIAR_DOCUMENTOS,
    descricao: 'Rotinas aguardando seus documentos.',
    vazio: 'Nada por aqui — nenhuma rotina aguardando documentos nesta competência.',
    filtrar: naEtapa('ENVIAR_DOCUMENTOS'),
  },
  ESCRITORIO_TRABALHANDO: {
    chave: 'ESCRITORIO_TRABALHANDO',
    rotulo: ROTULO_ETAPA_DO_CLIENTE.ESCRITORIO_TRABALHANDO,
    titulo: ROTULO_ETAPA_DO_CLIENTE.ESCRITORIO_TRABALHANDO,
    descricao: 'Nada pendente com você: o escritório está preparando.',
    vazio: 'Nada por aqui — o escritório não está preparando nenhuma rotina desta competência agora.',
    filtrar: naEtapa('ESCRITORIO_TRABALHANDO'),
  },
  GUIA_DISPONIVEL: {
    chave: 'GUIA_DISPONIVEL',
    rotulo: ROTULO_ETAPA_DO_CLIENTE.GUIA_DISPONIVEL,
    titulo: ROTULO_ETAPA_DO_CLIENTE.GUIA_DISPONIVEL,
    descricao: 'Guia ou documento para baixar; falta confirmar o recebimento ou informar o pagamento.',
    vazio: 'Nada por aqui — nenhuma guia disponível nesta competência.',
    filtrar: naEtapa('GUIA_DISPONIVEL'),
  },
  CONCLUIDO: {
    chave: 'CONCLUIDO',
    rotulo: 'Concluídas',
    titulo: 'Concluídas',
    descricao: 'Recebimento confirmado ou pagamento informado: nada pendente.',
    vazio: 'Nada por aqui — nenhuma rotina concluída nesta competência ainda.',
    filtrar: naEtapa('CONCLUIDO'),
  },
};

/** Recortes gerais (primeira linha de botões) e por etapa (segunda linha), na ordem da tela. */
export const FILTROS_ROTINAS_RECORTE: readonly FiltroRotinasCliente[] = ['todas', 'depende', 'em-dia'];
export const FILTROS_ROTINAS_ETAPA: readonly FiltroRotinasCliente[] = ETAPAS_DO_CLIENTE;
export const CHAVES_FILTROS_ROTINAS: readonly FiltroRotinasCliente[] = [...FILTROS_ROTINAS_RECORTE, ...FILTROS_ROTINAS_ETAPA];

const normalizarFiltro = (v: string) => v.trim().toLowerCase().replace(/_/g, '-');

/**
 * Leitura segura do ?filtro= da URL: aceita a chave exata e variações de caixa e de separador
 * ("enviar-documentos" → ENVIAR_DOCUMENTOS). Vazio ou desconhecido → 'todas'.
 */
export function lerFiltroRotinas(valor: string | null | undefined): FiltroRotinasCliente {
  if (!valor) return 'todas';
  const v = normalizarFiltro(valor);
  return CHAVES_FILTROS_ROTINAS.find((c) => normalizarFiltro(c) === v) ?? 'todas';
}

/** A lista de um recorte, já na ordem dele (o Início mostra os 3 primeiros do "Depende de você" desta mesma lista). */
export function rotinasDoFiltro(rotinas: readonly RotinaCliente[], filtro: FiltroRotinasCliente): RotinaCliente[] {
  const f = FILTROS_ROTINAS_CLIENTE[filtro];
  const lista = rotinas.filter(f.filtrar);
  return f.ordenar ? f.ordenar(lista) : lista;
}

/** Quantas rotinas em cada recorte (números dos cartões e dos botões de filtro): mesmas funções da lista. */
export function contarRotinasPorFiltro(rotinas: readonly RotinaCliente[]): Record<FiltroRotinasCliente, number> {
  const contagem = {} as Record<FiltroRotinasCliente, number>;
  for (const c of CHAVES_FILTROS_ROTINAS) contagem[c] = rotinas.filter(FILTROS_ROTINAS_CLIENTE[c].filtrar).length;
  return contagem;
}

// ─────────── Guias para pagar ───────────

export interface ResumoGuiasParaPagar {
  /** A mesma lista do bloco de pagamentos do Início de hoje (dashboard.pagamentos): vencidas primeiro, depois a ordem do servidor (vencimento) */
  guias: GuiaPendente[];
  /** Quantas guias para pagar, de todas as competências (sem o corte da lista) */
  total: number;
  /** Quantas já venceram sem pagamento informado */
  vencidas: number;
  /** O servidor manda no máximo 50 guias na lista (a contagem não tem corte): a lista está incompleta */
  cortada: boolean;
}

/**
 * Guias para pagar = dashboard.pagamentos (servidor: guias válidas, com controle de pagamento, sem pagamento informado,
 * não substituídas, de QUALQUER competência — inclusive as vencidas). Só vem preenchida para quem tem entrega.visualizar.
 */
export function guiasParaPagar(d: Pick<Dashboard, 'pagamentos' | 'resumo'> | null | undefined): ResumoGuiasParaPagar {
  const lista = d?.pagamentos ?? [];
  const guias = [...lista.filter((g) => g.vencida), ...lista.filter((g) => !g.vencida)];
  const vencidasNaLista = guias.filter((g) => g.vencida).length;
  const total = Math.max(lista.length, (d?.resumo.pagamentosPendentes ?? 0) + (d?.resumo.guiasVencidas ?? 0));
  const vencidas = Math.max(vencidasNaLista, d?.resumo.guiasVencidas ?? 0);
  return { guias, total, vencidas, cortada: total > lista.length };
}

// ─────────── Próximos prazos ───────────

/** Item de "Próximos prazos" (painel.prazos). `competencia` (AAAA-MM) é opcional: a API de hoje ainda não manda. */
export type PrazoCliente = PainelCliente['prazos'][number] & { competencia?: string | null };

export interface ResumoProximosPrazos {
  /** A mesma lista do bloco "Próximos prazos (30 dias)" de hoje (painel.prazos; o servidor corta em 8) */
  prazos: PrazoCliente[];
  total: number;
  /** Pedidos com o prazo já vencido e ainda pendentes (continuam na lista, pela D245) */
  vencidos: number;
}

export function proximosPrazos(painel: Pick<PainelCliente, 'prazos'> | null | undefined): ResumoProximosPrazos {
  const prazos: PrazoCliente[] = painel?.prazos ?? [];
  return { prazos, total: prazos.length, vencidos: prazos.filter((p) => p.atrasado && !p.concluido).length };
}

/**
 * Competência (AAAA-MM) de um prazo de documento: a do próprio item, quando a API mandar; senão, a do fim do título,
 * que o servidor monta como "Enviar <documento> — <rotina> MM/AAAA" (cliente.service.ts, painelCliente).
 * Sem competência, o link abre Documentos na competência mais recente (como hoje).
 */
export function competenciaDoPrazo(p: Pick<PrazoCliente, 'titulo' | 'competencia'>): string | undefined {
  return lerCompetencia(p.competencia) ?? lerCompetencia(/(\d{2}\/\d{4})\s*$/.exec(p.titulo)?.[1]);
}

// ─────────── Endereços (cartões, "Ver todos" e botões usam estes; nada montado à mão) ───────────

/** /empresas/:id/rotinas?competencia=AAAA-MM&filtro=… ('todas' fica fora do endereço). */
export function urlRotinasCliente(empresaId: string, filtro: FiltroRotinasCliente = 'todas', competencia?: string | null) {
  return `/empresas/${empresaId}/rotinas${qs({ competencia, filtro: filtro === 'todas' ? undefined : filtro })}`;
}

export const urlRotinaCliente = (empresaId: string, rotinaId: string) => `/empresas/${empresaId}/rotinas/${rotinaId}`;

/** "Enviar agora": Documentos na aba Pedidos e na competência da rotina (não na mais recente). */
export const urlEnviarDocumentos = (empresaId: string, competencia?: string | null) => `/empresas/${empresaId}/documentos${qs({ aba: 'pedidos', competencia })}`;

/** Selo "N documentos novos": Documentos na aba Guias. */
export const urlGuiasDocumentos = (empresaId: string) => `/empresas/${empresaId}/documentos?aba=guias`;

/** Valor de ?filtro= da aba Guias de Documentos que mostra só as guias para pagar. */
export const FILTRO_GUIAS_PARA_PAGAR = 'pagar';
export const urlGuiasParaPagar = (empresaId: string) => `/empresas/${empresaId}/documentos?aba=guias&filtro=${FILTRO_GUIAS_PARA_PAGAR}`;

/** id do bloco "Próximos prazos" (âncora do cartão do Início no Calendário). */
export const ID_PROXIMOS_PRAZOS = 'proximos-prazos';
export const urlProximosPrazos = (empresaId: string) => `/empresas/${empresaId}/calendario#${ID_PROXIMOS_PRAZOS}`;

/** Prazo de documento → Documentos (aba Pedidos, na competência do item); vencimento de guia → a rotina. */
export function urlDoPrazo(empresaId: string, p: PrazoCliente) {
  return p.tipo === 'PRAZO_DOCUMENTOS' ? urlEnviarDocumentos(empresaId, competenciaDoPrazo(p)) : urlRotinaCliente(empresaId, p.rotinaId);
}
