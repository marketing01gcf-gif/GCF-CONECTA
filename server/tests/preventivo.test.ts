import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { dataDia, hoje, somarDias, somarMeses } from '../src/lib/datas';
import { alertarDatasRecomendadas, garantirFeriadosNacionais } from '../src/modules/preventivo/preventivo.service';
import { CalendarioUtil, calcularDataRecomendada, feriadosNacionais, naoAtendeuRecomendada, pascoa, type FeriadoRegra } from '../src/modules/preventivo/regras';
import { CONFIG_PADRAO } from '../src/modules/config/config.service';
import { formatarCnpj } from '../../shared/cnpj';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const nacionais = (ano: number): FeriadoRegra[] => feriadosNacionais(ano).map((f) => ({ ...f, abrangencia: 'NACIONAL', uf: null, municipio: null }));
const SAO_LUIS = { uf: 'MA', municipio: 'São Luís' };

describe('Bloco 6 — regras puras do calendário preventivo', () => {
  it('Páscoa e feriados móveis (Sexta-feira Santa, Carnaval, Corpus Christi)', () => {
    expect(iso(pascoa(2026))).toBe('2026-04-05');
    expect(iso(pascoa(2027))).toBe('2027-03-28');
    const f2026 = feriadosNacionais(2026);
    expect(f2026).toHaveLength(13);
    const nomes = Object.fromEntries(f2026.map((f) => [iso(f.data), f.nome]));
    expect(nomes['2026-04-03']).toMatch(/Sexta-feira Santa/);
    expect(nomes['2026-02-16']).toMatch(/Carnaval/);
    expect(nomes['2026-02-17']).toMatch(/Carnaval/);
    expect(nomes['2026-06-04']).toMatch(/Corpus Christi/);
    expect(nomes['2026-11-20']).toMatch(/Consciência Negra/);
    expect(iso(feriadosNacionais(2027).find((f) => /Sexta-feira Santa/.test(f.nome))!.data)).toBe('2027-03-26');
  });

  it('alerta de conferência: feriado, fim de semana e feriado municipal só no município (sem acento importar)', () => {
    const municipal: FeriadoRegra = { data: dataDia(2026, 12, 8), nome: 'Nossa Senhora da Conceição', abrangencia: 'MUNICIPAL', uf: 'MA', municipio: 'Sao Luis' };
    const cal = new CalendarioUtil([...nacionais(2026), municipal], SAO_LUIS);
    expect(cal.alertaVencimento(dataDia(2026, 11, 20))).toMatchObject({ tipo: 'FERIADO' });
    expect(cal.alertaVencimento(dataDia(2026, 11, 20))!.mensagem).toContain('Verifique a regra de antecipação/prorrogação aplicável');
    expect(cal.alertaVencimento(dataDia(2026, 12, 20))).toMatchObject({ tipo: 'FIM_DE_SEMANA' });
    expect(cal.alertaVencimento(dataDia(2026, 12, 21))).toBeNull();
    expect(cal.alertaVencimento(dataDia(2026, 12, 8))).toMatchObject({ tipo: 'FERIADO' });
    const imperatriz = new CalendarioUtil([...nacionais(2026), municipal], { uf: 'MA', municipio: 'Imperatriz' });
    expect(imperatriz.alertaVencimento(dataDia(2026, 12, 8))).toBeNull();
  });

  it('data recomendada: regra geral, preferências que antecipam e preferência que nunca atrasa', () => {
    const cal = new CalendarioUtil(nacionais(2026), SAO_LUIS);
    const e = { vencimento: dataDia(2026, 12, 21), inicioPrevisto: dataDia(2026, 12, 5), competencia: { ano: 2026, mes: 11 } };
    expect(calcularDataRecomendada(e, 4, null, cal)).toEqual({ data: dataDia(2026, 12, 17), origem: 'REGRA_GERAL' });
    expect(calcularDataRecomendada(e, 4, { tipo: 'ATE_DIA', valor: 10 }, cal)).toEqual({ data: dataDia(2026, 12, 10), origem: 'PREFERENCIA' });
    // "Até o dia 20" seria DEPOIS da regra geral: a preferência não atrasa
    expect(calcularDataRecomendada(e, 4, { tipo: 'ATE_DIA', valor: 20 }, cal)).toEqual({ data: dataDia(2026, 12, 17), origem: 'REGRA_GERAL' });
    expect(calcularDataRecomendada(e, 4, { tipo: 'DIAS_ANTES', valor: 7 }, cal)).toEqual({ data: dataDia(2026, 12, 14), origem: 'PREFERENCIA' });
    // Primeiro dia útil após o início previsto (05/12/2026 é sábado → segunda, 07/12)
    expect(calcularDataRecomendada(e, 4, { tipo: 'PRIMEIRO_DIA_UTIL', valor: null }, cal)).toEqual({ data: dataDia(2026, 12, 7), origem: 'PREFERENCIA' });
    // Dia não útil antecipa: 24/11 − 4 = 20/11 (feriado) → 19/11
    expect(calcularDataRecomendada({ ...e, vencimento: dataDia(2026, 11, 24) }, 4, null, cal)!.data).toEqual(dataDia(2026, 11, 19));
    expect(calcularDataRecomendada({ ...e, vencimento: null }, 4, null, cal)).toBeNull();
    // Disponibilizar no próprio dia recomendado ainda atende
    expect(naoAtendeuRecomendada(dataDia(2026, 12, 10), dataDia(2026, 12, 10))).toBe(false);
    expect(naoAtendeuRecomendada(dataDia(2026, 12, 10), dataDia(2026, 12, 11))).toBe(true);
  });

  it('regra geral do documento (8.7): vencimento no dia 20 → data recomendada no dia 16 (20/04/2027 → 16/04/2027)', () => {
    const dias = CONFIG_PADRAO['entrega.diasAntesVencimento'];
    expect(dias).toBe(4);
    const cal = new CalendarioUtil(nacionais(2027), SAO_LUIS);
    const e = { vencimento: dataDia(2027, 4, 20), inicioPrevisto: dataDia(2027, 4, 1), competencia: { ano: 2027, mes: 3 } };
    expect(calcularDataRecomendada(e, dias, null, cal)).toEqual({ data: dataDia(2027, 4, 16), origem: 'REGRA_GERAL' });
  });
});

