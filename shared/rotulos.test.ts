import { describe, expect, it } from 'vitest';
import {
  NOME_SISTEMA,
  ROTULO_EVIDENCIA,
  ROTULO_SITUACAO_GESTOR,
  ROTULO_STATUS_PAGAMENTO,
  ROTULO_VENCIDO_SEM_INFORMACAO,
  rotuloPagamento,
  textoAlertaPreferencia,
} from './dominio';

describe('Bloco 8.7 — rótulos com o vocabulário do documento', () => {
  it('nome oficial do sistema', () => {
    expect(NOME_SISTEMA).toBe('GCF Conecta');
  });

  it('situação do gestor atual e evidência (documento)', () => {
    expect(ROTULO_SITUACAO_GESTOR.CONCLUIDO_INFORMADO).toBe('Informado pelo fiscal');
    expect(ROTULO_EVIDENCIA.NAO_LOCALIZADA).toBe('Não localizado');
    expect(ROTULO_EVIDENCIA.IDENTIFICADA).toBe('Identificado');
  });

  it('pagamento: conferido e verificado; vencida sem nenhuma informação vira "Vencido sem informação"', () => {
    expect(ROTULO_STATUS_PAGAMENTO).toEqual({
      NAO_INFORMADO: 'Pagamento não informado',
      INFORMADO: 'Pagamento informado',
      COMPROVANTE_ANEXADO: 'Comprovante anexado',
      CONFERIDO: 'Pagamento conferido',
      CONFIRMADO: 'Pagamento verificado',
    });
    expect(ROTULO_VENCIDO_SEM_INFORMACAO).toBe('Vencido sem informação');
    expect(rotuloPagamento('NAO_INFORMADO', true)).toBe('Vencido sem informação');
    expect(rotuloPagamento('NAO_INFORMADO', false)).toBe('Pagamento não informado');
    // Informado depois do vencimento continua "informado": a falta de informação é o que importa
    expect(rotuloPagamento('INFORMADO', true)).toBe('Pagamento informado');
    expect(rotuloPagamento(null, true)).toBeNull();
  });

  it('alerta de preferência: o texto do documento ("Empresa ABC ... até o dia 15 ... competência X ...")', () => {
    expect(textoAlertaPreferencia({ razaoSocial: 'ABC Comércio Ltda', nomeFantasia: 'ABC' }, 'ATE_DIA', 15, '11/2026')).toBe(
      'Empresa ABC possui preferência cadastrada para recebimento das guias até o dia 15. A guia da competência 11/2026 ainda não foi disponibilizada. Atenção ao prazo personalizado.',
    );
    // Sem nome fantasia usa a razão social; não repete "Empresa"
    expect(textoAlertaPreferencia({ razaoSocial: 'Empresa Gama Ltda', nomeFantasia: null }, 'DIAS_ANTES', 7, '12/2026')).toBe(
      'Empresa Gama Ltda possui preferência cadastrada para recebimento das guias 7 dia(s) antes do vencimento. A guia da competência 12/2026 ainda não foi disponibilizada. Atenção ao prazo personalizado.',
    );
    expect(textoAlertaPreferencia({ razaoSocial: 'Empresarial Norte Ltda' }, 'ATE_DIA', 10, '11/2026')).toMatch(/^Empresa Empresarial Norte Ltda possui/);
    expect(textoAlertaPreferencia({ razaoSocial: 'ABC' }, null, null, '11/2026')).toBeNull();
  });
});
