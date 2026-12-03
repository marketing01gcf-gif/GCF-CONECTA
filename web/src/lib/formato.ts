export { formatarCnpj, mascararCnpj, normalizarCnpj, cnpjValido, ocultarCnpj } from '@shared/cnpj';

/** Datas "somente dia" (prazos, vencimentos) — gravadas 00:00 UTC → dd/mm/aaaa */
export function formatarData(valor?: string | Date | null): string {
  if (!valor) return '—';
  const d = typeof valor === 'string' ? new Date(valor) : valor;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' }).format(d);
}

/** Instantes (envios, logins) no fuso do navegador → dd/mm/aaaa hh:mm */
export function formatarDataHora(valor?: string | Date | null): string {
  if (!valor) return '—';
  const d = typeof valor === 'string' ? new Date(valor) : valor;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(d);
}

export function formatarMoeda(centavos?: number | null): string {
  if (centavos === null || centavos === undefined) return '—';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(centavos / 100);
}

/** "1.234,56" ou "1234.56" → centavos */
export function parseMoeda(texto: string): number | null {
  const limpo = texto.replace(/[^\d,.-]/g, '');
  if (!limpo) return null;
  const normalizado = limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo;
  const v = Number(normalizado);
  return Number.isFinite(v) ? Math.round(v * 100) : null;
}

export function formatarTamanho(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export function formatarPercentual(v?: number | null, casas = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `${(v * 100).toFixed(casas).replace('.', ',')}%`;
}

export function formatarDias(v?: number | null): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const n = Math.round(v * 10) / 10;
  return `${String(n).replace('.', ',')} ${n === 1 ? 'dia' : 'dias'}`;
}

export function formatarTelefone(v?: string | null): string {
  if (!v) return '—';
  const d = v.replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return v;
}

export function mascararTelefone(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** Data de hoje (AAAA-MM-DD) no fuso do navegador */
export function hojeIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
