import type { StatusRotina } from './dominio';
import { CODIGO_ROTINA_PARCELAMENTO } from './tiposEntrega';

/**
 * D500 — As 5 etapas da apuração de cada rotina, na ordem. Quem as marca é a linha do tempo da empresa (D544).
 *
 * É só da equipe: o cliente nunca recebe nada daqui. Não muda o status da rotina (Aguardando cliente, Em andamento, Guia
 * disponível...), com uma exceção (D540): marcar uma etapa inicia a apuração, se ela ainda não começou.
 */
export const ETAPAS_APURACAO = ['BAIXAR_NOTAS', 'IMPORTAR_NOTAS', 'APURACAO', 'DIFAL', 'ARQUIVOS'] as const;
export type EtapaApuracao = (typeof ETAPAS_APURACAO)[number];

export const TOTAL_ETAPAS_APURACAO = ETAPAS_APURACAO.length;

/**
 * D555 — os tipos de rotina que não têm todas as etapas: a parcela de um parcelamento só é enviada, e o ISS não tem DIFAL. Os outros
 * têm as cinco. O número gravado na rotina continua sendo a posição na lista completa (0 a 5): as que não valem são puladas.
 */
export const ETAPAS_POR_TIPO_DE_ROTINA: Readonly<Record<string, readonly EtapaApuracao[]>> = {
  [CODIGO_ROTINA_PARCELAMENTO]: ['ARQUIVOS'],
  ISS: ETAPAS_APURACAO.filter((e) => e !== 'DIFAL'),
};
export const etapasDaRotina = (codigo: string): readonly EtapaApuracao[] => ETAPAS_POR_TIPO_DE_ROTINA[codigo] ?? ETAPAS_APURACAO;

export const ROTULO_ETAPA_APURACAO: Record<EtapaApuracao, string> = {
  BAIXAR_NOTAS: 'Baixar ou colocar as notas (Dropbox)',
  IMPORTAR_NOTAS: 'Importar as notas para o Domínio',
  APURACAO: 'Apuração',
  DIFAL: 'Verificar DIFAL',
  ARQUIVOS: 'Verificação dos arquivos',
};

/** Nome curto, para o botão do celular e para as listas. */
export const ROTULO_CURTO_ETAPA_APURACAO: Record<EtapaApuracao, string> = {
  BAIXAR_NOTAS: 'Baixar notas',
  IMPORTAR_NOTAS: 'Importar notas',
  APURACAO: 'Apuração',
  DIFAL: 'Verificar DIFAL',
  ARQUIVOS: 'Verificar arquivos',
};

/**
 * Filtro "Etapa da apuração" do Painel: a etapa em que a rotina está (a próxima a marcar), as que já terminaram todas e
 * EM_CURSO, que é a lista "Apurações em andamento" de Minhas atividades.
 */
export const FILTROS_ETAPA_APURACAO = [...ETAPAS_APURACAO, 'CONCLUIDA', 'EM_CURSO'] as const;
export type FiltroEtapaApuracao = (typeof FILTROS_ETAPA_APURACAO)[number];

export const ROTULO_FILTRO_ETAPA_APURACAO: Record<FiltroEtapaApuracao, string> = {
  ...ROTULO_ETAPA_APURACAO,
  CONCLUIDA: 'Todas as etapas feitas',
  EM_CURSO: 'Apurações em andamento',
};

/** Quantas etapas do tipo da rotina já foram marcadas, de quantas ela tem, e a etapa de agora (null quando já foram todas). */
export function progressoDaApuracao({ codigo, feitas }: { codigo: string; feitas: number }): { feitas: number; total: number; atual: EtapaApuracao | null } {
  const etapas = etapasDaRotina(codigo);
  const porFazer = etapas.filter((e) => ETAPAS_APURACAO.indexOf(e) >= feitas);
  return { feitas: etapas.length - porFazer.length, total: etapas.length, atual: porFazer[0] ?? null };
}

export const rotuloProgressoApuracao = (r: { codigo: string; feitas: number }) => {
  const { feitas, total } = progressoDaApuracao(r);
  return `${feitas} de ${total}`;
};

/** Rotinas já entregues ao cliente: sem nenhuma etapa marcada, são anteriores à linha do tempo (ou não a usaram). */
export const STATUS_JA_ENTREGUE: readonly StatusRotina[] = ['DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'];

/** "0 de 5" numa rotina já entregue seria uma cobrança sem sentido: nas listas, ela fica sem o progresso. */
export const mostrarProgressoApuracao = (r: { status: string; feitas: number }) => r.feitas > 0 || !(STATUS_JA_ENTREGUE as readonly string[]).includes(r.status);

/** D540 — a apuração ainda não começou: marcar a etapa a inicia. */
export const apuracaoPorIniciar = (status: string) => status === 'PROGRAMADO' || status === 'DOCUMENTOS_EM_ANALISE' || status === 'AGUARDANDO_CLIENTE';

/** Um arquivo da entrega conferido com a rotina (sem CNPJ inteiro: os motivos já vêm mascarados). */
export interface ArquivoConferido {
  id: string;
  nome: string;
  /** CONFERE: CNPJ e mês são os da rotina; INCOMPLETO: deu para ler, mas faltou achar o CNPJ ou o mês */
  situacao: 'CONFERE' | 'NAO_CONFERE' | 'INCOMPLETO' | 'NAO_LIDO';
  motivos: string[];
}

export interface ConferenciaArquivos {
  /** Pelo menos um arquivo confere e nenhum contradiz a rotina */
  ok: boolean;
  /** Por que ainda não dá para concluir (null quando `ok`) */
  motivo: string | null;
  /** D541 — nenhum arquivo contradiz a rotina, só faltou ler o CNPJ ou o mês: dá para concluir com justificativa */
  justificavel: boolean;
  arquivos: ArquivoConferido[];
}
