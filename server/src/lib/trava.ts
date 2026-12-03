/**
 * Bloco 9 — Trava em memória por chave: operações com a mesma chave rodam uma de cada vez.
 * Usada onde um duplo clique (ou duas pessoas) poderia gravar a mesma coisa duas vezes: a segunda
 * chamada espera a primeira terminar e então encontra o registro já gravado.
 *
 * Vale para UMA instância do Node (o modo de execução do portal: PM2 "fork" com 1 instância, como
 * o rate limit). Ao escalar para várias instâncias, trocar por uma trava no banco/Redis.
 */
const filas = new Map<string, Promise<void>>();

export async function comTrava<T>(chave: string, fn: () => Promise<T>): Promise<T> {
  const anterior = filas.get(chave) ?? Promise.resolve();
  let liberar!: () => void;
  const minha = new Promise<void>((r) => (liberar = r));
  const fila = anterior.then(() => minha);
  filas.set(chave, fila);
  await anterior;
  try {
    return await fn();
  } finally {
    liberar();
    if (filas.get(chave) === fila) filas.delete(chave);
  }
}

/** Janela em que o mesmo arquivo enviado de novo é tratado como clique duplo. */
export const JANELA_DUPLICIDADE_MS = 2 * 60 * 1000;
