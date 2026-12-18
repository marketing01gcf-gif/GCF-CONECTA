import { dataDia, somarDias, ultimoDiaDoMes } from '../../lib/datas';
import { normalizarBusca } from '../../lib/texto';
import type { AbrangenciaFeriado, AlertaVencimento } from '../../../../shared/dominio';

/**
 * Regras PURAS do calendário preventivo (Bloco 6): feriados, dias úteis, data recomendada
 * e alerta de conferência do vencimento. Sem acesso a banco — testáveis isoladamente.
 * Datas "somente dia" = 00:00 UTC (como no restante do sistema).
 */

// ─────────── Feriados ───────────

export interface FeriadoRegra {
  data: Date;
  nome: string;
  abrangencia: AbrangenciaFeriado | string;
  uf: string | null;
  municipio: string | null;
}

export interface LocalEmpresa {
  uf: string;
  municipio: string;
}

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
export function pascoa(ano: number): Date {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return dataDia(ano, mes, dia);
}

/**
 * Feriados nacionais do ano, incluindo os móveis calculados a partir da Páscoa.
 * Carnaval e Corpus Christi são pontos facultativos nacionais (bancos e órgãos costumam não funcionar):
 * entram na lista porque o alerta é só de CONFERÊNCIA; o Administrador pode excluí-los na tela.
 */
export function feriadosNacionais(ano: number): { data: Date; nome: string }[] {
  const p = pascoa(ano);
  return [
    { data: dataDia(ano, 1, 1), nome: 'Confraternização Universal' },
    { data: somarDias(p, -48), nome: 'Carnaval (ponto facultativo)' },
    { data: somarDias(p, -47), nome: 'Carnaval (ponto facultativo)' },
    { data: somarDias(p, -2), nome: 'Sexta-feira Santa (Paixão de Cristo)' },
    { data: dataDia(ano, 4, 21), nome: 'Tiradentes' },
    { data: dataDia(ano, 5, 1), nome: 'Dia do Trabalho' },
    { data: somarDias(p, 60), nome: 'Corpus Christi (ponto facultativo)' },
    { data: dataDia(ano, 9, 7), nome: 'Independência do Brasil' },
    { data: dataDia(ano, 10, 12), nome: 'Nossa Senhora Aparecida' },
    { data: dataDia(ano, 11, 2), nome: 'Finados' },
    { data: dataDia(ano, 11, 15), nome: 'Proclamação da República' },
    { data: dataDia(ano, 11, 20), nome: 'Dia Nacional de Zumbi e da Consciência Negra' },
    { data: dataDia(ano, 12, 25), nome: 'Natal' },
  ].sort((a, b) => a.data.getTime() - b.data.getTime());
}

/** Chave única do feriado (evita cadastrar duas vezes o mesmo feriado na mesma abrangência). */
export function chaveFeriado(f: Pick<FeriadoRegra, 'data' | 'abrangencia' | 'uf' | 'municipio'>): string {
  return [f.data.toISOString().slice(0, 10), f.abrangencia, f.uf ?? '', normalizarBusca(f.municipio ?? '')].join('|');
}

/** O feriado vale para a empresa? Nacional: sempre; estadual: mesma UF; municipal: mesma UF e município. */
export function feriadoSeAplica(f: FeriadoRegra, local: LocalEmpresa | null): boolean {
  if (f.abrangencia === 'NACIONAL') return true;
  if (!local) return false;
  if (f.abrangencia === 'ESTADUAL') return f.uf === local.uf;
  if (f.abrangencia === 'MUNICIPAL') return f.uf === local.uf && normalizarBusca(f.municipio) === normalizarBusca(local.municipio);
  return false;
}

const ehFimDeSemana = (d: Date) => d.getUTCDay() === 0 || d.getUTCDay() === 6;

/** Calendário de dias úteis de UMA empresa (fins de semana + feriados aplicáveis). */
export class CalendarioUtil {
  private readonly porDia = new Map<string, string>();

  constructor(feriados: FeriadoRegra[], local: LocalEmpresa | null) {
    for (const f of feriados) if (feriadoSeAplica(f, local)) this.porDia.set(f.data.toISOString().slice(0, 10), f.nome);
  }

  feriado(d: Date): string | null {
    return this.porDia.get(d.toISOString().slice(0, 10)) ?? null;
  }

  ehDiaUtil(d: Date): boolean {
    return !ehFimDeSemana(d) && !this.feriado(d);
  }

