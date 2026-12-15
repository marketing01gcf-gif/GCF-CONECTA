import { describe, expect, it } from 'vitest';
import { compararUrgencia, diasAte, quandoVence, urgenciaDaEmpresa, type RotinaParaUrgencia } from './urgencia';

const r = (o: Partial<RotinaParaUrgencia>): RotinaParaUrgencia => ({ status: 'EM_ANDAMENTO', prazoInterno: null, vencimentoFiscal: null, atrasada: false, ...o });

describe('urgência da empresa (D328)', () => {
  it('ordem: com atrasada, em aberto pela data mais próxima, sem data e, por último, tudo concluído', () => {
    const empresas = {
      concluida: urgenciaDaEmpresa([r({ status: 'DISPONIVEL', vencimentoFiscal: '2026-12-01' })]),
      semData: urgenciaDaEmpresa([r({})]),
      longe: urgenciaDaEmpresa([r({ vencimentoFiscal: '2026-12-20' })]),
      atrasada: urgenciaDaEmpresa([r({ vencimentoFiscal: '2026-12-30' }), r({ atrasada: true, prazoInterno: '2026-12-10', vencimentoFiscal: '2026-12-18' })]),
      perto: urgenciaDaEmpresa([r({ vencimentoFiscal: '2026-12-15' }), r({ vencimentoFiscal: '2026-12-25' })]),
      semRotina: urgenciaDaEmpresa([]),
    };
    const ordem = Object.entries(empresas)
      .sort(([, a], [, b]) => compararUrgencia(a, b))
      .map(([nome]) => nome);
    expect(ordem).toEqual(['atrasada', 'perto', 'longe', 'semData', 'concluida', 'semRotina']);
  });

  it('a data é a do vencimento fiscal; sem ele, a do prazo interno; a concluída não conta', () => {
    expect(urgenciaDaEmpresa([r({ prazoInterno: '2026-12-08', vencimentoFiscal: '2026-12-10' })]).data).toBe('2026-12-10');
    expect(urgenciaDaEmpresa([r({ prazoInterno: new Date('2026-12-08T00:00:00Z') })]).data).toBe('2026-12-08');
    expect(urgenciaDaEmpresa([r({ status: 'RECEBIMENTO_CONFIRMADO', vencimentoFiscal: '2026-12-01' }), r({ vencimentoFiscal: '2026-12-10' })]).data).toBe('2026-12-10');
  });

  it('"hoje", "em 2 dias" e "há 3 dias" (um dia no singular, inclusive na virada do ano)', () => {
    expect(quandoVence(diasAte('2026-12-07', '2026-12-07'))).toBe('hoje');
    expect(quandoVence(diasAte('2026-12-09', '2026-12-07'))).toBe('em 2 dias');
    expect(quandoVence(diasAte('2027-01-01', '2026-12-31'))).toBe('em 1 dia');
    expect(quandoVence(diasAte('2026-12-04', '2026-12-07'))).toBe('há 3 dias');
    expect(quandoVence(diasAte('2026-12-06', '2026-12-07'))).toBe('há 1 dia');
  });
});
