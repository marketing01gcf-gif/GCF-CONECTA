import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { GRAVIDADES, rotuloCompetencia, type Gravidade, type TipoDivergencia } from '../../../../shared/dominio';
import { filtroCarteiraRotina } from '../rotinas/painel.service';
import { filtroBuscaEmpresa } from '../empresas/empresas.service';

export interface FiltrosDivergencias {
  status: 'ABERTA' | 'RESOLVIDA';
  gravidade?: Gravidade;
  tipo?: TipoDivergencia;
  responsavelId?: string;
  competencia?: { ano: number; mes: number };
  minhaCarteira?: boolean;
  empresaId?: string;
  busca?: string;
  pagina: number;
  porPagina: number;
}

const PESO: Record<string, number> = { CRITICA: 0, ATENCAO: 1, INFORMATIVA: 2 };

const incluir = {
  rotinaCompetencia: {
    select: {
      id: true,
      status: true,
      competencia: true,
      tipoRotina: { select: { nome: true } },
      rotinaEmpresa: { select: { descricao: true } },
      responsavel: { select: { id: true, nome: true } },
      empresa: { select: { id: true, razaoSocial: true, numero: true, cnpj: true, responsavelFiscal: { select: { id: true, nome: true } } } },
    },
  },
  resolvidaPor: { select: { nome: true } },
} satisfies Prisma.DivergenciaInclude;

type DivergenciaBruta = Prisma.DivergenciaGetPayload<{ include: typeof incluir }>;

function linha(d: DivergenciaBruta) {
  const r = d.rotinaCompetencia;
  return {
    id: d.id,
    tipo: d.tipo,
    gravidade: d.gravidade,
    mensagem: d.mensagem,
    status: d.status,
    abertaEm: d.abertaEm,
    atualizadaEm: d.atualizadaEm,
    resolvidaEm: d.resolvidaEm,
    resolvidaPor: d.resolvidaPor?.nome ?? null,
    resolucao: d.resolucao,
    conclusao: d.conclusao,
    rotina: { id: r.id, nome: r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome, status: r.status, competencia: rotuloCompetencia(r.competencia) },
    empresa: { id: r.empresa.id, razaoSocial: r.empresa.razaoSocial, numero: r.empresa.numero, cnpj: r.empresa.cnpj },
    responsavel: r.responsavel ?? r.empresa.responsavelFiscal ?? null,
  };
}

/** Lista de divergências (abertas: ordenadas pela gravidade; resolvidas: mais recentes primeiro) + resumo. */
export async function listarDivergencias(usuarioId: string, visualizaTudo: boolean, f: FiltrosDivergencias) {
  const filtroRotina: Prisma.RotinaCompetenciaWhereInput = {
    AND: [
      !visualizaTudo || f.minhaCarteira ? filtroCarteiraRotina(usuarioId) : {},
      f.competencia ? { competencia: { ano: f.competencia.ano, mes: f.competencia.mes } } : {},
      f.empresaId ? { empresaId: f.empresaId } : {},
      f.busca ? { empresa: filtroBuscaEmpresa(f.busca) } : {},
      f.responsavelId ? { OR: [{ responsavelId: f.responsavelId }, { responsavelId: null, empresa: { responsavelFiscalId: f.responsavelId } }] } : {},
    ],
  };
  const base: Prisma.DivergenciaWhereInput = { status: f.status, rotinaCompetencia: filtroRotina };
  const where: Prisma.DivergenciaWhereInput = { AND: [base, f.gravidade ? { gravidade: f.gravidade } : {}, f.tipo ? { tipo: f.tipo } : {}] };

  const [porGravidade, porTipo, total] = await Promise.all([
    prisma.divergencia.groupBy({ by: ['gravidade'], where: base, _count: { _all: true } }),
    prisma.divergencia.groupBy({ by: ['tipo'], where: base, _count: { _all: true } }),
    prisma.divergencia.count({ where }),
  ]);

  let itens: DivergenciaBruta[];
  if (f.status === 'ABERTA') {
    // Abertas são poucas: ordena por gravidade (crítica primeiro) e data em memória
    const todas = await prisma.divergencia.findMany({ where, include: incluir, take: 5000 });
    todas.sort((a, b) => (PESO[a.gravidade] ?? 9) - (PESO[b.gravidade] ?? 9) || a.abertaEm.getTime() - b.abertaEm.getTime());
    itens = todas.slice((f.pagina - 1) * f.porPagina, f.pagina * f.porPagina);
  } else {
    itens = await prisma.divergencia.findMany({ where, include: incluir, orderBy: { resolvidaEm: 'desc' }, skip: (f.pagina - 1) * f.porPagina, take: f.porPagina });
  }

  const resumoGravidade: Record<string, number> = Object.fromEntries(GRAVIDADES.map((g) => [g, 0]));
  for (const g of porGravidade) resumoGravidade[g.gravidade] = g._count._all;
  const resumoTipo: Record<string, number> = {};
  for (const t of porTipo) resumoTipo[t.tipo] = t._count._all;

  return { itens: itens.map(linha), total, pagina: f.pagina, porPagina: f.porPagina, resumo: { porGravidade: resumoGravidade, porTipo: resumoTipo } };
}

/** Divergências de uma rotina (tela de execução): abertas e as últimas resolvidas. */
export async function divergenciasDaRotina(rotinaId: string) {
  const lista = await prisma.divergencia.findMany({ where: { rotinaCompetenciaId: rotinaId }, include: incluir, orderBy: [{ status: 'asc' }, { abertaEm: 'desc' }], take: 30 });
  return lista.map(linha);
}
