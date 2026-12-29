import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirPadroesIniciais } from '../src/modules/lotes/padroes.service';
import { garantirTiposEntregaIniciais, listarTiposEntrega } from '../src/modules/entregas/tiposEntrega.service';
import { rotuloVigencia, sugerirTipoEntrega, tiposOferecidos, type TributacaoEntrega } from '../../shared/tiposEntrega';
import { parseCompetencia } from '../../shared/dominio';
import { pdfDemo } from '../../prisma/seed-util';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D537 e D538 — até a competência 12/2026, "Guia PIS" e "Guia COFINS"; a partir de 01/2027, "Guia CBS" e "Guia IBS". Vale a competência da rotina, não o dia de hoje (nos testes, sempre 10/12/2026) nem o vencimento da guia.
 * Dados e PDFs sintéticos.
 */
const ANTES = ['Guia ICMS', 'Guia PIS', 'Guia COFINS', 'Guia IRPJ', 'Guia CSLL', 'Guia ISS (DAM)', 'Guia DIFAL (DARE)', 'Guia', 'Outro documento'];
const DEPOIS = ['Guia ICMS', 'Guia CBS', 'Guia IBS', 'Guia IRPJ', 'Guia CSLL', 'Guia ISS (DAM)', 'Guia DIFAL (DARE)', 'Guia', 'Outro documento'];

