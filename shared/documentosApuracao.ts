import type { CompetenciaRef, Regime, TipoEntrega } from './dominio';

/**
 * Documentos da apuração por tributação (D408 a D412). A lista vem da lei e dos portais oficiais, com as fontes em
 * docs/DOCUMENTOS_POR_TRIBUTACAO.md. O portal não calcula imposto: só diz o que o cliente deve receber em cada rotina.
 */

// ─────────── Parcelamento ───────────

export const MODALIDADES_PARCELAMENTO = ['PGFN', 'RELP', 'SIMPLIFICADO', 'SIMPLES_NACIONAL', 'SEFAZ', 'ISS'] as const;
export type ModalidadeParcelamento = (typeof MODALIDADES_PARCELAMENTO)[number];

export const ROTULO_MODALIDADE: Record<ModalidadeParcelamento, string> = {
  PGFN: 'PGFN',
  RELP: 'RELP',
  SIMPLIFICADO: 'Simplificado',
  SIMPLES_NACIONAL: 'Simples Nacional',
  SEFAZ: 'SEFAZ',
  ISS: 'ISS',
};

export const CODIGO_PARCELAMENTO = 'PARCELAMENTO';

// ─────────── Rotinas de cada tributação ───────────

export interface OpcoesDaTributacao {
  icms?: boolean;
  iss?: boolean;
  /** Lucro Real que paga IRPJ e CSLL por estimativa, todo mês */
  estimativaMensal?: boolean;
  /** Simples que optou por pagar CBS e IBS fora do DAS */
  cbsIbsForaDoDas?: boolean;
  parcelamentos?: ModalidadeParcelamento[];
}

export interface RotinaDaTributacao {
  codigo: string;
  modalidade?: ModalidadeParcelamento;
}

export const regimeNormal = (regime: string) => regime === 'LUCRO_PRESUMIDO' || regime === 'LUCRO_REAL';

/** As rotinas que a tributação pede. ICMS e ISS dependem da atividade da empresa, por isso são escolhidos por quem cadastra. */
export function rotinasDaTributacao(regime: Regime, o: OpcoesDaTributacao = {}): RotinaDaTributacao[] {
  const codigos: string[] = [];
  if (regimeNormal(regime)) {
    const mensal = regime === 'LUCRO_REAL' && o.estimativaMensal;
    codigos.push('PIS_COFINS', 'CBS', 'IBS', ...(mensal ? ['IRPJ_ESTIMATIVA', 'CSLL_ESTIMATIVA'] : ['IRPJ', 'CSLL']));
    if (o.icms) codigos.push('ICMS');
    if (o.iss) codigos.push('ISS');
  } else {
    codigos.push('SIMPLES_DAS');
    if (regime === 'SIMPLES_NACIONAL' && o.cbsIbsForaDoDas) codigos.push('CBS', 'IBS');
  }
  return [...codigos.map((codigo) => ({ codigo })), ...[...new Set(o.parcelamentos ?? [])].map((modalidade) => ({ codigo: CODIGO_PARCELAMENTO, modalidade }))];
}

/**
 * Rotina que não é da tributação da empresa (ex.: DAS numa empresa que saiu do Simples). ICMS, ISS e DIFAL valem em qualquer uma.
 * No Simples, a CBS e o IBS vêm dentro do DAS: a rotina separada só vale para quem optou por pagar por fora.
 */
export function foraDaTributacao(codigo: string, regime: string, o: Pick<OpcoesDaTributacao, 'cbsIbsForaDoDas'> = {}): boolean {
  if (codigo === 'SIMPLES_DAS') return regimeNormal(regime);
  if (codigo === 'CBS' || codigo === 'IBS') return !regimeNormal(regime) && !(regime === 'SIMPLES_NACIONAL' && o.cbsIbsForaDoDas);
  return ['PIS_COFINS', 'IRPJ', 'CSLL', 'IRPJ_ESTIMATIVA', 'CSLL_ESTIMATIVA'].includes(codigo) && !regimeNormal(regime);
}

