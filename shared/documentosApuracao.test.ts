import { describe, expect, it } from 'vitest';
import { documentoDoTipo, documentosPrevistos, foraDaTributacao, guiasQuePodemSerTrocadas, MODALIDADES_PARCELAMENTO, opcoesPelasRotinas, rotinasDaTributacao, rotinaVigente, situacaoDoPrevisto, textoVigencia, vencimentoEspecial, type EntregaDoPrevisto } from './documentosApuracao';

const nov = { ano: 2026, mes: 11 };
const tipos = (codigo: string, regime = 'SIMPLES_NACIONAL', modalidade: string | null = null) => documentosPrevistos({ codigo, regime, modalidade, competencia: nov }).map((d) => d.tipo);
const codigos = (r: ReturnType<typeof rotinasDaTributacao>) => r.map((x) => (x.modalidade ? `${x.codigo}:${x.modalidade}` : x.codigo));
const entrega = (dados: Partial<EntregaDoPrevisto>): EntregaDoPrevisto => ({ tipo: 'GUIA', titulo: 'DAS 11/2026', disponibilizadaEm: new Date(), canceladaEm: null, substituidaEm: null, pagamentoStatus: 'NAO_INFORMADO', ...dados });

describe('rotinas de cada tributação (D409)', () => {
  it('Simples e MEI pedem só o DAS', () => {
    expect(codigos(rotinasDaTributacao('SIMPLES_NACIONAL'))).toEqual(['SIMPLES_DAS']);
    expect(codigos(rotinasDaTributacao('MEI', { icms: true, cbsIbsForaDoDas: true }))).toEqual(['SIMPLES_DAS']);
  });
  it('Simples que paga CBS e IBS por fora ganha as duas rotinas', () => {
    expect(codigos(rotinasDaTributacao('SIMPLES_NACIONAL', { cbsIbsForaDoDas: true }))).toEqual(['SIMPLES_DAS', 'CBS', 'IBS']);
  });
  it('Presumido e Real pedem PIS/Cofins, IRPJ e CSLL; ICMS e ISS conforme a atividade', () => {
    expect(codigos(rotinasDaTributacao('LUCRO_PRESUMIDO'))).toEqual(['PIS_COFINS', 'CBS', 'IBS', 'IRPJ', 'CSLL']);
    expect(codigos(rotinasDaTributacao('LUCRO_REAL', { icms: true, iss: true }))).toEqual(['PIS_COFINS', 'CBS', 'IBS', 'IRPJ', 'CSLL', 'ICMS', 'ISS']);
  });
  it('a estimativa mensal só vale no Lucro Real', () => {
    expect(codigos(rotinasDaTributacao('LUCRO_REAL', { estimativaMensal: true }))).toContain('IRPJ_ESTIMATIVA');
    expect(codigos(rotinasDaTributacao('LUCRO_REAL', { estimativaMensal: true }))).not.toContain('IRPJ');
    expect(codigos(rotinasDaTributacao('LUCRO_PRESUMIDO', { estimativaMensal: true }))).toContain('IRPJ');
  });
  it('uma rotina por modalidade de parcelamento, sem repetir', () => {
    expect(codigos(rotinasDaTributacao('SIMPLES_NACIONAL', { parcelamentos: ['PGFN', 'ISS', 'PGFN'] }))).toEqual(['SIMPLES_DAS', 'PARCELAMENTO:PGFN', 'PARCELAMENTO:ISS']);
  });
});

describe('empresa que mudou de tributação (D409)', () => {
  it('aponta o que ficou de outra tributação, mas não ICMS, ISS, DIFAL e parcelamento', () => {
    expect(foraDaTributacao('SIMPLES_DAS', 'LUCRO_PRESUMIDO')).toBe(true);
    expect(foraDaTributacao('SIMPLES_DAS', 'MEI')).toBe(false);
    expect(foraDaTributacao('IRPJ', 'SIMPLES_NACIONAL')).toBe(true);
    // No Simples, a CBS e o IBS vêm no DAS; a rotina separada só vale para quem optou por pagar por fora
    for (const c of ['CBS', 'IBS']) {
      expect(foraDaTributacao(c, 'SIMPLES_NACIONAL')).toBe(true);
      expect(foraDaTributacao(c, 'SIMPLES_NACIONAL', { cbsIbsForaDoDas: true })).toBe(false);
      expect(foraDaTributacao(c, 'LUCRO_REAL')).toBe(false);
    }
    expect(foraDaTributacao('CBS', 'MEI')).toBe(true);
    for (const c of ['ICMS', 'ISS', 'DIFAL', 'PARCELAMENTO', 'OUTRA_FOLHA']) expect(foraDaTributacao(c, 'SIMPLES_NACIONAL')).toBe(false);
  });
  it('quem saiu do regime normal não vira "paga CBS e IBS por fora" sozinho', () => {
    const doLucro = [{ codigo: 'IRPJ' }, { codigo: 'CSLL' }, { codigo: 'CBS' }, { codigo: 'IBS' }];
    expect(opcoesPelasRotinas('SIMPLES_NACIONAL', doLucro).cbsIbsForaDoDas).toBe(false);
    expect(opcoesPelasRotinas('SIMPLES_NACIONAL', [{ codigo: 'SIMPLES_DAS' }, { codigo: 'CBS' }, { codigo: 'IBS' }]).cbsIbsForaDoDas).toBe(true);
  });
  it('lê as escolhas já feitas pelas rotinas ativas', () => {
    const o = opcoesPelasRotinas('LUCRO_REAL', [{ codigo: 'ICMS' }, { codigo: 'IRPJ_ESTIMATIVA' }, { codigo: 'PARCELAMENTO', modalidade: 'SEFAZ' }, { codigo: 'PARCELAMENTO', modalidade: null }]);
    expect(o).toEqual({ icms: true, iss: false, estimativaMensal: true, cbsIbsForaDoDas: false, parcelamentos: ['SEFAZ'] });
  });
});