describe('PIS e COFINS até 12/2026; CBS e IBS a partir de 01/2027', () => {
  const ids: Record<string, string> = {};
  /** Rotina "Guia mensal" da empresa do Lucro Presumido, por competência */
  const rotina: Record<'2026-11' | '2026-12' | '2027-01', string> = {} as never;
  let empresa: { id: string; cnpj: string };
  let tipos: Record<string, string>;
  let admin: ClienteHttp;
  let supervisora: ClienteHttp;
  let ana: ClienteHttp;
  let cliente: ClienteHttp;

  const oferecidos = async (t: TributacaoEntrega, competencia: string) => tiposOferecidos(await listarTiposEntrega(), t, parseCompetencia(competencia)!);
  const nomes = async (t: TributacaoEntrega, competencia: string) => (await oferecidos(t, competencia)).map((x) => x.nome);
  const publicar = (competencia: keyof typeof rotina, tipo: string, campos: Record<string, string> = {}) =>
    ana.upload(`/api/interno/rotinas/${rotina[competencia]}/entregas`, { nome: 'guia.pdf', conteudo: pdfDemo(`${tipo} ${competencia}`, ['Documento sintético de teste']) }, { tipoEntregaId: tipos[tipo], titulo: `${tipo} ${competencia}`, ...campos });

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirPadroesIniciais();
    await garantirTiposEntregaIniciais();
    for (const [chave, nome, perfilInterno] of [['admin', 'Administrador', 'ADMIN'], ['supervisora', 'Sílvia Supervisora', 'SUPERVISOR'], ['ana', 'Ana Fiscal', 'FISCAL']])
      ids[chave] = (await criarUsuario({ email: `${chave}@gcf.test`, nome, tipo: 'INTERNO', perfilInterno })).id;
    empresa = await criarEmpresa({ razaoSocial: 'Empresa Presumida', regime: 'LUCRO_PRESUMIDO', responsavelFiscalId: ids.ana });
    const resp = await criarUsuario({ email: 'resp@presumida.test', nome: 'Renata' });
    await vincular(resp.id, empresa, 'RESPONSAVEL');
    [admin, supervisora, ana, cliente] = await Promise.all(['admin@gcf.test', 'supervisora@gcf.test', 'ana@gcf.test', 'resp@presumida.test'].map((e) => logar(e)));

    ids.guiaMensal = (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'GUIA_MENSAL' } })).id;
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: ids.guiaMensal, empresaIds: [empresa.id] });
    for (const competencia of ['2026-11', '2026-12', '2027-01'] as const) {
      expect((await admin.post('/api/interno/competencias/abrir', { competencia })).status).toBe(200);
      const { ano, mes } = parseCompetencia(competencia)!;
      rotina[competencia] = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: empresa.id, tipoRotinaId: ids.guiaMensal, competencia: { ano, mes } } })).id;
    }
    await prisma.rotinaCompetencia.updateMany({ data: { status: 'EM_ANDAMENTO' } });
    tipos = Object.fromEntries((await listarTiposEntrega()).map((t) => [t.nome, t.id]));
  });

  // ─────────── A lista, em cada competência ───────────

  it.each([
    ['2026-11', ANTES],
    ['2026-12', ANTES],
    ['2027-01', DEPOIS],
    ['2027-12', DEPOIS],
  ])('Lucro Presumido e Lucro Real em %s', async (competencia, lista) => {
    expect(await nomes('LUCRO_PRESUMIDO', competencia)).toEqual(lista);
    expect(await nomes('LUCRO_REAL', competencia)).toEqual(lista);
  });

  it('Simples Nacional, MEI e Parcelamento não mudam em 2027', async () => {
    for (const t of ['SIMPLES_NACIONAL', 'MEI', 'PARCELAMENTO'] as const) {
      expect(await nomes(t, '2027-01'), t).toEqual(await nomes(t, '2026-12'));
      for (const guia of ['Guia CBS', 'Guia IBS']) expect(await nomes(t, '2027-01'), t).not.toContain(guia);
    }
  });

  it('a rotina de PIS ou de COFINS já vem com o tipo certo: "Guia PIS" em 12/2026, "Guia CBS" em 01/2027', async () => {
    const sugestao = async (competencia: string, nome: string) => sugerirTipoEntrega(await oferecidos('LUCRO_REAL', competencia), nome)?.nome ?? null;
    expect(await sugestao('2026-12', 'Guia mensal PIS')).toBe('Guia PIS');
    expect(await sugestao('2026-12', 'Guia mensal COFINS')).toBe('Guia COFINS');
    for (const nome of ['Guia mensal PIS', 'Guia mensal COFINS', 'Guia mensal PIS e COFINS', 'Guia mensal CBS']) expect(await sugestao('2027-01', nome), nome).toBe('Guia CBS');
    expect(await sugestao('2027-01', 'IBS')).toBe('Guia IBS');
    // As outras não são puxadas para a CBS
    expect(await sugestao('2027-01', 'ICMS')).toBe('Guia ICMS');
    expect(await sugestao('2027-01', 'Guia mensal')).toBe('Guia');
  });

  // ─────────── Publicar: a API recusa o tipo fora da competência ───────────

  it.each(['2026-11', '2026-12'] as const)('em %s: PIS e COFINS são publicados, e a CBS e o IBS são recusados', async (competencia) => {
    // A guia de 12/2026 vence em janeiro de 2027 e continua sendo PIS e COFINS: vale a competência
    for (const tipo of ['Guia PIS', 'Guia COFINS']) expect((await publicar(competencia, tipo, { vencimento: '2027-01-25' })).status, tipo).toBe(201);
    for (const tipo of ['Guia CBS', 'Guia IBS']) {
      const r = await publicar(competencia, tipo);
      expect(r.status).toBe(422);
      expect(r.body).toMatchObject({ codigo: 'TIPO_NAO_OFERECIDO', erro: `O tipo "${tipo}" não vale na competência ${competencia === '2026-11' ? '11/2026' : '12/2026'} (vale a partir de 01/2027). Escolha outro tipo.` });
    }
  });

  it('em 01/2027: a CBS e o IBS são publicados, e PIS e COFINS são recusados, sem gravar nada', async () => {
    for (const tipo of ['Guia CBS', 'Guia IBS']) expect((await publicar('2027-01', tipo, { vencimento: '2027-02-25' })).status, tipo).toBe(201);
    expect(await prisma.entrega.findFirstOrThrow({ where: { titulo: 'Guia CBS 2027-01' } })).toMatchObject({ tipo: 'GUIA', tipoEntregaId: tipos['Guia CBS'], tipoNome: 'Guia CBS', controlePagamento: true });
    for (const tipo of ['Guia PIS', 'Guia COFINS']) {
      const r = await publicar('2027-01', tipo);
      expect(r.status).toBe(422);
      expect(r.body).toMatchObject({ codigo: 'TIPO_NAO_OFERECIDO', erro: `O tipo "${tipo}" não vale na competência 01/2027 (vale até 12/2026). Escolha outro tipo.` });
    }
    expect(await prisma.entrega.count({ where: { rotinaCompetenciaId: rotina['2027-01'] } })).toBe(2);
  });

  it('o cliente lê o nome certo em cada competência, e as guias antigas continuam como estavam', async () => {
    const lidos = async (competencia: keyof typeof rotina) => ((await cliente.get(`/api/cliente/empresas/${empresa.id}/rotinas/${rotina[competencia]}`)).body.entregas as { tipoNome: string }[]).map((e) => e.tipoNome).sort();
    expect(await lidos('2026-11')).toEqual(['Guia COFINS', 'Guia PIS']);
    expect(await lidos('2026-12')).toEqual(['Guia COFINS', 'Guia PIS']);
    expect(await lidos('2027-01')).toEqual(['Guia CBS', 'Guia IBS']);
  });

  it('na revisão da entrega pronta e no documento não identificado, vale a mesma regra', async () => {
    await publicar('2027-01', 'Guia CBS', { titulo: 'Para revisar', prontaParaEnvio: 'true' });
    const { id } = await prisma.entrega.findFirstOrThrow({ where: { titulo: 'Para revisar' } });
    expect((await ana.patch(`/api/interno/entregas/${id}`, { tipoEntregaId: tipos['Guia PIS'] })).body.codigo).toBe('TIPO_NAO_OFERECIDO');
    expect((await ana.patch(`/api/interno/entregas/${id}`, { tipoEntregaId: tipos['Guia IRPJ'] })).body.tipoNome).toBe('Guia IRPJ');

    const lote = (await admin.post('/api/interno/lotes', {})).body;
    const r = await admin.upload(`/api/interno/lotes/${lote.id}/arquivos`, { nome: 'documento sem padrão.pdf', conteudo: pdfDemo('Guia sem padrão de nome', ['Documento sintético']) });
    const vincularNaRotina = (tipo: string) => supervisora.post(`/api/interno/conferencia/${r.body.resultados[0].itemId}/vincular`, { rotinaCompetenciaId: rotina['2027-01'], tipoEntregaId: tipos[tipo] });
    expect((await vincularNaRotina('Guia COFINS')).body.codigo).toBe('TIPO_NAO_OFERECIDO');
    expect((await vincularNaRotina('Guia CBS')).status).toBe(200);
  });

  it('a guia importada por um padrão de PIS entra como "Guia PIS" em 12/2026 e só como "Guia" em 01/2027', async () => {
    const padrao = await admin.post('/api/interno/padroes-documento', { prefixo: 'LP_PIS', tipoRotinaId: ids.guiaMensal, tipoEntregaId: tipos['Guia PIS'], titulo: 'PIS {competencia}' });
    expect(padrao.status).toBeLessThan(300);
    const importar = async (competencia: string) => {
      const lote = (await admin.post('/api/interno/lotes', {})).body;
      const r = await admin.upload(`/api/interno/lotes/${lote.id}/arquivos`, { nome: `LP_PIS_${empresa.cnpj}_${competencia}.pdf`, conteudo: pdfDemo(`PIS ${competencia}`, ['Documento sintético']) });
      expect(r.body.resultados[0]).toMatchObject({ resultado: 'IDENTIFICADO' });
      return prisma.entrega.findUniqueOrThrow({ where: { id: r.body.resultados[0].entregaId } });
    };
    expect(await importar('2026-12')).toMatchObject({ tipo: 'GUIA', tipoNome: 'Guia PIS' });
    expect(await importar('2027-01')).toMatchObject({ tipo: 'GUIA', tipoEntregaId: null, tipoNome: null });
  });

  // ─────────── O cadastro ───────────

  it('o período aparece no cadastro, e só o Administrador muda (D533)', async () => {
    const lista = await listarTiposEntrega();
    const periodo = (nome: string) => rotuloVigencia(lista.find((t) => t.nome === nome)!);
    expect(periodo('Guia PIS')).toBe('até 12/2026');
    expect(periodo('Guia COFINS')).toBe('até 12/2026');
    for (const guia of ['Guia CBS', 'Guia IBS']) expect(periodo(guia)).toBe('a partir de 01/2027');
    expect(periodo('Guia ICMS')).toBeNull();

    const url = `/api/interno/tipos-entrega/${tipos['Guia IRPJ']}`;
    for (const quem of [ana, supervisora]) expect((await quem.patch(url, { competenciaAte: '2026-12' })).status).toBe(403);
    expect((await admin.patch(url, { competenciaDe: '2026-10', competenciaAte: '2026-11' })).body).toMatchObject({ competenciaDe: '2026-10', competenciaAte: '2026-11' });
    expect(rotuloVigencia((await listarTiposEntrega()).find((t) => t.nome === 'Guia IRPJ')!)).toBe('de 10/2026 a 11/2026');
    expect(await nomes('LUCRO_REAL', '2026-11')).toContain('Guia IRPJ');
    expect(await nomes('LUCRO_REAL', '2026-12')).not.toContain('Guia IRPJ');
    const log = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'tipo_entrega.atualizado', entidadeId: tipos['Guia IRPJ'] }, orderBy: { criadoEm: 'desc' } });
    expect(JSON.parse(log.antes!)).toMatchObject({ competenciaDe: null, competenciaAte: null });
    expect(JSON.parse(log.depois!)).toMatchObject({ competenciaDe: '2026-10', competenciaAte: '2026-11' });

    // Fim antes do começo e competência que não existe são recusados; mudar só o nome não mexe no período
    expect((await admin.patch(url, { competenciaAte: '2026-09' })).body.codigo).toBe('PERIODO_INVALIDO');
    expect((await admin.patch(url, { competenciaDe: '2026-13' })).status).toBe(400);
    expect((await admin.patch(url, { nome: 'Guia IRPJ' })).body).toMatchObject({ competenciaDe: '2026-10', competenciaAte: '2026-11' });
    expect((await admin.patch(url, { competenciaDe: null, competenciaAte: null })).body).toMatchObject({ competenciaDe: null, competenciaAte: null });
  });

  it('nenhuma tributação fica sem tipo em nenhuma competência', async () => {
    const mudar = (nome: string, dados: object) => admin.patch(`/api/interno/tipos-entrega/${tipos[nome]}`, dados);
    expect((await mudar('Outro documento', { competenciaAte: '2026-12' })).status).toBe(200);
    expect((await mudar('DAS-MEI', { ativo: false })).status).toBe(200);
    // Até 12/2026 o MEI ainda teria "Outro documento"; de 01/2027 em diante, só "Guia"
    const r = await mudar('Guia', { ativo: false });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ codigo: 'TRIBUTACAO_SEM_TIPO', erro: expect.stringContaining('MEI') });
    expect(r.body.erro).toContain('01/2027');
    expect((await mudar('Guia', { competenciaAte: '2027-03' })).body.erro).toContain('04/2027');
    for (const [nome, dados] of [['Outro documento', { competenciaAte: null }], ['DAS-MEI', { ativo: true }]] as const) expect((await mudar(nome, dados)).status).toBe(200);
  });
});

