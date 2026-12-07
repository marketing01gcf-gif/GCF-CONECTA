import type { Request } from 'express';
import { prisma, type Tx } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { auditar } from '../auditoria/auditoria.service';
import { NOME_OUTRO_DOCUMENTO } from './catalogo';

// ─────────── Tipos de documento ───────────

export async function listarTiposDocumento() {
  return prisma.tipoDocumento.findMany({ orderBy: [{ ativo: 'desc' }, { nome: 'asc' }] });
}

export async function salvarTipoDocumento(req: Request, id: string | null, dados: { nome: string; descricao?: string | null; ativo?: boolean }) {
  if (id) {
    const atual = await prisma.tipoDocumento.findUnique({ where: { id } });
    if (!atual) throw erro.naoEncontrado('Tipo de documento não encontrado.');
    // "Outro documento" é o tipo do envio avulso do cliente: pode mudar a descrição, não o nome nem ser inativado
    if (atual.nome === NOME_OUTRO_DOCUMENTO && (dados.nome !== atual.nome || dados.ativo === false)) {
      throw erro.regra(`"${NOME_OUTRO_DOCUMENTO}" é usado no envio avulso do cliente: não pode ser renomeado nem inativado.`);
    }
  }
  const duplicado = await prisma.tipoDocumento.findFirst({ where: { nome: dados.nome, ...(id ? { id: { not: id } } : {}) } });
  if (duplicado) throw erro.conflito('Já existe um tipo de documento com este nome.');
  const t = id ? await prisma.tipoDocumento.update({ where: { id }, data: dados }) : await prisma.tipoDocumento.create({ data: dados });
  await auditar({ req, acao: id ? 'tipo_documento.atualizado' : 'tipo_documento.criado', entidade: 'TipoDocumento', entidadeId: t.id, depois: dados });
  return t;
}

// ─────────── Documentos padrão por tipo de rotina ───────────

export async function listarPadroes(tipoRotinaId: string) {
  return prisma.documentoPadraoRotina.findMany({ where: { tipoRotinaId }, include: { tipoDocumento: true }, orderBy: { tipoDocumento: { nome: 'asc' } } });
}

export async function definirPadroes(req: Request, tipoRotinaId: string, itens: { tipoDocumentoId: string; obrigatorio: boolean; instrucoes?: string | null }[]) {
  const tipo = await prisma.tipoRotina.findUnique({ where: { id: tipoRotinaId } });
  if (!tipo) throw erro.naoEncontrado('Tipo de rotina não encontrado.');
  await prisma.$transaction([
    prisma.documentoPadraoRotina.deleteMany({ where: { tipoRotinaId } }),
    ...itens.map((i) => prisma.documentoPadraoRotina.create({ data: { tipoRotinaId, tipoDocumentoId: i.tipoDocumentoId, obrigatorio: i.obrigatorio, instrucoes: i.instrucoes ?? null } })),
  ]);
  await auditar({ req, acao: 'documento_padrao.definido', entidade: 'TipoRotina', entidadeId: tipoRotinaId, depois: { itens } });
  return listarPadroes(tipoRotinaId);
}

/** Copia os documentos padrão do tipo de rotina para uma RotinaEmpresa recém-criada. */
export async function copiarPadroes(tx: Tx, rotinaEmpresaId: string, tipoRotinaId: string) {
  const padroes = await tx.documentoPadraoRotina.findMany({ where: { tipoRotinaId } });
  for (const p of padroes) {
    await tx.documentoExigido.create({ data: { rotinaEmpresaId, tipoDocumentoId: p.tipoDocumentoId, obrigatorio: p.obrigatorio, instrucoes: p.instrucoes } });
  }
  return padroes.length;
}

// ─────────── Documentos exigidos de uma rotina da empresa ───────────

export async function listarExigidos(rotinaEmpresaId: string) {
  return prisma.documentoExigido.findMany({ where: { rotinaEmpresaId }, include: { tipoDocumento: true }, orderBy: [{ ativo: 'desc' }, { tipoDocumento: { nome: 'asc' } }] });
}

export async function adicionarExigido(req: Request, rotinaEmpresaId: string, dados: { tipoDocumentoId: string; obrigatorio: boolean; instrucoes?: string | null }) {
  const re = await prisma.rotinaEmpresa.findUnique({ where: { id: rotinaEmpresaId } });
  if (!re) throw erro.naoEncontrado('Rotina não encontrada.');
  const existente = await prisma.documentoExigido.findUnique({ where: { rotinaEmpresaId_tipoDocumentoId: { rotinaEmpresaId, tipoDocumentoId: dados.tipoDocumentoId } } });
  const d = existente
    ? await prisma.documentoExigido.update({ where: { id: existente.id }, data: { ...dados, ativo: true } })
    : await prisma.documentoExigido.create({ data: { ...dados, rotinaEmpresaId } });
  await auditar({ req, acao: 'documento_exigido.adicionado', entidade: 'DocumentoExigido', entidadeId: d.id, empresaId: re.empresaId, depois: dados });
  return d;
}

export async function atualizarExigido(req: Request, id: string, dados: { obrigatorio?: boolean; instrucoes?: string | null; ativo?: boolean }) {
  const atual = await prisma.documentoExigido.findUnique({ where: { id }, include: { rotinaEmpresa: { select: { empresaId: true } } } });
  if (!atual) throw erro.naoEncontrado('Documento exigido não encontrado.');
  const d = await prisma.documentoExigido.update({ where: { id }, data: dados });
  await auditar({ req, acao: 'documento_exigido.atualizado', entidade: 'DocumentoExigido', entidadeId: id, empresaId: atual.rotinaEmpresa.empresaId, antes: { obrigatorio: atual.obrigatorio, instrucoes: atual.instrucoes, ativo: atual.ativo }, depois: dados });
  return d;
}
