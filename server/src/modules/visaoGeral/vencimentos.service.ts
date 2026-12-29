import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { hoje } from '../../lib/datas';
import { DIAS_PROXIMOS, FAIXAS_VENCIMENTO, filtroDaFaixa, filtrosFaixas, type FaixaVencimento } from '../rotinas/atraso';
import { filtroCarteiraRotina, linhaPainel, paginarPorEmpresa } from '../rotinas/painel.service';
import { filtroResponsavelRotina } from '../acesso/acesso.service';
import { ordemPadraoDasEmpresas } from '../../../../shared/ordem';
import { calendariosPara } from '../preventivo/preventivo.service';
import { empresasComAlerta } from '../movimento/semMovimento.service';

/**
 * Aviso de vencimento (ajustes do supervisor, item 3): faixa com três contadores — "Atrasadas", "Vencem hoje" e
 * "Vencem nos próximos 3 dias" — considerando o prazo interno E o vencimento fiscal, em todas as competências.
 *
 * As três faixas não se repetem: cada rotina conta só na mais urgente (atrasada > hoje > próximos 3 dias).
 * Rotinas já disponibilizadas ao cliente (Disponível / Recebimento confirmado) não entram.
 * Escopo: "carteira" (rotinas da pessoa ou de empresas sob responsabilidade dela) ou "escritorio" (tudo).
 * Os filtros das faixas ficam em rotinas/atraso.ts: o Painel usa os mesmos (`?faixa=`, D355).
 */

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
  const where: Prisma.RotinaCompetenciaWhereInput = { AND: [doEscopo, filtroDaFaixa(f.faixa ?? 'TODAS', dataHoje)] };
  // A mesma ordem de partida do Painel e de Empresas (D550)
  const pagina = await paginarPorEmpresa(where, f.pagina, f.porPagina, ordemPadraoDasEmpresas(escopo === 'escritorio'));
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