/** As escolhas que as rotinas ativas da empresa já mostram (para a tela abrir marcada e não sugerir o que a empresa não tem). */
export function opcoesPelasRotinas(regime: string, ativas: { codigo: string; modalidade?: string | null }[]): Required<OpcoesDaTributacao> {
  const tem = (codigo: string) => ativas.some((r) => r.codigo === codigo);
  // Ainda com IRPJ, CSLL ou PIS/Cofins, a empresa acabou de sair do regime normal: a CBS e o IBS são de lá, e não uma opção dela
  const saiuDoNormal = ativas.some((r) => r.codigo !== 'CBS' && r.codigo !== 'IBS' && foraDaTributacao(r.codigo, regime));
  return {
    icms: tem('ICMS'),
    iss: tem('ISS'),
    estimativaMensal: tem('IRPJ_ESTIMATIVA') || tem('CSLL_ESTIMATIVA'),
    cbsIbsForaDoDas: regime === 'SIMPLES_NACIONAL' && !saiuDoNormal && (tem('CBS') || tem('IBS')),
    parcelamentos: MODALIDADES_PARCELAMENTO.filter((m) => ativas.some((r) => r.codigo === CODIGO_PARCELAMENTO && r.modalidade === m)),
  };
}

// ─────────── Vigência (reforma tributária) ───────────

const numeroDaCompetencia = (c: CompetenciaRef) => c.ano * 12 + c.mes;

/** PIS e Cofins acabam na competência 12/2026; a CBS e o IBS começam na 01/2027 (Lei Complementar 214/2025). */
const VIGENCIA: Record<string, { de?: CompetenciaRef; ate?: CompetenciaRef }> = {
  PIS_COFINS: { ate: { ano: 2026, mes: 12 } },
  CBS: { de: { ano: 2027, mes: 1 } },
  IBS: { de: { ano: 2027, mes: 1 } },
};

export function rotinaVigente(codigo: string, competencia: CompetenciaRef): boolean {
  const v = VIGENCIA[codigo];
  if (!v) return true;
  const n = numeroDaCompetencia(competencia);
  return (!v.de || n >= numeroDaCompetencia(v.de)) && (!v.ate || n <= numeroDaCompetencia(v.ate));
}

/** "até 12/2026" ou "a partir de 01/2027"; nulo para quem vale sempre. */
export function textoVigencia(codigo: string): string | null {
  const v = VIGENCIA[codigo];
  const mes = (c: CompetenciaRef) => `${String(c.mes).padStart(2, '0')}/${c.ano}`;
  return v?.de ? `a partir de ${mes(v.de)}` : v?.ate ? `até ${mes(v.ate)}` : null;
}

/** Vencimento fora da regra do catálogo. O IBS de janeiro a março de 2027 vence junto, em 30/04/2027 (Ato Conjunto RFB/CGIBS 15/2026, art. 2º). */
export function vencimentoEspecial(codigo: string | undefined, competencia: CompetenciaRef): { ano: number; mes: number; dia: number } | null {
  if (codigo === 'IBS' && competencia.ano === 2027 && competencia.mes <= 3) return { ano: 2027, mes: 4, dia: 30 };
  return null;
}

// ─────────── Documentos previstos ───────────

/** NA_APURACAO: todo mês, com a guia · DEPOIS_DO_PAGAMENTO: só existe com a guia paga · UMA_VEZ: um por parcelamento */
export type MomentoDoDocumento = 'NA_APURACAO' | 'DEPOIS_DO_PAGAMENTO' | 'UMA_VEZ';

export interface DocumentoPrevisto {
  tipo: TipoEntrega;
  /** Nome que o cliente lê */
  nome: string;
  momento: MomentoDoDocumento;
  /** Parcela debitada na conta: a guia pode não existir no mês */
  debitoEmConta?: boolean;
}

