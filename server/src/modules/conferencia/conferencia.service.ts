import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma, type Tx } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { normalizarBusca } from '../../lib/texto';
import { rotuloCompetencia, type MotivoConferencia, type OrigemConferencia } from '../../../../shared/dominio';
import { tributacaoDaRotina } from '../../../../shared/tiposEntrega';
import { auditar } from '../auditoria/auditoria.service';
import { filtroCarteira, filtroResponsavelRotina, podeOperarEmpresa, podeOperarRotina, restritoACarteira } from '../acesso/acesso.service';
import { recalcularEvidencia } from '../evidencia/evidencia.service';
import { filtroCarteiraRotina } from '../rotinas/painel.service';

/**
 * Área de conferência (Blocos 3 e 4): lista única de tudo o que não foi identificado
 * automaticamente. NADA é ignorado em silêncio: cada item fica até ser vinculado,
 * descartado (com motivo) ou reprocessado com sucesso — e toda ação vai para a auditoria.
 */

export interface DadosItemConferencia {
  origem: OrigemConferencia;
  motivo: MotivoConferencia;
  /** Idempotência (reimportação atualiza o item, não duplica) */
  chave?: string | null;
  empresaId?: string | null;
  competencia?: string | null;
  rotinaCompetenciaId?: string | null;
  titulo: string;
  mensagem: string;
  dados?: unknown;
  /** Documento do lote (Bloco 4) */
  loteId?: string | null;
  caminho?: string | null;
  nomeArquivo?: string | null;
  chaveArmazenamento?: string | null;
  mime?: string | null;
  tamanho?: number | null;
  sha256?: string | null;
}

/** Registra (ou atualiza, pela chave) um item na conferência. Itens já resolvidos não voltam a pendentes. */
export async function registrarItemConferencia(d: DadosItemConferencia, tx: Tx = prisma) {
  const dados = d.dados === undefined ? null : JSON.stringify(d.dados);
  const existente = d.chave ? await tx.itemConferencia.findUnique({ where: { chave: d.chave } }) : null;
  if (existente) {
    const item = await tx.itemConferencia.update({
      where: { id: existente.id },
      data: {
        ocorrencias: { increment: 1 },
        ultimaOcorrenciaEm: new Date(),
        ...(existente.status === 'PENDENTE' ? { motivo: d.motivo, titulo: d.titulo, mensagem: d.mensagem, dados, empresaId: d.empresaId ?? null, competencia: d.competencia ?? null } : {}),
      },
    });
    return { item, novo: false };
  }
  const item = await tx.itemConferencia.create({
    data: {
      origem: d.origem,
      motivo: d.motivo,
      chave: d.chave ?? null,
      empresaId: d.empresaId ?? null,
      competencia: d.competencia ?? null,
      rotinaCompetenciaId: d.rotinaCompetenciaId ?? null,
      titulo: d.titulo,
      mensagem: d.mensagem,
      dados,
      loteId: d.loteId ?? null,
      caminho: d.caminho ?? null,
      nomeArquivo: d.nomeArquivo ?? null,
      chaveArmazenamento: d.chaveArmazenamento ?? null,
      mime: d.mime ?? null,
      tamanho: d.tamanho ?? null,
      sha256: d.sha256 ?? null,
    },
  });
  return { item, novo: true };
}

// ─────────── Tratadores por origem (demanda, documento) ───────────

export type ItemConferenciaDb = Prisma.ItemConferenciaGetPayload<object>;

export interface ExtrasVinculo {
  /** Documento: tipo (do cadastro, D507, ou só a natureza) e título da entrega criada pelo vínculo */
  tipo?: string | null;
  tipoEntregaId?: string | null;
  titulo?: string | null;
}

export interface TratadorConferencia {
  /** Aplica o item à rotina escolhida pelo fiscal; devolve a descrição da resolução. */
  vincular(req: Request, item: ItemConferenciaDb, rotinaCompetenciaId: string, extras: ExtrasVinculo): Promise<string>;
  /** Tenta identificar de novo (depois de corrigir um cadastro). */
  reprocessar(req: Request | null, item: ItemConferenciaDb): Promise<{ resolvido: boolean; mensagem: string; rotinaCompetenciaId?: string | null }>;
}

const tratadores = new Map<string, TratadorConferencia>();
export function registrarTratadorConferencia(origem: OrigemConferencia, t: TratadorConferencia) {
  tratadores.set(origem, t);
}
function tratador(origem: string) {
  const t = tratadores.get(origem);
  if (!t) throw erro.regra(`Não há tratamento disponível para itens de origem "${origem}".`);
  return t;
}

