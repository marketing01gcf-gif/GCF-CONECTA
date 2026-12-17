// Regras da guia paga e do comprovante (correção dos críticos da auditoria, D345 a D348 e D356).
// Valem no servidor e nas telas: o número de dias e as mensagens ficam só aqui.

/** D345/D346 — motivo mostrado quando a guia não pode ser substituída nem cancelada. */
export const MENSAGEM_GUIA_COM_PAGAMENTO = 'Esta guia já tem pagamento informado';

/** D348 — sem comprovante o pagamento não é informado (servidor e tela). */
export const MENSAGEM_COMPROVANTE_OBRIGATORIO = 'Anexe o comprovante de pagamento: sem ele não é possível informar o pagamento.';

/** Guia com pagamento informado (ou já conferido): fica guardada, nunca é substituída nem cancelada (D345, D346). */
export function guiaComPagamento(e: { tipo: string; pagamentoStatus?: string | null }): boolean {
  return e.tipo === 'GUIA' && !!e.pagamentoStatus && e.pagamentoStatus !== 'NAO_INFORMADO';
}

/**
 * D356 — prazo do comprovante: o cliente envia o comprovante até N dias corridos depois do vencimento da guia.
 * Valor único: mudar aqui muda a tela do cliente, a do fiscal, os contadores e o lembrete diário.
 */
export const DIAS_PRAZO_COMPROVANTE = 5;

/** D356 — o lembrete diário avisa o cliente quando faltam até N dias para o fim do prazo do comprovante. */
export const DIAS_LEMBRETE_COMPROVANTE = 2;

/** Situações de pagamento em que a guia ainda não tem comprovante. */
export const PAGAMENTO_SEM_COMPROVANTE = ['NAO_INFORMADO', 'INFORMADO'] as const;

const MS_DIA = 24 * 60 * 60 * 1000;

/** Datas "somente dia" são gravadas como 00:00 UTC: somar dias é somar milissegundos. */
export function prazoDoComprovante(vencimento: Date | string | null | undefined): Date | null {
  if (!vencimento) return null;
  return new Date(new Date(vencimento).getTime() + DIAS_PRAZO_COMPROVANTE * MS_DIA);
}

export interface GuiaParaComprovante {
  tipo: string;
  vencimento: Date | null;
  pagamentoStatus: string;
  controlePagamento: boolean;
  disponibilizadaEm?: Date | null;
  canceladaEm?: Date | null;
  substituidaEm?: Date | null;
}

/** A guia ainda espera o comprovante do cliente (válida, com controle de pagamento e sem comprovante). */
export function esperaComprovante(e: GuiaParaComprovante): boolean {
  if (e.tipo !== 'GUIA' || !e.controlePagamento || e.canceladaEm || e.substituidaEm) return false;
  if (e.disponibilizadaEm === null) return false;
  return (PAGAMENTO_SEM_COMPROVANTE as readonly string[]).includes(e.pagamentoStatus);
}

/** "Comprovante atrasado": passou o prazo do comprovante (vencimento + N dias) e a guia continua sem comprovante. */
export function comprovanteAtrasado(e: GuiaParaComprovante, dataHoje: Date): boolean {
  const prazo = prazoDoComprovante(e.vencimento);
  return !!prazo && esperaComprovante(e) && prazo.getTime() < dataHoje.getTime();
}
