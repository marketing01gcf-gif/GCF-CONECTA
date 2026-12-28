import { describe, expect, it } from 'vitest';
import { regraDaTransicao, transicoesManuais } from '../src/modules/rotinas/rotinaStatus.service';
import { motivoAtraso } from '../src/modules/rotinas/atraso';
import { calcularDatas, aplicaNoMes } from '../src/modules/rotinas/competencias.service';
import { dataDia } from '../src/lib/datas';
import { formatarData } from '../src/lib/datas';
import type { TipoRotina } from '@prisma/client';

describe('Máquina de estados (regras)', () => {
  it('fluxo principal com os atores corretos', () => {
    expect(regraDaTransicao('PROGRAMADO', 'AGUARDANDO_CLIENTE', 'SISTEMA').permitida).toBe(true);
    expect(regraDaTransicao('AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'SISTEMA').permitida).toBe(true);
    expect(regraDaTransicao('DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO', 'INTERNO')).toEqual({ permitida: true, exigeJustificativa: false });
    expect(regraDaTransicao('EM_ANDAMENTO', 'DISPONIVEL', 'SISTEMA').permitida).toBe(true);
    expect(regraDaTransicao('DISPONIVEL', 'RECEBIMENTO_CONFIRMADO', 'CLIENTE').permitida).toBe(true);
  });

  it('cliente nunca altera status internos', () => {
    for (const para of ['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO', 'DISPONIVEL'] as const) {
      for (const de of ['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO', 'DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'] as const) {
        expect(regraDaTransicao(de, para, 'CLIENTE').permitida).toBe(false);
      }
    }
    expect(regraDaTransicao('EM_ANDAMENTO', 'RECEBIMENTO_CONFIRMADO', 'CLIENTE').permitida).toBe(false);
  });

  it('equipe não marca DISPONIVEL nem RECEBIMENTO_CONFIRMADO manualmente (só via publicação/confirmação)', () => {
    expect(regraDaTransicao('EM_ANDAMENTO', 'DISPONIVEL', 'INTERNO').permitida).toBe(false);
    expect(regraDaTransicao('DISPONIVEL', 'RECEBIMENTO_CONFIRMADO', 'INTERNO').permitida).toBe(false);
    expect(regraDaTransicao('AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'INTERNO').permitida).toBe(false);
  });

  it('retroceder/reabrir exige justificativa', () => {
    expect(regraDaTransicao('DISPONIVEL', 'EM_ANDAMENTO', 'INTERNO')).toEqual({ permitida: true, exigeJustificativa: true });
    expect(regraDaTransicao('RECEBIMENTO_CONFIRMADO', 'AGUARDANDO_CLIENTE', 'INTERNO')).toEqual({ permitida: true, exigeJustificativa: true });
    expect(regraDaTransicao('AGUARDANDO_CLIENTE', 'EM_ANDAMENTO', 'INTERNO')).toEqual({ permitida: true, exigeJustificativa: true });
    const deDisponivel = transicoesManuais('DISPONIVEL').map((t) => t.para);
    // D545 — "Programado" é o de antes de começar: não se volta para ele
    expect(regraDaTransicao('DISPONIVEL', 'PROGRAMADO', 'INTERNO').permitida).toBe(false);
    expect(deDisponivel).toEqual(['AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO']);
  });
});

describe('Indicador de atraso (não é status)', () => {
  const hoje = dataDia(2026, 12, 16);
  it('atrasada internamente quando o prazo passou sem disponibilizar', () => {
    expect(motivoAtraso({ status: 'EM_ANDAMENTO', prazoInterno: dataDia(2026, 12, 15), vencimentoFiscal: dataDia(2026, 12, 21) }, hoje)).toBe('INTERNO');
  });
  it('atrasada por documentação quando aguardando cliente', () => {
    expect(motivoAtraso({ status: 'AGUARDANDO_CLIENTE', prazoInterno: dataDia(2026, 12, 15), vencimentoFiscal: null }, hoje)).toBe('CLIENTE');
  });
  it('não está atrasada se disponível ou dentro do prazo', () => {
    expect(motivoAtraso({ status: 'DISPONIVEL', prazoInterno: dataDia(2026, 12, 1), vencimentoFiscal: dataDia(2026, 12, 1) }, hoje)).toBeNull();
    expect(motivoAtraso({ status: 'EM_ANDAMENTO', prazoInterno: dataDia(2026, 12, 16), vencimentoFiscal: dataDia(2026, 12, 20) }, hoje)).toBeNull();
  });
});

describe('Cálculo de datas da competência', () => {
  const das = { mesesDefasagem: 1, diaInicio: 5, diaPrazoInterno: 15, diaVencimento: 20, ajusteDiaUtil: 'POSTERGAR', periodicidade: 'MENSAL' } as TipoRotina;
  it('DAS 11/2026: vencimento 20/12/2026 (domingo) é postergado para segunda 21/12', () => {
    const d = calcularDatas(das, { diaInicio: null, diaPrazoInterno: null, diaVencimento: null }, 2026, 11);
    expect(formatarData(d.vencimentoFiscal)).toBe('21/12/2026');
    expect(formatarData(d.prazoInterno)).toBe('15/12/2026');
    expect(formatarData(d.inicioPrevisto)).toBe('07/12/2026'); // 05/12 é sábado
  });
  it('dias da empresa sobrescrevem o padrão e dia 31 respeita o fim do mês', () => {
    const d = calcularDatas({ ...das, ajusteDiaUtil: 'NENHUM' }, { diaInicio: null, diaPrazoInterno: null, diaVencimento: 31 }, 2027, 1);
    expect(formatarData(d.vencimentoFiscal)).toBe('28/02/2027');
  });
  it('periodicidade', () => {
    expect(aplicaNoMes('MENSAL', 5)).toBe(true);
    expect(aplicaNoMes('TRIMESTRAL', 5)).toBe(false);
    expect(aplicaNoMes('TRIMESTRAL', 6)).toBe(true);
    expect(aplicaNoMes('ANUAL', 12)).toBe(true);
  });
});
