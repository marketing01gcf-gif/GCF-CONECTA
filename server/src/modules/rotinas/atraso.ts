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

export const FAIXAS_VENCIMENTO = ['ATRASADAS', 'HOJE', 'PROXIMOS_3'] as const;
export type FaixaVencimento = (typeof FAIXAS_VENCIMENTO)[number];
/** D355 — no Painel também vale "TODAS": as três faixas juntas (a lista da Gestão sem faixa escolhida). */
export const FILTROS_FAIXA = [...FAIXAS_VENCIMENTO, 'TODAS'] as const;
export type FiltroFaixa = (typeof FILTROS_FAIXA)[number];

export const DIAS_PROXIMOS = 3;

/** Filtro Prisma de cada faixa da Gestão e de Minhas atividades (mutuamente exclusivas). */
export function filtrosFaixas(dataHoje: Date = hoje()): Record<FaixaVencimento, Prisma.RotinaCompetenciaWhereInput> {
  const amanha = somarDias(dataHoje, 1);
  const limite = somarDias(dataHoje, DIAS_PROXIMOS);
  const aberta: Prisma.RotinaCompetenciaWhereInput = { status: { notIn: [...STATUS_CONCLUIDOS] } };
  // Nenhuma das duas datas antes de `d` (data vazia não conta)
  const nadaAntesDe = (d: Date): Prisma.RotinaCompetenciaWhereInput => ({
    AND: [{ OR: [{ prazoInterno: null }, { prazoInterno: { gte: d } }] }, { OR: [{ vencimentoFiscal: null }, { vencimentoFiscal: { gte: d } }] }],
  });
  const algumaEntre = (de: Date, ate: Date): Prisma.RotinaCompetenciaWhereInput => ({
    OR: [{ prazoInterno: { gte: de, lt: ate } }, { vencimentoFiscal: { gte: de, lt: ate } }],
  });
  return {
    ATRASADAS: filtroAtrasadas(undefined, dataHoje),
    HOJE: { AND: [aberta, nadaAntesDe(dataHoje), algumaEntre(dataHoje, amanha)] },
    PROXIMOS_3: { AND: [aberta, nadaAntesDe(amanha), algumaEntre(amanha, somarDias(limite, 1))] },
  };
}

/** Uma faixa, ou as três juntas. */
export function filtroDaFaixa(faixa: FiltroFaixa, dataHoje: Date = hoje()): Prisma.RotinaCompetenciaWhereInput {
  const faixas = filtrosFaixas(dataHoje);
  return faixa === 'TODAS' ? { OR: FAIXAS_VENCIMENTO.map((k) => faixas[k]) } : faixas[faixa];
}

/** Rotinas não concluídas com prazo interno ou vencimento nos próximos `dias` dias. */
export function filtroPrazoProximo(dias: number, dataHoje: Date = hoje()): Prisma.RotinaCompetenciaWhereInput {
  const limite = somarDias(dataHoje, dias);
  return {
    status: { notIn: [...STATUS_CONCLUIDOS] },
    OR: [{ prazoInterno: { gte: dataHoje, lte: limite } }, { vencimentoFiscal: { gte: dataHoje, lte: limite } }],
  };
}
