/** Minúsculas e sem acentos — usado nas colunas de busca (portável entre bancos). */
export function normalizarBusca(texto: string | null | undefined): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Termo de busca: normaliza e, se parecer CNPJ, remove a máscara. */
export function termoBusca(texto: string): string {
  const t = normalizarBusca(texto);
  return /^[\d./-]+$/.test(t) ? t.replace(/[^\d]/g, '') : t;
}
