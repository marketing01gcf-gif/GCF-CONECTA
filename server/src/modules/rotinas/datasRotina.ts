import type { RotinaEmpresa, TipoRotina } from '@prisma/client';
import { ajustarDiaUtil, dataDia, diaAposCompetencia } from '../../lib/datas';
import { vencimentoEspecial } from '../../../../shared/documentosApuracao';
import type { CalendarioUtil } from '../preventivo/regras';

export function aplicaNoMes(periodicidade: string, mes: number): boolean {
  if (periodicidade === 'TRIMESTRAL') return mes % 3 === 0;
  if (periodicidade === 'ANUAL') return mes === 12;
  return true;
}

/**
 * Datas da rotina numa competência. Os dias da RotinaEmpresa sobrescrevem os do tipo.
 * - início previsto (= prazo para o cliente enviar documentos): fim de semana → próximo dia útil;
 * - prazo interno: fim de semana → dia útil anterior (mais seguro);
 * - vencimento fiscal: conforme o ajuste configurado no tipo de rotina.
 * Feriado (D410, muda a D119): com o calendário da empresa, o vencimento que se ANTECIPA em dia não útil também se antecipa
 * no feriado. O que se prorroga não anda sozinho no feriado: fica o alerta de conferência do Bloco 6, porque adiar por
 * engano custa multa.
 */
export function calcularDatas(
  tipo: Pick<TipoRotina, 'mesesDefasagem' | 'diaInicio' | 'diaPrazoInterno' | 'diaVencimento' | 'ajusteDiaUtil'> & { codigo?: string },
  re: Pick<RotinaEmpresa, 'diaInicio' | 'diaPrazoInterno' | 'diaVencimento'>,
  ano: number,
  mes: number,
  calendario?: CalendarioUtil,
) {
  const d = (dia: number) => diaAposCompetencia(ano, mes, dia, tipo.mesesDefasagem);
  const especial = re.diaVencimento ? null : vencimentoEspecial(tipo.codigo, { ano, mes });
  const vencimento = ajustarDiaUtil(especial ? dataDia(especial.ano, especial.mes, especial.dia) : d(re.diaVencimento ?? tipo.diaVencimento), tipo.ajusteDiaUtil);
  return {
    inicioPrevisto: ajustarDiaUtil(d(re.diaInicio ?? tipo.diaInicio), 'POSTERGAR'),
    prazoInterno: ajustarDiaUtil(d(re.diaPrazoInterno ?? tipo.diaPrazoInterno), 'ANTECIPAR'),
    vencimentoFiscal: calendario && tipo.ajusteDiaUtil === 'ANTECIPAR' ? calendario.diaUtilAteh(vencimento) : vencimento,
  };
}
