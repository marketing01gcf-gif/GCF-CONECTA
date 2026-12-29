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
export const PADROES_INICIAIS: {
  prefixo: string;
  codigoRotina: string;
  tipoEntrega: TipoEntrega;
  /** D509 — nome do tipo em "Tipos de entrega", quando o prefixo diz qual é (a parcela não diz de que parcelamento é) */
  tipoCadastrado?: string;
  titulo: string;
}[] = [
  { prefixo: 'SN_DAS', codigoRotina: 'SIMPLES_DAS', tipoEntrega: 'GUIA', tipoCadastrado: 'Guia DAS', titulo: 'DAS {competencia}' },
  { prefixo: 'SN_EXTRATO', codigoRotina: 'SIMPLES_DAS', tipoEntrega: 'RELATORIO', tipoCadastrado: 'Extrato', titulo: 'Extrato do Simples Nacional {competencia}' },
  { prefixo: 'SN_RECIBO', codigoRotina: 'SIMPLES_DAS', tipoEntrega: 'RECIBO', tipoCadastrado: 'Recibo', titulo: 'Recibo do PGDAS-D {competencia}' },
  { prefixo: 'SN_DECLARACAO', codigoRotina: 'SIMPLES_DAS', tipoEntrega: 'DECLARACAO', tipoCadastrado: 'Comprovante de declaração', titulo: 'Declaração do PGDAS-D {competencia}' },
  { prefixo: 'PARC_GUIA', codigoRotina: 'PARCELAMENTO', tipoEntrega: 'GUIA', titulo: 'Parcela {competencia}' },
  { prefixo: 'PARC_EXTRATO', codigoRotina: 'PARCELAMENTO', tipoEntrega: 'EXTRATO', tipoCadastrado: 'Extrato do parcelamento', titulo: 'Extrato do parcelamento {competencia}' },
  { prefixo: 'PARC_TERMO', codigoRotina: 'PARCELAMENTO', tipoEntrega: 'TERMO', tipoCadastrado: 'Termo do parcelamento', titulo: 'Termo do parcelamento' },
  { prefixo: 'ICMS_GUIA', codigoRotina: 'ICMS', tipoEntrega: 'GUIA', tipoCadastrado: 'Guia ICMS', titulo: 'Guia de ICMS {competencia}' },
  { prefixo: 'ISS_GUIA', codigoRotina: 'ISS', tipoEntrega: 'GUIA', tipoCadastrado: 'Guia ISS (DAM)', titulo: 'Guia de ISS {competencia}' },
  { prefixo: 'DIFAL_GUIA', codigoRotina: 'DIFAL', tipoEntrega: 'GUIA', tipoCadastrado: 'Guia DIFAL (DARE)', titulo: 'Guia de DIFAL {competencia}' },
  { prefixo: 'PISCOFINS_GUIA', codigoRotina: 'PIS_COFINS', tipoEntrega: 'GUIA', titulo: 'Guia de PIS/Cofins {competencia}' },
  { prefixo: 'IRPJ_GUIA', codigoRotina: 'IRPJ', tipoEntrega: 'GUIA', tipoCadastrado: 'Guia IRPJ', titulo: 'Guia do IRPJ {competencia}' },
  { prefixo: 'CSLL_GUIA', codigoRotina: 'CSLL', tipoEntrega: 'GUIA', tipoCadastrado: 'Guia CSLL', titulo: 'Guia da CSLL {competencia}' },
  { prefixo: 'CBS_GUIA', codigoRotina: 'CBS', tipoEntrega: 'GUIA', tipoCadastrado: 'Guia CBS', titulo: 'Guia da CBS {competencia}' },
  { prefixo: 'IBS_GUIA', codigoRotina: 'IBS', tipoEntrega: 'GUIA', tipoCadastrado: 'Guia IBS', titulo: 'Guia do IBS {competencia}' },
];

/** Cria os padrões iniciais apenas quando ainda não há nenhum (edições do Administrador são preservadas). */
export async function garantirPadroesIniciais() {
  if ((await prisma.padraoNomeDocumento.count()) > 0) return;
  const tipos = new Map((await prisma.tipoRotina.findMany({ select: { id: true, codigo: true } })).map((t) => [t.codigo, t.id]));
  for (const p of PADROES_INICIAIS) {
    const tipoRotinaId = tipos.get(p.codigoRotina);
    if (!tipoRotinaId) continue;
    const tipo = p.tipoCadastrado ? await prisma.tipoDocumentoEntrega.findUnique({ where: { nome: p.tipoCadastrado }, select: { id: true } }) : null;
    await prisma.padraoNomeDocumento.create({ data: { prefixo: p.prefixo, tipoRotinaId, tipoEntrega: p.tipoEntrega, tipoEntregaId: tipo?.id ?? null, titulo: p.titulo } });
  }
}

export function listarPadroes() {
  return prisma.padraoNomeDocumento.findMany({
    include: { tipoRotina: { select: { id: true, nome: true, codigo: true } }, tipoCadastrado: { select: { id: true, nome: true, ativo: true } } },
    orderBy: { prefixo: 'asc' },
  });
}

export interface DadosPadrao {
  prefixo: string;
  tipoRotinaId: string;
  /** Natureza, no formato antigo; com `tipoEntregaId`, vem do tipo escolhido */
  tipoEntrega?: TipoEntrega;
  /** D509 — tipo do cadastro "Tipos de entrega": a guia importada já entra com o nome dele */
  tipoEntregaId?: string | null;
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
  if (dados.tipoEntregaId) {
    const tipo = await prisma.tipoDocumentoEntrega.findUnique({ where: { id: dados.tipoEntregaId }, select: { natureza: true } });
    if (!tipo) throw erro.requisicao('Tipo de entrega inválido.');
    dados.tipoEntrega = tipo.natureza as TipoEntrega;
  } else if (dados.tipoEntrega) {
    dados.tipoEntregaId = null; // formato antigo: só a natureza, sem tipo do cadastro
  } else if (!id) throw erro.requisicao('Escolha o tipo de documento.');
  if (dados.tipoRotinaId && !(await prisma.tipoRotina.findUnique({ where: { id: dados.tipoRotinaId } }))) throw erro.requisicao('Tipo de rotina inválido.');
  if (dados.prefixo) {
    const existente = await prisma.padraoNomeDocumento.findUnique({ where: { prefixo: dados.prefixo } });
    if (existente && existente.id !== id) throw erro.conflito(`Já existe um padrão com o prefixo ${dados.prefixo}.`);
  }
  const antes = id ? await prisma.padraoNomeDocumento.findUnique({ where: { id } }) : null;
  if (id && !antes) throw erro.naoEncontrado('Padrão não encontrado.');
  const p = id
    ? await prisma.padraoNomeDocumento.update({ where: { id }, data: dados })
    : await prisma.padraoNomeDocumento.create({ data: dados as DadosPadrao & { tipoEntrega: TipoEntrega } });
  await auditar({ req, acao: id ? 'padrao_documento.atualizado' : 'padrao_documento.criado', entidade: 'PadraoNomeDocumento', entidadeId: p.id, antes, depois: dados });
  return p;
}