/** Os mesmos nomes do cadastro "Tipos de entrega" (D506): o cliente lê um nome só na lista e na entrega (D344). */
const GUIAS: Record<string, string> = {
  PIS_COFINS: 'Guia PIS/COFINS',
  CBS: 'Guia CBS',
  IBS: 'Guia IBS',
  IRPJ: 'Guia IRPJ',
  CSLL: 'Guia CSLL',
  IRPJ_ESTIMATIVA: 'Guia IRPJ',
  CSLL_ESTIMATIVA: 'Guia CSLL',
  ICMS: 'Guia ICMS',
  ISS: 'Guia ISS (DAM)',
  DIFAL: 'Guia DIFAL (DARE)',
};

const naApuracao = (tipo: TipoEntrega, nome: string): DocumentoPrevisto => ({ tipo, nome, momento: 'NA_APURACAO' });

/** Antes desta competência não se cobra o que ficou por enviar: a lista ainda não existia. */
const PRIMEIRA_COMPETENCIA: CompetenciaRef = { ano: 2026, mes: 11 };

/** O que o cliente recebe numa rotina. Rotina sem regra (criada pelo Administrador, "Guia mensal") não tem lista. */
export function documentosPrevistos(r: { codigo: string; regime: string; modalidade?: string | null; competencia: CompetenciaRef }): DocumentoPrevisto[] {
  if (numeroDaCompetencia(r.competencia) < numeroDaCompetencia(PRIMEIRA_COMPETENCIA)) return [];
  if (r.codigo === 'SIMPLES_DAS') {
    // O MEI paga valor fixo e não entrega a declaração mensal do Simples
    if (r.regime === 'MEI') return [naApuracao('GUIA', 'DAS-MEI')];
    return [naApuracao('GUIA', 'Guia DAS'), naApuracao('EXTRATO', 'Extrato'), naApuracao('RECIBO', 'Recibo'), naApuracao('DECLARACAO', 'Comprovante de declaração')];
  }
  if (r.codigo === CODIGO_PARCELAMENTO) {
    // No Simples e no RELP, o portal da Receita só mostra o extrato da parcela depois de paga
    const extratoDepois = r.modalidade === 'SIMPLES_NACIONAL' || r.modalidade === 'RELP';
    return [
      { ...naApuracao('GUIA', 'Guia da parcela'), ...(r.modalidade === 'SIMPLIFICADO' ? { debitoEmConta: true } : {}) },
      { tipo: 'EXTRATO', nome: 'Extrato do parcelamento', momento: extratoDepois ? 'DEPOIS_DO_PAGAMENTO' : 'NA_APURACAO' },
      { tipo: 'TERMO', nome: 'Termo do parcelamento', momento: 'UMA_VEZ' },
    ];
  }
  return GUIAS[r.codigo] ? [naApuracao('GUIA', GUIAS[r.codigo])] : [];
}

/**
 * DISPONIVEL: o cliente já vê · PREPARADO: salvo, mas o cliente ainda não vê (só a equipe lê) · A_ENVIAR: falta publicar ·
 * DEPOIS_DO_PAGAMENTO: ainda não existe · DEBITO_EM_CONTA: a parcela é debitada, sem guia · NAO_HA: a equipe marcou que não há no mês
 */
export type SituacaoDoPrevisto = 'DISPONIVEL' | 'VENCIDA' | 'PREPARADO' | 'A_ENVIAR' | 'DEPOIS_DO_PAGAMENTO' | 'DEBITO_EM_CONTA' | 'NAO_HA';

/** O que o cliente lê em cada situação. "Preparado" é assunto da equipe: para ele, ainda vai ser enviado. */
export const SITUACAO_PARA_CLIENTE: Record<SituacaoDoPrevisto, string> = {
  DISPONIVEL: 'Disponível',
  VENCIDA: 'Venceu, o escritório vai enviar outra',
  PREPARADO: 'O escritório ainda vai enviar',
  A_ENVIAR: 'O escritório ainda vai enviar',
  DEPOIS_DO_PAGAMENTO: 'Sai depois do pagamento da parcela',
  DEBITO_EM_CONTA: 'Débito em conta',
  NAO_HA: 'Não há neste mês',
};