describe('vigência da reforma tributária (D410)', () => {
  it('PIS/Cofins vai até 12/2026; CBS e IBS começam em 01/2027', () => {
    expect(rotinaVigente('PIS_COFINS', { ano: 2026, mes: 12 })).toBe(true);
    expect(rotinaVigente('PIS_COFINS', { ano: 2027, mes: 1 })).toBe(false);
    for (const c of ['CBS', 'IBS']) {
      expect(rotinaVigente(c, { ano: 2026, mes: 12 })).toBe(false);
      expect(rotinaVigente(c, { ano: 2027, mes: 1 })).toBe(true);
    }
    expect(rotinaVigente('ICMS', { ano: 2030, mes: 1 })).toBe(true);
    expect([textoVigencia('PIS_COFINS'), textoVigencia('CBS'), textoVigencia('ICMS')]).toEqual(['até 12/2026', 'a partir de 01/2027', null]);
  });
  it('o IBS de janeiro a março de 2027 vence em 30/04/2027', () => {
    expect(vencimentoEspecial('IBS', { ano: 2027, mes: 2 })).toEqual({ ano: 2027, mes: 4, dia: 30 });
    expect(vencimentoEspecial('IBS', { ano: 2027, mes: 4 })).toBeNull();
    expect(vencimentoEspecial('CBS', { ano: 2027, mes: 1 })).toBeNull();
  });
});

describe('documentos previstos (D408 e D411)', () => {
  it('Simples: guia, extrato, recibo e comprovante de declaração; MEI só a guia', () => {
    expect(tipos('SIMPLES_DAS')).toEqual(['GUIA', 'EXTRATO', 'RECIBO', 'DECLARACAO']);
    expect(tipos('SIMPLES_DAS', 'MEI')).toEqual(['GUIA']);
  });
  it('regime normal: a guia de cada imposto', () => {
    for (const c of ['PIS_COFINS', 'IRPJ', 'CSLL', 'ICMS', 'ISS']) expect(tipos(c, 'LUCRO_PRESUMIDO')).toEqual(['GUIA']);
  });
  it('todo parcelamento: guia da parcela, extrato e termo (uma vez só)', () => {
    for (const m of MODALIDADES_PARCELAMENTO) {
      const docs = documentosPrevistos({ codigo: 'PARCELAMENTO', regime: 'SIMPLES_NACIONAL', modalidade: m, competencia: nov });
      expect(docs.map((d) => d.tipo)).toEqual(['GUIA', 'EXTRATO', 'TERMO']);
      expect(docs[2].momento).toBe('UMA_VEZ');
      expect(docs[1].momento).toBe(m === 'RELP' || m === 'SIMPLES_NACIONAL' ? 'DEPOIS_DO_PAGAMENTO' : 'NA_APURACAO');
      expect(!!docs[0].debitoEmConta).toBe(m === 'SIMPLIFICADO');
    }
  });
  it('rotina sem regra e competência antiga não têm lista', () => {
    expect(tipos('GUIA_MENSAL')).toEqual([]);
    expect(documentosPrevistos({ codigo: 'SIMPLES_DAS', regime: 'SIMPLES_NACIONAL', competencia: { ano: 2026, mes: 10 } })).toEqual([]);
  });
});