describe('Nomes das guias (D553): banco que já tinha o cadastro', () => {
  const NOVOS = ['Guia ISS (DAM)', 'Guia DIFAL (DARE)', 'DAS-MEI', 'Extrato do parcelamento', 'Termo do parcelamento'];
  const atualizar = async () => {
    const pasta = path.resolve(__dirname, '../../prisma/migrations');
    const nome = fs.readdirSync(pasta).find((p) => p.endsWith('_nomes_das_guias'))!;
    const comandos = fs.readFileSync(path.join(pasta, nome, 'migration.sql'), 'utf8').replace(/^--.*$/gm, '').split(';').map((c) => c.trim()).filter(Boolean);
    // Só dados, e só acrescentar: nenhuma tabela muda
    expect(comandos.map((c) => c.split(' ')[0])).toEqual([...Array(5).fill('INSERT'), 'UPDATE', 'UPDATE']);
    for (const c of comandos) await prisma.$executeRawUnsafe(c);
  };
  const padrao = async (prefixo: string) => (await prisma.padraoNomeDocumento.findFirstOrThrow({ where: { prefixo }, include: { tipoCadastrado: true } })).tipoCadastrado?.nome ?? null;
  const cadastroAntigo = async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirPadroesIniciais();
    await garantirTiposEntregaIniciais();
    await prisma.tipoDocumentoEntrega.deleteMany({ where: { nome: { in: NOVOS } } });
  };
  const nomesDe = async (t: 'SIMPLES_NACIONAL' | 'LUCRO_REAL' | 'MEI' | 'PARCELAMENTO') => tiposOferecidos(await listarTiposEntrega(), t, { ano: 2026, mes: 12 }).map((x) => x.nome);

  it('os nomes entram uma vez só, no mesmo lugar da lista de partida, e a importação passa a usá-los', async () => {
    await limparBanco();
    await garantirTiposEntregaIniciais();
    const partida = { simples: await nomesDe('SIMPLES_NACIONAL'), real: await nomesDe('LUCRO_REAL'), mei: await nomesDe('MEI'), parcelamento: await nomesDe('PARCELAMENTO') };
    await cadastroAntigo();
    expect(await nomesDe('MEI')).toEqual(['Guia', 'Outro documento']);
    expect([await padrao('ISS_GUIA'), await padrao('DIFAL_GUIA')]).toEqual([null, null]);
    for (let vez = 1; vez <= 2; vez++) {
      await atualizar();
      expect({ simples: await nomesDe('SIMPLES_NACIONAL'), real: await nomesDe('LUCRO_REAL'), mei: await nomesDe('MEI'), parcelamento: await nomesDe('PARCELAMENTO') }).toEqual(partida);
    }
    expect([await padrao('ISS_GUIA'), await padrao('DIFAL_GUIA')]).toEqual(['Guia ISS (DAM)', 'Guia DIFAL (DARE)']);
  });

  it('o que alguém já escolheu fica como está, e banco novo fica para a lista de partida', async () => {
    await cadastroAntigo();
    await prisma.tipoDocumentoEntrega.create({ data: { nome: 'Guia ISS (DAM)', natureza: 'GUIA', tributacoes: '["LUCRO_REAL"]', ordem: 500, ativo: false } });
    await prisma.padraoNomeDocumento.updateMany({ where: { prefixo: 'DIFAL_GUIA' }, data: { tipoEntregaId: (await prisma.tipoDocumentoEntrega.findUniqueOrThrow({ where: { nome: 'Guia' } })).id } });
    await atualizar();
    expect(await prisma.tipoDocumentoEntrega.findUnique({ where: { nome: 'Guia ISS (DAM)' } })).toMatchObject({ ativo: false, ordem: 500, tributacoes: '["LUCRO_REAL"]' });
    expect(await padrao('DIFAL_GUIA')).toBe('Guia');
    await prisma.padraoNomeDocumento.updateMany({ data: { tipoEntregaId: null } });
    await prisma.tipoDocumentoEntrega.deleteMany();
    await atualizar();
    expect(await prisma.tipoDocumentoEntrega.count()).toBe(0);
  });
});

