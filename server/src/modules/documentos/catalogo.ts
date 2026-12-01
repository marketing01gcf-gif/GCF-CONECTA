import { prisma } from '../../lib/prisma';

/** Tipos de documento padrão (criados na inicialização; editáveis pelo administrador). */
export const TIPOS_DOCUMENTO_PADRAO = [
  { nome: 'Extratos bancários', descricao: 'Extratos de todas as contas bancárias do mês (PDF ou OFX).' },
  { nome: 'Relatório de operações interestaduais', descricao: 'Relatório de compras/vendas com outros estados.' },
  { nome: 'Notas fiscais de entrada (XML)', descricao: 'Arquivos XML das notas fiscais de compra.' },
  { nome: 'Notas fiscais de saída (XML)', descricao: 'Arquivos XML das notas fiscais emitidas.' },
  { nome: 'Relatório de faturamento', descricao: 'Faturamento do mês por estabelecimento.' },
  { nome: 'Notas fiscais de serviço', descricao: 'NFS-e emitidas e tomadas no mês.' },
  { nome: 'Comprovantes de pagamento', descricao: 'Comprovantes de guias pagas.' },
  { nome: 'Outro documento', descricao: 'Documento avulso enviado pelo cliente ou solicitado pela equipe.' },
] as const;

export const NOME_OUTRO_DOCUMENTO = 'Outro documento';

/** Documentos sugeridos por tipo de rotina (copiados ao atribuir a rotina a uma empresa). */
export const PADROES_POR_ROTINA: Record<string, { documento: string; obrigatorio: boolean; instrucoes?: string }[]> = {
  SIMPLES_DAS: [
    { documento: 'Extratos bancários', obrigatorio: true, instrucoes: 'Envie os extratos de todas as contas da empresa referentes ao mês.' },
    { documento: 'Relatório de faturamento', obrigatorio: false },
  ],
  DIFAL: [{ documento: 'Relatório de operações interestaduais', obrigatorio: true, instrucoes: 'Informe as compras de outros estados no mês (com CFOP).' }],
  ICMS: [
    { documento: 'Notas fiscais de entrada (XML)', obrigatorio: true },
    { documento: 'Notas fiscais de saída (XML)', obrigatorio: true },
  ],
  ISS: [{ documento: 'Notas fiscais de serviço', obrigatorio: true }],
};

export async function garantirTiposDocumentoPadrao() {
  for (const t of TIPOS_DOCUMENTO_PADRAO) {
    await prisma.tipoDocumento.upsert({ where: { nome: t.nome }, create: { ...t, sistema: true }, update: {} });
  }
  // Padrões por rotina: só cria quando o tipo de rotina ainda não tem nenhum padrão configurado
  const tiposDoc = new Map((await prisma.tipoDocumento.findMany()).map((t) => [t.nome, t.id]));
  for (const [codigo, docs] of Object.entries(PADROES_POR_ROTINA)) {
    const rotina = await prisma.tipoRotina.findUnique({ where: { codigo }, include: { _count: { select: { documentosPadrao: true } } } });
    if (!rotina || rotina._count.documentosPadrao > 0) continue;
    for (const d of docs) {
      const tipoDocumentoId = tiposDoc.get(d.documento);
      if (tipoDocumentoId) {
        await prisma.documentoPadraoRotina.create({ data: { tipoRotinaId: rotina.id, tipoDocumentoId, obrigatorio: d.obrigatorio, instrucoes: d.instrucoes ?? null } });
      }
    }
  }
}