  /** O próprio dia, se útil; senão o dia útil anterior. */
  diaUtilAteh(d: Date): Date {
    let x = d;
    for (let i = 0; i < 15 && !this.ehDiaUtil(x); i++) x = somarDias(x, -1);
    return x;
  }

  /** Primeiro dia útil ESTRITAMENTE depois de `d`. */
  proximoDiaUtilApos(d: Date): Date {
    let x = somarDias(d, 1);
    for (let i = 0; i < 15 && !this.ehDiaUtil(x); i++) x = somarDias(x, 1);
    return x;
  }

  /** Alerta de conferência do vencimento (fim de semana ou feriado). Nunca ajusta a data. */
  alertaVencimento(vencimento: Date | null): AlertaVencimento | null {
    if (!vencimento) return null;
    const feriado = this.feriado(vencimento);
    if (feriado) return { tipo: 'FERIADO', mensagem: `O vencimento cai em feriado (${feriado}). Verifique a regra de antecipação/prorrogação aplicável.` };
    if (ehFimDeSemana(vencimento)) {
      return { tipo: 'FIM_DE_SEMANA', mensagem: `O vencimento cai num ${vencimento.getUTCDay() === 0 ? 'domingo' : 'sábado'}. Verifique a regra de antecipação/prorrogação aplicável.` };
    }
    return null;
  }
}

// ─────────── Data recomendada ───────────

export interface PreferenciaEmpresa {
  tipo: string | null;
  valor: number | null;
}

export interface EntradaDataRecomendada {
  vencimento: Date | null;
  /** Início previsto da apuração (prazo para o cliente enviar documentos) */
  inicioPrevisto: Date | null;
  competencia: { ano: number; mes: number };
}

/**
 * Data recomendada de entrega ao cliente = a MAIS CEDO entre:
 * - regra geral do escritório: `diasRegra` dias antes do vencimento (dia útil, antecipando);
 * - preferência da empresa (se houver):
 *     ATE_DIA            → dia X do mês do vencimento (limitado ao último dia; dia útil, antecipando);
 *     DIAS_ANTES         → N dias antes do vencimento (dia útil, antecipando);
 *     PRIMEIRO_DIA_UTIL  → primeiro dia útil após o início previsto da apuração
 *                          (sem início previsto: primeiro dia útil do mês seguinte à competência).
 * A preferência pode antecipar, nunca atrasar.
 */
export function calcularDataRecomendada(
  e: EntradaDataRecomendada,
  diasRegra: number,
  pref: PreferenciaEmpresa | null,
  cal: CalendarioUtil,
): { data: Date; origem: 'REGRA_GERAL' | 'PREFERENCIA' } | null {
  if (!e.vencimento) return null;
  const regra = cal.diaUtilAteh(somarDias(e.vencimento, -Math.max(0, diasRegra)));
  let preferida: Date | null = null;
  if (pref?.tipo === 'DIAS_ANTES' && pref.valor && pref.valor > 0) {
    preferida = cal.diaUtilAteh(somarDias(e.vencimento, -pref.valor));
  } else if (pref?.tipo === 'ATE_DIA' && pref.valor && pref.valor > 0) {
    const ano = e.vencimento.getUTCFullYear();
    const mes = e.vencimento.getUTCMonth() + 1;
    preferida = cal.diaUtilAteh(dataDia(ano, mes, Math.min(pref.valor, ultimoDiaDoMes(ano, mes))));
  } else if (pref?.tipo === 'PRIMEIRO_DIA_UTIL') {
    const fimDaCompetencia = dataDia(e.competencia.ano, e.competencia.mes, ultimoDiaDoMes(e.competencia.ano, e.competencia.mes));
    preferida = cal.proximoDiaUtilApos(e.inicioPrevisto ?? fimDaCompetencia);
  }
  if (preferida && preferida.getTime() < regra.getTime()) return { data: preferida, origem: 'PREFERENCIA' };
  return { data: regra, origem: 'REGRA_GERAL' };
}

/** Disponibilizada depois do DIA recomendado (o dia recomendado inteiro ainda conta como atendido). */
export function naoAtendeuRecomendada(dataRecomendada: Date | null, diaDaDisponibilizacao: Date): boolean {
  return !!dataRecomendada && diaDaDisponibilizacao.getTime() > dataRecomendada.getTime();
}
