/** D533 — tela "Distribuição": as empresas ativas do escritório, com o grupo e o fiscal de cada uma. */
export interface EmpresaDaDistribuicao {
  id: string;
  numero: string | null;
  razaoSocial: string;
  cnpj: string;
  grupoId: string | null;
  responsavel: { id: string; nome: string } | null;
}

export interface RespostaDistribuicao {
  /** Quem pode receber empresas: os usuários ativos do perfil Fiscal, com quantas empresas ativas cada um tem */
  fiscais: { id: string; nome: string; empresas: number }[];
  /** Só os grupos com empresa ativa */
  grupos: { id: string; numero: number | null; nome: string; responsavel: { id: string; nome: string } | null }[];
  empresas: EmpresaDaDistribuicao[];
}
