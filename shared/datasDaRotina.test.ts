import { describe, expect, it } from 'vitest';
import { datasParaEquipe, duasDatas, vencimentoDaGuia, type GuiaDaRotina } from './datasDaRotina';

const guia = (vencimento: string | null, extra: Partial<GuiaDaRotina> = {}): GuiaDaRotina => ({ tipo: 'GUIA', vencimento, disponibilizadaEm: '2026-12-05T12:00:00.000Z', pagamentoStatus: 'NAO_INFORMADO', ...extra });
const curta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const rotina = { vencimentoFiscal: '2026-12-21T00:00:00.000Z' };

describe('D563 — as duas datas da rotina', () => {
  it('a equipe lê a data da guia e o prazo legal', () => {
    const d = duasDatas(rotina, [guia('2026-12-24T00:00:00.000Z')]);
    expect(d).toEqual({ guia: '2026-12-24', prazoLegal: '2026-12-21' });
    expect(datasParaEquipe(d, curta)).toBe('guia vence 24/12 · prazo legal 21/12');
  });

  it('sem guia, só o prazo legal', () => {
    const d = duasDatas(rotina, []);
    expect(d.guia).toBeNull();
    expect(datasParaEquipe(d, curta)).toBe('prazo legal 21/12');
  });

  it('datas iguais: a equipe continua lendo as duas (confere que a guia saiu com a data da lei)', () => {
    expect(datasParaEquipe(duasDatas(rotina, [guia('2026-12-21T00:00:00.000Z')]), curta)).toBe('guia vence 21/12 · prazo legal 21/12');
  });

  it('rotina sem data e sem guia: nada a mostrar', () => {
    const d = duasDatas({ vencimentoFiscal: null }, []);
    expect(datasParaEquipe(d, curta)).toBe('');
    expect(datasParaEquipe(duasDatas({ vencimentoFiscal: null }, [guia('2026-12-24')]), curta)).toBe('guia vence 24/12');
  });

  it('só conta a guia que o cliente vê: publicada, não cancelada, não substituída e com data', () => {
    const fora = [
      guia('2026-12-10', { disponibilizadaEm: null }),
      guia('2026-12-11', { canceladaEm: '2026-12-06T10:00:00.000Z' }),
      guia('2026-12-12', { substituidaEm: '2026-12-06T10:00:00.000Z' }),
      guia(null),
      { ...guia('2026-12-13'), tipo: 'RECIBO' },
    ];
    expect(vencimentoDaGuia(fora)).toBeNull();
    expect(vencimentoDaGuia([...fora, guia('2026-12-24')])).toBe('2026-12-24');
    // Quem chama já filtrou (a lista do cliente não traz "disponibilizadaEm"): a guia conta
    expect(vencimentoDaGuia([{ tipo: 'GUIA', vencimento: '2026-12-24T00:00:00.000Z' }])).toBe('2026-12-24');
  });

  it('com mais de uma guia: a mais próxima ainda sem pagamento; todas pagas, a mais recente', () => {
    const paga = guia('2026-12-20', { pagamentoStatus: 'INFORMADO' });
    const complementar = guia('2026-12-28');
    const outra = guia('2026-12-30');
    expect(vencimentoDaGuia([paga, outra, complementar])).toBe('2026-12-28');
    expect(vencimentoDaGuia([paga, guia('2026-12-22', { pagamentoStatus: 'CONFERIDO' })])).toBe('2026-12-22');
  });

  it('a lista do cliente (substituída sim ou não, pagamento num objeto) dá a mesma data', () => {
    const doCliente = [
      { tipo: 'GUIA', vencimento: '2026-12-20T00:00:00.000Z', substituida: true },
      { tipo: 'GUIA', vencimento: '2026-12-22T00:00:00.000Z', pagamento: { status: 'INFORMADO' } },
      { tipo: 'GUIA', vencimento: '2026-12-28T00:00:00.000Z', pagamento: { status: 'NAO_INFORMADO' } },
    ];
    expect(vencimentoDaGuia(doCliente)).toBe('2026-12-28');
    expect(vencimentoDaGuia(doCliente.slice(0, 2))).toBe('2026-12-22');
    expect(vencimentoDaGuia(doCliente.slice(0, 1))).toBeNull();
  });

  it('aceita Date e texto', () => {
    expect(duasDatas({ vencimentoFiscal: new Date('2026-12-21T00:00:00.000Z') }, [guia(new Date('2026-12-24T00:00:00.000Z') as unknown as string)])).toEqual({ guia: '2026-12-24', prazoLegal: '2026-12-21' });
  });
});
