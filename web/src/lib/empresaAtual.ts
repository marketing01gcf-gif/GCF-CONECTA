// Lembra a última empresa selecionada pelo cliente (apenas conveniência local).
const CHAVE = 'gcf:empresaAtual';

export function lerEmpresaAtual(): string | null {
  try {
    return localStorage.getItem(CHAVE);
  } catch {
    return null;
  }
}

export function salvarEmpresaAtual(id: string) {
  try {
    localStorage.setItem(CHAVE, id);
  } catch {
    /* armazenamento indisponível */
  }
}
