import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import {
  CATEGORIAS_RECONCILIACAO,
  TIPO_ROTINA_RECONCILIACAO_PADRAO,
  chaveCompetencia,
  classificarEmpresaReconciliacao,
  classificarRotinaReconciliacao,
  motivoNaoClassificada,
  rotuloCompetencia,
  type CategoriaReconciliacao,
  type FiltroReconciliacao,
} from '../../../../shared/dominio';
import { filtroResponsavelRotina } from '../acesso/acesso.service';
import { competenciaMaisRecente } from '../rotinas/competencias.service';

/**
 * Bloco 8.3 — reconciliação da competência (Visão geral → Gestão do escritório).
 *
 * Empresas esperadas = empresas ATIVAS com a rotina escolhida (padrão: Simples Nacional / DAS) na competência.
 * Cada empresa entra em UMA categoria, pela precedência de `classificarRotinaReconciliacao`
 * (divergência aberta > aguardando documento > identificado > sem evidência); com mais de uma rotina
 * do tipo, vale a de maior precedência. O total esperado é contado à parte: o que não fecha a soma
 * aparece como "Não classificadas", com a lista das empresas.
 *
 * O painel usa a MESMA função (`filtroReconciliacao`) para abrir cada número.
 */

/** Documento do cliente pendente: solicitação obrigatória (não avulsa) pendente ou com complemento solicitado. */
export const DOCUMENTO_CLIENTE_PENDENTE: Prisma.SolicitacaoDocumentoWhereInput = { avulsa: false, obrigatorio: true, status: { in: ['PENDENTE', 'COMPLEMENTO_SOLICITADO'] } };

/** Rotina do tipo em empresa ativa na competência (e do responsável escolhido, D317): o universo da reconciliação. */
const universo = (competenciaId: string, tipoRotinaId: string, responsavelId?: string): Prisma.RotinaCompetenciaWhereInput => ({
  AND: [{ competenciaId, tipoRotinaId, empresa: { ativa: true } }, responsavelId ? filtroResponsavelRotina(responsavelId) : {}],
});

async function rotinasClassificadas(competenciaId: string, tipoRotinaId: string, responsavelId?: string) {
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: universo(competenciaId, tipoRotinaId, responsavelId),
    select: {
      id: true,
      empresaId: true,
      status: true,
      evidencia: true,
      empresa: { select: { id: true, razaoSocial: true, cnpj: true } },
      tipoRotina: { select: { nome: true } },
      rotinaEmpresa: { select: { descricao: true } },
      responsavel: { select: { nome: true } },
      _count: { select: { divergencias: { where: { status: 'ABERTA' } }, solicitacoes: { where: DOCUMENTO_CLIENTE_PENDENTE } } },
    },
    orderBy: [{ empresa: { razaoSocial: 'asc' } }],
  });
  return rotinas.map((r) => {
    const dados = { status: r.status, evidencia: r.evidencia, divergenciasAbertas: r._count.divergencias, documentosPendentes: r._count.solicitacoes };
    return { ...r, dados, categoria: classificarRotinaReconciliacao(dados) };
  });
}
type RotinaClassificada = Awaited<ReturnType<typeof rotinasClassificadas>>[number];

/** Agrupa por empresa e decide a categoria de cada uma. */
function porEmpresa(rotinas: RotinaClassificada[]) {
  const mapa = new Map<string, RotinaClassificada[]>();
  for (const r of rotinas) mapa.set(r.empresaId, [...(mapa.get(r.empresaId) ?? []), r]);
  return [...mapa.values()].map((lista) => ({ empresa: lista[0].empresa, rotinas: lista, categoria: classificarEmpresaReconciliacao(lista.map((r) => r.categoria)) }));
}

