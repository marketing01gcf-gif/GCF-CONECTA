import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { hoje } from '../../lib/datas';
import { DESCRICAO_STATUS_ROTINA, rotuloCompetencia, chaveCompetencia, type StatusRotina } from '../../../../shared/dominio';
import type { CapacidadeExterna } from '../acesso/capacidades';
import { arquivoPublico } from '../arquivos/arquivos.service';
import { documentosEmAtraso, motivoAtraso } from './atraso';
import { solicitacoesParaCliente } from '../documentos/documentos.service';
import { ENTREGA_VISIVEL_AO_CLIENTE, registrarVisualizacao } from '../entregas/entregas.service';
import { etapaParaCliente, etapaReal } from '../../../../shared/etapa';

/**
 * Visão do CLIENTE. Regras de privacidade:
 * - toda consulta filtra por empresaId (já validado pelo middleware de acesso);
 * - nunca expõe observações internas, justificativas internas nem responsáveis internos;
 * - entregas só para quem tem 'entrega.visualizar'; entregas canceladas não aparecem.
 */

export async function competenciasDaEmpresa(empresaId: string) {
  const comps = await prisma.competencia.findMany({
    where: { rotinas: { some: { empresaId } } },
    orderBy: [{ ano: 'desc' }, { mes: 'desc' }],
    take: 24,
  });
  return comps.map((c) => ({ chave: chaveCompetencia(c), rotulo: rotuloCompetencia(c) }));
}

const incluirCliente = {
  tipoRotina: { select: { nome: true, descricao: true } },
  rotinaEmpresa: { select: { descricao: true } },
  competencia: true,
  entregas: {
    where: ENTREGA_VISIVEL_AO_CLIENTE,
    include: { arquivos: { where: { removidoEm: null } }, confirmacoes: { select: { criadoEm: true }, orderBy: { criadoEm: 'asc' as const } } },
    orderBy: { publicadoEm: 'desc' as const },
  },
  solicitacoes: { select: { status: true, obrigatorio: true } },
} satisfies Prisma.RotinaCompetenciaInclude;

type RotinaCliente = Prisma.RotinaCompetenciaGetPayload<{ include: typeof incluirCliente }>;

function rotinaParaCliente(r: RotinaCliente, caps: Set<CapacidadeExterna>, dataHoje: Date) {
  // Perfis sem 'entrega.visualizar' (ex.: Administrativo) não recebem entregas nem arquivos.
  const podeVerEntregas = caps.has('entrega.visualizar');
  const entregas = podeVerEntregas ? r.entregas : [];
  return {
    id: r.id,
    nome: r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome,
    descricaoRotina: r.tipoRotina.descricao,
    competencia: rotuloCompetencia(r.competencia),
    status: r.status,
    etapa: DESCRICAO_STATUS_ROTINA[r.status as StatusRotina],
    /** Etapa real na visão do cliente (Bloco 2.5) — a preparação interna aparece como "Em preparação" */
    etapaReal: etapaParaCliente(etapaReal({ status: r.status, entregas: r.entregas })),
    inicioPrevisto: r.inicioPrevisto,
    prazoInterno: null, // prazo interno é informação da equipe
    vencimentoFiscal: r.vencimentoFiscal,
    disponibilizadoEm: r.disponibilizadoEm,
    confirmadoEm: r.confirmadoEm,
    observacoesCliente: r.observacoesCliente,
    atraso: motivoAtraso(r, dataHoje),
    documentosEmAtraso: documentosEmAtraso(r, dataHoje),
    dependeDoCliente: r.status === 'AGUARDANDO_CLIENTE' || (r.status === 'DISPONIVEL' && caps.has('entrega.confirmar')),
    podeConfirmar: r.status === 'DISPONIVEL' && caps.has('entrega.confirmar') && entregas.length > 0,
    documentosPendentes: r.solicitacoes.filter((s) => s.status === 'PENDENTE' || s.status === 'COMPLEMENTO_SOLICITADO').length,
    entregas: entregas.map((e) => ({
      id: e.id,
      tipo: e.tipo,
      titulo: e.titulo,
      valorCentavos: e.valorCentavos,
      vencimento: e.vencimento,
      observacao: e.observacao,
      // Para o cliente, "publicado" = quando ficou disponível (a preparação interna não é exposta)
      publicadoEm: e.disponibilizadaEm ?? e.publicadoEm,
      confirmadaEm: e.confirmacoes[0]?.criadoEm ?? null,
      arquivos: e.arquivos.map(arquivoPublico),
    })),
  };
}