// ─────────── Consulta ───────────

export interface FiltrosConferencia {
  status: 'PENDENTE' | 'RESOLVIDO';
  origem?: OrigemConferencia;
  motivo?: MotivoConferencia;
  busca?: string;
  minhaCarteira?: boolean;
  /** D317 — só os itens deste responsável (Administrador) */
  responsavelId?: string;
  pagina: number;
  porPagina: number;
}

/** Empresas da carteira do usuário (para filtrar itens de quem não vê tudo). */
async function idsCarteira(usuarioId: string) {
  return (await prisma.empresa.findMany({ where: filtroCarteira(usuarioId, false), select: { id: true } })).map((e) => e.id);
}

/**
 * Itens da conferência na carteira (D252):
 * - item ligado a rotina segue a rotina (como no painel);
 * - item com empresa e sem rotina segue a empresa;
 * - item sem empresa reconhecida (ex.: CNPJ não cadastrado): o Administrador vê todos ("do escritório", D320);
 *   o Fiscal vê só os dos lotes que ele mesmo enviou.
 */
export async function filtroItensDaCarteira(usuarioId: string, visualizaTudo: boolean): Promise<Prisma.ItemConferenciaWhereInput> {
  const carteira = await idsCarteira(usuarioId);
  return {
    OR: [
      visualizaTudo ? { empresaId: null } : { empresaId: null, lote: { enviadoPorId: usuarioId } },
      { rotinaCompetenciaId: null, empresaId: { in: carteira } },
      { rotinaCompetencia: filtroCarteiraRotina(usuarioId) },
    ],
  };
}

/** D317 — itens de um responsável: os das rotinas dele e, sem rotina, os das empresas dele. Item sem empresa não é de ninguém. */
export async function filtroItensDoResponsavel(responsavelId: string): Promise<Prisma.ItemConferenciaWhereInput> {
  const empresas = await prisma.empresa.findMany({ where: { responsavelFiscalId: responsavelId }, select: { id: true } });
  return { OR: [{ rotinaCompetenciaId: null, empresaId: { in: empresas.map((e) => e.id) } }, { rotinaCompetencia: filtroResponsavelRotina(responsavelId) }] };
}

/** D517 — quantos itens esperam alguém, no mesmo recorte da lista. */
export async function contarItensPendentes(usuarioId: string, visualizaTudo: boolean) {
  return prisma.itemConferencia.count({ where: { AND: [{ status: 'PENDENTE' }, visualizaTudo ? {} : await filtroItensDaCarteira(usuarioId, visualizaTudo)] } });
}

