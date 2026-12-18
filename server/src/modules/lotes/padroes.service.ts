import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import type { TipoEntrega } from '../../../../shared/dominio';
import { auditar } from '../auditoria/auditoria.service';

/**
 * Padrões de nome para a importação em lote (Bloco 4.2): prefixo → tipo de rotina + tipo de documento.
 * Nome esperado: PREFIXO_CNPJ_AAAA-MM.pdf (ex.: SN_DAS_12345678000199_2026-10.pdf).
 * O caminho (ex.: /Fiscal/Simples Nacional/2026/10/12345678000199/) também é usado para conferir.
 */
export const PADROES_INICIAIS: { prefixo: string; codigoRotina: string; tipoEntrega: TipoEntrega; titulo: string }[] = [
  { prefixo: 'SN_DAS', codigoRotina: 'SIMPLES_DAS', tipoEntrega: 'GUIA', titulo: 'DAS {competencia}' },
  { prefixo: 'SN_EXTRATO', codigoRotina: 'SIMPLES_DAS', tipoEntrega: 'RELATORIO', titulo: 'Extrato do Simples Nacional {competencia}' },
  { prefixo: 'SN_RECIBO', codigoRotina: 'SIMPLES_DAS', tipoEntrega: 'RECIBO', titulo: 'Recibo do PGDAS-D {competencia}' },
  { prefixo: 'PARC_GUIA', codigoRotina: 'PARCELAMENTO', tipoEntrega: 'GUIA', titulo: 'Parcela {competencia}' },
  { prefixo: 'ICMS_GUIA', codigoRotina: 'ICMS', tipoEntrega: 'GUIA', titulo: 'Guia de ICMS {competencia}' },
  { prefixo: 'ISS_GUIA', codigoRotina: 'ISS', tipoEntrega: 'GUIA', titulo: 'Guia de ISS {competencia}' },
  { prefixo: 'DIFAL_GUIA', codigoRotina: 'DIFAL', tipoEntrega: 'GUIA', titulo: 'Guia de DIFAL {competencia}' },
];

/** Cria os padrões iniciais apenas quando ainda não há nenhum (edições do Administrador são preservadas). */
export async function garantirPadroesIniciais() {
  if ((await prisma.padraoNomeDocumento.count()) > 0) return;
  const tipos = new Map((await prisma.tipoRotina.findMany({ select: { id: true, codigo: true } })).map((t) => [t.codigo, t.id]));
  for (const p of PADROES_INICIAIS) {
    const tipoRotinaId = tipos.get(p.codigoRotina);
    if (!tipoRotinaId) continue;
    await prisma.padraoNomeDocumento.create({ data: { prefixo: p.prefixo, tipoRotinaId, tipoEntrega: p.tipoEntrega, titulo: p.titulo } });
  }
}

export function listarPadroes() {
  return prisma.padraoNomeDocumento.findMany({ include: { tipoRotina: { select: { id: true, nome: true, codigo: true } } }, orderBy: { prefixo: 'asc' } });
}

export interface DadosPadrao {
  prefixo: string;
  tipoRotinaId: string;
  tipoEntrega: TipoEntrega;
  titulo?: string | null;
  ativo?: boolean;
}

function normalizarPrefixo(p: string) {
  const n = p.trim().toUpperCase().replace(/\s+/g, '_');
  if (!/^[A-Z0-9]+(?:_[A-Z0-9]+)*$/.test(n)) throw erro.requisicao('Prefixo inválido: use letras, números e "_" (ex.: SN_DAS).');
  return n;
}

export async function salvarPadrao(req: Request, id: string | null, d: Partial<DadosPadrao>) {
  const dados = { ...d, ...(d.prefixo !== undefined ? { prefixo: normalizarPrefixo(d.prefixo) } : {}) };
  if (dados.tipoRotinaId && !(await prisma.tipoRotina.findUnique({ where: { id: dados.tipoRotinaId } }))) throw erro.requisicao('Tipo de rotina inválido.');
  if (dados.prefixo) {
    const existente = await prisma.padraoNomeDocumento.findUnique({ where: { prefixo: dados.prefixo } });
    if (existente && existente.id !== id) throw erro.conflito(`Já existe um padrão com o prefixo ${dados.prefixo}.`);
  }
  const antes = id ? await prisma.padraoNomeDocumento.findUnique({ where: { id } }) : null;
  if (id && !antes) throw erro.naoEncontrado('Padrão não encontrado.');
  const p = id
    ? await prisma.padraoNomeDocumento.update({ where: { id }, data: dados })
    : await prisma.padraoNomeDocumento.create({ data: dados as DadosPadrao });
  await auditar({ req, acao: id ? 'padrao_documento.atualizado' : 'padrao_documento.criado', entidade: 'PadraoNomeDocumento', entidadeId: p.id, antes, depois: dados });
  return p;
}
