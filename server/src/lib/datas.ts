import { env } from '../config/env';
import type { AjusteDiaUtil } from '../../../shared/dominio';

// Datas "somente dia" (prazos, vencimentos) são gravadas como 00:00:00 UTC.
// "Hoje" é calculado no fuso da aplicação (America/Fortaleza por padrão).

const MS_DIA = 24 * 60 * 60 * 1000;

export function dataDia(ano: number, mes: number, dia: number): Date {
  return new Date(Date.UTC(ano, mes - 1, dia));
}

export function ultimoDiaDoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

/** Data de hoje (00:00 UTC) segundo o fuso da aplicação. */
export function hoje(agora: Date = new Date()): Date {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: env.TZ_APLICACAO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(agora); // AAAA-MM-DD
  const [a, m, d] = partes.split('-').map(Number);
  return dataDia(a, m, d);
}

export function somarDias(data: Date, dias: number): Date {
  return new Date(data.getTime() + dias * MS_DIA);
}

export function somarMeses(ano: number, mes: number, meses: number): { ano: number; mes: number } {
  const total = ano * 12 + (mes - 1) + meses;
  return { ano: Math.floor(total / 12), mes: (total % 12) + 1 };
}

export function diasEntre(inicio: Date, fim: Date): number {
  return (fim.getTime() - inicio.getTime()) / MS_DIA;
}

/** Ajusta finais de semana (feriados não são considerados — ver DECISOES.md). */
export function ajustarDiaUtil(data: Date, ajuste: AjusteDiaUtil | string): Date {
  if (ajuste === 'NENHUM') return data;
  let d = data;
  const passo = ajuste === 'ANTECIPAR' ? -1 : 1;
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d = somarDias(d, passo);
  return d;
}

/**
 * Data de um dia do mês `mesesDepois` meses após a competência,
 * limitado ao último dia do mês (ex.: dia 31 em fevereiro → 28/29).
 */
export function diaAposCompetencia(ano: number, mes: number, dia: number, mesesDepois: number): Date {
  const alvo = somarMeses(ano, mes, mesesDepois);
  return dataDia(alvo.ano, alvo.mes, Math.min(dia, ultimoDiaDoMes(alvo.ano, alvo.mes)));
}

/** dd/mm/aaaa (para e-mails e CSV) */
export function formatarData(d: Date | null | undefined): string {
  if (!d) return '';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' }).format(d);
}

export function formatarDataHora(d: Date | null | undefined): string {
  if (!d) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: env.TZ_APLICACAO,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(d);
}

/** Instante (UTC) da meia-noite local do dia informado, no fuso da aplicação. */
export function inicioDiaLocal(dia: Date): Date {
  const nome =
    new Intl.DateTimeFormat('en-US', { timeZone: env.TZ_APLICACAO, timeZoneName: 'longOffset' })
      .formatToParts(dia)
      .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(nome);
  const offsetMin = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
  return new Date(dia.getTime() - offsetMin * 60000);
}

/** Converte "AAAA-MM-DD" em Date (00:00 UTC) */
export function parseDataDia(valor: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (!m) return null;
  const d = dataDia(Number(m[1]), Number(m[2]), Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}
