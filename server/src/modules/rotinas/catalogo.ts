import { prisma } from '../../lib/prisma';

/**
 * Catálogo padrão de tipos de rotina (criado automaticamente na inicialização).
 * Dias padrão são sugestões e podem ser alterados pelo administrador.
 * O portal NÃO calcula impostos — apenas acompanha a rotina e publica arquivos.
 */
export const CATALOGO_PADRAO = [
  { codigo: 'SIMPLES_DAS', nome: 'Simples Nacional / DAS', descricao: 'Apuração mensal do Simples Nacional e emissão do DAS.', diaInicio: 5, diaPrazoInterno: 15, diaVencimento: 20, ajusteDiaUtil: 'POSTERGAR', ordem: 10 },
  { codigo: 'PARCELAMENTO', nome: 'Parcelamento', descricao: 'Emissão mensal da parcela de parcelamentos (Receita Federal, PGFN, Estado ou Município).', diaInicio: 1, diaPrazoInterno: 20, diaVencimento: 28, ajusteDiaUtil: 'ANTECIPAR', ordem: 20 },
  { codigo: 'GUIA_MENSAL', nome: 'Guia mensal', descricao: 'Guias mensais recorrentes.', diaInicio: 1, diaPrazoInterno: 10, diaVencimento: 15, ajusteDiaUtil: 'NENHUM', ordem: 30 },
  { codigo: 'DIFAL', nome: 'DIFAL', descricao: 'Diferencial de alíquota de ICMS em operações interestaduais.', diaInicio: 5, diaPrazoInterno: 12, diaVencimento: 15, ajusteDiaUtil: 'ANTECIPAR', ordem: 40 },
  { codigo: 'ICMS', nome: 'ICMS', descricao: 'Apuração mensal do ICMS.', diaInicio: 5, diaPrazoInterno: 12, diaVencimento: 15, ajusteDiaUtil: 'ANTECIPAR', ordem: 50 },
  { codigo: 'ISS', nome: 'ISS', descricao: 'Apuração mensal do ISS.', diaInicio: 3, diaPrazoInterno: 8, diaVencimento: 10, ajusteDiaUtil: 'POSTERGAR', ordem: 60 },
] as const;

export async function garantirCatalogoPadrao() {
  for (const t of CATALOGO_PADRAO) {
    await prisma.tipoRotina.upsert({ where: { codigo: t.codigo }, create: { ...t, sistema: true }, update: {} });
  }
}
