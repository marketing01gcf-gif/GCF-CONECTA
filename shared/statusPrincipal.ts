/**
 * Status principal da rotina no painel da equipe (ajustes do supervisor, item 2).
 *
 * Cada linha mostra UM status — o mais importante — nesta prioridade:
 *   Atrasada > Divergência (crítica ou de atenção) > Depende do cliente > Em andamento > Disponível > Concluída.
 * O resto (status interno, etapa, divergência informativa, quantidade de divergências, guia aguardando conferência,
 * documentos pendentes...) continua no sistema: vai para os "detalhes" da linha e para a tela da rotina.
 *
 * A linha da empresa (D328) mostra etiquetas com as contagens ("2 atrasadas", "1 do cliente") e o próximo vencimento.
 */
import type { Gravidade, MotivoAtraso, StatusRotina } from './dominio';
import { diasAte, rotinaEmAberto, urgenciaDaEmpresa } from './urgencia';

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

export interface RotinaParaResumo extends RotinaParaStatus {
  prazoInterno: string | Date | null;
  vencimentoFiscal: string | Date | null;
}

/** D328 — o que a linha da empresa mostra: as contagens viram etiquetas e a data vira "Próximo vencimento". */
export interface ResumoEmpresa {
  /** Rotinas ainda não concluídas */
  abertas: number;
  atrasadas: number;
  /** Rotinas com divergência aberta crítica ou de atenção (a informativa fica nos detalhes) */
  comDivergencia: number;
  /** Rotinas esperando o cliente */
  doCliente: number;
  /** Vencimento mais próximo das rotinas em aberto, em "AAAA-MM-DD" (pode já ter passado) */
  proximoVencimento: string | null;
  /** Dias de hoje até ele (negativo = já passou) */
  dias: number | null;
}

/** `hojeIso` = "AAAA-MM-DD" (data de Brasília). */
export function resumoEmpresa(rotinas: RotinaParaResumo[], hojeIso: string): ResumoEmpresa {
  const { data } = urgenciaDaEmpresa(rotinas.map((r) => ({ ...r, atrasada: !!r.atraso })));
  return {
    abertas: rotinas.filter(rotinaEmAberto).length,
    atrasadas: rotinas.filter((r) => r.atraso).length,
    comDivergencia: rotinas.filter((r) => r.divergenciasAbertas > 0 && (r.divergenciaMaisGrave === 'CRITICA' || r.divergenciaMaisGrave === 'ATENCAO')).length,
    doCliente: rotinas.filter((r) => r.status === 'AGUARDANDO_CLIENTE').length,
    proximoVencimento: data,
    dias: data ? diasAte(data, hojeIso) : null,
  };
}
