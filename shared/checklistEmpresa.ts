import type { ArquivoConferido, EtapaApuracao } from './apuracao';
import { ROTULO_REGIME, type CompetenciaRef, type Regime } from './dominio';
import type { SituacaoDoPrevisto } from './documentosApuracao';
import { CODIGO_ROTINA_PARCELAMENTO } from './tiposEntrega';

/**
 * D510 — Checklist da apuração por empresa e mês, em Minhas atividades. Só da equipe: o cliente recebe apenas
 * o andamento (D526), sem os passos, quem fez, quando nem onde foi apurado.
 *
 * D514 — cada tributação tem a própria lista, na ordem do trabalho. Os passos são marcados pela pessoa, em qualquer ordem. O
 * último ("Finalizado") é do sistema: vale enquanto todos os passos estiverem feitos e todos os documentos que o cliente recebe
 * no mês estiverem disponíveis para ele (D544).
 */
export const ETAPAS_CHECKLIST = [
  'BAIXAR_NOTAS',
  'IMPORTAR_NOTAS',
  'CONFERIR_NOTAS',
  'DIFAL',
  'APURAR',
  'APURAR_LUCRO',
  'TRANSMITIR_PGDAS',
  'GERAR_GUIAS',
  'LIMITE_MEI',
  'ENVIAR_ARQUIVOS',
  'DECLARACOES',
  'SALDO_CBS_IBS',
] as const;
export type EtapaChecklist = (typeof ETAPAS_CHECKLIST)[number];

const REGIME_NORMAL: readonly EtapaChecklist[] = ['BAIXAR_NOTAS', 'IMPORTAR_NOTAS', 'CONFERIR_NOTAS', 'DIFAL', 'APURAR', 'APURAR_LUCRO', 'GERAR_GUIAS', 'ENVIAR_ARQUIVOS', 'DECLARACOES', 'SALDO_CBS_IBS'];

/** D514 — os passos de cada tributação, na ordem em que aparecem */
export const ETAPAS_POR_REGIME: Record<Regime, readonly EtapaChecklist[]> = {
  SIMPLES_NACIONAL: ['BAIXAR_NOTAS', 'IMPORTAR_NOTAS', 'CONFERIR_NOTAS', 'DIFAL', 'APURAR', 'TRANSMITIR_PGDAS', 'ENVIAR_ARQUIVOS', 'SALDO_CBS_IBS'],
  LUCRO_PRESUMIDO: REGIME_NORMAL,
  LUCRO_REAL: REGIME_NORMAL,
  MEI: ['GERAR_GUIAS', 'LIMITE_MEI', 'ENVIAR_ARQUIVOS'],
};

/** D512 — a etapa da linha do tempo da rotina (D500) que é o mesmo trabalho do passo. Os outros passos são só da empresa. */
export const ETAPA_NA_ROTINA: Partial<Record<EtapaChecklist, EtapaApuracao>> = {
  BAIXAR_NOTAS: 'BAIXAR_NOTAS',
  IMPORTAR_NOTAS: 'IMPORTAR_NOTAS',
  APURAR: 'APURACAO',
  DIFAL: 'DIFAL',
  ENVIAR_ARQUIVOS: 'ARQUIVOS',
};

const ROTULO_COMUM: Record<EtapaChecklist, string> = {
  BAIXAR_NOTAS: 'Baixar notas',
  IMPORTAR_NOTAS: 'Importar notas para o Domínio',
  CONFERIR_NOTAS: 'Conferir as notas e as retenções',
  DIFAL: 'Verificar DIFAL',
  APURAR: 'Apuração',
  APURAR_LUCRO: 'Apuração do IRPJ e da CSLL',
  TRANSMITIR_PGDAS: 'Transmitir o PGDAS-D e gerar o DAS',
  GERAR_GUIAS: 'Gerar as guias',
  LIMITE_MEI: 'Conferir o faturamento do mês contra o limite anual',
  ENVIAR_ARQUIVOS: 'Enviar arquivos do cliente para a plataforma',
  DECLARACOES: 'Transmitir as declarações (EFD ICMS/IPI, DIEF, DCTFWeb e EFD-Contribuições, conforme a empresa)',
  SALDO_CBS_IBS: 'Gerar a guia do saldo definitivo da CBS e do IBS',
};

const PAGA_CBS_IBS = ['CBS', 'IBS'];
/** Fora do Presumido e do Real, só quem optou por pagar por fora do DAS tem estas rotinas (D409) */
const temCbsIbs = (rotinas: readonly string[]) => rotinas.some((c) => PAGA_CBS_IBS.includes(c));

