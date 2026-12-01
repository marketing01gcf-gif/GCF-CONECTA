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
}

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
      grupo: { select: { id: true, nome: true } },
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

export async function criarEmpresa(req: Request | undefined, dados: DadosEmpresa) {
  const cnpj = normalizarCnpj(dados.cnpj);
  if (!cnpjValido(cnpj)) throw erro.requisicao('CNPJ inválido.');
  if (await prisma.empresa.findUnique({ where: { cnpj } })) throw erro.conflito('Já existe uma empresa com este CNPJ.');
  await validarReferencias(dados);
  const empresa = await prisma.empresa.create({
    data: {
      ...dados,
      cnpj,
      uf: dados.uf.toUpperCase(),
      ativa: dados.ativa ?? true,
      busca: montarBusca({ ...dados, cnpj }),
    },
  });
  await vincularSolicitacoesOrfas(empresa.id, cnpj);
  await auditar({ req, acao: 'empresa.criada', entidade: 'Empresa', entidadeId: empresa.id, empresaId: empresa.id, depois: dados });
  return empresa;
}

export async function atualizarEmpresa(req: Request | undefined, id: string, dados: Partial<DadosEmpresa>) {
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
  const mesclado = { ...atual, ...dados };
  const empresa = await prisma.empresa.update({
    where: { id },
    data: {
      ...dados,
      ...(dados.uf ? { uf: dados.uf.toUpperCase() } : {}),
      busca: montarBusca(mesclado),
    },
  });
  const antes: Record<string, unknown> = {};
  for (const k of Object.keys(dados)) antes[k] = (atual as Record<string, unknown>)[k];
  await auditar({ req, acao: 'empresa.atualizada', entidade: 'Empresa', entidadeId: id, empresaId: id, antes, depois: dados });
  return empresa;
}

// ─────────── Grupos empresariais ───────────

export async function listarGrupos() {
  return prisma.grupoEmpresarial.findMany({
    include: { _count: { select: { empresas: true } } },
    orderBy: { nome: 'asc' },
  });
}

export async function salvarGrupo(req: Request, id: string | null, nome: string, empresaIds?: string[]) {
  const grupo = id
    ? await prisma.grupoEmpresarial.update({ where: { id }, data: { nome } })
    : await prisma.grupoEmpresarial.create({ data: { nome } });
  if (empresaIds) {
    await prisma.$transaction([
      prisma.empresa.updateMany({ where: { grupoId: grupo.id, id: { notIn: empresaIds } }, data: { grupoId: null } }),
      prisma.empresa.updateMany({ where: { id: { in: empresaIds } }, data: { grupoId: grupo.id } }),
    ]);
  }
  await auditar({ req, acao: id ? 'grupo.atualizado' : 'grupo.criado', entidade: 'GrupoEmpresarial', entidadeId: grupo.id, depois: { nome, empresaIds } });
  return grupo;
}

/** Redistribui o responsável fiscal de várias empresas de uma vez. */
export async function redistribuirCarteira(req: Request, empresaIds: string[], responsavelId: string | null) {
  if (responsavelId) await validarReferencias({ responsavelFiscalId: responsavelId });
  const r = await prisma.empresa.updateMany({ where: { id: { in: empresaIds } }, data: { responsavelFiscalId: responsavelId } });
  await auditar({ req, acao: 'carteira.redistribuida', entidade: 'Empresa', depois: { empresaIds, responsavelId, total: r.count } });
  return { atualizadas: r.count };
}
