import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { normalizarBusca } from '../../lib/texto';
import { cnpjValido, normalizarCnpj } from '../../../../shared/cnpj';
import type { Regime } from '../../../../shared/dominio';
import { auditar } from '../auditoria/auditoria.service';
import { filtroCarteira } from '../acesso/acesso.service';
import { vincularSolicitacoesOrfas } from '../vinculos/vinculos.service';
import { avaliarConflitos, exigirAutorizacaoDivisao, registrarMudancaEmpresa, resumoGrupos, type PedidoDivisao } from './responsabilidade.service';
import { recalcularDatasRecomendadas } from '../preventivo/preventivo.service';
import type { PreferenciaEntrega } from '../../../../shared/dominio';

export interface DadosEmpresa {
  razaoSocial: string;
  nomeFantasia?: string | null;
  cnpj: string;
  regime: Regime;
  uf: string;
  municipio: string;
  inscricaoEstadual?: string | null;
  inscricaoMunicipal?: string | null;
  ativa?: boolean;
  responsavelFiscalId?: string | null;
  grupoId?: string | null;
  /** Bloco 6 — preferência de entrega (antecipa a data recomendada) */
  preferenciaEntregaTipo?: PreferenciaEntrega | null;
  preferenciaEntregaValor?: number | null;
  preferenciaEntregaObservacao?: string | null;
}

/** Valida a combinação tipo/valor da preferência de entrega. Retorna os campos normalizados. */
export function normalizarPreferencia(tipo: string | null | undefined, valor: number | null | undefined) {
  if (!tipo) return { preferenciaEntregaTipo: null, preferenciaEntregaValor: null };
  if (tipo === 'ATE_DIA' && (!valor || valor < 1 || valor > 31)) throw erro.requisicao('Preferência "receber até o dia": informe um dia entre 1 e 31.');
  if (tipo === 'DIAS_ANTES' && (!valor || valor < 1 || valor > 60)) throw erro.requisicao('Preferência "dias antes do vencimento": informe de 1 a 60 dias.');
  return { preferenciaEntregaTipo: tipo as PreferenciaEntrega, preferenciaEntregaValor: tipo === 'PRIMEIRO_DIA_UTIL' ? null : (valor ?? null) };
}

const CAMPOS_PREFERENCIA = ['preferenciaEntregaTipo', 'preferenciaEntregaValor', 'preferenciaEntregaObservacao'] as const;

export function montarBusca(e: { razaoSocial: string; nomeFantasia?: string | null; cnpj: string }) {
  return [normalizarBusca(e.razaoSocial), normalizarBusca(e.nomeFantasia), e.cnpj.toLowerCase()].filter(Boolean).join(' ');
}

/** Filtro de busca por razão social, nome fantasia ou CNPJ (com ou sem máscara). */
export function filtroBuscaEmpresa(busca?: string): Prisma.EmpresaWhereInput {
  if (!busca) return {};
  const t = normalizarBusca(busca);
  const semMascara = normalizarCnpj(busca);
  return {
    OR: [
      { busca: { contains: t } },
      ...(semMascara.length >= 3 && semMascara !== t.toUpperCase() ? [{ cnpj: { contains: semMascara } }] : []),
    ],
  };
}

export async function validarReferencias(dados: Partial<DadosEmpresa>) {
  if (dados.responsavelFiscalId) {
    const r = await prisma.usuario.findFirst({ where: { id: dados.responsavelFiscalId, tipo: 'INTERNO', status: 'ATIVO' } });
    if (!r) throw erro.requisicao('Responsável fiscal inválido.');
  }
  if (dados.grupoId) {
    const g = await prisma.grupoEmpresarial.findUnique({ where: { id: dados.grupoId } });
    if (!g) throw erro.requisicao('Grupo empresarial inválido.');
  }
}