/**
 * D518 — de janeiro a outubro de 2027, a CBS e o IBS podem ser pagos em duas vezes: o estimado até o último dia útil do mês
 * seguinte e o saldo definitivo nestas datas (Ato Conjunto RFB/CGIBS 15/2026, arts. 3º, 4º e 6º), já antecipadas quando não
 * são dia útil. Não alcança o IBS de janeiro a março, que vence inteiro em 30/04/2027.
 */
const SALDO_DEFINITIVO_2027 = ['31/03/2027', '30/04/2027', '31/05/2027', '30/06/2027', '30/07/2027', '13/08/2027', '15/09/2027', '15/10/2027', '12/11/2027', '15/12/2027'];
export const saldoDefinitivoAte = ({ ano, mes }: CompetenciaRef): string | null => (ano === 2027 ? (SALDO_DEFINITIVO_2027[mes - 1] ?? null) : null);

/** D555 — a empresa só tem parcelamento no mês: não há nota nem apuração, só a parcela e os documentos dela para enviar. */
const soParcelamento = (rotinas: readonly string[]) => rotinas.length > 0 && rotinas.every((c) => c === CODIGO_ROTINA_PARCELAMENTO);
/** D555 — só ISS (e, se houver, parcelamento): empresa que só presta serviço não tem DIFAL a verificar. */
const soIss = (rotinas: readonly string[]) => rotinas.includes('ISS') && rotinas.every((c) => c === 'ISS' || c === CODIGO_ROTINA_PARCELAMENTO);

/** Os passos da empresa no mês. Os que só existem às vezes (saldo definitivo, mês só com parcelamento) somem: seriam linhas a mais sem uso. */
export const etapasDoMes = (regime: string, competencia: CompetenciaRef, rotinas: readonly string[]): readonly EtapaChecklist[] =>
  (ETAPAS_POR_REGIME[regime as Regime] ?? []).filter((e) =>
    soParcelamento(rotinas) ? e === 'ENVIAR_ARQUIVOS' : e !== 'SALDO_CBS_IBS' || (!!saldoDefinitivoAte(competencia) && temCbsIbs(rotinas)),
  );

/** A CBS e o IBS entram no lugar do PIS e da Cofins a partir da competência 01/2027 (docs/DOCUMENTOS_POR_TRIBUTACAO.md). */
export function rotuloEtapaChecklist(etapa: EtapaChecklist, regime: string, competencia: CompetenciaRef, rotinas: readonly string[] = []): string {
  const { ano, mes } = competencia;
  const reforma = ano >= 2027;
  const tributos = reforma ? 'CBS e IBS' : 'PIS e Cofins';
  const saldoAte = saldoDefinitivoAte(competencia);
  if (etapa === 'SALDO_CBS_IBS' && saldoAte) return `Gerar a guia do saldo definitivo da CBS${mes > 3 ? ' e do IBS' : ''} até ${saldoAte} (se a primeira foi só a estimada)`;
  if (regime === 'SIMPLES_NACIONAL') {
    if (etapa === 'CONFERIR_NOTAS') return reforma ? 'Conferir as notas (faltantes, canceladas, ST, monofásicos, CBS e IBS)' : 'Conferir as notas (faltantes, canceladas, ST e monofásicos)';
    if (etapa === 'DIFAL') return 'Verificar DIFAL e antecipação do ICMS';
    if (etapa === 'APURAR') return `Apuração (com a folha, quando houver fator R)${reforma && temCbsIbs(rotinas) ? ', com CBS e IBS por fora do DAS' : ''}`;
  } else if (regime === 'MEI') {
    if (etapa === 'GERAR_GUIAS') return 'Gerar o DAS';
    if (etapa === 'ENVIAR_ARQUIVOS') return 'Enviar a guia para a plataforma';
  } else {
    // A CBS e o IBS dão crédito também no Lucro Presumido (Lei Complementar 214/2025); o PIS e a Cofins, só no Real
    if (etapa === 'CONFERIR_NOTAS' && (regime === 'LUCRO_REAL' || reforma)) return `Conferir as notas, as retenções e os créditos de ${tributos}`;
    // Quem paga o valor inteiro até o último dia útil do mês seguinte não precisa do estimado (Ato Conjunto 15/2026, art. 4º, § 8º)
    if (etapa === 'GERAR_GUIAS' && saldoAte) return `Gerar as guias (CBS${mes > 3 ? ' e IBS' : ''} pelo valor integral ou pelo estimado)`;
    // A EFD-Contribuições não apura mais o mês: fica para os saldos de PIS e Cofins e o estoque de abertura
    if (etapa === 'DECLARACOES' && reforma) return 'Transmitir as declarações (EFD ICMS/IPI, DIEF, DCTFWeb e, para saldos de PIS e Cofins, EFD-Contribuições, conforme a empresa)';
    if (etapa === 'APURAR') return ano >= 2027 ? 'Apuração do ICMS, ISS, CBS e IBS' : 'Apuração do ICMS, ISS, PIS e Cofins';
  }
  return ROTULO_COMUM[etapa];
}

