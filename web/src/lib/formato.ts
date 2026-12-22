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

/**
 * D340 — há quanto tempo, em dias de calendário no fuso do navegador: "hoje", "ontem", "há 2 dias", "há 1 mês"...
 * A data completa vai junto, no `title` de quem usa.
 */
export function formatarHaQuanto(valor?: string | Date | null, agora: Date = new Date()): string {
  if (!valor) return '—';
  const d = typeof valor === 'string' ? new Date(valor) : valor;
  if (Number.isNaN(d.getTime())) return '—';
  const dia = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const dias = Math.round((dia(agora) - dia(d)) / 86_400_000);
  if (dias <= 0) return 'hoje';
  if (dias === 1) return 'ontem';
  if (dias < 30) return `há ${dias} dias`;
  const meses = Math.floor(dias / 30);
  if (meses < 12) return `há ${meses} ${meses === 1 ? 'mês' : 'meses'}`;
  const anos = Math.floor(dias / 365);
  return `há ${anos} ${anos === 1 ? 'ano' : 'anos'}`;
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

export { formatarTelefone, mascararTelefone } from '@shared/telefone';

/** Data de hoje (AAAA-MM-DD) no fuso do navegador */
export function hojeIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "Ana Maria Souza" → "AS" */
export function iniciais(nome: string) {
  // Só palavras que começam com letra: "Renata (Alfa)" → "R"
  const partes = nome.trim().split(/\s+/).filter((p) => /^\p{L}/u.test(p));
  if (!partes.length) return '';
  return `${partes[0][0]}${partes.length > 1 ? partes[partes.length - 1][0] : ''}`.toUpperCase();
}
