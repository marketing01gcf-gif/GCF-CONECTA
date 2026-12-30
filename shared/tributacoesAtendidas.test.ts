import { describe, expect, it } from 'vitest';
import { REGIMES, REGIMES_ATENDIDOS, ROTULO_REGIME, regimeAtendido, regimesParaEscolher } from './dominio';
import { TRIBUTACOES_ENTREGA, TRIBUTACOES_ENTREGA_ATENDIDAS, ehTipoGeral, tipoDeTributacaoAtendida, type TributacaoEntrega } from './tiposEntrega';

/** D560 — o GCF não atende MEI: as telas não oferecem a tributação, e o sistema continua sabendo lidar com ela. */
describe('D560 — tributações atendidas', () => {
  it('o MEI sai só da lista das telas: a lista inteira, usada pelo servidor, continua com ele', () => {
    expect(REGIMES_ATENDIDOS).toEqual(['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL']);
    expect(REGIMES).toContain('MEI');
    expect(ROTULO_REGIME.MEI).toBe('MEI');
    expect(REGIMES.filter((r) => !regimeAtendido(r))).toEqual(['MEI']);
  });

  it('o campo de tributação oferece as atendidas; o MEI só aparece quando já é o valor gravado ou o filtro em uso', () => {
    expect(regimesParaEscolher()).toEqual(REGIMES_ATENDIDOS);
    for (const atual of ['', null, 'LUCRO_REAL', 'VALOR_ESTRANHO']) expect(regimesParaEscolher(atual), String(atual)).toEqual(REGIMES_ATENDIDOS);
    expect(regimesParaEscolher('MEI')).toEqual([...REGIMES_ATENDIDOS, 'MEI']);
  });

  it('Tipos de entrega: a tela não oferece o MEI nem mostra o tipo que é só dele; os outros continuam', () => {
    expect(TRIBUTACOES_ENTREGA_ATENDIDAS).toEqual(['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL', 'PARCELAMENTO']);
    expect(TRIBUTACOES_ENTREGA).toContain('MEI');
    const tipo = (...tributacoes: TributacaoEntrega[]) => ({ tributacoes });
    expect(tipoDeTributacaoAtendida(tipo('MEI'))).toBe(false); // "DAS-MEI"
    expect(tipoDeTributacaoAtendida(tipo('SIMPLES_NACIONAL', 'MEI'))).toBe(true);
    expect(tipoDeTributacaoAtendida(tipo('PARCELAMENTO'))).toBe(true);
    expect(tipoDeTributacaoAtendida(tipo(...REGIMES))).toBe(true); // "Guia" e "Outro documento"
  });

  it('"para todas as tributações" continua sendo a lista inteira: sem o MEI gravado, "Guia" deixaria de ser geral', () => {
    expect(ehTipoGeral({ tributacoes: [...REGIMES] })).toBe(true);
    expect(ehTipoGeral({ tributacoes: [...REGIMES_ATENDIDOS] })).toBe(false); // "Guia ISS (DAM)", D553
  });
});