const ROTINAS_COM_ICMS = ['ICMS', 'DIFAL'];
const ROTINAS_DO_LUCRO = ['IRPJ', 'CSLL', 'IRPJ_ESTIMATIVA', 'CSLL_ESTIMATIVA'];

/** Por que o passo não vale para a empresa neste mês; nulo quando vale. `rotinas`: os códigos das rotinas dela no mês. */
export function motivoNaoSeAplica(etapa: EtapaChecklist, regime: string, competencia: CompetenciaRef, rotinas: readonly string[]): string | null {
  const { mes } = competencia;
  if (!ETAPAS_POR_REGIME[regime as Regime]?.includes(etapa)) return `Não se aplica a esta empresa (${ROTULO_REGIME[regime as Regime] ?? regime})`;
  if (soParcelamento(rotinas) && etapa !== 'ENVIAR_ARQUIVOS') return 'Não se aplica: neste mês a empresa só tem parcelamento';
  if (etapa === 'SALDO_CBS_IBS' && !etapasDoMes(regime, competencia, rotinas).includes(etapa)) return 'Não se aplica: sem saldo definitivo de CBS e IBS neste mês';
  if (regime === 'SIMPLES_NACIONAL') return etapa === 'DIFAL' && soIss(rotinas) ? 'Não se aplica: neste mês a empresa só tem ISS' : null;
  if (etapa === 'DIFAL' && !rotinas.some((c) => ROTINAS_COM_ICMS.includes(c))) return 'Não se aplica: empresa sem rotina de ICMS neste mês';
  // Trimestral no Presumido e no Real por trimestre; todo mês no Real por estimativa, que tem a rotina
  if (etapa === 'APURAR_LUCRO' && mes % 3 !== 0 && !rotinas.some((c) => ROTINAS_DO_LUCRO.includes(c))) return 'Não se aplica: só no último mês do trimestre';
  return null;
}

/** D513 — onde foi apurado: quem marca a apuração escolhe na lista. Sem o lugar, o passo não é marcado. */
export const LOCAIS_APURACAO = ['DOMINIO', 'SITTAX', 'ECAC', 'PORTAL_SIMPLES', 'SEFAZ', 'PREFEITURA', 'APURACAO_ASSISTIDA'] as const;
export type LocalApuracao = (typeof LOCAIS_APURACAO)[number];

export const ROTULO_LOCAL_APURACAO: Record<LocalApuracao, string> = {
  DOMINIO: 'Domínio',
  SITTAX: 'SITTAX',
  ECAC: 'e-CAC',
  PORTAL_SIMPLES: 'Portal do Simples Nacional',
  SEFAZ: 'Portal da SEFAZ',
  PREFEITURA: 'Portal da prefeitura',
  APURACAO_ASSISTIDA: 'Apuração assistida (CBS e IBS)',
};

/** D518 — a apuração assistida da Receita e do Comitê Gestor só existe com a CBS e o IBS. `competencia`: AAAA-MM */
export const locaisDoMes = (competencia: string) => LOCAIS_APURACAO.filter((l) => l !== 'APURACAO_ASSISTIDA' || competencia >= '2027-01');

/** Os passos que pedem o lugar */
export const pedeLocal = (etapa: EtapaChecklist) => etapa === 'APURAR' || etapa === 'APURAR_LUCRO';

export type SituacaoEtapaChecklist = 'FEITA' | 'A_FAZER' | 'NAO_SE_APLICA';

export interface EtapaDoChecklist {
  etapa: EtapaChecklist;
  /** O nome do passo na tributação da empresa */
  rotulo: string;
  situacao: SituacaoEtapaChecklist;
  /** Só quando não se aplica: o motivo, já pronto para a tela */
  motivo: string | null;
  /** Vazios quando o passo veio das rotinas, todas já marcadas uma a uma */
  feitoEm: string | Date | null;
  feitoPor: string | null;
  /** Só nos passos de apuração; vazio quando a etapa foi marcada dentro das rotinas ou antes da D513 */
  apuradoEm: LocalApuracao | null;
  /** D544 — só no passo dos arquivos: concluído sem o sistema conferir o CNPJ e o mês */
  justificativa: string | null;
}

