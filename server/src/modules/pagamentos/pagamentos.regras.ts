import type { Prisma } from '@prisma/client';
import { hoje, somarDias } from '../../lib/datas';
import { MENSAGEM_GUIA_VENCIDA } from '../../../../shared/dominio';
import type { EntregaParaEtapa } from '../../../../shared/etapa';
import { comprovanteAtrasado, DIAS_PRAZO_COMPROVANTE, esperaComprovante, PAGAMENTO_SEM_COMPROVANTE, prazoDoComprovante, type GuiaParaComprovante } from '../../../../shared/guias';

/** Regras puras do pagamento de guias (sem dependência de serviços — usadas pelo painel, cliente e arquivos). */

export interface GuiaParaRegras {
  tipo: string;
  vencimento: Date | null;
  pagamentoStatus: string;
  controlePagamento: boolean;
  substituidaEm: Date | null;
}

/** Vencida = o dia do vencimento já passou (vale até o fim do dia, no fuso TZ_APLICACAO). */
export function guiaVencida(e: Pick<GuiaParaRegras, 'tipo' | 'vencimento' | 'controlePagamento'>, dataHoje: Date = hoje()): boolean {
  return e.tipo === 'GUIA' && e.controlePagamento && !!e.vencimento && e.vencimento.getTime() < dataHoje.getTime();
}

/** Motivo de bloqueio do download pelo CLIENTE (a equipe sempre pode baixar). */
export function bloqueioDownloadCliente(e: GuiaParaRegras, dataHoje: Date = hoje()): { codigo: 'GUIA_VENCIDA' | 'GUIA_SUBSTITUIDA'; mensagem: string } | null {
  if (e.tipo !== 'GUIA' || e.pagamentoStatus !== 'NAO_INFORMADO') return null;
  if (e.substituidaEm) return { codigo: 'GUIA_SUBSTITUIDA', mensagem: 'Esta guia foi substituída por uma guia atualizada. Use a nova guia disponível nesta rotina.' };
  if (guiaVencida(e, dataHoje)) return { codigo: 'GUIA_VENCIDA', mensagem: MENSAGEM_GUIA_VENCIDA };
  return null;
}

/** D356 — a regra de `esperaComprovante` (shared/guias.ts) em filtro do banco: guia válida, com controle e sem comprovante. */
export const GUIA_SEM_COMPROVANTE = {
  tipo: 'GUIA',
  controlePagamento: true,
  canceladaEm: null,
  substituidaEm: null,
  disponibilizadaEm: { not: null },
  pagamentoStatus: { in: [...PAGAMENTO_SEM_COMPROVANTE] },
} satisfies Prisma.EntregaWhereInput;

/** D356 — "Comprovante atrasado" em filtro do banco (a mesma regra de `comprovanteAtrasado`). */
export function filtroComprovanteAtrasado(dataHoje: Date = hoje()): Prisma.EntregaWhereInput {
  return { ...GUIA_SEM_COMPROVANTE, vencimento: { lt: somarDias(dataHoje, -DIAS_PRAZO_COMPROVANTE) } };
}

/** D356 — o que as telas mostram: até quando enviar (nulo quando não falta comprovante) e se o prazo já passou. */
export function situacaoDoComprovante(e: GuiaParaComprovante, dataHoje: Date = hoje()) {
  return { prazoComprovante: esperaComprovante(e) ? prazoDoComprovante(e.vencimento) : null, comprovanteAtrasado: comprovanteAtrasado(e, dataHoje) };
}

/** Entrega no formato da etapa real: pagamento só conta para guias sob controle. */
export function paraEtapa(e: { tipo: string; disponibilizadaEm: Date | null; visualizadaEm?: Date | null; baixadaEm?: Date | null; canceladaEm?: Date | null; substituidaEm?: Date | null; pagamentoStatus?: string; controlePagamento?: boolean }): EntregaParaEtapa {
  return { ...e, pagamentoStatus: e.tipo === 'GUIA' && e.controlePagamento !== false && e.pagamentoStatus ? e.pagamentoStatus : undefined };
}

