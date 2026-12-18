import type { StatusRotina } from './dominio';

/**
 * D500 — Linha do tempo da apuração: as 5 etapas que a equipe confirma, uma por vez, dentro de cada rotina.
 *
 * É só da equipe: o cliente nunca recebe nada daqui. Também não muda o status da rotina (Aguardando cliente, Em andamento,
 * Guia disponível...): são duas informações separadas, uma do trabalho interno e outra da situação da rotina.
 */
export const ETAPAS_APURACAO = ['BAIXAR_NOTAS', 'IMPORTAR_NOTAS', 'APURACAO', 'DIFAL', 'ARQUIVOS'] as const;
export type EtapaApuracao = (typeof ETAPAS_APURACAO)[number];

export const TOTAL_ETAPAS_APURACAO = ETAPAS_APURACAO.length;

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
 * Filtro "Etapa da apuração" do Painel: a etapa em que a rotina está (a próxima a marcar), as que já terminaram as cinco e
 * EM_CURSO, que é a lista "Apurações em andamento" de Minhas atividades.
 */
export const FILTROS_ETAPA_APURACAO = [...ETAPAS_APURACAO, 'CONCLUIDA', 'EM_CURSO'] as const;
export type FiltroEtapaApuracao = (typeof FILTROS_ETAPA_APURACAO)[number];

export const ROTULO_FILTRO_ETAPA_APURACAO: Record<FiltroEtapaApuracao, string> = {
  ...ROTULO_ETAPA_APURACAO,
  CONCLUIDA: 'As 5 etapas feitas',
  EM_CURSO: 'Apurações em andamento',
};

/** A etapa a marcar agora; null quando as cinco já foram marcadas. */
export const etapaAtualDaApuracao = (feitas: number): EtapaApuracao | null => ETAPAS_APURACAO[feitas] ?? null;

export const rotuloProgressoApuracao = (feitas: number) => `${feitas} de ${TOTAL_ETAPAS_APURACAO}`;

/** Rotinas já entregues ao cliente: sem nenhuma etapa marcada, são anteriores à linha do tempo (ou não a usaram). */
export const STATUS_JA_ENTREGUE: readonly StatusRotina[] = ['DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'];

/** "0 de 5" numa rotina já entregue seria uma cobrança sem sentido: nas listas, ela fica sem o progresso. */
export const mostrarProgressoApuracao = (r: { status: string; feitas: number }) => r.feitas > 0 || !(STATUS_JA_ENTREGUE as readonly string[]).includes(r.status);

export type SituacaoEtapaApuracao = 'CONCLUIDA' | 'ATUAL' | 'BLOQUEADA';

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
  arquivos: ArquivoConferido[];
}

export interface EtapaApuracaoInfo {
  etapa: EtapaApuracao;
  rotulo: string;
  situacao: SituacaoEtapaApuracao;
  concluidaEm: string | Date | null;
  concluidaPor: string | null;
}

export interface LinhaDoTempoApuracao {
  feitas: number;
  total: number;
  etapas: EtapaApuracaoInfo[];
  /** Quem pede pode marcar a etapa atual (trabalha na rotina) */
  podeMarcar: boolean;
  /** Quem pede pode desfazer a última etapa (Supervisor ou Administrador) */
  podeDesfazer: boolean;
  /** A leitura dos arquivos da entrega: só quando a rotina chega à verificação dos arquivos */
  arquivos: ConferenciaArquivos | null;
}
