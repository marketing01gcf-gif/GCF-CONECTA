import { describe, expect, it } from 'vitest';
import { etapaParaCliente, etapaReal } from './etapa';

const d = '2026-11-20T10:00:00.000Z';

describe('etapaReal (função única da etapa do processo)', () => {
  it('sem documento: apuração não identificada', () => {
    expect(etapaReal({ status: 'EM_ANDAMENTO', entregas: [] })).toBe('APURACAO_NAO_IDENTIFICADA');
  });

  it('canceladas e substituídas não contam', () => {
    expect(etapaReal({ status: 'EM_ANDAMENTO', entregas: [{ tipo: 'GUIA', disponibilizadaEm: d, canceladaEm: d }] })).toBe('APURACAO_NAO_IDENTIFICADA');
    expect(etapaReal({ status: 'EM_ANDAMENTO', entregas: [{ tipo: 'GUIA', disponibilizadaEm: d, substituidaEm: d }] })).toBe('APURACAO_NAO_IDENTIFICADA');
  });

  it('identificada e não disponibilizada: documento pronto', () => {
    expect(etapaReal({ status: 'PROGRAMADO', entregas: [{ tipo: 'GUIA', disponibilizadaEm: null }] })).toBe('DOCUMENTO_PRONTO');
  });

  it('enviado → visualizado (download também conta) → recebido', () => {
    expect(etapaReal({ status: 'DISPONIVEL', entregas: [{ tipo: 'RECIBO', disponibilizadaEm: d }] })).toBe('ENVIADO');
    expect(etapaReal({ status: 'DISPONIVEL', entregas: [{ tipo: 'RECIBO', disponibilizadaEm: d, visualizadaEm: d }] })).toBe('VISUALIZADO');
    expect(etapaReal({ status: 'DISPONIVEL', entregas: [{ tipo: 'RECIBO', disponibilizadaEm: d, baixadaEm: d }] })).toBe('VISUALIZADO');
    expect(etapaReal({ status: 'RECEBIMENTO_CONFIRMADO', entregas: [{ tipo: 'RECIBO', disponibilizadaEm: d }] })).toBe('RECEBIDO');
  });

  it('pagamento só entra quando informado na entrada (Bloco 5)', () => {
    // Sem status de pagamento (antes do Bloco 5): guia recebida = "recebido"
    expect(etapaReal({ status: 'RECEBIMENTO_CONFIRMADO', entregas: [{ tipo: 'GUIA', disponibilizadaEm: d }] })).toBe('RECEBIDO');
    expect(etapaReal({ status: 'RECEBIMENTO_CONFIRMADO', entregas: [{ tipo: 'GUIA', disponibilizadaEm: d, pagamentoStatus: 'NAO_INFORMADO' }] })).toBe('PAGAMENTO_PENDENTE');
    expect(etapaReal({ status: 'DISPONIVEL', entregas: [{ tipo: 'GUIA', disponibilizadaEm: d, pagamentoStatus: 'INFORMADO' }] })).toBe('PAGO');
    expect(
      etapaReal({ status: 'DISPONIVEL', entregas: [{ tipo: 'GUIA', disponibilizadaEm: d, pagamentoStatus: 'CONFIRMADO' }, { tipo: 'GUIA', disponibilizadaEm: d, pagamentoStatus: 'NAO_INFORMADO' }] }),
    ).toBe('ENVIADO');
  });

  it('cliente nunca vê a preparação interna', () => {
    expect(etapaParaCliente('APURACAO_NAO_IDENTIFICADA')).toBe('EM_PREPARACAO');
    expect(etapaParaCliente('DOCUMENTO_PRONTO')).toBe('EM_PREPARACAO');
    expect(etapaParaCliente('VISUALIZADO')).toBe('VISUALIZADO');
  });
});
