/**
 * Abas da tela única "Importar" (documentos, demandas, sem movimento e empresas). Fica num módulo pequeno porque o
 * menu lateral também precisa saber se o perfil vê a tela (sem carregar o código das importações).
 */
export const ABAS_IMPORTAR = ['documentos', 'demandas', 'sem-movimento', 'empresas'] as const;
export type AbaImportar = (typeof ABAS_IMPORTAR)[number];

export const ROTULO_ABA_IMPORTAR: Record<AbaImportar, string> = {
  documentos: 'Documentos',
  demandas: 'Demandas do gestor atual',
  'sem-movimento': 'Sem movimento',
  empresas: 'Empresas',
};

/** As mesmas capacidades que o servidor exige em cada importação. */
export function abasImportarPermitidas(tem: (cap: string) => boolean): AbaImportar[] {
  const abas: AbaImportar[] = [];
  if (tem('lote.importar')) abas.push('documentos');
  if (tem('demanda.importar')) abas.push('demandas', 'sem-movimento');
  if (tem('empresa.importar') && tem('empresa.gerenciar')) abas.push('empresas');
  return abas;
}
