import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirPadroesIniciais } from '../src/modules/lotes/padroes.service';
import { garantirTiposEntregaIniciais, listarTiposEntrega } from '../src/modules/entregas/tiposEntrega.service';
import { nomeTipoEntrega, sugerirTipoEntrega, tiposOferecidos, tributacaoDaRotina, type TipoDocumentoEntrega, type TributacaoEntrega } from '../../shared/tiposEntrega';
import { pdfDasSintetico, pdfDemo } from '../../prisma/seed-util';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Documentos que a equipe envia, por tributação (D506 a D509): o cadastro "Tipos de entrega", a lista oferecida ao publicar,
 * o nome que fica na entrega e a importação. Dados e PDFs sintéticos.
 */
describe('Tipos de entrega, por tributação', () => {
  const ids: Record<string, string> = {};
  const empresas: Record<'simples' | 'lucro' | 'doBruno', { id: string; cnpj: string }> = {} as never;
  let tipos: Record<string, string>;
  let admin: ClienteHttp;
  let supervisora: ClienteHttp;
  let beatriz: ClienteHttp;
  let gestora: ClienteHttp;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let cliente: ClienteHttp;

  // Na competência 11/2026; a troca de 2027 está em tiposPorMes.test.ts
  const oferecidos = async (t: TributacaoEntrega) => tiposOferecidos(await listarTiposEntrega(), t, { ano: 2026, mes: 11 });
  const nomes = async (t: TributacaoEntrega) => (await oferecidos(t)).map((x) => x.nome);
  const tipoPorNome = async (nome: string) => (await prisma.tipoDocumentoEntrega.findUniqueOrThrow({ where: { nome } })).id;
  const entrega = (titulo: string) => prisma.entrega.findFirstOrThrow({ where: { titulo } });
  const publicar = (quem: ClienteHttp, rotina: string, campos: Record<string, string>) => quem.upload(`/api/interno/rotinas/${rotina}/entregas`, { nome: 'guia.pdf', conteudo: pdfDemo(campos.titulo, ['Documento sintético de teste']) }, campos);

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    // Ordem de quem já usa o sistema: os padrões da importação existem antes do cadastro de tipos
    await garantirPadroesIniciais();
    await garantirTiposEntregaIniciais();
    for (const [chave, nome, perfilInterno] of [['admin', 'Administrador', 'ADMIN'], ['gestora', 'Gestora', 'GESTOR'], ['supervisora', 'Sílvia Supervisora', 'SUPERVISOR'], ['beatriz', 'Beatriz Administradora', 'ADMIN'], ['ana', 'Ana Fiscal', 'FISCAL'], ['bruno', 'Bruno Fiscal', 'FISCAL']])
      ids[chave] = (await criarUsuario({ email: `${chave}@gcf.test`, nome, tipo: 'INTERNO', perfilInterno })).id;
    empresas.simples = await criarEmpresa({ razaoSocial: 'Empresa Simples', responsavelFiscalId: ids.ana });
    empresas.lucro = await criarEmpresa({ razaoSocial: 'Empresa Presumida', regime: 'LUCRO_PRESUMIDO', responsavelFiscalId: ids.ana });
    empresas.doBruno = await criarEmpresa({ razaoSocial: 'Empresa do Bruno', responsavelFiscalId: ids.bruno });
    const resp = await criarUsuario({ email: 'resp@simples.test', nome: 'Renata' });
    await vincular(resp.id, empresas.simples, 'RESPONSAVEL');
    [admin, beatriz, supervisora, gestora, ana, bruno, cliente] = await Promise.all(['admin@gcf.test', 'beatriz@gcf.test', 'supervisora@gcf.test', 'gestora@gcf.test', 'ana@gcf.test', 'bruno@gcf.test', 'resp@simples.test'].map((e) => logar(e)));

    const rotina = Object.fromEntries((await prisma.tipoRotina.findMany()).map((t) => [t.codigo, t.id]));
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: rotina.SIMPLES_DAS, empresaIds: [empresas.simples.id, empresas.doBruno.id] });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: rotina.ICMS, empresaIds: [empresas.lucro.id] });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: rotina.PARCELAMENTO, empresaIds: [empresas.simples.id, empresas.lucro.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    const rc = (empresaId: string, codigo: string) => prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, tipoRotina: { codigo } } }).then((r) => r.id);
    ids.das = await rc(empresas.simples.id, 'SIMPLES_DAS');
    ids.icms = await rc(empresas.lucro.id, 'ICMS');
    ids.parcelaSimples = await rc(empresas.simples.id, 'PARCELAMENTO');
    ids.parcelaLucro = await rc(empresas.lucro.id, 'PARCELAMENTO');
    ids.dasDoBruno = await rc(empresas.doBruno.id, 'SIMPLES_DAS');
    await prisma.rotinaCompetencia.updateMany({ data: { status: 'EM_ANDAMENTO' } });
    tipos = Object.fromEntries((await listarTiposEntrega()).map((t) => [t.nome, t.id]));
  });

  // ─────────── A lista de cada tributação ───────────

  it('a lista de partida é a do pedido; "Guia" e "Outro documento" ficam no fim e não entram no parcelamento', async () => {
    const lucro = ['Guia ICMS', 'Guia PIS', 'Guia COFINS', 'Guia IRPJ', 'Guia CSLL', 'Guia ISS (DAM)', 'Guia DIFAL (DARE)', 'Guia', 'Outro documento']; // D553
    expect(await nomes('LUCRO_PRESUMIDO')).toEqual(lucro);
    expect(await nomes('LUCRO_REAL')).toEqual(lucro);
    expect(await nomes('SIMPLES_NACIONAL')).toEqual(['Guia DAS', 'Recibo', 'Comprovante de declaração', 'Extrato', 'Guia ISS (DAM)', 'Guia DIFAL (DARE)', 'Guia', 'Outro documento']);
    expect(await nomes('MEI')).toEqual(['DAS-MEI', 'Guia', 'Outro documento']);
    expect(await nomes('PARCELAMENTO')).toEqual(['SEFAZ', 'PGFN', 'Simplificado', 'Simples Nacional', 'ISS', 'RELP'].map((x) => `Parcelamento ${x}`).concat('Extrato do parcelamento', 'Termo do parcelamento')); // D411
  });

  it('a rotina de parcelamento usa a lista própria, seja qual for a tributação da empresa', () => {
    expect(tributacaoDaRotina({ codigoRotina: 'PARCELAMENTO', regime: 'LUCRO_REAL' })).toBe('PARCELAMENTO');
    expect(tributacaoDaRotina({ codigoRotina: 'ICMS', regime: 'LUCRO_REAL' })).toBe('LUCRO_REAL');
  });

  it('o tipo já vem sugerido pela rotina; em parcelamento sem pista, nada vem escolhido', async () => {
    const sugestao = async (t: TributacaoEntrega, rotina: string) => sugerirTipoEntrega(await oferecidos(t), rotina)?.nome ?? null;
    expect(await sugestao('SIMPLES_NACIONAL', 'Simples Nacional / DAS')).toBe('Guia DAS');
    expect(await sugestao('LUCRO_PRESUMIDO', 'ICMS')).toBe('Guia ICMS');
    for (const t of ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL'] as const) {
      expect(await sugestao(t, 'ISS'), t).toBe('Guia ISS (DAM)');
      expect(await sugestao(t, 'DIFAL'), t).toBe('Guia DIFAL (DARE)');
    }
    expect(await sugestao('SIMPLES_NACIONAL', 'Guia mensal')).toBe('Guia');
    expect(await sugestao('MEI', 'Simples Nacional / DAS')).toBe('DAS-MEI');
    expect(await sugestao('PARCELAMENTO', 'Parcelamento PGFN')).toBe('Parcelamento PGFN');
    expect(await sugestao('PARCELAMENTO', 'Parcelamento Simples Nacional')).toBe('Parcelamento Simples Nacional');
    expect(await sugestao('PARCELAMENTO', 'Parcelamento Receita Federal')).toBeNull();
    expect(await sugestao('PARCELAMENTO', 'Parcelamento ')).toBeNull();
  });

  // ─────────── Quem edita o cadastro ───────────

  it('toda a equipe lê a lista; só o Administrador edita (D533); o cliente não chega nela', async () => {
    const corpo = { nome: 'Guia de teste', natureza: 'GUIA', tributacoes: ['MEI'] };
    for (const quem of [admin, supervisora, gestora, ana]) expect((await quem.get('/api/interno/tipos-entrega')).body).toHaveLength(24);
    for (const quem of [supervisora, gestora, ana]) {
      expect((await quem.post('/api/interno/tipos-entrega', corpo)).status).toBe(403);
      expect((await quem.patch(`/api/interno/tipos-entrega/${tipos.Guia}`, { nome: 'Outra' })).status).toBe(403);
    }
    expect((await cliente.get('/api/interno/tipos-entrega')).status).toBe(403);
    expect((await cliente.post('/api/interno/tipos-entrega', corpo)).status).toBe(403);
    expect(await prisma.tipoDocumentoEntrega.count()).toBe(24);
  });

  it('criar e alterar deixa registro de quem fez; nome repetido é recusado, com ou sem acento e maiúscula', async () => {
    const criado = await beatriz.post('/api/interno/tipos-entrega', { nome: 'Guia INSS', natureza: 'GUIA', tributacoes: ['LUCRO_REAL', 'LUCRO_PRESUMIDO'] });
    expect(criado.status).toBe(201);
    // Guardado na ordem das tributações, e o tipo novo entra depois dos que já existiam, antes dos gerais
    expect(criado.body).toMatchObject({ nome: 'Guia INSS', natureza: 'GUIA', ativo: true });
    expect((await nomes('LUCRO_REAL')).slice(4)).toEqual(['Guia CSLL', 'Guia ISS (DAM)', 'Guia DIFAL (DARE)', 'Guia INSS', 'Guia', 'Outro documento']);
    const alterado = await admin.patch(`/api/interno/tipos-entrega/${criado.body.id}`, { tributacoes: ['LUCRO_REAL'] });
    expect(alterado.body).toMatchObject({ nome: 'Guia INSS', tributacoes: ['LUCRO_REAL'] });
    expect(await nomes('LUCRO_PRESUMIDO')).not.toContain('Guia INSS');
    const logs = await prisma.auditLog.findMany({ where: { entidade: 'TipoDocumentoEntrega', entidadeId: criado.body.id }, orderBy: { criadoEm: 'asc' } });
    expect(logs.map((l) => [l.acao, l.usuarioId])).toEqual([['tipo_entrega.criado', ids.beatriz], ['tipo_entrega.atualizado', ids.admin]]);
    expect(logs[1].antes).toContain('LUCRO_PRESUMIDO');

    for (const nome of ['guia inss', 'Comprovante de Declaracao']) expect((await admin.post('/api/interno/tipos-entrega', { nome, natureza: 'GUIA', tributacoes: ['MEI'] })).status).toBe(409);
    expect((await admin.post('/api/interno/tipos-entrega', { nome: 'Sem tributação', natureza: 'GUIA', tributacoes: [] })).status).toBe(400);
    expect((await admin.patch('/api/interno/tipos-entrega/nao-existe', { nome: 'Qualquer' })).status).toBe(404);
  });

  it('nenhuma tributação fica sem tipo para publicar, nem com duas pessoas inativando ao mesmo tempo', async () => {
    const inativar = (quem: ClienteHttp, nome: string) => quem.patch(`/api/interno/tipos-entrega/${tipos[nome]}`, { ativo: false });
    expect((await inativar(admin, 'DAS-MEI')).status).toBe(200); // o MEI fica só com os gerais
    const juntas = await Promise.all([inativar(admin, 'Guia'), inativar(beatriz, 'Outro documento')]);
    expect(juntas.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(juntas.find((r) => r.status === 422)!.body).toMatchObject({ codigo: 'TRIBUTACAO_SEM_TIPO', erro: expect.stringContaining('MEI') });
    expect(await nomes('MEI')).toHaveLength(1);
    await prisma.tipoDocumentoEntrega.updateMany({ data: { ativo: true } });
  });

  it('reiniciar o servidor não recria nem desfaz o que foi mudado na tela', async () => {
    await beatriz.patch(`/api/interno/tipos-entrega/${tipos['Guia CSLL']}`, { nome: 'Guia CSLL trimestral', ativo: false });
    await garantirTiposEntregaIniciais();
    expect(await prisma.tipoDocumentoEntrega.count()).toBe(25);
    expect(await prisma.tipoDocumentoEntrega.findUnique({ where: { id: tipos['Guia CSLL'] } })).toMatchObject({ nome: 'Guia CSLL trimestral', ativo: false });
    expect(await nomes('LUCRO_REAL')).not.toContain('Guia CSLL trimestral');
  });

  // ─────────── Publicar ───────────

  it('publicar com o tipo da tributação grava a natureza e o nome, e o cliente lê o nome', async () => {
    const r = await publicar(ana, ids.das, { tipoEntregaId: tipos['Guia DAS'], titulo: 'DAS de novembro', vencimento: '2026-12-21' });
    expect(r.status).toBe(201);
    expect(await entrega('DAS de novembro')).toMatchObject({ tipo: 'GUIA', tipoEntregaId: tipos['Guia DAS'], tipoNome: 'Guia DAS', controlePagamento: true });
    await publicar(ana, ids.das, { tipoEntregaId: tipos.Extrato, titulo: 'Extrato de novembro' });
    expect(await entrega('Extrato de novembro')).toMatchObject({ tipo: 'EXTRATO', tipoNome: 'Extrato' });

    const empresa = `/api/cliente/empresas/${empresas.simples.id}`;
    const lidos = (lista: { titulo: string; tipoNome: string }[]) => Object.fromEntries(lista.map((e) => [e.titulo, e.tipoNome]));
    const esperado = { 'DAS de novembro': 'Guia DAS', 'Extrato de novembro': 'Extrato' };
    expect(lidos((await cliente.get(`${empresa}/rotinas/${ids.das}`)).body.entregas)).toMatchObject(esperado);
    expect(lidos((await cliente.get(`${empresa}/documentos/disponibilizados`)).body.entregas)).toMatchObject(esperado);
    expect(lidos((await cliente.get(`${empresa}/dashboard`)).body.painel.documentosRecentes)).toMatchObject(esperado);
  });

  it('só a guia tem pagamento: com "Guia DAS" o cliente informa; com "Extrato", não existe', async () => {
    const pagar = async (titulo: string) => cliente.upload(`/api/cliente/empresas/${empresas.simples.id}/entregas/${(await entrega(titulo)).id}/pagamento`, { nome: 'comprovante.pdf', conteudo: pdfDemo('Comprovante', [titulo]) }, { dataPagamento: '2026-12-10' });
    expect((await pagar('Extrato de novembro')).status).toBe(404);
    expect((await pagar('DAS de novembro')).status).toBeLessThan(300);
    expect((await entrega('DAS de novembro')).pagamentoStatus).not.toBe('NAO_INFORMADO');
  });

  it('tipo de outra tributação é recusado (422); no parcelamento vale a lista própria, em qualquer empresa', async () => {
    const recusado = async (rotina: string, nome: string) => {
      const r = await publicar(ana, rotina, { tipoEntregaId: tipos[nome], titulo: `Recusada ${nome}` });
      expect(r.status).toBe(422);
      expect(r.body.codigo).toBe('TIPO_NAO_OFERECIDO');
      return r.body.erro as string;
    };
    expect(await recusado(ids.das, 'Guia ICMS')).toBe('O tipo "Guia ICMS" não está na lista de Simples Nacional. Escolha outro tipo.');
    await recusado(ids.icms, 'Guia DAS');
    await recusado(ids.das, 'Parcelamento SEFAZ');
    for (const rotina of [ids.parcelaSimples, ids.parcelaLucro]) {
      expect(await recusado(rotina, 'Guia')).toContain('lista de Parcelamento');
      await recusado(rotina, 'Guia DAS');
      expect((await publicar(ana, rotina, { tipoEntregaId: tipos['Parcelamento SEFAZ'], titulo: `Parcela ${rotina}` })).status).toBe(201);
      expect(await entrega(`Parcela ${rotina}`)).toMatchObject({ tipo: 'GUIA', tipoNome: 'Parcelamento SEFAZ' });
    }
    expect(await prisma.entrega.count({ where: { titulo: { startsWith: 'Recusada' } } })).toBe(0);
  });

  it('sem tipo, ou com um tipo que não existe, a publicação é recusada; empresa de outra carteira continua 404', async () => {
    expect((await publicar(ana, ids.das, { titulo: 'Sem tipo' })).status).toBe(400);
    expect((await publicar(ana, ids.das, { titulo: 'Tipo inventado', tipoEntregaId: 'nao-existe' })).status).toBe(400);
    expect((await publicar(ana, ids.dasDoBruno, { titulo: 'Outra carteira', tipoEntregaId: tipos['Guia DAS'] })).status).toBe(404);
    expect((await publicar(gestora, ids.das, { titulo: 'Gestora', tipoEntregaId: tipos['Guia DAS'] })).status).toBe(403);
  });

  it('a entrega antiga continua válida, com o tipo antigo; o formato antigo da API ainda publica', async () => {
    expect((await publicar(ana, ids.das, { tipo: 'RECIBO', titulo: 'Recibo antigo' })).status).toBe(201);
    const antiga = await entrega('Recibo antigo');
    expect(antiga).toMatchObject({ tipo: 'RECIBO', tipoEntregaId: null, tipoNome: null });
    expect(nomeTipoEntrega(antiga)).toBe('Recibo');
    const lista = (await cliente.get(`/api/cliente/empresas/${empresas.simples.id}/documentos/disponibilizados`)).body.entregas as { titulo: string; tipoNome: string }[];
    expect(lista.find((e) => e.titulo === 'Recibo antigo')!.tipoNome).toBe('Recibo');
  });

  it('renomear ou inativar o tipo não muda o que já foi enviado', async () => {
    const id = tipos.Extrato;
    await beatriz.patch(`/api/interno/tipos-entrega/${id}`, { nome: 'Extrato do PGDAS' });
    expect(await entrega('Extrato de novembro')).toMatchObject({ tipoEntregaId: id, tipoNome: 'Extrato' });
    await publicar(ana, ids.das, { tipoEntregaId: id, titulo: 'Extrato depois da mudança' });
    expect((await entrega('Extrato depois da mudança')).tipoNome).toBe('Extrato do PGDAS');

    await beatriz.patch(`/api/interno/tipos-entrega/${id}`, { ativo: false });
    const r = await publicar(ana, ids.das, { tipoEntregaId: id, titulo: 'Extrato inativo' });
    expect(r.body).toMatchObject({ codigo: 'TIPO_NAO_OFERECIDO' });
    const doCliente = (await cliente.get(`/api/cliente/empresas/${empresas.simples.id}/rotinas/${ids.das}`)).body.entregas as { titulo: string; tipoNome: string }[];
    expect(doCliente.find((e) => e.titulo === 'Extrato de novembro')!.tipoNome).toBe('Extrato');
    await beatriz.patch(`/api/interno/tipos-entrega/${id}`, { nome: 'Extrato', ativo: true });
  });

  it('na revisão da entrega pronta, trocar o tipo troca a natureza e o nome; sem trocar, nada muda', async () => {
    await publicar(ana, ids.das, { tipoEntregaId: tipos['Guia DAS'], titulo: 'Para revisar', prontaParaEnvio: 'true' });
    const { id } = await entrega('Para revisar');
    const ajustar = (corpo: object) => ana.patch(`/api/interno/entregas/${id}`, corpo);
    expect((await ajustar({ titulo: 'Para revisar' })).body).toMatchObject({ tipo: 'GUIA', tipoNome: 'Guia DAS' });
    expect((await ajustar({ tipoEntregaId: tipos['Guia PIS'] })).body.codigo).toBe('TIPO_NAO_OFERECIDO');
    expect((await ajustar({ tipoEntregaId: tipos.Recibo })).body).toMatchObject({ tipo: 'RECIBO', tipoEntregaId: tipos.Recibo, tipoNome: 'Recibo' });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'entrega.ajustada', entidadeId: id }, orderBy: { criadoEm: 'desc' } });
    expect(JSON.parse(log.antes!)).toMatchObject({ tipo: 'GUIA', tipoNome: 'Guia DAS' });
    expect(JSON.parse(log.depois!)).toMatchObject({ tipo: 'RECIBO', tipoNome: 'Recibo' });
    // Formato antigo: a mesma natureza guarda o nome; outra natureza fica sem o tipo do cadastro
    expect((await ajustar({ tipo: 'RECIBO' })).body.tipoNome).toBe('Recibo');
    expect((await ajustar({ tipo: 'CALCULO' })).body).toMatchObject({ tipo: 'CALCULO', tipoEntregaId: null, tipoNome: null });
  });

  // ─────────── Importação ───────────

  it('a guia importada entra com o tipo do padrão de nome; com o tipo inativo, só com a natureza', async () => {
    const padroes = async () => Object.fromEntries(((await admin.get('/api/interno/padroes-documento')).body as { id: string; prefixo: string; tipoCadastrado: { nome: string } | null }[]).map((p) => [p.prefixo, p]));
    expect(Object.entries(await padroes()).map(([prefixo, p]) => [prefixo, p.tipoCadastrado?.nome ?? null])).toEqual(
      expect.arrayContaining([['SN_DAS', 'Guia DAS'], ['SN_EXTRATO', 'Extrato'], ['SN_RECIBO', 'Recibo'], ['ICMS_GUIA', 'Guia ICMS'], ['PARC_GUIA', null], ['ISS_GUIA', 'Guia ISS (DAM)'], ['DIFAL_GUIA', 'Guia DIFAL (DARE)']]),
    );
    const importar = async (valorCentavos: number) => {
      const { cnpj } = empresas.doBruno;
      const conteudo = pdfDasSintetico({ cnpj, razaoSocial: 'Empresa do Bruno', ano: 2026, mes: 11, vencimento: new Date('2026-12-21T00:00:00Z'), valorCentavos, numeroDocumento: '07.20.26314.5873691-2' });
      const lote = (await admin.post('/api/interno/lotes', {})).body;
      const r = await admin.upload(`/api/interno/lotes/${lote.id}/arquivos`, { nome: `SN_DAS_${cnpj}_2026-11.pdf`, conteudo });
      expect(r.body.resultados[0]).toMatchObject({ resultado: 'IDENTIFICADO' });
      return prisma.entrega.findUniqueOrThrow({ where: { id: r.body.resultados[0].entregaId } });
    };
    expect(await importar(12345)).toMatchObject({ tipo: 'GUIA', tipoEntregaId: tipos['Guia DAS'], tipoNome: 'Guia DAS', titulo: 'DAS 11/2026' });
    await beatriz.patch(`/api/interno/tipos-entrega/${tipos['Guia DAS']}`, { ativo: false });
    expect(await importar(23456)).toMatchObject({ tipo: 'GUIA', tipoEntregaId: null, tipoNome: null, titulo: 'DAS 11/2026' });
    await beatriz.patch(`/api/interno/tipos-entrega/${tipos['Guia DAS']}`, { ativo: true });
    // D553 — o mesmo SN_DAS numa empresa MEI: a guia dela é a "DAS-MEI"
    await prisma.empresa.update({ where: { id: empresas.doBruno.id }, data: { regime: 'MEI' } });
    expect(await importar(34567)).toMatchObject({ tipo: 'GUIA', tipoEntregaId: tipos['DAS-MEI'], tipoNome: 'DAS-MEI', titulo: 'DAS 11/2026' });
    await prisma.empresa.update({ where: { id: empresas.doBruno.id }, data: { regime: 'SIMPLES_NACIONAL' } });

    // O padrão aceita o tipo do cadastro, e a natureza acompanha
    const { SN_DAS } = await padroes();
    const salvo = await admin.patch(`/api/interno/padroes-documento/${SN_DAS.id}`, { tipoEntregaId: tipos.Recibo });
    expect(salvo.body).toMatchObject({ tipoEntregaId: tipos.Recibo, tipoEntrega: 'RECIBO' });
    expect((await admin.patch(`/api/interno/padroes-documento/${SN_DAS.id}`, { tipoEntregaId: 'nao-existe' })).status).toBe(400);
    expect((await admin.patch(`/api/interno/padroes-documento/${SN_DAS.id}`, { titulo: 'DAS {competencia}' })).body.tipoEntregaId).toBe(tipos.Recibo);
    await admin.patch(`/api/interno/padroes-documento/${SN_DAS.id}`, { tipoEntregaId: tipos['Guia DAS'] });
  });

  it('documento não identificado: a lista segue a rotina escolhida, e o vínculo grava o tipo', async () => {
    const lote = (await admin.post('/api/interno/lotes', {})).body;
    const r = await admin.upload(`/api/interno/lotes/${lote.id}/arquivos`, { nome: 'documento sem padrão.pdf', conteudo: pdfDemo('Guia sem padrão de nome', ['Documento sintético']) });
    const { itemId } = r.body.resultados[0];
    const opcoes = (await admin.get(`/api/interno/conferencia/opcoes-vinculo?empresaId=${empresas.lucro.id}&competencia=2026-11`)).body as { id: string; tributacao: string }[];
    expect(Object.fromEntries(opcoes.map((o) => [o.id, o.tributacao]))).toEqual({ [ids.icms]: 'LUCRO_PRESUMIDO', [ids.parcelaLucro]: 'PARCELAMENTO' });
    const vincularNaRotina = (nome: string) => admin.post(`/api/interno/conferencia/${itemId}/vincular`, { rotinaCompetenciaId: ids.icms, tipoEntregaId: tipos[nome] });
    expect((await vincularNaRotina('Guia DAS')).body.codigo).toBe('TIPO_NAO_OFERECIDO');
    expect((await vincularNaRotina('Guia COFINS')).status).toBe(200);
    expect(await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.icms, origem: 'CONFERENCIA' } })).toMatchObject({ tipo: 'GUIA', tipoNome: 'Guia COFINS', titulo: 'Guia COFINS ICMS 11/2026', aguardandoConferencia: true });
  });

  it('a ficha da rotina entrega à equipe o que a tela precisa: tributação, código e nome do tipo', async () => {
    const r = (await ana.get(`/api/interno/rotinas/${ids.das}`)).body;
    expect(tributacaoDaRotina({ codigoRotina: r.tipoRotina.codigo, regime: r.empresa.regime })).toBe('SIMPLES_NACIONAL');
    expect((r.entregas as { titulo: string; tipoNome: string | null; tipoEntregaId: string | null }[]).find((e) => e.titulo === 'DAS de novembro')).toMatchObject({ tipoNome: 'Guia DAS', tipoEntregaId: await tipoPorNome('Guia DAS') });
  });

  it('a regra de oferecer ignora o inativo e põe os gerais no fim, seja qual for a ordem do cadastro', () => {
    const t = (nome: string, tributacoes: TributacaoEntrega[], ordem: number, ativo = true): TipoDocumentoEntrega => ({ id: nome, nome, natureza: 'GUIA', tributacoes, ordem, ativo, competenciaDe: null, competenciaAte: null });
    const todas: TributacaoEntrega[] = ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL', 'MEI'];
    const lista = [t('Geral', todas, 1), t('B', ['MEI'], 20), t('A', ['MEI'], 20), t('Inativo', ['MEI'], 5, false), t('Primeiro', ['MEI'], 10), t('De outro', ['LUCRO_REAL'], 1)];
    expect(tiposOferecidos(lista, 'MEI', { ano: 2026, mes: 11 }).map((x) => x.nome)).toEqual(['Primeiro', 'A', 'B', 'Geral']);
  });
});


describe('Tipos de entrega: primeiro início do servidor', () => {
  it('se o servidor parar no meio, a lista não fica pela metade: o próximo início cria tudo', async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirPadroesIniciais();
    // Um gatilho do banco derruba a criação no penúltimo tipo, como uma queda no meio do caminho
    await prisma.$executeRawUnsafe(`CREATE TRIGGER queda_no_meio BEFORE INSERT ON "TipoDocumentoEntrega" WHEN NEW.nome = 'Guia' BEGIN SELECT RAISE(ABORT, 'queda simulada'); END`);
    try {
      await expect(garantirTiposEntregaIniciais()).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER queda_no_meio');
    }
    expect(await prisma.tipoDocumentoEntrega.count()).toBe(0);

    await garantirTiposEntregaIniciais();
    expect(await listarTiposEntrega()).toHaveLength(24);
    const das = await prisma.padraoNomeDocumento.findFirstOrThrow({ where: { prefixo: 'SN_DAS' }, include: { tipoCadastrado: true } });
    expect(das.tipoCadastrado?.nome).toBe('Guia DAS');
  });
});
