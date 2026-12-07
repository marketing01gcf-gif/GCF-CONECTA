/**
 * Status principal da rotina no painel da equipe (ajustes do supervisor, item 2).
 *
 * Cada linha mostra UM status — o mais importante — nesta prioridade:
 *   Atrasada > Divergência (crítica ou de atenção) > Depende do cliente > Em andamento > Disponível > Concluída.
 * O resto (status interno, etapa, divergência informativa, quantidade de divergências, guia aguardando conferência,
 * documentos pendentes...) continua no sistema: vai para os "detalhes" da linha e para a tela da rotina.
 *
 * A linha da empresa (painel agrupado) mostra um único alerta resumido: "2 rotinas · 1 pendente do cliente · vence 10/12".
 */
import { STATUS_CONCLUIDOS, type Gravidade, type MotivoAtraso, type StatusRotina } from './dominio';

export const STATUS_PRINCIPAIS = ['ATRASADA', 'DIVERGENCIA', 'DEPENDE_CLIENTE', 'EM_ANDAMENTO', 'DISPONIVEL', 'CONCLUIDA'] as const;
export type ChaveStatusPrincipal = (typeof STATUS_PRINCIPAIS)[number];

/** Cor do selo (mesmos nomes do componente Badge da web). */
export type CorStatusPrincipal = 'vermelho' | 'ambar' | 'indigo' | 'cinza' | 'azul' | 'verde';

export interface StatusPrincipal {
  chave: ChaveStatusPrincipal;
  rotulo: string;
  cor: CorStatusPrincipal;
}

export interface RotinaParaStatus {
  status: StatusRotina | string;
  atraso: MotivoAtraso | null;
  divergenciasAbertas: number;
  divergenciaMaisGrave: Gravidade | null;
}

/** O status mais importante da rotina (um só). Divergência só informativa não passa na frente: vai para os detalhes. */
export function statusPrincipal(r: RotinaParaStatus): StatusPrincipal {
  if (r.atraso) return { chave: 'ATRASADA', rotulo: 'Atrasada', cor: 'vermelho' };
  if (r.divergenciasAbertas > 0 && r.divergenciaMaisGrave === 'CRITICA') return { chave: 'DIVERGENCIA', rotulo: 'Divergência crítica', cor: 'vermelho' };
  if (r.divergenciasAbertas > 0 && r.divergenciaMaisGrave === 'ATENCAO') return { chave: 'DIVERGENCIA', rotulo: 'Divergência', cor: 'ambar' };
  if (r.status === 'AGUARDANDO_CLIENTE') return { chave: 'DEPENDE_CLIENTE', rotulo: 'Depende do cliente', cor: 'ambar' };
  if (r.status === 'PROGRAMADO') return { chave: 'EM_ANDAMENTO', rotulo: 'Programada', cor: 'cinza' };
  if (r.status === 'DOCUMENTOS_EM_ANALISE' || r.status === 'EM_ANDAMENTO') return { chave: 'EM_ANDAMENTO', rotulo: 'Em andamento', cor: 'indigo' };
  if (r.status === 'DISPONIVEL') return { chave: 'DISPONIVEL', rotulo: 'Disponível', cor: 'azul' };
  return { chave: 'CONCLUIDA', rotulo: 'Concluída', cor: 'verde' };
}

const ORDEM = new Map(STATUS_PRINCIPAIS.map((c, i) => [c, i]));

/** Compara dois status principais pela prioridade (o mais importante primeiro). */
export function compararStatusPrincipal(a: ChaveStatusPrincipal, b: ChaveStatusPrincipal) {
  return (ORDEM.get(a) ?? 99) - (ORDEM.get(b) ?? 99);
}

export interface RotinaParaResumo extends RotinaParaStatus {
  prazoInterno: string | Date | null;
  vencimentoFiscal: string | Date | null;
}

export interface ResumoEmpresa {
  /** O status mais importante entre as rotinas da empresa (dá a cor do alerta) */
  pior: StatusPrincipal;
  /** "2 rotinas · 1 pendente do cliente · vence 10/12" */
  texto: string;
  rotinas: number;
  atrasadas: number;
  comDivergencia: number;
  pendentesCliente: number;
  /** Próximo vencimento fiscal (ou prazo interno, se não houver vencimento) das rotinas ainda não concluídas, de hoje em diante */
  proximaData: string | null;
}

const dia = (d: string | Date | null) => (d ? (typeof d === 'string' ? d : d.toISOString()).slice(0, 10) : null);
/** "2026-12-10" → "10/12" */
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Alerta resumido da linha da empresa. `hojeIso` = "AAAA-MM-DD" (data de Brasília). */
export function resumoEmpresa(rotinas: RotinaParaResumo[], hojeIso: string): ResumoEmpresa {
  const status = rotinas.map(statusPrincipal);
  const pior = [...status].sort((a, b) => compararStatusPrincipal(a.chave, b.chave))[0] ?? { chave: 'CONCLUIDA', rotulo: 'Concluída', cor: 'verde' };
  const atrasadas = status.filter((s) => s.chave === 'ATRASADA').length;
  const comDivergencia = rotinas.filter((r) => r.divergenciasAbertas > 0 && (r.divergenciaMaisGrave === 'CRITICA' || r.divergenciaMaisGrave === 'ATENCAO')).length;
  const pendentesCliente = rotinas.filter((r) => r.status === 'AGUARDANDO_CLIENTE').length;
  const abertas = rotinas.filter((r) => !(STATUS_CONCLUIDOS as readonly string[]).includes(r.status));
  const futuras = abertas.map((r) => dia(r.vencimentoFiscal) ?? dia(r.prazoInterno)).filter((d): d is string => !!d && d >= hojeIso);
  const proximaData = futuras.sort()[0] ?? null;

  const partes = [plural(rotinas.length, 'rotina', 'rotinas')];
  if (atrasadas) partes.push(plural(atrasadas, 'atrasada', 'atrasadas'));
  if (comDivergencia) partes.push(`${comDivergencia} com divergência`);
  if (pendentesCliente) partes.push(plural(pendentesCliente, 'pendente do cliente', 'pendentes do cliente'));
  if (proximaData) partes.push(`vence ${diaMes(proximaData)}`);
  else if (abertas.length === 0 && rotinas.length > 0) partes.push('tudo concluído');
  return { pior, texto: partes.join(' · '), rotinas: rotinas.length, atrasadas, comDivergencia, pendentesCliente, proximaData };
}