describe('situação de cada documento', () => {
  const [guia, extrato] = documentosPrevistos({ codigo: 'PARCELAMENTO', regime: 'SIMPLES_NACIONAL', modalidade: 'RELP', competencia: nov });
  it('publicada, preparada, cancelada e substituída', () => {
    expect(situacaoDoPrevisto(guia, [entrega({})], [])).toBe('DISPONIVEL');
    expect(situacaoDoPrevisto(guia, [entrega({ disponibilizadaEm: null })], [])).toBe('PREPARADO');
    // D520 — venceu sem pagamento: volta a faltar, até a nova ser publicada
    expect(situacaoDoPrevisto(guia, [entrega({ recolhida: true })], [])).toBe('VENCIDA');
    expect(situacaoDoPrevisto(guia, [entrega({ recolhida: true }), entrega({ disponibilizadaEm: null })], [])).toBe('PREPARADO');
    expect(situacaoDoPrevisto(guia, [entrega({ recolhida: true, substituidaEm: new Date() }), entrega({})], [])).toBe('DISPONIVEL');
    expect(situacaoDoPrevisto(guia, [entrega({ canceladaEm: new Date() })], [])).toBe('A_ENVIAR');
    expect(situacaoDoPrevisto(guia, [entrega({ substituidaEm: new Date() })], [])).toBe('A_ENVIAR');
  });
  it('o extrato do RELP só é esperado depois do pagamento da parcela', () => {
    expect(situacaoDoPrevisto(extrato, [entrega({})], [])).toBe('DEPOIS_DO_PAGAMENTO');
    expect(situacaoDoPrevisto(extrato, [entrega({ pagamentoStatus: 'COMPROVANTE_ANEXADO' })], [])).toBe('A_ENVIAR');
  });
  it('o que a equipe marcou "não há neste mês" não fica como pendente, mas o publicado vale mais', () => {
    expect(situacaoDoPrevisto(guia, [], ['GUIA'])).toBe('NAO_HA');
    expect(situacaoDoPrevisto(guia, [entrega({})], ['GUIA'])).toBe('DISPONIVEL');
  });
  it('simplificado: sem guia, a parcela é debitada em conta', () => {
    const [parcela] = documentosPrevistos({ codigo: 'PARCELAMENTO', regime: 'LUCRO_REAL', modalidade: 'SIMPLIFICADO', competencia: nov });
    expect(situacaoDoPrevisto(parcela, [], [])).toBe('DEBITO_EM_CONTA');
    expect(situacaoDoPrevisto(parcela, [entrega({})], [])).toBe('DISPONIVEL');
  });
  it('o extrato publicado como "Relatório", antes da D408, conta como extrato', () => {
    expect(situacaoDoPrevisto(extrato, [entrega({ tipo: 'RELATORIO', titulo: 'Extrato do Simples Nacional 11/2026' })], [])).toBe('DISPONIVEL');
    expect(situacaoDoPrevisto(extrato, [entrega({ tipo: 'RELATORIO', titulo: 'Relatório de faturamento' })], [])).toBe('DEPOIS_DO_PAGAMENTO');
  });
  it('o tipo do cadastro (D506) diz qual documento é: a natureza decide, e o nome desempata', () => {
    const casos: [string, string, string][] = [
      ['EXTRATO', 'Extrato', 'EXTRATO'],
      ['EXTRATO', 'Demonstrativo do PGDAS', 'EXTRATO'], // renomeado na tela
      ['RELATORIO', 'Extrato', 'EXTRATO'],
      ['RECIBO', 'Comprovante de declaração', 'DECLARACAO'],
      ['RECIBO', 'Recibo', 'RECIBO'],
      ['RECIBO', 'Recibo da declaração', 'RECIBO'],
      ['OUTRO', 'Termo de adesão', 'TERMO'], // criado na tela
      ['OUTRO', 'Outro documento', 'OUTRO'],
      ['GUIA', 'Termo de parcelamento', 'GUIA'],
    ];
    for (const [tipo, nome, esperado] of casos) expect(documentoDoTipo({ tipo, nome }), `${tipo} "${nome}"`).toBe(esperado);
    // Na entrega, o nome do tipo vale mais do que o título que a pessoa escreveu
    expect(situacaoDoPrevisto(extrato, [entrega({ tipo: 'RELATORIO', tipoNome: 'Extrato', titulo: 'Novembro' })], [])).toBe('DISPONIVEL');
  });
});

describe('guia nova na mesma rotina', () => {
  it('a guia de COFINS não troca a de PIS; a do mesmo tipo e a antiga, sim', () => {
    const guias = [{ id: 'pis', tipoNome: 'Guia PIS' }, { id: 'antiga', tipoNome: null }];
    const ids = (tipo?: string) => guiasQuePodemSerTrocadas(guias, tipo).map((g) => g.id);
    expect(ids('Guia COFINS')).toEqual(['antiga']);
    expect(ids('Guia PIS')).toEqual(['pis', 'antiga']);
    expect(ids(undefined)).toEqual(['pis', 'antiga']);
  });
});
