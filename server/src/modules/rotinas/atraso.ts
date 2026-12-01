import type { Prisma } from '@prisma/client';
import { STATUS_CONCLUIDOS, type MotivoAtraso } from '../../../../shared/dominio';
import { hoje, somarDias } from '../../lib/datas';

/**
 * "Atrasada" NÃO é status: é um indicador calculado.
 * Uma rotina está atrasada quando o prazo interno OU o vencimento fiscal já
 * passou e ela ainda não chegou a DISPONIVEL.
 * - Atrasada por documentação do cliente: está AGUARDANDO_CLIENTE.
 * - Atrasada internamente: qualquer outro status não concluído.
 */
export function motivoAtraso(
  r: { status: string; prazoInterno: Date | null; vencimentoFiscal: Date | null },
  dataHoje: Date = hoje(),
): MotivoAtraso | null {
  if ((STATUS_CONCLUIDOS as readonly string[]).includes(r.status)) return null;
  const vencido = (d: Date | null) => !!d && d.getTime() < dataHoje.getTime();
  if (!vencido(r.prazoInterno) && !vencido(r.vencimentoFiscal)) return null;
  return r.status === 'AGUARDANDO_CLIENTE' ? 'CLIENTE' : 'INTERNO';
}

/** Filtro Prisma equivalente a motivoAtraso() ≠ null. */
export function filtroAtrasadas(motivo?: MotivoAtraso, dataHoje: Date = hoje()): Prisma.RotinaCompetenciaWhereInput {
  return {
    status: motivo === 'CLIENTE' ? 'AGUARDANDO_CLIENTE' : { notIn: [...STATUS_CONCLUIDOS, ...(motivo === 'INTERNO' ? ['AGUARDANDO_CLIENTE'] : [])] },
    OR: [{ prazoInterno: { lt: dataHoje } }, { vencimentoFiscal: { lt: dataHoje } }],
  };
}

/** Rotinas não concluídas com prazo interno ou vencimento nos próximos `dias` dias. */
export function filtroPrazoProximo(dias: number, dataHoje: Date = hoje()): Prisma.RotinaCompetenciaWhereInput {
  const limite = somarDias(dataHoje, dias);
  return {
    status: { notIn: [...STATUS_CONCLUIDOS] },
    OR: [{ prazoInterno: { gte: dataHoje, lte: limite } }, { vencimentoFiscal: { gte: dataHoje, lte: limite } }],
  };
}

/** Cliente com envio de documentos vencido (início previsto já passou e ainda aguardando). */
export function documentosEmAtraso(r: { status: string; inicioPrevisto: Date | null }, dataHoje: Date = hoje()) {
  return r.status === 'AGUARDANDO_CLIENTE' && !!r.inicioPrevisto && r.inicioPrevisto.getTime() < dataHoje.getTime();
}
