import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { etapasDoMes, locaisDoMes, motivoNaoSeAplica, rotuloEtapaChecklist, type ChecklistDaEmpresa, type EtapaChecklist, type RespostaChecklistEmpresas } from '../../shared/checklistEmpresa';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/** D510 a D512 — checklist da apuração por empresa e mês, em Minhas atividades. Dados sintéticos. */
describe('Checklist por empresa', () => {
  const ids: Record<string, string> = {};
  const quem = {} as Record<'ana' | 'bruno' | 'supervisora' | 'gestora' | 'admin' | 'cliente', ClienteHttp>;

  const lista = async (p: ClienteHttp, filtro = ''): Promise<RespostaChecklistEmpresas> => {
    const r = await p.get(`/api/interno/checklist-empresas?competencia=2026-11${filtro}`);
    expect(r.status).toBe(200);
    return r.body;
  };
  const empresa = async (p: ClienteHttp, id: string, filtro = '') => (await lista(p, filtro)).itens.find((e) => e.id === id) as ChecklistDaEmpresa;
  const marcar = (p: ClienteHttp, id: string, etapa: string, feito = true, competencia = '2026-11', apuradoEm: string | undefined = etapa.startsWith('APURAR') && feito ? 'SITTAX' : undefined) =>
    p.put(`/api/interno/checklist-empresas/${id}/${etapa}`, { competencia, feito, apuradoEm });
  const situacao = (e: ChecklistDaEmpresa, etapa: EtapaChecklist) => e.etapas.find((x) => x.etapa === etapa)!.situacao;
  const publicar = async (rotina: string, tipo: string, extras: Record<string, string> = {}) => {
    const r = await quem.ana.upload(`/api/interno/rotinas/${rotina}/entregas`, { nome: `${tipo}.pdf`, conteudo: Buffer.concat([PDF, Buffer.from(tipo)]) }, { tipo, titulo: tipo, ...extras });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };
  const cancelar = async (titulo: string) => {
    const e = await prisma.entrega.findFirstOrThrow({ where: { empresaId: ids.alfa, titulo, canceladaEm: null } });
    expect((await quem.ana.post(`/api/interno/entregas/${e.id}/cancelar`, { motivo: 'Arquivo trocado' })).status).toBe(200);
  };

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    for (const [chave, perfilInterno] of [['admin', 'ADMIN'], ['gestora', 'GESTOR'], ['supervisora', 'SUPERVISOR'], ['ana', 'FISCAL'], ['bruno', 'FISCAL']])
      ids[chave] = (await criarUsuario({ email: `${chave}@gcf.test`, nome: chave, tipo: 'INTERNO', perfilInterno })).id;
    const alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: ids.ana });
    const lucro = await criarEmpresa({ razaoSocial: 'Empresa Lucro', responsavelFiscalId: ids.ana, regime: 'LUCRO_PRESUMIDO' });
    const beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: ids.bruno });
    const semRotina = await criarEmpresa({ razaoSocial: 'Empresa Sem Rotina', responsavelFiscalId: ids.ana });
    Object.assign(ids, { alfa: alfa.id, lucro: lucro.id, beta: beta.id, semRotina: semRotina.id });
    await vincular((await criarUsuario({ email: 'cliente@alfa.test' })).id, alfa, 'RESPONSAVEL');
    for (const p of ['ana', 'bruno', 'supervisora', 'gestora', 'admin'] as const) quem[p] = await logar(`${p}@gcf.test`);
    quem.cliente = await logar('cliente@alfa.test');
    const tipo = async (codigo: string) => (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo } })).id;
    await quem.admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: await tipo('SIMPLES_DAS'), empresaIds: [alfa.id, beta.id] });
    await quem.admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: await tipo('ICMS'), empresaIds: [lucro.id] });
    await quem.admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    ids.das = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } })).id;
    ids.icms = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: lucro.id } })).id;
    await prisma.rotinaCompetencia.updateMany({ data: { status: 'EM_ANDAMENTO' } });
  });

  it('o Fiscal vê as empresas da carteira com rotina no mês; o Supervisor pode ver todas', async () => {
    const daAna = await lista(quem.ana, '&todas=true');
    expect(daAna).toMatchObject({ competencia: '2026-11', competencias: ['2026-11'], empresas: 2, finalizadas: 0 });
    expect(daAna.itens.map((e) => e.razaoSocial).sort()).toEqual(['Empresa Alfa', 'Empresa Lucro']);
    expect((await lista(quem.bruno)).itens.map((e) => e.id)).toEqual([ids.beta]);
    expect((await lista(quem.supervisora, '&todas=true')).empresas).toBe(3);
    expect((await quem.ana.get('/api/interno/checklist-empresas')).body.competencia).toBe('2026-11');
  });

  it('D514 — cada tributação tem a própria lista; o que não vale no mês não conta e não pode ser marcado', async () => {
    const [alfa, lucro] = [await empresa(quem.ana, ids.alfa), await empresa(quem.ana, ids.lucro)];
    expect(alfa.etapas.map((e) => e.etapa)).toEqual(['BAIXAR_NOTAS', 'IMPORTAR_NOTAS', 'CONFERIR_NOTAS', 'DIFAL', 'APURAR', 'TRANSMITIR_PGDAS', 'ENVIAR_ARQUIVOS']);
    expect(lucro.etapas.map((e) => e.etapa)).toEqual(['BAIXAR_NOTAS', 'IMPORTAR_NOTAS', 'CONFERIR_NOTAS', 'DIFAL', 'APURAR', 'APURAR_LUCRO', 'GERAR_GUIAS', 'ENVIAR_ARQUIVOS', 'DECLARACOES']);
    // Com ICMS, o DIFAL vale; o IRPJ e a CSLL não, porque novembro não fecha trimestre
    expect([situacao(lucro, 'DIFAL'), situacao(lucro, 'APURAR_LUCRO')]).toEqual(['A_FAZER', 'NAO_SE_APLICA']);
    expect([alfa.total, lucro.total]).toEqual([8, 9]);
    for (const [id, etapa] of [[ids.lucro, 'APURAR_LUCRO'], [ids.lucro, 'TRANSMITIR_PGDAS'], [ids.alfa, 'DECLARACOES']]) expect((await marcar(quem.ana, id, etapa)).body).toMatchObject({ codigo: 'ETAPA_NAO_SE_APLICA' });
    // Passo só da empresa: marca, desmarca e não mexe na rotina
    expect((await marcar(quem.ana, ids.lucro, 'DECLARACOES')).status).toBe(200);
    expect((await empresa(quem.ana, ids.lucro)).feitas).toBe(1);
    expect((await marcar(quem.ana, ids.lucro, 'DECLARACOES', false)).status).toBe(200);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.icms } })).etapasApuracao).toBe(0);
  });

  it('D514 — MEI, trimestre, estimativa, prestadora sem ICMS e a troca para CBS e IBS em 2027', () => {
    const nov = { ano: 2026, mes: 11 };
    expect(motivoNaoSeAplica('APURAR', 'MEI', nov, ['SIMPLES_DAS'])).toMatch(/MEI/);
    expect(motivoNaoSeAplica('LIMITE_MEI', 'MEI', nov, ['SIMPLES_DAS'])).toBeNull();
    expect(motivoNaoSeAplica('APURAR_LUCRO', 'LUCRO_PRESUMIDO', { ano: 2026, mes: 12 }, ['ISS'])).toBeNull();
    expect(motivoNaoSeAplica('APURAR_LUCRO', 'LUCRO_REAL', nov, ['IRPJ_ESTIMATIVA'])).toBeNull();
    expect(motivoNaoSeAplica('DIFAL', 'LUCRO_PRESUMIDO', nov, ['ISS'])).toMatch(/ICMS/);
    expect(motivoNaoSeAplica('DIFAL', 'SIMPLES_NACIONAL', nov, ['SIMPLES_DAS'])).toBeNull();
    expect(rotuloEtapaChecklist('APURAR', 'LUCRO_REAL', nov)).toContain('PIS e Cofins');
    expect(rotuloEtapaChecklist('APURAR', 'LUCRO_REAL', { ano: 2027, mes: 1 })).toContain('CBS e IBS');
    expect(rotuloEtapaChecklist('GERAR_GUIAS', 'MEI', nov)).toBe('Gerar o DAS');
  });

  it('D518 — CBS e IBS em 2027: saldo definitivo de janeiro a outubro, Simples por fora do DAS e nada disso em 2026', () => {
    const em = (mes: number, ano = 2027) => ({ ano, mes });
    const tem = (regime: string, c: { ano: number; mes: number }, rotinas: string[]) => etapasDoMes(regime, c, rotinas).includes('SALDO_CBS_IBS');
    expect([tem('LUCRO_REAL', em(12, 2026), ['CBS']), tem('LUCRO_REAL', em(1), ['CBS', 'IBS']), tem('LUCRO_PRESUMIDO', em(10), ['CBS']), tem('LUCRO_REAL', em(11), ['CBS']), tem('LUCRO_REAL', em(1), ['ICMS'])]).toEqual([false, true, true, false, false]);
    expect([tem('SIMPLES_NACIONAL', em(1), ['SIMPLES_DAS']), tem('SIMPLES_NACIONAL', em(1), ['SIMPLES_DAS', 'CBS', 'IBS']), tem('MEI', em(1), ['SIMPLES_DAS'])]).toEqual([false, true, false]);
    expect(motivoNaoSeAplica('SALDO_CBS_IBS', 'LUCRO_REAL', em(12, 2026), ['PIS_COFINS'])).toMatch(/Não se aplica/);
    // O IBS de janeiro a março vence inteiro em 30/04: o saldo definitivo é só da CBS
    expect(rotuloEtapaChecklist('SALDO_CBS_IBS', 'LUCRO_REAL', em(1))).toMatch(/da CBS até 31\/03\/2027/);
    expect(rotuloEtapaChecklist('SALDO_CBS_IBS', 'LUCRO_REAL', em(6))).toMatch(/da CBS e do IBS até 13\/08\/2027/);
    expect(rotuloEtapaChecklist('GERAR_GUIAS', 'LUCRO_REAL', em(12, 2026))).toBe('Gerar as guias');
    expect([em(12, 2026), em(1)].map((c) => /créditos/.test(rotuloEtapaChecklist('CONFERIR_NOTAS', 'LUCRO_PRESUMIDO', c)))).toEqual([false, true]);
    expect(rotuloEtapaChecklist('APURAR', 'SIMPLES_NACIONAL', em(1), ['SIMPLES_DAS'])).not.toContain('CBS');
    expect(rotuloEtapaChecklist('APURAR', 'SIMPLES_NACIONAL', em(1), ['CBS'])).toContain('por fora do DAS');
    expect([locaisDoMes('2026-12').includes('APURACAO_ASSISTIDA'), locaisDoMes('2027-01').includes('APURACAO_ASSISTIDA')]).toEqual([false, true]);
  });

  it('marca em qualquer ordem, guarda quem e quando, repetir não duplica e desmarcar volta; tudo na auditoria', async () => {
    const juntas = await Promise.all([marcar(quem.ana, ids.alfa, 'APURAR'), marcar(quem.supervisora, ids.alfa, 'APURAR')]);
    expect(juntas.map((r) => r.status)).toEqual([200, 200]);
    expect(await prisma.checklistEmpresa.count()).toBe(1);
    expect((await marcar(quem.ana, ids.alfa, 'BAIXAR_NOTAS')).status).toBe(200);
    const e = await empresa(quem.ana, ids.alfa);
    expect(e.feitas).toBe(2);
    expect(e.etapas[0]).toMatchObject({ situacao: 'FEITA', feitoPor: 'ana', feitoEm: expect.any(String) });
    expect((await marcar(quem.ana, ids.alfa, 'APURAR', false)).status).toBe(200);
    expect(situacao(await empresa(quem.ana, ids.alfa), 'APURAR')).toBe('A_FAZER');
    expect(await prisma.auditLog.count({ where: { acao: 'checklist.passo_marcado', empresaId: ids.alfa } })).toBe(2);
    expect(await prisma.auditLog.count({ where: { acao: 'checklist.passo_desmarcado', empresaId: ids.alfa } })).toBe(1);
  });

  it('D540 — marcar "Baixar notas" na empresa inicia a apuração; a rotina que espera o cliente não muda de situação', async () => {
    const status = async () => (await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.das } })).status;
    const por = async (s: string) => {
      expect((await marcar(quem.ana, ids.alfa, 'BAIXAR_NOTAS', false)).status).toBe(200);
      await prisma.rotinaCompetencia.update({ where: { id: ids.das }, data: { status: s } });
      expect((await marcar(quem.ana, ids.alfa, 'BAIXAR_NOTAS')).status).toBe(200);
    };
    await por('AGUARDANDO_CLIENTE');
    expect(await status()).toBe('AGUARDANDO_CLIENTE');
    await por('DOCUMENTOS_EM_ANALISE');
    expect(await status()).toBe('EM_ANDAMENTO');
  });

  it('permissões: outra carteira 404, Gestora e cliente 403; o "Finalizado" não pode ser marcado à mão', async () => {
    expect((await marcar(quem.bruno, ids.alfa, 'APURAR')).status).toBe(404);
    expect((await marcar(quem.ana, ids.semRotina, 'APURAR')).status).toBe(404);
    expect((await marcar(quem.ana, ids.alfa, 'APURAR', true, '2026-10')).status).toBe(404);
    for (const p of [quem.gestora, quem.cliente]) {
      expect((await p.get('/api/interno/checklist-empresas')).status).toBe(403);
      expect((await marcar(p, ids.alfa, 'APURAR')).status).toBe(403);
    }
    expect((await marcar(quem.ana, ids.alfa, 'FINALIZADO')).status).toBe(400);
  });

  it('finaliza sozinho quando o último documento fica disponível ao cliente, e volta se um for cancelado', async () => {
    expect((await empresa(quem.ana, ids.alfa)).documentos).toMatchObject({ anexados: 0, total: 4 });
    for (const t of ['GUIA', 'EXTRATO', 'RECIBO']) await publicar(ids.das, t);
    // Pronto, mas o cliente ainda não vê: não finaliza
    await publicar(ids.das, 'DECLARACAO', { prontaParaEnvio: 'true' });
    const quase = await empresa(quem.ana, ids.alfa);
    expect(quase).toMatchObject({ finalizada: false, documentos: { anexados: 3, total: 4, faltam: [{ rotinaId: ids.das, documento: 'Comprovante de declaração', situacao: 'PREPARADO' }] } });
    await cancelar('DECLARACAO');
    await prisma.arquivo.updateMany({ data: { criadoEm: new Date('2026-01-01') } });
    await publicar(ids.das, 'DECLARACAO');
    const pronta = await empresa(quem.ana, ids.alfa);
    // Só os documentos decidem: os outros passos que ficaram por marcar continuam assim
    expect(pronta).toMatchObject({ finalizada: true, feitas: 2, total: 8, documentos: { anexados: 4, total: 4, faltam: [] } });
    const l = await lista(quem.ana);
    expect(l.finalizadas).toBe(1);
    await cancelar('RECIBO');
    expect((await empresa(quem.ana, ids.alfa)).finalizada).toBe(false);
  });

  it('rotina de outro responsável impede de finalizar, mas o Fiscal só vê a quantidade', async () => {
    await prisma.rotinaCompetencia.update({ where: { id: ids.icms }, data: { responsavelId: ids.ana } });
    await prisma.empresa.update({ where: { id: ids.beta }, data: { responsavelFiscalId: ids.bruno } });
    const das = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids.lucro } });
    await prisma.empresa.update({ where: { id: ids.lucro }, data: { responsavelFiscalId: ids.supervisora } });
    const outra = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'ISS' } });
    const re = await prisma.rotinaEmpresa.create({ data: { empresaId: ids.lucro, tipoRotinaId: outra.id } });
    await prisma.rotinaCompetencia.create({ data: { rotinaEmpresaId: re.id, competenciaId: das.competenciaId, empresaId: ids.lucro, tipoRotinaId: outra.id, status: 'EM_ANDAMENTO', responsavelId: ids.bruno } });
    const vistaDaAna = await empresa(quem.ana, ids.lucro);
    // D519 — a janela só oferece as rotinas que a pessoa pode abrir
    expect(vistaDaAna.rotinas).toHaveLength(1);
    expect((await empresa(quem.supervisora, ids.lucro, '&todas=true')).rotinas).toHaveLength(2);
    expect(vistaDaAna.documentos).toMatchObject({ total: 2, faltam: [{ documento: 'Guia ICMS' }], faltamDeOutroResponsavel: 1 });
    expect((await empresa(quem.supervisora, ids.lucro, '&todas=true')).documentos).toMatchObject({ faltam: expect.arrayContaining([expect.objectContaining({ documento: 'Guia ISS' })]), faltamDeOutroResponsavel: 0 });
  });

  it('D515 — a lista de Minhas atividades traz as empresas do mês e o que está atrasado em outros; com faixa, busca ou mês, só o recorte', async () => {
    await prisma.rotinaCompetencia.updateMany({ data: { prazoInterno: null, vencimentoFiscal: null } });
    const empresas = async (f: string) => new Set((await quem.bruno.get(`/api/interno/painel?agrupar=true${f}`)).body.itens.map((l: { empresa: { id: string } }) => l.empresa.id));
    const lista = '&competencia=2026-11&comUrgentes=true';
    expect(await empresas(lista)).toEqual(new Set([ids.beta, ids.lucro]));
    expect(await empresas(`${lista}&busca=beta`)).toEqual(new Set([ids.beta]));
    expect(await empresas(`${lista}&faixa=ATRASADAS`)).toEqual(new Set());
    // Uma rotina atrasada de outro mês, numa empresa da carteira
    const nov = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids.beta } });
    const out = await prisma.competencia.create({ data: { ano: 2026, mes: 10 } });
    await prisma.rotinaCompetencia.create({ data: { rotinaEmpresaId: nov.rotinaEmpresaId, competenciaId: out.id, empresaId: ids.beta, tipoRotinaId: nov.tipoRotinaId, status: 'EM_ANDAMENTO', prazoInterno: new Date('2026-10-20T00:00:00Z') } });
    const painel = async (f: string) => (await quem.bruno.get(`/api/interno/painel?agrupar=true${f}`)).body;
    const comAtrasada = await painel(lista);
    expect(comAtrasada.total).toBe((await painel('&competencia=2026-11')).total + 1);
    expect(comAtrasada.resumo.faixas).toEqual({ ATRASADAS: 1, HOJE: 0, PROXIMOS_3: 0 });
    expect(await empresas(`${lista}&faixa=ATRASADAS`)).toEqual(new Set([ids.beta]));
    expect((await painel('&competencia=2026-11')).resumo.faixas.ATRASADAS).toBe(0);
    // O que é de outra carteira continua de fora
    const daAna = (await quem.ana.get(`/api/interno/painel?agrupar=true${lista}`)).body.itens as { empresa: { id: string } }[];
    expect(daAna.some((l) => l.empresa.id === ids.beta)).toBe(false);
  });

  it('D512 — marcar na empresa marca a etapa nas rotinas, na ordem delas; desmarcar desfaz só o que o checklist marcou', async () => {
    const r = async () => (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids.beta } }));
    const rotina = (await r()).id;
    // O passo 2 antes do 1: a rotina espera, porque lá é uma etapa por vez
    await marcar(quem.bruno, ids.beta, 'IMPORTAR_NOTAS');
    expect((await r()).etapasApuracao).toBe(0);
    await marcar(quem.bruno, ids.beta, 'BAIXAR_NOTAS');
    expect((await r()).etapasApuracao).toBe(2);
    expect(await prisma.etapaApuracao.count({ where: { rotinaCompetenciaId: rotina, desfeitaEm: null, concluidaPorId: ids.bruno } })).toBe(2);
    expect((await marcar(quem.bruno, ids.beta, 'BAIXAR_NOTAS', false)).status).toBe(200);
    expect((await r()).etapasApuracao).toBe(0);
    await marcar(quem.bruno, ids.beta, 'BAIXAR_NOTAS');
    expect((await r()).etapasApuracao).toBe(2);
    // Marcada dentro da rotina, a única da empresa: o passo aparece feito, e só se desfaz lá (D502)
    expect((await quem.bruno.post(`/api/interno/rotinas/${rotina}/apuracao/APURACAO/feito`)).status).toBe(200);
    expect(situacao(await empresa(quem.bruno, ids.beta), 'APURAR')).toBe('FEITA');
    for (const etapa of ['APURAR', 'BAIXAR_NOTAS']) expect((await marcar(quem.bruno, ids.beta, etapa, false)).body).toMatchObject({ codigo: 'MARCADO_NA_ROTINA' });
    expect((await r()).etapasApuracao).toBe(3);
    // O Supervisor desfaz na rotina, e o passo da empresa volta junto
    for (const etapa of ['APURACAO', 'IMPORTAR_NOTAS']) expect((await quem.supervisora.post(`/api/interno/rotinas/${rotina}/apuracao/desfazer`, { etapa, motivo: 'Faltou nota' })).status).toBe(200);
    const e = await empresa(quem.bruno, ids.beta);
    expect([situacao(e, 'BAIXAR_NOTAS'), situacao(e, 'IMPORTAR_NOTAS'), situacao(e, 'APURAR')]).toEqual(['FEITA', 'A_FAZER', 'A_FAZER']);
    // Os que têm etapa na rotina marcados: a verificação dos arquivos continua sendo da rotina
    for (const etapa of ['IMPORTAR_NOTAS', 'APURAR', 'DIFAL', 'ENVIAR_ARQUIVOS']) await marcar(quem.bruno, ids.beta, etapa);
    expect((await r()).etapasApuracao).toBe(4);
  });

  it('D526 — o cliente vê só a porcentagem e a frase, que sobem com os passos; outra empresa é 404', async () => {
    const andamento = async () => (await quem.cliente.get(`/api/cliente/empresas/${ids.alfa}/dashboard?competencia=2026-11`)).body;
    await prisma.checklistEmpresa.deleteMany({ where: { empresaId: ids.alfa } });
    await prisma.rotinaCompetencia.update({ where: { id: ids.das }, data: { etapasApuracao: 0 } });
    expect((await andamento()).andamento).toEqual({ percentual: 0, frase: 'A apuração ainda não começou' });
    await marcar(quem.ana, ids.alfa, 'BAIXAR_NOTAS');
    expect((await andamento()).andamento).toEqual({ percentual: 13, frase: 'A equipe está apurando o mês' }); // 1 de 8
    await marcar(quem.ana, ids.alfa, 'APURAR');
    const corpo = await andamento();
    expect(corpo.andamento).toEqual({ percentual: 25, frase: 'Apuração feita, preparando os seus documentos' });
    // Nem o passo, nem o lugar, nem quem fez
    expect(JSON.stringify(corpo)).not.toMatch(/BAIXAR_NOTAS|SITTAX|feitoPor|apuradoEm/);
    await marcar(quem.ana, ids.alfa, 'APURAR', false);
    expect((await andamento()).andamento.percentual).toBe(13);
    await publicar(ids.das, 'RECIBO');
    expect((await andamento()).andamento.percentual).toBe(100);
    await cancelar('RECIBO');
    await marcar(quem.ana, ids.alfa, 'BAIXAR_NOTAS', false);
    expect((await quem.cliente.get(`/api/cliente/empresas/${ids.beta}/dashboard`)).status).toBe(404);
  });

  it('D535 — sem guia publicada, a barra do cliente para em 50%; com a primeira guia, volta à conta dos passos', async () => {
    const percentual = async () => (await quem.cliente.get(`/api/cliente/empresas/${ids.alfa}/dashboard?competencia=2026-11`)).body.andamento.percentual;
    const guias = { empresaId: ids.alfa, tipo: 'GUIA', disponibilizadaEm: { not: null }, canceladaEm: null, rotinaCompetencia: { competencia: { ano: 2026, mes: 11 } } };
    const publicadas = await prisma.entrega.findMany({ where: guias, select: { id: true, disponibilizadaEm: true } });
    expect(publicadas.length).toBeGreaterThan(0);
    await prisma.entrega.updateMany({ where: guias, data: { disponibilizadaEm: null } });
    const aFazer = (await empresa(quem.ana, ids.alfa)).etapas.filter((e) => e.situacao === 'A_FAZER').map((e) => e.etapa);
    for (const etapa of aFazer) expect((await marcar(quem.ana, ids.alfa, etapa)).status).toBe(200);
    const e = await empresa(quem.ana, ids.alfa);
    const conta = Math.round((e.feitas / e.total) * 100);
    expect(conta).toBe(88); // 7 de 8: o caso que o T.I. viu
    expect(await percentual()).toBe(50);
    await prisma.entrega.update({ where: { id: publicadas[0].id }, data: { disponibilizadaEm: publicadas[0].disponibilizadaEm } });
    expect(await percentual()).toBe(88);
    for (const p of publicadas) await prisma.entrega.update({ where: { id: p.id }, data: { disponibilizadaEm: p.disponibilizadaEm } });
    for (const etapa of aFazer) await marcar(quem.ana, ids.alfa, etapa, false);
  });

  it('D513 — a apuração só é marcada com o lugar; trocar o lugar não muda quem marcou, e desmarcar apaga', async () => {
    const put = (corpo: object) => quem.ana.put(`/api/interno/checklist-empresas/${ids.alfa}/APURAR`, { competencia: '2026-11', feito: true, ...corpo });
    const passo = async () => (await empresa(quem.ana, ids.alfa)).etapas.find((x) => x.etapa === 'APURAR')!;
    expect((await put({})).body).toMatchObject({ codigo: 'FALTA_ONDE_APUROU' });
    expect((await put({ apuradoEm: 'PLANILHA' })).status).toBe(400);
    expect((await passo()).situacao).toBe('A_FAZER');
    expect((await put({ apuradoEm: 'ECAC' })).status).toBe(200);
    const antes = await passo();
    expect(antes).toMatchObject({ situacao: 'FEITA', apuradoEm: 'ECAC', feitoPor: 'ana' });
    expect((await marcar(quem.supervisora, ids.alfa, 'APURAR', true, '2026-11', 'DOMINIO')).status).toBe(200);
    expect(await passo()).toEqual({ ...antes, apuradoEm: 'DOMINIO' });
    expect(await prisma.auditLog.count({ where: { acao: 'checklist.local_alterado', empresaId: ids.alfa } })).toBe(1);
    expect((await marcar(quem.ana, ids.alfa, 'APURAR', false)).status).toBe(200);
    expect(await passo()).toMatchObject({ situacao: 'A_FAZER', apuradoEm: null });
  });

  it('D513 — apuração marcada dentro da rotina: dá para dizer onde foi, sem mexer na rotina', async () => {
    const r = () => prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids.beta } });
    await prisma.checklistEmpresa.deleteMany({ where: { empresaId: ids.beta } });
    const { etapasApuracao } = await r();
    expect(etapasApuracao).toBe(4);
    const passo = async () => (await empresa(quem.bruno, ids.beta)).etapas.find((x) => x.etapa === 'APURAR')!;
    expect(await passo()).toMatchObject({ situacao: 'FEITA', apuradoEm: null });
    expect((await marcar(quem.bruno, ids.beta, 'APURAR', true, '2026-11', 'SEFAZ')).status).toBe(200);
    expect(await passo()).toMatchObject({ situacao: 'FEITA', apuradoEm: 'SEFAZ', feitoPor: 'bruno' });
    expect((await r()).etapasApuracao).toBe(4);
  });

  it('D516 — o resumo conta as rotinas do mês e as entregues no prazo; a que espera o cliente não pesa, e o Fiscal só vê as dele', async () => {
    const dia = (d: string) => new Date(`${d}T00:00:00.000Z`);
    const { competenciaId, tipoRotinaId } = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.icms } });
    const resumida = await criarEmpresa({ razaoSocial: 'Empresa do Resumo', regime: 'LUCRO_PRESUMIDO', responsavelFiscalId: ids.bruno });
    // Cada situação numa rotina da empresa do resumo, com o prazo interno em 10/11
    const casos = [
      { status: 'DISPONIVEL', disponibilizadoEm: new Date('2026-11-10T15:00:00.000Z') }, // no dia do prazo
      { status: 'RECEBIMENTO_CONFIRMADO', disponibilizadoEm: new Date('2026-11-12T15:00:00.000Z') }, // depois
      { status: 'EM_ANDAMENTO' }, // atrasada com a equipe
      { status: 'AGUARDANDO_CLIENTE' }, // atrasada, mas espera o cliente
    ];
    for (const [i, caso] of casos.entries()) {
      const config = await prisma.rotinaEmpresa.create({ data: { empresaId: resumida.id, tipoRotinaId, descricao: `Resumo ${i}` } });
      await prisma.rotinaCompetencia.create({ data: { rotinaEmpresaId: config.id, empresaId: resumida.id, tipoRotinaId, competenciaId, responsavelId: ids.bruno, prazoInterno: dia('2026-11-10'), ...caso } });
    }
    const resumoDe = async (p: ClienteHttp, filtro = '') => (await lista(p, filtro)).resumo!;
    const soDela = await resumoDe(quem.bruno);
    expect(soDela).toMatchObject({ entregues: 2, comCliente: 1, programadas: 0 });
    expect(soDela.prazo.noPrazo).toBe(1);
    expect(soDela.total).toBe(soDela.entregues + soDela.comEquipe + soDela.comCliente + soDela.programadas);

    // O Supervisor vê a equipe e pode escolher um responsável; para o Fiscal, o pedido de outra pessoa não traz nada dela
    const [equipe, daAna] = [await resumoDe(quem.supervisora, '&todas=true'), await resumoDe(quem.ana)];
    expect(await resumoDe(quem.supervisora, `&todas=true&responsavelId=${ids.bruno}`)).toMatchObject({ total: soDela.total, prazo: soDela.prazo });
    expect(equipe.total).toBeGreaterThan(soDela.total);
    expect(daAna.total).toBeLessThan(equipe.total);
    expect((await resumoDe(quem.ana, `&todas=true&responsavelId=${ids.bruno}`)).total).toBeLessThanOrEqual(daAna.total);
    await prisma.empresa.delete({ where: { id: resumida.id } });
  });

  it('o cliente não recebe nada do checklist, e a situação das rotinas não muda ao marcar', async () => {
    const antes = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.das } });
    await marcar(quem.ana, ids.alfa, 'ENVIAR_ARQUIVOS');
    expect(await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.das } })).toEqual(antes);
    for (const url of [`rotinas/${ids.das}`, 'dashboard']) {
      const r = await quem.cliente.get(`/api/cliente/empresas/${ids.alfa}/${url}`);
      expect(r.status).toBe(200);
      expect(JSON.stringify(r.body)).not.toMatch(/checklist|ENVIAR_ARQUIVOS|BAIXAR_NOTAS|apuradoEm/i);
    }
  });
});