export async function listarConferencia(usuarioId: string, visualizaTudo: boolean, f: FiltrosConferencia) {
  const restringir = !visualizaTudo || f.minhaCarteira;
  const daCarteira = restringir ? await filtroItensDaCarteira(usuarioId, visualizaTudo) : {};
  const termo = f.busca ? normalizarBusca(f.busca) : '';
  const where: Prisma.ItemConferenciaWhereInput = {
    AND: [
      f.status === 'PENDENTE' ? { status: 'PENDENTE' } : { status: { not: 'PENDENTE' } },
      f.origem ? { origem: f.origem } : {},
      f.motivo ? { motivo: f.motivo } : {},
      daCarteira,
      f.responsavelId ? await filtroItensDoResponsavel(f.responsavelId) : {},
      termo ? { OR: [{ titulo: { contains: f.busca!.trim() } }, { titulo: { contains: termo } }, { mensagem: { contains: f.busca!.trim() } }] } : {},
    ],
  };
  const [itens, total, porMotivo] = await Promise.all([
    prisma.itemConferencia.findMany({
      where,
      include: {
        resolvidoPor: { select: { nome: true } },
        rotinaCompetencia: { select: { id: true, competencia: true, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } }, empresa: { select: { razaoSocial: true } } } },
      },
      orderBy: f.status === 'PENDENTE' ? { ultimaOcorrenciaEm: 'desc' } : { resolvidoEm: 'desc' },
      skip: (f.pagina - 1) * f.porPagina,
      take: f.porPagina,
    }),
    prisma.itemConferencia.count({ where }),
    prisma.itemConferencia.groupBy({ by: ['motivo'], where: { AND: [{ status: 'PENDENTE' }, daCarteira] }, _count: { _all: true } }),
  ]);
  const empresas = new Map(
    (await prisma.empresa.findMany({ where: { id: { in: itens.map((i) => i.empresaId).filter((x): x is string => !!x) } }, select: { id: true, razaoSocial: true, cnpj: true } })).map((e) => [e.id, e]),
  );
  return {
    itens: itens.map((i) => ({
      id: i.id,
      origem: i.origem,
      motivo: i.motivo,
      status: i.status,
      titulo: i.titulo,
      mensagem: i.mensagem,
      competencia: i.competencia,
      dados: i.dados ? (JSON.parse(i.dados) as unknown) : null,
      empresa: i.empresaId ? (empresas.get(i.empresaId) ?? null) : null,
      rotina: i.rotinaCompetencia
        ? {
            id: i.rotinaCompetencia.id,
            nome: i.rotinaCompetencia.rotinaEmpresa.descricao ? `${i.rotinaCompetencia.tipoRotina.nome} — ${i.rotinaCompetencia.rotinaEmpresa.descricao}` : i.rotinaCompetencia.tipoRotina.nome,
            competencia: rotuloCompetencia(i.rotinaCompetencia.competencia),
            empresa: i.rotinaCompetencia.empresa.razaoSocial,
          }
        : null,
      ocorrencias: i.ocorrencias,
      arquivo: i.nomeArquivo ? { nome: i.nomeArquivo, caminho: i.caminho, tamanho: i.tamanho, disponivel: !!i.chaveArmazenamento } : null,
      loteId: i.loteId,
      criadoEm: i.criadoEm,
      ultimaOcorrenciaEm: i.ultimaOcorrenciaEm,
      resolvidoEm: i.resolvidoEm,
      resolvidoPor: i.resolvidoPor?.nome ?? null,
      resolucao: i.resolucao,
    })),
    total,
    pagina: f.pagina,
    porPagina: f.porPagina,
    resumo: Object.fromEntries(porMotivo.map((m) => [m.motivo, m._count._all])) as Record<string, number>,
  };
}

/** Rotinas de uma empresa (opções para o vínculo manual). `somenteCarteiraDe`: D252 — o Fiscal só vincula na carteira dele. */
export async function opcoesVinculo(empresaId: string, competencia?: { ano: number; mes: number }, somenteCarteiraDe?: string) {
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: {
      AND: [
        { empresaId, ...(competencia ? { competencia: { ano: competencia.ano, mes: competencia.mes } } : {}) },
        somenteCarteiraDe ? filtroCarteiraRotina(somenteCarteiraDe) : {},
      ],
    },
    select: { id: true, status: true, competencia: true, empresa: { select: { regime: true } }, tipoRotina: { select: { codigo: true, nome: true, ordem: true } }, rotinaEmpresa: { select: { descricao: true } } },
    orderBy: [{ competencia: { ano: 'desc' } }, { competencia: { mes: 'desc' } }, { tipoRotina: { ordem: 'asc' } }],
    take: 100,
  });
  return rotinas.map((r) => ({
    id: r.id,
    status: r.status,
    competencia: rotuloCompetencia(r.competencia),
    nome: r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome,
    /** D507 — qual lista de "Tipos de entrega" vale para a rotina */
    tributacao: tributacaoDaRotina({ codigoRotina: r.tipoRotina.codigo, regime: r.empresa.regime }),
  }));
}

// ─────────── Ações ───────────

/**
 * O usuário opera o item? (D252) Item de rotina segue a rotina; com empresa e sem rotina, a empresa; sem empresa,
 * o Administrador opera todos (D320; antes, também o Gestor) e o Fiscal só os dos lotes que ele mesmo enviou.
 */
async function podeOperarItem(req: Request, item: { empresaId: string | null; rotinaCompetenciaId: string | null; loteId: string | null }) {
  const usuario = req.auth!.usuario;
  if (item.rotinaCompetenciaId) {
    const rc = await prisma.rotinaCompetencia.findUnique({ where: { id: item.rotinaCompetenciaId }, select: { empresaId: true, responsavelId: true } });
    if (rc) return podeOperarRotina(usuario, rc);
  }
  if (item.empresaId) return podeOperarEmpresa(usuario, item.empresaId);
  if (!restritoACarteira(req)) return true;
  if (!item.loteId) return false;
  const lote = await prisma.loteDocumentos.findUnique({ where: { id: item.loteId }, select: { enviadoPorId: true } });
  return lote?.enviadoPorId === usuario.id;
}

