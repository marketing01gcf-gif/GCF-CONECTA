// Validação de CNPJ com dígito verificador.
//
// Suporta o CNPJ numérico tradicional e o CNPJ ALFANUMÉRICO (IN RFB nº 2.229/2024,
// emitido a partir de julho/2026): as 12 primeiras posições podem conter letras
// maiúsculas (A–Z) e dígitos; os 2 dígitos verificadores continuam numéricos.
// O valor de cada caractere no cálculo é (código ASCII − 48), o que mantém o
// resultado idêntico ao algoritmo antigo para CNPJs só com números.

const PESOS_DV1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const PESOS_DV2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

/** Remove máscara e espaços; converte letras para maiúsculas. */
export function normalizarCnpj(valor: string): string {
  return (valor ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
}

function valorCaractere(c: string): number {
  return c.charCodeAt(0) - 48;
}

function calcularDigito(base: string, pesos: number[]): number {
  let soma = 0;
  for (let i = 0; i < pesos.length; i++) soma += valorCaractere(base[i]) * pesos[i];
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** Calcula os 2 dígitos verificadores para uma base de 12 caracteres. */
export function calcularDigitosCnpj(base12: string): string {
  const base = normalizarCnpj(base12);
  if (!/^[0-9A-Z]{12}$/.test(base)) throw new Error('Base de CNPJ inválida');
  const dv1 = calcularDigito(base, PESOS_DV1);
  const dv2 = calcularDigito(base + dv1, PESOS_DV2);
  return `${dv1}${dv2}`;
}

export function cnpjValido(valor: string): boolean {
  const cnpj = normalizarCnpj(valor);
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj)) return false;
  // Rejeita sequências repetidas (00000000000000, 11111111111111…)
  if (/^(.)\1{13}$/.test(cnpj)) return false;
  return calcularDigitosCnpj(cnpj.slice(0, 12)) === cnpj.slice(12);
}

/** "12345678000195" → "12.345.678/0001-95" */
export function formatarCnpj(valor: string): string {
  const c = normalizarCnpj(valor);
  if (c.length !== 14) return valor;
  return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;
}

/**
 * CNPJ OCULTO para mensagens, avisos e auditoria: só os 2 primeiros e os 2 últimos dígitos
 * aparecem; os demais viram asteriscos (ex.: 12345678000195 vira 12.(asteriscos)-95, ver o teste).
 * Mesmo formato do `npm run das:diagnostico`.
 */
export function ocultarCnpj(valor: string): string {
  const c = normalizarCnpj(valor);
  if (c.length < 4) return '**';
  return `${c.slice(0, 2)}.***.***/****-${c.slice(-2)}`;
}

/** Máscara progressiva para campos de digitação. */
export function mascararCnpj(valor: string): string {
  const c = normalizarCnpj(valor).slice(0, 14);
  let r = c.slice(0, 2);
  if (c.length > 2) r += '.' + c.slice(2, 5);
  if (c.length > 5) r += '.' + c.slice(5, 8);
  if (c.length > 8) r += '/' + c.slice(8, 12);
  if (c.length > 12) r += '-' + c.slice(12, 14);
  return r;
}