export async function listarEmpresas(
  f: { busca?: string; regime?: string; ativa?: boolean; grupoId?: string; responsavelId?: string; minhaCarteira?: boolean; pagina: number; porPagina: number },
  usuario: { id: string },
  visualizaTudo: boolean,
) {
  const where: Prisma.EmpresaWhereInput = {
    AND: [
      filtroCarteira(usuario.id, visualizaTudo && !f.minhaCarteira),
      filtroBuscaEmpresa(f.busca),
      f.regime ? { regime: f.regime } : {},
      f.ativa !== undefined ? { ativa: f.ativa } : {},
      f.grupoId ? { grupoId: f.grupoId } : {},
      f.responsavelId ? { responsavelFiscalId: f.responsavelId } : {},
    ],
  };
  const [itens, total] = await Promise.all([
    prisma.empresa.findMany({
      where,
      include: {
        grupo: { select: { id: true, nome: true } },
        responsavelFiscal: { select: { id: true, nome: true } },
        _count: { select: { vinculos: { where: { status: 'APROVADO' } } } },
      },
      orderBy: { razaoSocial: 'asc' },
      skip: (f.pagina - 1) * f.porPagina,
      take: f.porPagina,
    }),
    prisma.empresa.count({ where }),
  ]);
  return { itens, total, pagina: f.pagina, porPagina: f.porPagina };
}

export async function obterEmpresa(id: string) {
  const e = await prisma.empresa.findUnique({
    where: { id },
    include: {
      grupo: { select: { id: true, nome: true, responsavelFiscal: { select: { id: true, nome: true } } } },
      responsavelFiscal: { select: { id: true, nome: true, email: true } },
      vinculos: {
        include: { usuario: { select: { id: true, nome: true, email: true, telefone: true, status: true, ultimoAcesso: true } } },
        orderBy: [{ status: 'asc' }, { criadoEm: 'desc' }],
      },
    },
  });
  if (!e) throw erro.naoEncontrado('Empresa não encontrada.');
  return e;
}

/**
 * Cadastro manual. Empresa nova num grupo com responsável, sem responsável informado,
 * herda o responsável do grupo. Responsável diferente do grupo exige divisão autorizada.
 */
export async function criarEmpresa(req: Request | undefined, dados: DadosEmpresa, divisao: PedidoDivisao = {}) {
  const cnpj = normalizarCnpj(dados.cnpj);
  if (!cnpjValido(cnpj)) throw erro.requisicao('CNPJ inválido.');
  if (await prisma.empresa.findUnique({ where: { cnpj } })) throw erro.conflito('Já existe uma empresa com este CNPJ.');
  await validarReferencias(dados);
  if (dados.grupoId && !dados.responsavelFiscalId) {
    const g = await prisma.grupoEmpresarial.findUnique({ where: { id: dados.grupoId }, select: { responsavelFiscalId: true } });
    if (g?.responsavelFiscalId) dados = { ...dados, responsavelFiscalId: g.responsavelFiscalId };
  }
  const conflitos = await avaliarConflitos([
    { empresaId: null, razaoSocial: dados.razaoSocial, responsavelAtualId: null, grupoAtualId: null, novoResponsavelId: dados.responsavelFiscalId ?? null, novoGrupoId: dados.grupoId ?? null },
  ]);
  const motivoDivisao = exigirAutorizacaoDivisao(req, conflitos, divisao);
  const preferencia = normalizarPreferencia(dados.preferenciaEntregaTipo, dados.preferenciaEntregaValor);
  const empresa = await prisma.$transaction(async (tx) => {
    const e = await tx.empresa.create({
      data: {
        ...dados,
        ...preferencia,
        preferenciaAtualizadaEm: preferencia.preferenciaEntregaTipo ? new Date() : null,
        cnpj,
        uf: dados.uf.toUpperCase(),
        ativa: dados.ativa ?? true,
        busca: montarBusca({ ...dados, cnpj }),
      },
    });
    await registrarMudancaEmpresa(tx, req, { empresaId: e.id, anteriorId: null, origem: 'CADASTRO', motivoDivisao });
    return e;
  });
  await vincularSolicitacoesOrfas(empresa.id, cnpj);
  await auditar({ req, acao: 'empresa.criada', entidade: 'Empresa', entidadeId: empresa.id, empresaId: empresa.id, depois: dados });
  return empresa;
}