/** Item visível ao usuário (para consulta/download), respeitando a carteira (D252: fora dela, 404). */
export async function carregarVisivel(req: Request, id: string) {
  const item = await prisma.itemConferencia.findUnique({ where: { id } });
  if (!item) throw erro.naoEncontrado('Item não encontrado.');
  if (restritoACarteira(req) && !(await podeOperarItem(req, item))) throw erro.naoEncontrado('Item não encontrado.');
  return item;
}

async function carregarParaOperar(req: Request, id: string) {
  const item = await carregarVisivel(req, id);
  if (!(await podeOperarItem(req, item))) throw erro.proibido('Este item é de uma empresa fora da sua carteira.');
  if (item.status !== 'PENDENTE') throw erro.regra('Este item já foi resolvido.', 'JA_RESOLVIDO');
  return item;
}

async function concluir(req: Request | null, id: string, status: 'VINCULADO' | 'DESCARTADO' | 'REPROCESSADO', resolucao: string, rotinaCompetenciaId?: string | null) {
  const antes = await prisma.itemConferencia.findUnique({ where: { id }, select: { rotinaCompetenciaId: true } });
  const r = await prisma.itemConferencia.updateMany({
    where: { id, status: 'PENDENTE' },
    data: { status, resolucao, resolvidoEm: new Date(), resolvidoPorId: req?.auth?.usuario.id ?? null, ...(rotinaCompetenciaId ? { rotinaCompetenciaId } : {}) },
  });
  if (r.count === 0) throw erro.conflito('O item foi alterado por outra pessoa. Atualize a página.');
  // O item deixou de estar pendente: a evidência das rotinas envolvidas muda
  const rotinas = [...new Set([antes?.rotinaCompetenciaId, rotinaCompetenciaId].filter((x): x is string => !!x))];
  for (const rotinaId of rotinas) await prisma.$transaction((tx) => recalcularEvidencia(tx, rotinaId));
}

export async function descartarItem(req: Request, id: string, motivo: string) {
  const item = await carregarParaOperar(req, id);
  const texto = motivo.trim();
  if (texto.length < 5) throw erro.requisicao('Informe o motivo do descarte (mínimo de 5 caracteres).');
  await concluir(req, id, 'DESCARTADO', texto);
  await auditar({ req, acao: 'conferencia.descartado', entidade: 'ItemConferencia', entidadeId: id, empresaId: item.empresaId, antes: { titulo: item.titulo, motivo: item.motivo }, depois: { motivoDescarte: texto } });
}

export async function vincularItem(req: Request, id: string, rotinaCompetenciaId: string, extras: ExtrasVinculo = {}) {
  const item = await carregarParaOperar(req, id);
  const descricao = await tratador(item.origem).vincular(req, item, rotinaCompetenciaId, extras);
  await concluir(req, id, 'VINCULADO', descricao, rotinaCompetenciaId);
  await auditar({ req, acao: 'conferencia.vinculado', entidade: 'ItemConferencia', entidadeId: id, empresaId: item.empresaId, antes: { titulo: item.titulo }, depois: { rotinaCompetenciaId, descricao } });
  return { resolucao: descricao };
}

export async function reprocessarItem(req: Request, id: string) {
  const item = await carregarParaOperar(req, id);
  const r = await tratador(item.origem).reprocessar(req, item);
  if (r.resolvido) await concluir(req, id, 'REPROCESSADO', r.mensagem, r.rotinaCompetenciaId);
  else await prisma.itemConferencia.update({ where: { id }, data: { mensagem: r.mensagem } });
  await auditar({ req, acao: 'conferencia.reprocessado', entidade: 'ItemConferencia', entidadeId: id, empresaId: item.empresaId, depois: { resolvido: r.resolvido, mensagem: r.mensagem } });
  return r;
}

/** Reprocessa todos os pendentes de uma origem (ex.: depois de cadastrar empresas ou abrir a competência). */
export async function reprocessarPendentes(req: Request, origem: OrigemConferencia) {
  const pendentes = await prisma.itemConferencia.findMany({ where: { status: 'PENDENTE', origem }, select: { id: true, empresaId: true, rotinaCompetenciaId: true, loteId: true }, take: 2000 });
  let resolvidos = 0;
  let ignorados = 0;
  for (const p of pendentes) {
    if (!(await podeOperarItem(req, p))) {
      ignorados++;
      continue;
    }
    const r = await reprocessarItem(req, p.id).catch(() => null);
    if (r?.resolvido) resolvidos++;
  }
  return { avaliados: pendentes.length, resolvidos, pendentes: pendentes.length - resolvidos - ignorados, foraDaCarteira: ignorados };
}
