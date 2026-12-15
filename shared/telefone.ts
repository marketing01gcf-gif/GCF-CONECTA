/**
 * D316 — telefone brasileiro com DDD: fixo (10 dígitos, começa com 2 a 5) ou celular (11 dígitos, começa com 9).
 * Vale para o servidor (cadastro e importação) e para a tela (máscara). Guarda-se só os dígitos.
 */

/** DDDs em uso no Brasil (Anatel). */
const DDDS = new Set(
  '11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(' '),
);

export const MENSAGEM_TELEFONE = 'Telefone inválido: informe o DDD e o número, fixo com 8 dígitos ou celular com 9 (ex.: (98) 3222-0000 ou (98) 98888-0000).';

/** Só os dígitos, sem o +55 do Brasil e sem o zero da operadora na frente do DDD. Vazio → null. */
export function normalizarTelefone(valor: string | null | undefined): string | null {
  let d = (valor ?? '').replace(/\D/g, '');
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  if ((d.length === 11 || d.length === 12) && d.startsWith('0')) d = d.slice(1);
  return d || null;
}

/** Confere DDD, tamanho e o primeiro dígito (fixo 2–5, celular 9). Recebe só os dígitos. */
export function telefoneValido(digitos: string): boolean {
  if (!DDDS.has(digitos.slice(0, 2))) return false;
  return /^\d{2}[2-5]\d{7}$/.test(digitos) || /^\d{2}9\d{8}$/.test(digitos);
}

/** "9832220000" → "(98) 3222-0000"; "98988880000" → "(98) 98888-0000". Fora do padrão, devolve como veio. */
export function formatarTelefone(valor?: string | null): string {
  if (!valor) return '—';
  const d = valor.replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return valor;
}

/** Máscara enquanto a pessoa digita ou cola (aceita número com +55). */
export function mascararTelefone(v: string): string {
  const d = (/^\s*\+/.test(v) || v.replace(/\D/g, '').length > 11 ? (normalizarTelefone(v) ?? '') : v.replace(/\D/g, '')).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