export async function atualizarEmpresa(req: Request | undefined, id: string, dados: Partial<DadosEmpresa>, divisao: PedidoDivisao = {}) {
  const atual = await prisma.empresa.findUnique({ where: { id } });
  if (!atual) throw erro.naoEncontrado('Empresa não encontrada.');
  if (dados.cnpj !== undefined) {
    const cnpj = normalizarCnpj(dados.cnpj);
    if (!cnpjValido(cnpj)) throw erro.requisicao('CNPJ inválido.');
    if (cnpj !== atual.cnpj && (await prisma.empresa.findUnique({ where: { cnpj } }))) {
      throw erro.conflito('Já existe uma empresa com este CNPJ.');
    }
    dados.cnpj = cnpj;
  }
  await validarReferencias(dados);
  const conflitos = await avaliarConflitos([
    {
      empresaId: id,
      razaoSocial: dados.razaoSocial ?? atual.razaoSocial,
      responsavelAtualId: atual.responsavelFiscalId,
      grupoAtualId: atual.grupoId,
      novoResponsavelId: dados.responsavelFiscalId !== undefined ? dados.responsavelFiscalId : atual.responsavelFiscalId,
      novoGrupoId: dados.grupoId !== undefined ? dados.grupoId : atual.grupoId,
    },
  ]);
  const motivoDivisao = exigirAutorizacaoDivisao(req, conflitos, divisao);
  const mesclado = { ...atual, ...dados };
  // Preferência de entrega (Bloco 6): tipo e valor validados em conjunto
  // (a tela envia o formulário inteiro: só conta o que mudou de fato)
  const mexeuPreferencia = CAMPOS_PREFERENCIA.some((k) => dados[k] !== undefined && (dados[k] ?? null) !== (atual[k] ?? null));
  const mudouLocal =
    (dados.uf !== undefined && dados.uf.toUpperCase() !== atual.uf) || (dados.municipio !== undefined && dados.municipio.trim() !== atual.municipio);
  const preferencia = mexeuPreferencia
    ? {
        ...normalizarPreferencia(mesclado.preferenciaEntregaTipo, mesclado.preferenciaEntregaValor),
        ...(dados.preferenciaEntregaObservacao !== undefined ? { preferenciaEntregaObservacao: dados.preferenciaEntregaObservacao } : {}),
        preferenciaAtualizadaEm: new Date(),
      }
    : {};
  const empresa = await prisma.$transaction(async (tx) => {
    await tx.empresa.update({
      where: { id },
      data: {
        ...dados,
        ...preferencia,
        ...(dados.uf ? { uf: dados.uf.toUpperCase() } : {}),
        busca: montarBusca(mesclado),
      },
    });
    await registrarMudancaEmpresa(tx, req, { empresaId: id, anteriorId: atual.responsavelFiscalId, origem: 'FICHA', motivoDivisao });
    return tx.empresa.findUniqueOrThrow({ where: { id } });
  });
  const antes: Record<string, unknown> = {};
  for (const k of Object.keys(dados)) antes[k] = (atual as Record<string, unknown>)[k];
  await auditar({ req, acao: 'empresa.atualizada', entidade: 'Empresa', entidadeId: id, empresaId: id, antes, depois: dados });
  // Preferência ou localidade (feriados) mudou → recalcula a data recomendada das rotinas ainda não disponibilizadas
  if (mexeuPreferencia || mudouLocal) await recalcularDatasRecomendadas({ empresaId: id });
  return empresa;
}

// ─────────── Grupos empresariais ───────────

export async function listarGrupos(f: { divididos?: boolean } = {}) {
  return resumoGrupos(f);
}

