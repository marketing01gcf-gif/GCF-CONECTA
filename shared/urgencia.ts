/**
 * D328 — urgência da empresa nas listas da equipe (Painel, Gestão, Minhas atividades e Empresas).
 *
 * A ordem padrão é "primeiro o que é mais urgente": empresas com rotina atrasada, depois as que têm rotina em aberto e,
 * por último, as que já concluíram tudo (ou não têm rotina). Em cada faixa, a data mais próxima vem antes — a mesma data
 * que a coluna "Próximo vencimento" mostra, então a ordem da lista sempre bate com o que se lê nela.
 * O servidor usa para ordenar e paginar; a tela, para mostrar a data.
 */
import { STATUS_CONCLUIDOS } from './dominio';

type DataIso = string | Date | null;

export interface RotinaParaUrgencia {
  status: string;
  prazoInterno: DataIso;
  vencimentoFiscal: DataIso;
  /** A rotina está atrasada (regra de motivoAtraso, no servidor) */
  atrasada: boolean;
}

export interface Urgencia {
  /** 0 = tem rotina atrasada; 1 = tem rotina em aberto; 2 = tudo concluído ou sem rotina */
  faixa: 0 | 1 | 2;
  /** Vencimento mais próximo das rotinas em aberto, em "AAAA-MM-DD" (pode já ter passado); null = sem data */
  data: string | null;
}

const dia = (d: DataIso) => (d ? (typeof d === 'string' ? d : d.toISOString()).slice(0, 10) : null);

export const rotinaEmAberto = (r: { status: string }) => !(STATUS_CONCLUIDOS as readonly string[]).includes(r.status);

/** A data que vale para a rotina: o vencimento fiscal ou, sem ele, o prazo interno. */
export const dataDaRotina = (r: { prazoInterno: DataIso; vencimentoFiscal: DataIso }) => dia(r.vencimentoFiscal) ?? dia(r.prazoInterno);

export function urgenciaDaEmpresa(rotinas: RotinaParaUrgencia[]): Urgencia {
  const abertas = rotinas.filter(rotinaEmAberto);
  if (abertas.length === 0) return { faixa: 2, data: null };
  const datas = abertas.map(dataDaRotina).filter((d): d is string => !!d);
  return { faixa: abertas.some((r) => r.atrasada) ? 0 : 1, data: datas.sort()[0] ?? null };
}

/** Mais urgente primeiro; sem data, depois das que têm. Empate: 0 (quem chama desempata pela razão social). */
export function compararUrgencia(a: Urgencia, b: Urgencia): number {
  if (a.faixa !== b.faixa) return a.faixa - b.faixa;
  if (a.data === b.data) return 0;
  if (!a.data) return 1;
  if (!b.data) return -1;
  return a.data < b.data ? -1 : 1;
}

/** Dias de `hojeIso` até `dataIso` (negativo = já passou). As duas em "AAAA-MM-DD". */
export function diasAte(dataIso: string, hojeIso: string): number {
  return Math.round((Date.parse(`${dataIso}T00:00:00Z`) - Date.parse(`${hojeIso}T00:00:00Z`)) / 86_400_000);
}

/** "hoje", "em 2 dias" ou "há 3 dias". */
export function quandoVence(dias: number): string {
  if (dias === 0) return 'hoje';
  const n = Math.abs(dias);
  return `${dias > 0 ? 'em' : 'há'} ${n} ${n === 1 ? 'dia' : 'dias'}`;
}