describe('Bloco 6 — calendário preventivo, preferências e feriados', () => {
  // Competência = mês corrente: o vencimento do DAS (dia 20 do mês seguinte) está sempre no futuro
  const agora = hoje();
  const comp = somarMeses(agora.getUTCFullYear(), agora.getUTCMonth() + 1, 0);
  const competencia = `${comp.ano}-${String(comp.mes).padStart(2, '0')}`;
  let admin: ClienteHttp;
  let ana: ClienteHttp;
  let resp: ClienteHttp;
  const ids = {} as Record<'alfa' | 'beta' | 'gama' | 'delta' | 'anaId' | 'dasAlfa' | 'pgfnAlfa' | 'dasBeta' | 'dasGama' | 'dasDelta', string>;
  let cnpjDelta = '';

  const rotina = (id: string) => prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id } });
  const calendarioDe = (municipio: string) => new CalendarioUtil([...nacionais(comp.ano), ...nacionais(comp.ano + 1)], { uf: 'MA', municipio });

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await garantirFeriadosNacionais([comp.ano, comp.ano + 1]);
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const a = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    ids.anaId = a.id;
    ids.alfa = (await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: a.id })).id;
    ids.beta = (await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: a.id })).id;
    ids.gama = (await criarEmpresa({ razaoSocial: 'Empresa Gama', responsavelFiscalId: a.id })).id;
    const delta = await criarEmpresa({ razaoSocial: 'Empresa Delta', responsavelFiscalId: a.id });
    ids.delta = delta.id;
    cnpjDelta = delta.cnpj;
    await prisma.empresa.update({ where: { id: delta.id }, data: { municipio: 'Imperatriz' } });
    const u = await criarUsuario({ email: 'resp@alfa.test' });
    await vincular(u.id, { id: ids.alfa, cnpj: (await prisma.empresa.findUniqueOrThrow({ where: { id: ids.alfa } })).cnpj }, 'RESPONSAVEL');
    admin = await logar('admin@gcf.test');
    ana = await logar('ana@gcf.test');
    resp = await logar('resp@alfa.test');

    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    const parc = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'PARCELAMENTO' } });
    for (const e of [ids.alfa, ids.beta, ids.gama, ids.delta]) await admin.post(`/api/interno/empresas/${e}/rotinas`, { tipoRotinaId: das.id });
    await admin.post(`/api/interno/empresas/${ids.alfa}/rotinas`, { tipoRotinaId: parc.id, descricao: 'PGFN' });
    expect((await admin.post('/api/interno/competencias/abrir', { competencia })).status).toBe(200);
    const achar = async (empresaId: string, codigo: string) => (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, tipoRotina: { codigo } } })).id;
    ids.dasAlfa = await achar(ids.alfa, 'SIMPLES_DAS');
    ids.pgfnAlfa = await achar(ids.alfa, 'PARCELAMENTO');
    ids.dasBeta = await achar(ids.beta, 'SIMPLES_DAS');
    ids.dasGama = await achar(ids.gama, 'SIMPLES_DAS');
    ids.dasDelta = await achar(ids.delta, 'SIMPLES_DAS');
  });

  it('abertura da competência calcula a data recomendada (regra geral) e o prazo interno = o menor dos dois', async () => {
    const r = await rotina(ids.dasAlfa);
    const esperada = calendarioDe('São Luís').diaUtilAteh(somarDias(r.vencimentoFiscal!, -4));
    expect(r.dataRecomendada).toEqual(esperada);
    expect(r.dataRecomendadaOrigem).toBe('REGRA_GERAL');
    const prox = somarMeses(comp.ano, comp.mes, 1);
    const prazoCatalogo = dataDia(prox.ano, prox.mes, 15);
    expect(r.prazoInterno).toEqual(esperada < prazoCatalogo ? esperada : prazoCatalogo);
    expect(r.prazoInternoManual).toBe(false);
  });

  it('preferência na ficha (somente quem gerencia empresas) antecipa a data e recalcula só o que não foi disponibilizado', async () => {
    // Beta já disponibilizada: não muda mais
    await ana.post(`/api/interno/rotinas/${ids.dasBeta}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Documentos recebidos por e-mail.' });
    expect((await ana.upload(`/api/interno/rotinas/${ids.dasBeta}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS Beta' })).status).toBe(201);
    const betaAntes = await rotina(ids.dasBeta);
    expect(betaAntes.status).toBe('DISPONIVEL');
    expect(betaAntes.recomendadaNaoAtendidaEm).toBeNull();

    expect((await ana.patch(`/api/interno/empresas/${ids.alfa}`, { preferenciaEntregaTipo: 'ATE_DIA', preferenciaEntregaValor: 10 })).status).toBe(403);
    const r = await admin.patch(`/api/interno/empresas/${ids.alfa}`, { preferenciaEntregaTipo: 'ATE_DIA', preferenciaEntregaValor: 10, preferenciaEntregaObservacao: 'Financeiro paga no dia 10.' });
    expect(r.status).toBe(200);
    const empresa = await prisma.empresa.findUniqueOrThrow({ where: { id: ids.alfa } });
    expect(empresa).toMatchObject({ preferenciaEntregaTipo: 'ATE_DIA', preferenciaEntregaValor: 10, preferenciaEntregaObservacao: 'Financeiro paga no dia 10.' });
    expect(empresa.preferenciaAtualizadaEm).not.toBeNull();
    const das = await rotina(ids.dasAlfa);
    const venc = das.vencimentoFiscal!;
    const esperada = calendarioDe('São Luís').diaUtilAteh(dataDia(venc.getUTCFullYear(), venc.getUTCMonth() + 1, 10));
    expect(das.dataRecomendada).toEqual(esperada);
    expect(das.dataRecomendadaOrigem).toBe('PREFERENCIA');
    expect(das.prazoInterno).toEqual(esperada);

    await admin.patch(`/api/interno/empresas/${ids.beta}`, { preferenciaEntregaTipo: 'DIAS_ANTES', preferenciaEntregaValor: 7 });
    expect((await rotina(ids.dasBeta)).dataRecomendada).toEqual(betaAntes.dataRecomendada);

    // Validação: "até o dia" acima de 31 e valor ausente
    expect((await admin.patch(`/api/interno/empresas/${ids.gama}`, { preferenciaEntregaTipo: 'ATE_DIA', preferenciaEntregaValor: 45 })).status).toBe(400);
    expect((await admin.patch(`/api/interno/empresas/${ids.gama}`, { preferenciaEntregaTipo: 'DIAS_ANTES' })).status).toBe(400);
  });

  it('prazo interno editado à mão não é mais recalculado; salvar as datas sem mudar nada não marca como manual', async () => {
    const das = await rotina(ids.dasAlfa);
    const manual = somarDias(das.vencimentoFiscal!, -1);
    await ana.patch(`/api/interno/rotinas/${ids.dasAlfa}`, { prazoInterno: iso(manual) });
    expect((await rotina(ids.dasAlfa)).prazoInternoManual).toBe(true);
    await admin.patch(`/api/interno/empresas/${ids.alfa}`, { preferenciaEntregaTipo: 'DIAS_ANTES', preferenciaEntregaValor: 8 });
    const depois = await rotina(ids.dasAlfa);
    expect(depois.prazoInterno).toEqual(manual);
    expect(depois.dataRecomendada).toEqual(calendarioDe('São Luís').diaUtilAteh(somarDias(depois.vencimentoFiscal!, -8)));
    // A divergência usa a MAIS CEDO entre prazo interno e data recomendada (não fica "adiada" pelo prazo manual)

    const delta = await rotina(ids.dasDelta);
    await ana.patch(`/api/interno/rotinas/${ids.dasDelta}`, { inicioPrevisto: iso(delta.inicioPrevisto!), prazoInterno: iso(delta.prazoInterno!), vencimentoFiscal: iso(delta.vencimentoFiscal!) });
    expect((await rotina(ids.dasDelta)).prazoInternoManual).toBe(false);
  });

  it('regra geral configurável recalcula as rotinas abertas', async () => {
    expect((await admin.put('/api/interno/configuracoes/entrega.diasAntesVencimento', { valor: 10 })).status).toBe(200);
    const d = await rotina(ids.dasDelta);
    expect(d.dataRecomendada).toEqual(calendarioDe('Imperatriz').diaUtilAteh(somarDias(d.vencimentoFiscal!, -10)));
    expect((await admin.put('/api/interno/configuracoes/entrega.diasAntesVencimento', { valor: 4 })).status).toBe(200);
    const d2 = await rotina(ids.dasDelta);
    expect(d2.dataRecomendada).toEqual(calendarioDe('Imperatriz').diaUtilAteh(somarDias(d2.vencimentoFiscal!, -4)));
  });

  it('perto da data recomendada: filtro do painel e alerta ao fiscal uma única vez; disponibilizar depois registra "preferência não atendida"', async () => {
    // PGFN da Alfa com vencimento ontem → data recomendada já passou, sem documento
    await ana.patch(`/api/interno/rotinas/${ids.pgfnAlfa}`, { vencimentoFiscal: iso(somarDias(agora, -1)) });
    const pgfn = await rotina(ids.pgfnAlfa);
    expect(pgfn.dataRecomendada!.getTime()).toBeLessThan(agora.getTime());

    const painel = await ana.get(`/api/interno/painel?competencia=${competencia}&proximasDaRecomendada=true`);
    expect(painel.status).toBe(200);
    expect(painel.body.itens.map((i: { id: string }) => i.id)).toContain(ids.pgfnAlfa);
    expect(painel.body.itens.map((i: { id: string }) => i.id)).not.toContain(ids.dasBeta); // já disponibilizada
    expect(painel.body.resumo.proximasDaRecomendada).toBe(painel.body.total);
    const linha = painel.body.itens.find((i: { id: string }) => i.id === ids.pgfnAlfa);
    expect(linha).toMatchObject({ dataRecomendadaOrigem: expect.any(String), recomendadaNaoAtendida: false });

    expect(await alertarDatasRecomendadas(agora)).toBeGreaterThanOrEqual(1);
    const avisos = await prisma.notificacao.findMany({ where: { tipo: 'DATA_RECOMENDADA' } });
    expect(avisos.map((n) => n.usuarioId)).toEqual([ids.anaId]);
    expect(avisos[0].mensagem).toContain('Empresa Alfa');
    expect(avisos[0].mensagem).toContain('sem documento identificado');
    // Data recomendada vinda da preferência: o aviso usa o texto do documento (8.7)
    expect(pgfn.dataRecomendadaOrigem).toBe('PREFERENCIA');
    expect(avisos[0].mensagem).toContain(
      `Empresa Alfa possui preferência cadastrada para recebimento das guias 8 dia(s) antes do vencimento. A guia da competência ${String(comp.mes).padStart(2, '0')}/${comp.ano} ainda não foi disponibilizada. Atenção ao prazo personalizado.`,
    );
    expect(await alertarDatasRecomendadas(agora)).toBe(0);

    await ana.post(`/api/interno/rotinas/${ids.pgfnAlfa}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Documentos recebidos por e-mail.' });
    await ana.upload(`/api/interno/rotinas/${ids.pgfnAlfa}/entregas`, { nome: 'parcela.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'Parcela PGFN' });
    const depois = await rotina(ids.pgfnAlfa);
    expect(depois.status).toBe('DISPONIVEL');
    expect(depois.recomendadaNaoAtendidaEm).not.toBeNull();
    expect(await prisma.auditLog.count({ where: { acao: 'rotina.data_recomendada_nao_atendida', entidadeId: ids.pgfnAlfa } })).toBe(1);
    // Já disponibilizada: recalcular não mexe mais
    await admin.patch(`/api/interno/empresas/${ids.alfa}`, { preferenciaEntregaTipo: 'ATE_DIA', preferenciaEntregaValor: 5 });
    expect((await rotina(ids.pgfnAlfa)).dataRecomendada).toEqual(depois.dataRecomendada);

    const ficha = await admin.get(`/api/interno/empresas/${ids.alfa}`);
    expect(ficha.body.preferenciasNaoAtendidas).toHaveLength(1);
    expect(ficha.body.preferenciasNaoAtendidas[0]).toMatchObject({ rotinaId: ids.pgfnAlfa });
  });

  it('só a PRIMEIRA disponibilização conta: republicar depois de um retrocesso não gera ocorrência', async () => {
    await ana.post(`/api/interno/rotinas/${ids.dasBeta}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Guia emitida com valor errado; refazer.' });
    await ana.patch(`/api/interno/rotinas/${ids.dasBeta}`, { vencimentoFiscal: iso(somarDias(agora, -1)) });
    expect((await rotina(ids.dasBeta)).dataRecomendada!.getTime()).toBeLessThan(agora.getTime());
    await ana.upload(`/api/interno/rotinas/${ids.dasBeta}/entregas`, { nome: 'das2.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS Beta (corrigida)' });
    const r = await rotina(ids.dasBeta);
    expect(r.status).toBe('DISPONIVEL');
    expect(r.recomendadaNaoAtendidaEm).toBeNull();
  });

  it('feriados: só o Administrador cadastra; municipal gera alerta só no município; fim de semana também alerta; nada é ajustado', async () => {
    const das = await rotina(ids.dasAlfa);
    const venc = das.vencimentoFiscal!;
    const corpo = { data: iso(venc), nome: 'Feriado municipal de teste', abrangencia: 'MUNICIPAL', uf: 'MA', municipio: 'Sao Luis' };
    expect((await ana.post('/api/interno/feriados', corpo)).status).toBe(403);
    expect((await ana.get('/api/interno/feriados')).status).toBe(403);
    expect((await resp.get('/api/interno/feriados')).status).toBe(403);
    expect((await admin.post('/api/interno/feriados', { ...corpo, abrangencia: 'ESTADUAL', uf: null })).status).toBe(400);
    expect((await admin.post('/api/interno/feriados', { ...corpo, municipio: '' })).status).toBe(400);
    const criado = await admin.post('/api/interno/feriados', corpo);
    expect(criado.status).toBe(201);
    expect((await admin.post('/api/interno/feriados', { ...corpo, municipio: 'São Luís' })).status).toBe(409);
    expect(await prisma.auditLog.count({ where: { acao: 'feriado.criado' } })).toBe(1);
    const lista = await admin.get(`/api/interno/feriados?ano=${venc.getUTCFullYear()}`);
    expect(lista.body.some((f: { id: string }) => f.id === criado.body.id)).toBe(true);
    expect(lista.body.filter((f: { abrangencia: string }) => f.abrangencia === 'NACIONAL')).toHaveLength(13);

    // Alfa (São Luís) recebe o alerta; Delta (Imperatriz), com o mesmo vencimento, não
    const painel = await admin.get(`/api/interno/painel?competencia=${competencia}&porPagina=50`);
    const linha = (id: string) => painel.body.itens.find((i: { id: string }) => i.id === id);
    expect(linha(ids.dasAlfa).alertaVencimento).toMatchObject({ tipo: 'FERIADO' });
    expect(linha(ids.dasAlfa).alertaVencimento.mensagem).toContain('Feriado municipal de teste');
    expect(linha(ids.dasDelta).vencimentoFiscal).toBe(linha(ids.dasAlfa).vencimentoFiscal);
    expect(linha(ids.dasDelta).alertaVencimento).toBeNull();
    // O vencimento NÃO é ajustado
    expect((await rotina(ids.dasAlfa)).vencimentoFiscal).toEqual(venc);
    const detalhe = await admin.get(`/api/interno/rotinas/${ids.dasAlfa}`);
    expect(detalhe.body.alertaVencimento).toMatchObject({ tipo: 'FERIADO' });
    expect(detalhe.body.preferenciaEntrega).toBe('até o dia 5');

    // Fim de semana: Gama com vencimento num domingo
    let domingo = somarDias(agora, 10);
    while (domingo.getUTCDay() !== 0) domingo = somarDias(domingo, 1);
    await ana.patch(`/api/interno/rotinas/${ids.dasGama}`, { vencimentoFiscal: iso(domingo) });
    expect((await admin.get(`/api/interno/rotinas/${ids.dasGama}`)).body.alertaVencimento).toMatchObject({ tipo: 'FIM_DE_SEMANA' });

    expect((await admin.delete(`/api/interno/feriados/${criado.body.id}`)).status).toBe(204);
    expect((await admin.get(`/api/interno/rotinas/${ids.dasAlfa}`)).body.alertaVencimento).toBeNull();
    expect(await prisma.auditLog.count({ where: { acao: 'feriado.removido' } })).toBe(1);
  });

  it('calendário interno: datas recomendadas, etapa real e alerta; o cliente vê a etapa e nunca a data recomendada', async () => {
    const venc = (await rotina(ids.dasAlfa)).vencimentoFiscal!;
    const de = iso(somarDias(agora, -20));
    const ate = iso(somarDias(venc, 1));
    const interno = await admin.get(`/api/interno/calendario?de=${de}&ate=${ate}`);
    expect(interno.status).toBe(200);
    const rec = interno.body.find((e: { tipo: string; rotinaId: string }) => e.tipo === 'DATA_RECOMENDADA' && e.rotinaId === ids.dasAlfa);
    expect(rec).toMatchObject({ origem: 'PREFERENCIA', etapa: 'APURACAO_NAO_IDENTIFICADA', concluido: false });
    const domingo = interno.body.find((e: { tipo: string; rotinaId: string }) => e.tipo === 'VENCIMENTO' && e.rotinaId === ids.dasGama);
    expect(domingo.alerta).toMatchObject({ tipo: 'FIM_DE_SEMANA' });
    const pgfn = interno.body.find((e: { tipo: string; rotinaId: string }) => e.tipo === 'DATA_RECOMENDADA' && e.rotinaId === ids.pgfnAlfa);
    expect(pgfn).toMatchObject({ naoAtendida: true, concluido: true, etapa: 'ENVIADO' });

    const cliente = await resp.get(`/api/cliente/empresas/${ids.alfa}/calendario?de=${de}&ate=${ate}`);
    expect(cliente.status).toBe(200);
    expect(cliente.body.some((e: { tipo: string }) => e.tipo === 'DATA_RECOMENDADA')).toBe(false);
    // A guia ainda não foi publicada: o vencimento automático da rotina não aparece ao cliente (só o que a equipe publicou/pediu)
    expect(cliente.body.some((e: { rotinaId: string }) => e.rotinaId === ids.dasAlfa)).toBe(false);
    // E o que aparece vem com o passo do cliente (shared/etapaCliente.ts), nunca o status interno
    expect(cliente.body.every((e: { etapa: string }) => ['ENVIAR_DOCUMENTOS', 'ESCRITORIO_TRABALHANDO', 'GUIA_DISPONIVEL', 'CONCLUIDO'].includes(e.etapa))).toBe(true);
    expect(cliente.body.every((e: { alerta?: unknown }) => e.alerta === undefined)).toBe(true);
    // Nada do calendário preventivo chega ao cliente
    const respostas = [
      cliente.body,
      (await resp.get(`/api/cliente/empresas/${ids.alfa}/dashboard`)).body,
      (await resp.get(`/api/cliente/empresas/${ids.alfa}/rotinas/${ids.dasAlfa}`)).body,
      (await resp.get(`/api/cliente/empresas/${ids.alfa}/rotinas/${ids.pgfnAlfa}`)).body,
      (await resp.get(`/api/cliente/empresas/${ids.alfa}`)).body,
      (await resp.get('/api/auth/me')).body,
    ];
    for (const corpo of respostas) expect(JSON.stringify(corpo)).not.toMatch(/dataRecomendada|DATA_RECOMENDADA|preferencia|recomendadaNaoAtendida|prazoInternoManual/i);
    // Isolamento: a Beta não é da responsável da Alfa
    expect((await resp.get(`/api/cliente/empresas/${ids.beta}/calendario?de=${de}&ate=${ate}`)).status).toBe(404);
  });

  it('importação de empresas: colunas de preferência (no máximo uma; em branco não altera) e recálculo', async () => {
    const linha = (pref: string) => `${formatarCnpj(cnpjDelta)};Empresa Delta;Simples Nacional;MA;Imperatriz;${pref}`;
    const cab = 'cnpj;razao_social;regime;uf;municipio;receber_ate_dia;receber_dias_antes_vencimento;receber_primeiro_dia_util;preferencia_observacao';
    const previa = await admin.upload('/api/interno/empresas/importacao/previa', { nome: 'c.csv', conteudo: Buffer.from([cab, linha('10;5;;')].join('\r\n'), 'utf8') });
    expect(previa.status).toBe(200);
    expect(JSON.stringify(previa.body)).toContain('preencha só uma das colunas');

    const ok = await admin.upload('/api/interno/empresas/importacao/confirmar', { nome: 'c.csv', conteudo: Buffer.from([cab, linha(';6;;Prefere com antecedência')].join('\r\n'), 'utf8') });
    expect(ok.status).toBe(200);
    expect(await prisma.empresa.findUniqueOrThrow({ where: { id: ids.delta } })).toMatchObject({ preferenciaEntregaTipo: 'DIAS_ANTES', preferenciaEntregaValor: 6, preferenciaEntregaObservacao: 'Prefere com antecedência' });
    const d = await rotina(ids.dasDelta);
    expect(d.dataRecomendadaOrigem).toBe('PREFERENCIA');
    expect(d.dataRecomendada).toEqual(calendarioDe('Imperatriz').diaUtilAteh(somarDias(d.vencimentoFiscal!, -6)));

    // Linha sem preferência: mantém a que existe
    await admin.upload('/api/interno/empresas/importacao/confirmar', { nome: 'c.csv', conteudo: Buffer.from([cab, linha(';;;')].join('\r\n'), 'utf8') });
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: ids.delta } })).preferenciaEntregaTipo).toBe('DIAS_ANTES');
  });

  it('feriados nacionais são criados uma única vez por ano (excluir um não o recria ao reiniciar)', async () => {
    const ano = comp.ano + 1;
    const umNacional = await prisma.feriado.findFirstOrThrow({ where: { abrangencia: 'NACIONAL', data: { gte: dataDia(ano, 1, 1), lte: dataDia(ano, 12, 31) } } });
    await admin.delete(`/api/interno/feriados/${umNacional.id}`);
    expect(await garantirFeriadosNacionais([ano])).toBe(0);
    expect(await garantirFeriadosNacionais([ano], { forcar: true })).toBe(1);
  });

  it('alerta de preferência na tela da rotina (8.7): só quando a data vem da preferência e a guia ainda não foi disponibilizada', async () => {
    const rotulo = `${String(comp.mes).padStart(2, '0')}/${comp.ano}`;
    // Gama sem preferência: regra geral, sem alerta
    expect((await rotina(ids.dasGama)).dataRecomendadaOrigem).toBe('REGRA_GERAL');
    expect((await ana.get(`/api/interno/rotinas/${ids.dasGama}`)).body.alertaPreferencia).toBeNull();

    await admin.patch(`/api/interno/empresas/${ids.gama}`, { preferenciaEntregaTipo: 'DIAS_ANTES', preferenciaEntregaValor: 10 });
    expect((await rotina(ids.dasGama)).dataRecomendadaOrigem).toBe('PREFERENCIA');
    expect((await ana.get(`/api/interno/rotinas/${ids.dasGama}`)).body.alertaPreferencia).toBe(
      `Empresa Gama possui preferência cadastrada para recebimento das guias 10 dia(s) antes do vencimento. A guia da competência ${rotulo} ainda não foi disponibilizada. Atenção ao prazo personalizado.`,
    );

    // Disponibilizada: o alerta some
    await ana.post(`/api/interno/rotinas/${ids.dasGama}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Documentos recebidos por e-mail.' });
    expect((await ana.upload(`/api/interno/rotinas/${ids.dasGama}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS Gama' })).status).toBe(201);
    expect((await ana.get(`/api/interno/rotinas/${ids.dasGama}`)).body.alertaPreferencia).toBeNull();
    // Nunca chega ao cliente (a rotina da Alfa tem preferência e não foi disponibilizada)
    expect(JSON.stringify((await resp.get(`/api/cliente/empresas/${ids.alfa}/rotinas/${ids.dasAlfa}`)).body)).not.toMatch(/alertaPreferencia|prazo personalizado/i);
  });
});