/** D544 — a conferência do CNPJ e do mês no passo "Enviar arquivos", juntando todas as rotinas do mês. */
export interface ConferenciaDoPasso {
  ok: boolean;
  /** Nenhum arquivo é de outra empresa ou mês, só faltou ler: o Supervisor ou o Administrador conclui com justificativa */
  justificavel: boolean;
  /** Por que ainda não dá para concluir (nulo quando `ok`) */
  motivo: string | null;
  rotinas: { nome: string; ok: boolean; motivo: string | null; arquivos: ArquivoConferido[] }[];
}

export interface DocumentoQueFalta {
  rotinaId: string;
  rotina: string;
  documento: string;
  situacao: Extract<SituacaoDoPrevisto, 'A_ENVIAR' | 'PREPARADO' | 'VENCIDA'>;
}

export interface ChecklistDaEmpresa {
  id: string;
  numero: string | null;
  razaoSocial: string;
  cnpj: string;
  regime: string;
  etapas: EtapaDoChecklist[];
  /** Passos feitos e passos que valem para a empresa, com o "Finalizado" */
  feitas: number;
  total: number;
  /** Último passo: todos os passos feitos e todos os documentos do mês disponíveis ao cliente (D544) */
  finalizada: boolean;
  /** D519 — as rotinas do mês que quem pede pode abrir, para anexar os documentos de cada uma */
  rotinas: { id: string; nome: string }[];
  documentos: {
    anexados: number;
    total: number;
    faltam: DocumentoQueFalta[];
    /** Faltam em rotinas de outro responsável (só a quantidade: o Fiscal não vê rotina de outra carteira, D252) */
    faltamDeOutroResponsavel: number;
  };
}

/** D544 — a linha do tempo de uma empresa no mês, na janela dela. */
export interface LinhaDoTempoDaEmpresa extends ChecklistDaEmpresa {
  arquivos: ConferenciaDoPasso;
  /** Falta documento do cliente em alguma rotina: marcar um passo pede a justificativa (D540) */
  esperaCliente: boolean;
}

/** D526 — o que o cliente vê do checklist: a barra e uma frase na linguagem dele. */
export interface AndamentoDoMes {
  percentual: number;
  frase: string;
}

/** D535 — sem nenhuma guia do mês publicada, a barra do cliente não passa daqui, por mais passos que a equipe marque. */
export const LIMITE_SEM_GUIA = 50;

const PASSOS_DE_APURACAO: readonly EtapaChecklist[] = ['APURAR', 'APURAR_LUCRO', 'TRANSMITIR_PGDAS', 'GERAR_GUIAS'];

/**
 * A barra do Início do cliente: passos feitos sobre os que valem para a empresa, o mesmo cálculo de Minhas atividades, até
 * `LIMITE_SEM_GUIA` enquanto nenhuma guia do mês foi publicada (`guiaPublicada`, D535). Só chega a 100% quando todos os documentos do mês estão disponíveis para ele; nesse caso, chega mesmo com passo por marcar (o "Finalizado" da equipe espera os passos, D544).
 */
export function andamentoParaCliente({ etapas, feitas, total, documentos }: Pick<ChecklistDaEmpresa, 'etapas' | 'feitas' | 'total' | 'documentos'>, guiaPublicada: boolean): AndamentoDoMes {
  if (documentos.anexados === documentos.total) return { percentual: 100, frase: 'Concluído: todos os documentos do mês estão disponíveis' };
  if (feitas === 0) return { percentual: 0, frase: 'A apuração ainda não começou' };
  const apurou = etapas.some((e) => e.situacao === 'FEITA' && PASSOS_DE_APURACAO.includes(e.etapa));
  const percentual = Math.round((feitas / total) * 100);
  return { percentual: guiaPublicada ? percentual : Math.min(percentual, LIMITE_SEM_GUIA), frase: apurou ? 'Apuração feita, preparando os seus documentos' : 'A equipe está apurando o mês' };
}

/** D516 — quantas rotinas saíram até o prazo interno, entre as entregues e as atrasadas que estão com a equipe. */
export interface NoPrazo {
  noPrazo: number;
  total: number;
}

/** D516 — o resumo no alto de Minhas atividades, das rotinas do mês sob a responsabilidade de quem pede (ou do responsável escolhido). */
export interface ResumoDasAtividades {
  total: number;
  entregues: number;
  comEquipe: number;
  comCliente: number;
  programadas: number;
  empresas: number;
  finalizadas: number;
  prazo: NoPrazo;
  /** O mês anterior; nulo quando não há o que comparar */
  anterior: (NoPrazo & { competencia: string }) | null;
}

export interface RespostaChecklistEmpresas {
  /** AAAA-MM; nulo quando não há nenhuma rotina na carteira */
  competencia: string | null;
  competencias: string[];
  empresas: number;
  finalizadas: number;
  resumo: ResumoDasAtividades | null;
  itens: ChecklistDaEmpresa[];
}
