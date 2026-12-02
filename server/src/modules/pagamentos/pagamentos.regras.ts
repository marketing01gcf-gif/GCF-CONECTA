import { hoje } from '../../lib/datas';
import { MENSAGEM_GUIA_VENCIDA } from '../../../../shared/dominio';
import type { EntregaParaEtapa } from '../../../../shared/etapa';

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

/** Entrega no formato da etapa real: pagamento só conta para guias sob controle. */
export function paraEtapa(e: { tipo: string; disponibilizadaEm: Date | null; visualizadaEm?: Date | null; baixadaEm?: Date | null; canceladaEm?: Date | null; substituidaEm?: Date | null; pagamentoStatus?: string; controlePagamento?: boolean }): EntregaParaEtapa {
  return { ...e, pagamentoStatus: e.tipo === 'GUIA' && e.controlePagamento !== false && e.pagamentoStatus ? e.pagamentoStatus : undefined };
}