/** Cria/renomeia o grupo e (opcionalmente) define as empresas que fazem parte dele. */
export async function salvarGrupo(req: Request, id: string | null, nome: string, empresaIds?: string[], divisao: PedidoDivisao = {}) {
  let motivoDivisao: string | null = null;
  let anteriores: { id: string; responsavelFiscalId: string | null; grupoId: string | null }[] = [];
  if (id && empresaIds) {
    const entrando = await prisma.empresa.findMany({
      where: { id: { in: empresaIds } },
      select: { id: true, razaoSocial: true, responsavelFiscalId: true, grupoId: true },
    });
    const conflitos = await avaliarConflitos(
      entrando.map((e) => ({ empresaId: e.id, razaoSocial: e.razaoSocial, responsavelAtualId: e.responsavelFiscalId, grupoAtualId: e.grupoId, novoResponsavelId: e.responsavelFiscalId, novoGrupoId: id })),
    );
    motivoDivisao = exigirAutorizacaoDivisao(req, conflitos, divisao);
    anteriores = entrando;
  }
  const grupo = await prisma.$transaction(async (tx) => {
    const g = id ? await tx.grupoEmpresarial.update({ where: { id }, data: { nome } }) : await tx.grupoEmpresarial.create({ data: { nome } });
    if (empresaIds) {
      const saindo = await tx.empresa.findMany({ where: { grupoId: g.id, id: { notIn: empresaIds } }, select: { id: true, responsavelFiscalId: true } });
      await tx.empresa.updateMany({ where: { id: { in: saindo.map((e) => e.id) } }, data: { grupoId: null } });
      await tx.empresa.updateMany({ where: { id: { in: empresaIds } }, data: { grupoId: g.id } });
      for (const e of saindo) await registrarMudancaEmpresa(tx, req, { empresaId: e.id, anteriorId: e.responsavelFiscalId, origem: 'GRUPO' });
      for (const e of anteriores) {
        if (e.grupoId === g.id) continue;
        await registrarMudancaEmpresa(tx, req, { empresaId: e.id, anteriorId: e.responsavelFiscalId, origem: 'GRUPO', motivoDivisao });
      }
    }
    return g;
  });
  await auditar({ req, acao: id ? 'grupo.atualizado' : 'grupo.criado', entidade: 'GrupoEmpresarial', entidadeId: grupo.id, depois: { nome, empresaIds, motivoDivisao } });
  return grupo;
}

/** Redistribui o responsável fiscal de várias empresas de uma vez (com detecção de conflito de grupo). */
export async function redistribuirCarteira(req: Request, empresaIds: string[], responsavelId: string | null, divisao: PedidoDivisao = {}) {
  if (responsavelId) await validarReferencias({ responsavelFiscalId: responsavelId });
  const empresas = await prisma.empresa.findMany({
    where: { id: { in: empresaIds } },
    select: { id: true, razaoSocial: true, responsavelFiscalId: true, grupoId: true },
  });
  const conflitos = await avaliarConflitos(
    empresas.map((e) => ({ empresaId: e.id, razaoSocial: e.razaoSocial, responsavelAtualId: e.responsavelFiscalId, grupoAtualId: e.grupoId, novoResponsavelId: responsavelId, novoGrupoId: e.grupoId })),
  );
  const motivoDivisao = exigirAutorizacaoDivisao(req, conflitos, divisao);
  const emConflito = new Set(conflitos.map((c) => c.empresaId));
  await prisma.$transaction(
    async (tx) => {
      await tx.empresa.updateMany({ where: { id: { in: empresas.map((e) => e.id) } }, data: { responsavelFiscalId: responsavelId } });
      for (const e of empresas) {
        await registrarMudancaEmpresa(tx, req, { empresaId: e.id, anteriorId: e.responsavelFiscalId, origem: 'REDISTRIBUICAO', motivoDivisao: emConflito.has(e.id) ? motivoDivisao : null });
      }
    },
    { timeout: 60_000 },
  );
  await auditar({ req, acao: 'carteira.redistribuida', entidade: 'Empresa', depois: { empresaIds, responsavelId, total: empresas.length, divisoes: emConflito.size, motivoDivisao } });
  return { atualizadas: empresas.length, divisoesAutorizadas: emConflito.size };
}