/** Tipo de rotina da reconciliação: o informado ou o padrão (Simples Nacional / DAS; sem ele, o primeiro tipo ativo). */
export async function tipoRotinaReconciliacao(tipoRotinaId?: string) {
  const select = { id: true, nome: true, codigo: true } as const;
  if (tipoRotinaId) {
    const t = await prisma.tipoRotina.findUnique({ where: { id: tipoRotinaId }, select });
    if (!t) throw erro.naoEncontrado('Tipo de rotina não encontrado.');
    return t;
  }
  return (
    (await prisma.tipoRotina.findFirst({ where: { codigo: TIPO_ROTINA_RECONCILIACAO_PADRAO }, select })) ??
    (await prisma.tipoRotina.findFirst({ where: { ativo: true }, orderBy: [{ ordem: 'asc' }, { nome: 'asc' }], select }))
  );
}

export async function reconciliacao(f: { competencia?: { ano: number; mes: number }; tipoRotinaId?: string; responsavelId?: string }) {
  const tipo = await tipoRotinaReconciliacao(f.tipoRotinaId);
  const competencia = f.competencia
    ? await prisma.competencia.findUnique({ where: { ano_mes: { ano: f.competencia.ano, mes: f.competencia.mes } } })
    : await competenciaMaisRecente(tipo ? { tipoRotinaId: tipo.id } : {});
  const zeradas = Object.fromEntries(CATEGORIAS_RECONCILIACAO.map((c) => [c, 0])) as Record<CategoriaReconciliacao, number>;
  const cabecalho = {
    competencia: competencia ? { chave: chaveCompetencia(competencia), rotulo: rotuloCompetencia(competencia) } : null,
    tipoRotina: tipo,
  };
  if (!competencia || !tipo) return { ...cabecalho, esperadas: 0, contagens: zeradas, classificadas: 0, naoClassificadas: [], fecha: true };

  // O total esperado é contado à parte (empresas distintas), para a soma ser conferida de verdade
  const [esperadasPorEmpresa, rotinas] = await Promise.all([
    prisma.rotinaCompetencia.groupBy({ by: ['empresaId'], where: universo(competencia.id, tipo.id, f.responsavelId) }),
    rotinasClassificadas(competencia.id, tipo.id, f.responsavelId),
  ]);
  const empresas = porEmpresa(rotinas);
  const contagens = { ...zeradas };
  for (const e of empresas) contagens[e.categoria]++;
  const classificadas = CATEGORIAS_RECONCILIACAO.filter((c) => c !== 'NAO_CLASSIFICADA').reduce((s, c) => s + contagens[c], 0);
  const esperadas = esperadasPorEmpresa.length;
  // "Não classificadas" = a diferença entre o esperado e a soma das categorias
  contagens.NAO_CLASSIFICADA = esperadas - classificadas;

  return {
    ...cabecalho,
    esperadas,
    contagens,
    classificadas,
    fecha: classificadas === esperadas,
    naoClassificadas: empresas
      .filter((e) => e.categoria === 'NAO_CLASSIFICADA')
      .map((e) => ({
        empresa: e.empresa,
        rotinas: e.rotinas.map((r) => ({
          id: r.id,
          nome: r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome,
          status: r.status,
          evidencia: r.evidencia,
          responsavel: r.responsavel?.nome ?? null,
          motivo: motivoNaoClassificada(r.dados),
        })),
      })),
  };
}

/**
 * Filtro do painel aberto pela reconciliação — a mesma regra dos números.
 * ESPERADAS: todas as rotinas do universo; categoria: as rotinas que decidiram a categoria das empresas nela.
 */
export async function filtroReconciliacao(competenciaId: string, tipoRotinaId: string | undefined, filtro: FiltroReconciliacao, responsavelId?: string): Promise<Prisma.RotinaCompetenciaWhereInput> {
  const tipo = await tipoRotinaReconciliacao(tipoRotinaId);
  if (!tipo) return { id: '__nenhuma__' };
  if (filtro === 'ESPERADAS') return universo(competenciaId, tipo.id, responsavelId);
  const ids = porEmpresa(await rotinasClassificadas(competenciaId, tipo.id, responsavelId))
    .filter((e) => e.categoria === filtro)
    .flatMap((e) => e.rotinas.filter((r) => r.categoria === filtro).map((r) => r.id));
  return { id: { in: ids } };
}
