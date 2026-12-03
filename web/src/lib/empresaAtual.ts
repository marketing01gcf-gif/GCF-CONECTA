// Lembra a última empresa selecionada pelo cliente (apenas conveniência local).
import type { EmpresaAcesso } from './tipos';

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

/**
 * Empresa aberta do cliente: a da rota (/empresas/:id/...), senão a última escolhida, senão a única.
 * Só vale se estiver entre os acessos ATUAIS da sessão (vínculo removido: deixa de ser a aberta).
 */
export function escolherEmpresaAtual(empresas: EmpresaAcesso[], idRota?: string | null): EmpresaAcesso | null {
  const id = idRota ?? lerEmpresaAtual();
  return empresas.find((e) => e.id === id) ?? (empresas.length === 1 ? empresas[0] : null);
}

/**
 * Isolamento entre empresas no cache das telas: toda consulta presa a uma empresa usa a
 * convenção de chave [área, recurso, empresaId, ...] — ['cliente', 'dashboard', id, ...] e
 * ['notificacoes', 'contagem', id]. Ao trocar de empresa, as consultas de outra empresa saem
 * do cache (nada da anterior pode reaparecer na tela da nova, nem por um instante).
 */
export function consultaDeOutraEmpresa(chave: readonly unknown[], empresaAberta: string | null): boolean {
  if (chave[0] !== 'cliente' && chave[0] !== 'notificacoes') return false;
  return typeof chave[2] === 'string' && chave[2] !== empresaAberta;
}
