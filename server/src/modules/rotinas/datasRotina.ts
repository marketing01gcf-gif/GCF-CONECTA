import type { RotinaEmpresa, TipoRotina } from '@prisma/client';
import { ajustarDiaUtil, diaAposCompetencia } from '../../lib/datas';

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
 * (Feriados não ajustam datas: geram o alerta de conferência do Bloco 6.)
 */
export function calcularDatas(tipo: Pick<TipoRotina, 'mesesDefasagem' | 'diaInicio' | 'diaPrazoInterno' | 'diaVencimento' | 'ajusteDiaUtil'>, re: Pick<RotinaEmpresa, 'diaInicio' | 'diaPrazoInterno' | 'diaVencimento'>, ano: number, mes: number) {
  const d = (dia: number) => diaAposCompetencia(ano, mes, dia, tipo.mesesDefasagem);
  return {
    inicioPrevisto: ajustarDiaUtil(d(re.diaInicio ?? tipo.diaInicio), 'POSTERGAR'),
    prazoInterno: ajustarDiaUtil(d(re.diaPrazoInterno ?? tipo.diaPrazoInterno), 'ANTECIPAR'),
    vencimentoFiscal: ajustarDiaUtil(d(re.diaVencimento ?? tipo.diaVencimento), tipo.ajusteDiaUtil),
  };
}