describe('Período dos tipos: banco que já tinha o cadastro', () => {
  /** Os comandos da migration que acertam os dados (sem os ALTER TABLE, que o banco de teste já recebeu). */
  const acertarDados = async () => {
    const pasta = path.resolve(__dirname, '../../prisma/migrations');
    const nome = fs.readdirSync(pasta).find((p) => p.endsWith('_competencia_dos_tipos_de_entrega'))!;
    const sql = fs.readFileSync(path.join(pasta, nome, 'migration.sql'), 'utf8').replace(/^--.*$/gm, '');
    const comandos = sql.split(';').map((c) => c.trim()).filter((c) => c.startsWith('UPDATE'));
    expect(comandos).toHaveLength(2);
    for (const c of comandos) await prisma.$executeRawUnsafe(c);
  };
  /** O cadastro como a D518 deixou: com a CBS e o IBS, sem período. */
  const voltarAoCadastroAntigo = async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposEntregaIniciais();
    await prisma.tipoDocumentoEntrega.updateMany({ data: { competenciaDe: null, competenciaAte: null } });
  };
  const nomes = async (competencia: string) => tiposOferecidos(await listarTiposEntrega(), 'LUCRO_REAL', parseCompetencia(competencia)!).map((t) => t.nome);

  it('a atualização põe o período nos quatro tipos e não mexe nos outros', async () => {
    await voltarAoCadastroAntigo();
    expect(await nomes('2026-12')).toContain('Guia CBS'); // o problema: tudo aparecia em qualquer mês
    const total = await prisma.tipoDocumentoEntrega.count();
    await acertarDados();
    expect(await prisma.tipoDocumentoEntrega.count()).toBe(total);
    expect(await nomes('2026-12')).toEqual(ANTES);
    expect(await nomes('2027-01')).toEqual(DEPOIS);
    expect(await prisma.tipoDocumentoEntrega.count({ where: { OR: [{ competenciaDe: { not: null } }, { competenciaAte: { not: null } }] } })).toBe(4);
  });

  it('período que alguém já escolheu fica como está, e banco novo fica para a lista de partida', async () => {
    await voltarAoCadastroAntigo();
    await prisma.tipoDocumentoEntrega.update({ where: { nome: 'Guia PIS' }, data: { competenciaAte: '2027-03' } });
    await acertarDados();
    expect(await prisma.tipoDocumentoEntrega.findUnique({ where: { nome: 'Guia PIS' } })).toMatchObject({ competenciaAte: '2027-03' });
    await prisma.tipoDocumentoEntrega.deleteMany();
    await acertarDados();
    expect(await prisma.tipoDocumentoEntrega.count()).toBe(0);
  });
});
