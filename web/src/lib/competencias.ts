import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import type { CompetenciaResumo } from './tiposRotinas';

export function useCompetencias() {
  return useQuery({ queryKey: ['interno', 'competencias'], queryFn: () => api.get<CompetenciaResumo[]>('/interno/competencias'), staleTime: 60_000 });
}

export function chave(c: { ano: number; mes: number }) {
  return `${c.ano}-${String(c.mes).padStart(2, '0')}`;
}

/** Competência "natural" a abrir: o mês anterior ao atual. */
export function competenciaAnterior(): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function rotuloDeChave(ch: string) {
  const [a, m] = ch.split('-');
  return `${m}/${a}`;
}