export const SITUACAO_PARA_EQUIPE: Record<SituacaoDoPrevisto, string> = {
  DISPONIVEL: 'Disponível ao cliente',
  VENCIDA: 'Venceu sem pagamento',
  PREPARADO: 'Pronto, falta publicar',
  A_ENVIAR: 'Falta enviar',
  DEPOIS_DO_PAGAMENTO: 'Depois do pagamento',
  DEBITO_EM_CONTA: 'Débito em conta',
  NAO_HA: 'Não há neste mês',
};

export interface EntregaDoPrevisto {
  tipo: string;
  /** D508 — nome do tipo no dia da entrega; vazio nas antigas */
  tipoNome?: string | null;
  titulo: string;
  disponibilizadaEm: Date | string | null;
  canceladaEm: Date | string | null;
  substituidaEm: Date | string | null;
  pagamentoStatus: string;
  /** D520 — venceu sem pagamento: saiu da página do cliente e volta para o fiscal reenviar */
  recolhida?: boolean;
}

const PELO_NOME: [TipoEntrega, RegExp][] = [
  ['EXTRATO', /^extrato/i],
  ['DECLARACAO', /^(comprovante de )?declara/i],
  ['TERMO', /^termo/i],
];

/**
 * Qual documento da lista um tipo de entrega é. A natureza decide; o nome só desempata onde ela não diz: o extrato antigo era
 * "Relatório", e um tipo novo criado na tela que não é guia entra como "Outro" (D506).
 */
export function documentoDoTipo(t: { tipo: string; nome: string }): TipoEntrega {
  const semNome = ['GUIA', 'EXTRATO', 'DECLARACAO', 'TERMO'].includes(t.tipo);
  return ((!semNome && PELO_NOME.find(([, nome]) => nome.test(t.nome.trim()))?.[0]) || t.tipo) as TipoEntrega;
}

/** A entrega é deste documento? Nas antigas, sem o nome do tipo, vale o título. */
export const ehDoTipo = (tipo: TipoEntrega, e: Pick<EntregaDoPrevisto, 'tipo' | 'tipoNome' | 'titulo'>) => documentoDoTipo({ tipo: e.tipo, nome: e.tipoNome ?? e.titulo }) === tipo;

/**
 * As guias que a nova substitui por padrão: as do mesmo tipo e as antigas, sem nome de tipo. Na rotina de PIS/Cofins cabem duas
 * guias diferentes, e publicar a de COFINS não pode anular a de PIS sem ninguém pedir.
 */
export const guiasQuePodemSerTrocadas = <T extends { tipoNome?: string | null }>(guias: T[], tipoDaNova: string | undefined): T[] =>
  guias.filter((g) => !g.tipoNome || !tipoDaNova || g.tipoNome === tipoDaNova);

export function situacaoDoPrevisto(
  d: DocumentoPrevisto,
  /** As entregas da rotina no mês e, no documento de uma vez só, as de qualquer mês do mesmo parcelamento */
  entregas: EntregaDoPrevisto[],
  dispensados: readonly string[],
): SituacaoDoPrevisto {
  const validas = entregas.filter((e) => !e.canceladaEm && !e.substituidaEm);
  const deste = validas.filter((e) => ehDoTipo(d.tipo, e));
  // D520 — uma guia vencida sem pagamento volta a faltar, mesmo com outra válida ao lado (PIS e COFINS, por exemplo)
  if (deste.some((e) => e.recolhida)) return deste.some((e) => !e.disponibilizadaEm) ? 'PREPARADO' : 'VENCIDA';
  if (deste.some((e) => e.disponibilizadaEm)) return 'DISPONIVEL';
  if (deste.length > 0) return 'PREPARADO';
  if (dispensados.includes(d.tipo)) return 'NAO_HA';
  if (d.debitoEmConta) return 'DEBITO_EM_CONTA';
  const guiaPaga = validas.some((e) => e.tipo === 'GUIA' && e.pagamentoStatus !== 'NAO_INFORMADO');
  if (d.momento === 'DEPOIS_DO_PAGAMENTO' && !guiaPaga) return 'DEPOIS_DO_PAGAMENTO';
  return 'A_ENVIAR';
}
