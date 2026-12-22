import { prisma } from '../../lib/prisma';

/**
 * Catálogo padrão de tipos de rotina (criado automaticamente na inicialização).
 * Dias padrão são sugestões e podem ser alterados pelo administrador.
 * O portal NÃO calcula impostos — apenas acompanha a rotina e publica arquivos.
 * Vencimentos conferidos na legislação (D410): docs/DOCUMENTOS_POR_TRIBUTACAO.md. Dia 31 + ANTECIPAR = último dia útil do mês.
 */
export const CATALOGO_PADRAO = [
  { codigo: 'SIMPLES_DAS', nome: 'Simples Nacional / DAS', descricao: 'Apuração mensal do Simples Nacional e emissão do DAS.', diaInicio: 5, diaPrazoInterno: 15, diaVencimento: 20, ajusteDiaUtil: 'POSTERGAR', ordem: 10 },
  { codigo: 'PARCELAMENTO', nome: 'Parcelamento', descricao: 'Emissão mensal da parcela de parcelamentos (Receita Federal, PGFN, Estado ou Município).', diaInicio: 1, diaPrazoInterno: 20, diaVencimento: 31, ajusteDiaUtil: 'ANTECIPAR', ordem: 20 },
  { codigo: 'GUIA_MENSAL', nome: 'Guia mensal', descricao: 'Guias mensais recorrentes.', diaInicio: 1, diaPrazoInterno: 10, diaVencimento: 15, ajusteDiaUtil: 'NENHUM', ordem: 30 },
  { codigo: 'DIFAL', nome: 'DIFAL', descricao: 'Diferencial de alíquota de ICMS em operações interestaduais.', diaInicio: 5, diaPrazoInterno: 12, diaVencimento: 15, ajusteDiaUtil: 'ANTECIPAR', ordem: 40 },
  { codigo: 'ICMS', nome: 'ICMS', descricao: 'Apuração mensal do ICMS.', diaInicio: 5, diaPrazoInterno: 12, diaVencimento: 20, ajusteDiaUtil: 'POSTERGAR', ordem: 50 },
  { codigo: 'ISS', nome: 'ISS', descricao: 'Apuração mensal do ISS.', diaInicio: 3, diaPrazoInterno: 8, diaVencimento: 12, ajusteDiaUtil: 'POSTERGAR', ordem: 60 },
  { codigo: 'PIS_COFINS', nome: 'PIS/Cofins', descricao: 'Apuração mensal do PIS e da Cofins. Última competência: 12/2026.', diaInicio: 5, diaPrazoInterno: 18, diaVencimento: 25, ajusteDiaUtil: 'ANTECIPAR', ordem: 70 },
  { codigo: 'IRPJ', nome: 'IRPJ', descricao: 'Imposto de renda da empresa, por trimestre.', periodicidade: 'TRIMESTRAL', diaInicio: 5, diaPrazoInterno: 22, diaVencimento: 31, ajusteDiaUtil: 'ANTECIPAR', ordem: 80 },
  { codigo: 'CSLL', nome: 'CSLL', descricao: 'Contribuição social sobre o lucro, por trimestre.', periodicidade: 'TRIMESTRAL', diaInicio: 5, diaPrazoInterno: 22, diaVencimento: 31, ajusteDiaUtil: 'ANTECIPAR', ordem: 81 },
  { codigo: 'IRPJ_ESTIMATIVA', nome: 'IRPJ por estimativa', descricao: 'Lucro Real anual: imposto de renda pago todo mês.', diaInicio: 5, diaPrazoInterno: 22, diaVencimento: 31, ajusteDiaUtil: 'ANTECIPAR', ordem: 82 },
  { codigo: 'CSLL_ESTIMATIVA', nome: 'CSLL por estimativa', descricao: 'Lucro Real anual: contribuição social paga todo mês.', diaInicio: 5, diaPrazoInterno: 22, diaVencimento: 31, ajusteDiaUtil: 'ANTECIPAR', ordem: 83 },
  { codigo: 'CBS', nome: 'CBS', descricao: 'Contribuição que substitui o PIS e a Cofins a partir da competência 01/2027.', diaInicio: 5, diaPrazoInterno: 22, diaVencimento: 31, ajusteDiaUtil: 'ANTECIPAR', ordem: 90 },
  { codigo: 'IBS', nome: 'IBS', descricao: 'Imposto novo, dos estados e municípios, a partir da competência 01/2027.', diaInicio: 5, diaPrazoInterno: 22, diaVencimento: 31, ajusteDiaUtil: 'ANTECIPAR', ordem: 91 },
] as const;

export async function garantirCatalogoPadrao() {
  for (const t of CATALOGO_PADRAO) {
    await prisma.tipoRotina.upsert({ where: { codigo: t.codigo }, create: { ...t, sistema: true }, update: {} });
  }
}
