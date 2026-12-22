import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { normalizarBusca } from '../../lib/texto';
import type { AjusteDiaUtil, Periodicidade, Regime } from '../../../../shared/dominio';
import { CODIGO_PARCELAMENTO, ROTULO_MODALIDADE, type ModalidadeParcelamento } from '../../../../shared/documentosApuracao';
import { auditar } from '../auditoria/auditoria.service';
import { exigirResponsavelValido } from '../acesso/acesso.service';
import { copiarPadroes } from '../documentos/configuracao.service';

// ─────────── Catálogo (TipoRotina) ───────────

export interface DadosTipoRotina {
  nome: string;
  descricao?: string | null;
  periodicidade: Periodicidade;
  mesesDefasagem: number;
  diaInicio: number;
  diaPrazoInterno: number;
  diaVencimento: number;
  ajusteDiaUtil: AjusteDiaUtil;
  ativo?: boolean;
  ordem?: number;
}

export async function listarTiposRotina(incluirInativos = true) {
  return prisma.tipoRotina.findMany({
    where: incluirInativos ? {} : { ativo: true },
    include: { _count: { select: { rotinasEmpresa: { where: { ativa: true } } } } },
    orderBy: [{ ordem: 'asc' }, { nome: 'asc' }],
  });
}

export async function criarTipoRotina(req: Request, dados: DadosTipoRotina) {
  const base = normalizarBusca(dados.nome).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'ROTINA';
  let codigo = `OUTRA_${base}`;
  for (let i = 2; await prisma.tipoRotina.findUnique({ where: { codigo } }); i++) codigo = `OUTRA_${base}_${i}`;
  const tipo = await prisma.tipoRotina.create({ data: { ...dados, codigo, sistema: false } });
  await auditar({ req, acao: 'tipo_rotina.criado', entidade: 'TipoRotina', entidadeId: tipo.id, depois: dados });
  return tipo;
}

export async function atualizarTipoRotina(req: Request, id: string, dados: Partial<DadosTipoRotina>) {
  const atual = await prisma.tipoRotina.findUnique({ where: { id } });
  if (!atual) throw erro.naoEncontrado('Tipo de rotina não encontrado.');
  const tipo = await prisma.tipoRotina.update({ where: { id }, data: dados });
  await auditar({ req, acao: 'tipo_rotina.atualizado', entidade: 'TipoRotina', entidadeId: id, antes: atual, depois: dados });
  return tipo;
}

// ─────────── Rotinas por empresa (RotinaEmpresa) ───────────

export interface DadosRotinaEmpresa {
  tipoRotinaId: string;
  descricao?: string | null;
  /** D411 — só no parcelamento */
  modalidade?: ModalidadeParcelamento | null;
  responsavelId?: string | null;
  diaInicio?: number | null;
  diaPrazoInterno?: number | null;
  diaVencimento?: number | null;
  ativa?: boolean;
}

export async function listarRotinasDaEmpresa(empresaId: string) {
  return prisma.rotinaEmpresa.findMany({
    where: { empresaId },
    include: {
      tipoRotina: true,
      responsavel: { select: { id: true, nome: true } },
      _count: { select: { documentosExigidos: { where: { ativo: true } } } },
    },
    orderBy: [{ ativa: 'desc' }, { tipoRotina: { ordem: 'asc' } }],
  });
}

/** D411 — a modalidade só existe no parcelamento e dá o nome dele ("Parcelamento — PGFN") quando ninguém escreve outro. */
function comNomeDaModalidade<T extends Partial<DadosRotinaEmpresa>>(dados: T, codigoDoTipo: string): T {
  if (!dados.modalidade) return dados;
  if (codigoDoTipo !== CODIGO_PARCELAMENTO) throw erro.requisicao('A modalidade é só do parcelamento.');
  return { ...dados, descricao: dados.descricao || ROTULO_MODALIDADE[dados.modalidade] };
}

