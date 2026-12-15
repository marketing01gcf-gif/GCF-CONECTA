import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { hoje, somarDias } from '../../lib/datas';
import { STATUS_CONCLUIDOS } from '../../../../shared/dominio';
import { filtroAtrasadas } from '../rotinas/atraso';
import { filtroCarteiraRotina, linhaPainel, paginarPorEmpresa } from '../rotinas/painel.service';
import { filtroResponsavelRotina } from '../acesso/acesso.service';
import { calendariosPara } from '../preventivo/preventivo.service';
import { empresasComAlerta } from '../movimento/semMovimento.service';

/**
 * Aviso de vencimento (ajustes do supervisor, item 3): faixa com três contadores — "Atrasadas", "Vencem hoje" e
 * "Vencem nos próximos 3 dias" — considerando o prazo interno E o vencimento fiscal, em todas as competências.
 *
 * As três faixas não se repetem: cada rotina conta só na mais urgente (atrasada > hoje > próximos 3 dias).
 * Rotinas já disponibilizadas ao cliente (Disponível / Recebimento confirmado) não entram.
 * Escopo: "carteira" (rotinas da pessoa ou de empresas sob responsabilidade dela) ou "escritorio" (tudo).
 */

export const FAIXAS_VENCIMENTO = ['ATRASADAS', 'HOJE', 'PROXIMOS_3'] as const;
export type FaixaVencimento = (typeof FAIXAS_VENCIMENTO)[number];

const DIAS_PROXIMOS = 3;

/** Filtro Prisma de cada faixa (mutuamente exclusivas). */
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

export async function vencimentos(
  usuarioId: string,
  escopo: 'carteira' | 'escritorio',
  f: { faixa?: FaixaVencimento; responsavelId?: string; pagina: number; porPagina: number },
) {
  const dataHoje = hoje();
  const faixas = filtrosFaixas(dataHoje);
  // D317 — no escritório, dá para ver só o que é de um responsável
  const doEscopo: Prisma.RotinaCompetenciaWhereInput = escopo === 'carteira' ? filtroCarteiraRotina(usuarioId) : f.responsavelId ? filtroResponsavelRotina(f.responsavelId) : {};
  const [atrasadas, vencemHoje, proximos] = await Promise.all(FAIXAS_VENCIMENTO.map((k) => prisma.rotinaCompetencia.count({ where: { AND: [doEscopo, faixas[k]] } })));
  // Lista: a faixa escolhida, ou as três juntas
  const where: Prisma.RotinaCompetenciaWhereInput = { AND: [doEscopo, f.faixa ? faixas[f.faixa] : { OR: FAIXAS_VENCIMENTO.map((k) => faixas[k]) }] };
  const pagina = await paginarPorEmpresa(where, f.pagina, f.porPagina, {
    ordenar: 'prazo',
    ordemDentro: [{ prazoInterno: 'asc' }, { vencimentoFiscal: 'asc' }, { tipoRotina: { ordem: 'asc' } }],
  });
  const calendario = await calendariosPara(pagina.itens.map((r) => r.vencimentoFiscal));
  const semMovimento = await empresasComAlerta();
  return {
    escopo,
    faixa: f.faixa ?? null,
    diasProximos: DIAS_PROXIMOS,
    contadores: { ATRASADAS: atrasadas, HOJE: vencemHoje, PROXIMOS_3: proximos },
    itens: pagina.itens.map((r) => {
      const s = semMovimento.get(r.empresaId);
      return { ...linhaPainel(r, dataHoje, calendario), semMovimento: s ? { meses: s.meses, desde: s.desde, ate: s.ate } : null };
    }),
    totalEmpresas: pagina.totalEmpresas,
    total: pagina.totalRotinas,
    pagina: f.pagina,
    porPagina: f.porPagina,
  };
}