export async function dashboard(empresaId: string, caps: Set<CapacidadeExterna>, competencia?: { ano: number; mes: number }) {
  const comp = competencia
    ? await prisma.competencia.findUnique({ where: { ano_mes: competencia } })
    : (
        await prisma.rotinaCompetencia.findFirst({
          where: { empresaId },
          orderBy: [{ competencia: { ano: 'desc' } }, { competencia: { mes: 'desc' } }],
          select: { competencia: true },
        })
      )?.competencia;
  const competencias = await competenciasDaEmpresa(empresaId);
  if (!comp) return { competencia: null, competencias, resumo: { concluidas: 0, emAndamento: 0, aguardandoCliente: 0, atrasadas: 0, total: 0 }, rotinas: [] };

  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: { empresaId, competenciaId: comp.id },
    include: incluirCliente,
    orderBy: [{ tipoRotina: { ordem: 'asc' } }, { criadoEm: 'asc' }],
  });
  const dataHoje = hoje();
  const lista = rotinas.map((r) => rotinaParaCliente(r, caps, dataHoje));
  const resumo = {
    concluidas: lista.filter((r) => r.status === 'DISPONIVEL' || r.status === 'RECEBIMENTO_CONFIRMADO').length,
    emAndamento: lista.filter((r) => ['PROGRAMADO', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'].includes(r.status)).length,
    aguardandoCliente: lista.filter((r) => r.status === 'AGUARDANDO_CLIENTE').length,
    atrasadas: lista.filter((r) => r.atraso).length,
    paraConfirmar: lista.filter((r) => r.podeConfirmar).length,
    total: lista.length,
  };
  return { competencia: { chave: chaveCompetencia(comp), rotulo: rotuloCompetencia(comp) }, competencias, resumo, rotinas: lista };
}

export async function detalheCliente(empresaId: string, rotinaId: string, caps: Set<CapacidadeExterna>, usuarioId?: string) {
  // empresaId SEMPRE no filtro: trocar o ID da rotina na URL não dá acesso a outra empresa.
  const r = await prisma.rotinaCompetencia.findFirst({
    where: { id: rotinaId, empresaId },
    include: {
      ...incluirCliente,
      historico: { select: { para: true, criadoEm: true, ator: true }, orderBy: { criadoEm: 'asc' } },
    },
  });
  if (!r) throw erro.naoEncontrado('Rotina não encontrada.');
  // Rastreio (Bloco 2.4): abrir o detalhe = entrega visualizada (somente quem pode ver entregas)
  if (caps.has('entrega.visualizar') && usuarioId) await registrarVisualizacao(usuarioId, r.entregas.map((e) => e.id));
  return {
    ...rotinaParaCliente(r, caps, hoje()),
    solicitacoes: await solicitacoesParaCliente(empresaId, rotinaId, caps),
    // Linha do tempo: somente status e data (sem justificativas internas nem nomes da equipe)
    linhaDoTempo: r.historico.map((h) => ({ status: h.para, data: h.criadoEm })),
  };
}

/** Resumo por empresa para a visão do grupo (competência mais recente de cada empresa). */
export async function resumoEmpresas(empresaIds: string[]) {
  if (empresaIds.length === 0) return { competencia: null as string | null, porEmpresa: new Map<string, ResumoEmpresa>() };
  const ultima = await prisma.rotinaCompetencia.findFirst({
    where: { empresaId: { in: empresaIds } },
    orderBy: [{ competencia: { ano: 'desc' } }, { competencia: { mes: 'desc' } }],
    select: { competencia: true },
  });
  const porEmpresa = new Map<string, ResumoEmpresa>();
  if (!ultima) return { competencia: null, porEmpresa };
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: { empresaId: { in: empresaIds }, competenciaId: ultima.competencia.id },
    select: { empresaId: true, status: true, prazoInterno: true, vencimentoFiscal: true },
  });
  const dataHoje = hoje();
  for (const r of rotinas) {
    const atual = porEmpresa.get(r.empresaId) ?? { pendenciasCliente: 0, disponiveis: 0, emAndamento: 0, atrasadas: 0, total: 0 };
    atual.total++;
    if (r.status === 'AGUARDANDO_CLIENTE') atual.pendenciasCliente++;
    if (r.status === 'DISPONIVEL') atual.disponiveis++;
    if (['PROGRAMADO', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'].includes(r.status)) atual.emAndamento++;
    if (motivoAtraso(r, dataHoje)) atual.atrasadas++;
    porEmpresa.set(r.empresaId, atual);
  }
  return { competencia: rotuloCompetencia(ultima.competencia), porEmpresa };
}

export interface ResumoEmpresa {
  pendenciasCliente: number;
  disponiveis: number;
  emAndamento: number;
  atrasadas: number;
  total: number;
}
