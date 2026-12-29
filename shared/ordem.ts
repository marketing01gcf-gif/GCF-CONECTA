/**
 * D550 — a ordem das empresas e dos grupos nas listas da equipe: sempre crescente pelo número, em ordem numérica
 * (2 antes de 10, G2 antes de G10). Quem ainda não tem número vem depois, pelo nome.
 */
const comparar = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true }).compare;

const semNumeroDepois = (a: unknown, b: unknown) => Number(!a) - Number(!b);

export interface EmpresaNaOrdem {
  numero?: string | null;
  razaoSocial: string;
}

/** O número da empresa é um texto ("12", "12-A"): a comparação lê os números dentro dele. */
export const compararEmpresas = (a: EmpresaNaOrdem, b: EmpresaNaOrdem): number =>
  semNumeroDepois(a.numero, b.numero) || comparar(a.numero ?? '', b.numero ?? '') || compararPeloNome(a, b);

export const compararPeloNome = (a: EmpresaNaOrdem, b: EmpresaNaOrdem): number => comparar(a.razaoSocial, b.razaoSocial);

export const compararGrupos = (a: { nome: string; numero?: number | null }, b: { nome: string; numero?: number | null }): number =>
  semNumeroDepois(a.numero, b.numero) || (a.numero ?? 0) - (b.numero ?? 0) || comparar(a.nome, b.nome);

/** Quem vê todas as empresas começa pela ordem do número; o Fiscal, na carteira dele, pelo mais urgente (D328). */
export const ordemPadraoDasEmpresas = (veTodas: boolean) => (veTodas ? 'numero' : 'urgencia');