export async function adicionarRotina(req: Request, empresaId: string, entrada: DadosRotinaEmpresa) {
  const empresa = await prisma.empresa.findUnique({ where: { id: empresaId } });
  if (!empresa) throw erro.naoEncontrado('Empresa não encontrada.');
  const tipo = await prisma.tipoRotina.findUnique({ where: { id: entrada.tipoRotinaId } });
  if (!tipo) throw erro.requisicao('Tipo de rotina inválido.');
  const dados = comNomeDaModalidade(entrada, tipo.codigo);
  if (dados.responsavelId) await exigirResponsavelValido(dados.responsavelId);
  const duplicada = await prisma.rotinaEmpresa.findFirst({
    where: { empresaId, tipoRotinaId: dados.tipoRotinaId, ativa: true, descricao: dados.descricao ?? null },
  });
  if (duplicada) throw erro.conflito('Esta rotina já está ativa para a empresa. Use uma descrição diferente para cadastrar outra do mesmo tipo.');
  const r = await prisma.$transaction(async (tx) => {
    const criada = await tx.rotinaEmpresa.create({ data: { ...dados, empresaId } });
    await copiarPadroes(tx, criada.id, tipo.id);
    return criada;
  });
  await auditar({ req, acao: 'rotina_empresa.criada', entidade: 'RotinaEmpresa', entidadeId: r.id, empresaId, depois: { ...dados, tipo: tipo.nome } });
  return r;
}

export async function atualizarRotinaEmpresa(req: Request, id: string, dados: Partial<DadosRotinaEmpresa>) {
  const encontrada = await prisma.rotinaEmpresa.findUnique({ where: { id }, include: { tipoRotina: { select: { codigo: true } } } });
  if (!encontrada) throw erro.naoEncontrado('Rotina não encontrada.');
  const { tipoRotina, ...atual } = encontrada;
  // D324 — quem já responde pode continuar; um novo responsável precisa ser de quem trabalha nas rotinas
  if (dados.responsavelId && dados.responsavelId !== atual.responsavelId) await exigirResponsavelValido(dados.responsavelId);
  const { tipoRotinaId: _ignorado, ...permitidos } = comNomeDaModalidade(dados, tipoRotina.codigo);
  const r = await prisma.rotinaEmpresa.update({ where: { id }, data: permitidos });
  await auditar({ req, acao: 'rotina_empresa.atualizada', entidade: 'RotinaEmpresa', entidadeId: id, empresaId: atual.empresaId, antes: atual, depois: permitidos });
  return r;
}

/**
 * Atribuição em lote: aplica um tipo de rotina a várias empresas (por regime
 * ou seleção). Empresas que já têm a rotina ativa (sem descrição) são ignoradas.
 */
export async function atribuirEmLote(
  req: Request,
  dados: { tipoRotinaId: string; regime?: Regime | null; empresaIds?: string[] | null; responsavelId?: string | null; usarResponsavelDaEmpresa?: boolean },
) {
  const tipo = await prisma.tipoRotina.findUnique({ where: { id: dados.tipoRotinaId } });
  if (!tipo) throw erro.requisicao('Tipo de rotina inválido.');
  if (!dados.regime && !dados.empresaIds?.length) throw erro.requisicao('Informe um regime ou selecione as empresas.');
  if (dados.responsavelId) await exigirResponsavelValido(dados.responsavelId);

  const where: Prisma.EmpresaWhereInput = {
    ativa: true,
    ...(dados.regime ? { regime: dados.regime } : {}),
    ...(dados.empresaIds?.length ? { id: { in: dados.empresaIds } } : {}),
  };
  const empresas = await prisma.empresa.findMany({
    where,
    select: { id: true, responsavelFiscalId: true, rotinas: { where: { tipoRotinaId: tipo.id, ativa: true, descricao: null }, select: { id: true } } },
  });
  const alvo = empresas.filter((e) => e.rotinas.length === 0);
  for (const e of alvo) {
    await prisma.$transaction(async (tx) => {
      const criada = await tx.rotinaEmpresa.create({
        data: {
          empresaId: e.id,
          tipoRotinaId: tipo.id,
          responsavelId: dados.responsavelId ?? (dados.usarResponsavelDaEmpresa ? e.responsavelFiscalId : null),
        },
      });
      await copiarPadroes(tx, criada.id, tipo.id);
    });
  }
  await auditar({
    req,
    acao: 'rotina_empresa.atribuicao_lote',
    entidade: 'TipoRotina',
    entidadeId: tipo.id,
    depois: { tipo: tipo.nome, regime: dados.regime ?? null, selecionadas: dados.empresaIds?.length ?? null, criadas: alvo.length, jaTinham: empresas.length - alvo.length },
  });
  return { criadas: alvo.length, jaTinham: empresas.length - alvo.length, total: empresas.length };
}
