import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';
import { documentoNovo, textoDocumentosNovos } from '../../shared/dominio';

describe('Bloco 8.6 — documento "Novo": regra pura', () => {
  it('novo = ainda não visualizado nem baixado; substituído não é novo', () => {
    const d = new Date();
    expect(documentoNovo({ visualizadaEm: null, baixadaEm: null, substituidaEm: null })).toBe(true);
    expect(documentoNovo({ visualizadaEm: d, baixadaEm: null, substituidaEm: null })).toBe(false);
    expect(documentoNovo({ visualizadaEm: null, baixadaEm: d, substituidaEm: null })).toBe(false);
    expect(documentoNovo({ visualizadaEm: null, baixadaEm: null, substituidaEm: d })).toBe(false);
    expect(textoDocumentosNovos(1)).toBe('1 documento novo');
    expect(textoDocumentosNovos(3)).toBe('3 documentos novos');
  });
});

describe('Bloco 8.6 — selo "Novo" no painel, na rotina e na Central ("Disponibilizados pelo escritório")', () => {
  let ana: ClienteHttp;
  let resp: ClienteHttp;
  let fin: ClienteHttp;
  let adm: ClienteHttp;
  let respBeta: ClienteHttp;
  const ids = {} as Record<'alfa' | 'beta' | 'alfa10' | 'alfa11' | 'beta11' | 'das11' | 'das10' | 'arquivoDas10', string>;

  const publicar = async (rotinaId: string, titulo: string, campos: Record<string, string> = {}) => {
    const r = await ana.upload(`/api/interno/rotinas/${rotinaId}/entregas`, { nome: `${titulo}.pdf`, conteudo: PDF }, { tipo: 'GUIA', titulo, vencimento: '2026-12-21', ...campos });
    expect(r.status).toBe(201);
    return r.body.id as string;
  };
  const dashboard = async (c: ClienteHttp, empresaId = ids.alfa, competencia = '2026-11') => {
    const r = await c.get(`/api/cliente/empresas/${empresaId}/dashboard?competencia=${competencia}`);
    expect(r.status).toBe(200);
    return r.body;
  };
  const disponibilizados = (c: ClienteHttp, competencia = '2026-11', empresaId = ids.alfa) => c.get(`/api/cliente/empresas/${empresaId}/documentos/disponibilizados?competencia=${competencia}`);
  const titulosNovos = (entregas: { titulo: string; novo: boolean }[]) => entregas.filter((e) => e.novo).map((e) => e.titulo);

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
    const beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: uAna.id });
    ids.alfa = alfa.id;
    ids.beta = beta.id;
    for (const [email, perfil] of [['resp@alfa.test', 'RESPONSAVEL'], ['fin@alfa.test', 'FINANCEIRO'], ['adm@alfa.test', 'ADMINISTRATIVO']] as const) {
      const u = await criarUsuario({ email });
      await vincular(u.id, alfa, perfil);
    }
    const ub = await criarUsuario({ email: 'resp@beta.test' });
    await vincular(ub.id, beta, 'RESPONSAVEL');

    const admin = await logar('admin@gcf.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id, beta.id] });
    for (const c of ['2026-10', '2026-11']) expect((await admin.post('/api/interno/competencias/abrir', { competencia: c })).status).toBe(200);
    const rotina = async (empresaId: string, mes: number) => (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, competencia: { ano: 2026, mes } } })).id;
    ids.alfa10 = await rotina(alfa.id, 10);
    ids.alfa11 = await rotina(alfa.id, 11);
    ids.beta11 = await rotina(beta.id, 11);

    ana = await logar('ana@gcf.test');
    for (const r of [ids.alfa10, ids.alfa11, ids.beta11]) expect((await ana.post(`/api/interno/rotinas/${r}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Documentos recebidos por e-mail.' })).status).toBe(200);
    ids.das10 = await publicar(ids.alfa10, 'DAS 10-2026');
    ids.arquivoDas10 = (await prisma.arquivo.findFirstOrThrow({ where: { entregaId: ids.das10 } })).id;
    ids.das11 = await publicar(ids.alfa11, 'DAS 11-2026');
    await publicar(ids.alfa11, 'Recibo 11-2026', { tipo: 'RECIBO' });
    // Pronta para envio: ainda não é do cliente, não aparece nem conta
    await publicar(ids.alfa11, 'Cálculo em preparação', { tipo: 'CALCULO', prontaParaEnvio: 'true' });
    await publicar(ids.beta11, 'DAS Beta 11-2026');

    resp = await logar('resp@alfa.test');
    fin = await logar('fin@alfa.test');
    adm = await logar('adm@alfa.test');
    respBeta = await logar('resp@beta.test');
  });

  it('painel do cliente: contador do cabeçalho (todas as competências), selo na rotina e nos documentos recentes', async () => {
    const d = await dashboard(resp);
    expect(d.resumo.documentosNovos).toBe(3); // 2 de 11/2026 + 1 de 10/2026; a "pronta para envio" não conta
    expect(d.rotinas[0].documentosNovos).toBe(2);
    expect(titulosNovos(d.rotinas[0].entregas).sort()).toEqual(['DAS 11-2026', 'Recibo 11-2026']);
    expect(titulosNovos(d.painel.documentosRecentes).sort()).toEqual(['DAS 10-2026', 'DAS 11-2026', 'Recibo 11-2026']);
    expect(JSON.stringify(d)).not.toContain('Cálculo em preparação');
    // Ver o painel não conta como visualização
    expect((await dashboard(resp)).resumo.documentosNovos).toBe(3);

    // Financeiro também vê entregas; o Administrativo, não (nem o contador)
    expect((await dashboard(fin)).resumo.documentosNovos).toBe(3);
    const a = await dashboard(adm);
    expect(a.resumo.documentosNovos).toBe(0);
    expect(a.rotinas[0].documentosNovos).toBe(0);
    expect(a.rotinas[0].entregas).toEqual([]);
  });

  it('Central → "Disponibilizados pelo escritório": entregas da competência com o selo e aviso das outras competências', async () => {
    const r = await disponibilizados(resp);
    expect(r.status).toBe(200);
    expect(r.body.competencia).toEqual({ chave: '2026-11', rotulo: '11/2026' });
    expect(r.body.novos).toBe(2);
    expect(r.body.entregas.map((e: { titulo: string }) => e.titulo).sort()).toEqual(['DAS 11-2026', 'Recibo 11-2026']);
    expect(r.body.entregas[0]).toMatchObject({ novo: true, rotina: { id: ids.alfa11, competencia: '11/2026' } });
    expect(r.body.entregas[0].disponibilizadaEm).toBeTruthy();
    expect(r.body.novosEmOutrasCompetencias).toEqual([{ chave: '2026-10', rotulo: '10/2026', novos: 1 }]);
    // Listar não registra visualização
    expect(await prisma.entrega.count({ where: { empresaId: ids.alfa, visualizadaEm: { not: null } } })).toBe(0);

    // Somente quem vê entregas; isolamento entre empresas
    expect((await disponibilizados(adm)).status).toBe(403);
    expect((await disponibilizados(respBeta)).status).toBe(404); // outra empresa: nem revela que existe
    const beta = await disponibilizados(respBeta, '2026-11', ids.beta);
    expect(beta.body.entregas.map((e: { titulo: string }) => e.titulo)).toEqual(['DAS Beta 11-2026']);
    expect(beta.body.novosEmOutrasCompetencias).toEqual([]);
  });

  it('Central por perfil: Responsável vê as duas partes; Financeiro só "Disponibilizados"; Administrativo só os pedidos', async () => {
    const central = (c: ClienteHttp) => c.get(`/api/cliente/empresas/${ids.alfa}/documentos?competencia=2026-11`);
    // Responsável: documentos pedidos + disponibilizados
    expect((await central(resp)).status).toBe(200);
    expect((await disponibilizados(resp)).status).toBe(200);
    // Financeiro: só a seção dos disponibilizados (com a lista de competências para o seletor da Central)
    const f = await disponibilizados(fin, '2026-10');
    expect(f.status).toBe(200);
    expect(f.body.competencia).toEqual({ chave: '2026-10', rotulo: '10/2026' });
    expect(f.body.competencias.map((c: { chave: string }) => c.chave)).toEqual(['2026-11', '2026-10']);
    expect((await central(fin)).status).toBe(403); // os pedidos continuam exigindo documento.visualizar
    const semCompetencia = await fin.get(`/api/cliente/empresas/${ids.alfa}/documentos/disponibilizados`);
    expect(semCompetencia.body.competencia).toEqual({ chave: '2026-11', rotulo: '11/2026' }); // a mais recente
    // Administrativo: só os pedidos
    expect((await central(adm)).status).toBe(200);
    expect((await disponibilizados(adm)).status).toBe(403);
    // A sessão leva as capacidades que a tela usa para montar a Central e o menu
    const sessaoFin = await fin.get('/api/auth/me');
    const capsFin: string[] = sessaoFin.body.empresas.find((e: { id: string }) => e.id === ids.alfa).capacidades;
    expect(capsFin).toContain('entrega.visualizar');
    expect(capsFin).not.toContain('documento.visualizar');
  });

  it('abrir a rotina registra a visualização: o selo aparece nesta visita e some na próxima', async () => {
    const primeira = await resp.get(`/api/cliente/empresas/${ids.alfa}/rotinas/${ids.alfa11}`);
    expect(primeira.status).toBe(200);
    expect(titulosNovos(primeira.body.entregas).sort()).toEqual(['DAS 11-2026', 'Recibo 11-2026']);
    const das = await prisma.entrega.findUniqueOrThrow({ where: { id: ids.das11 } });
    expect(das.visualizadaEm).not.toBeNull();

    const segunda = await resp.get(`/api/cliente/empresas/${ids.alfa}/rotinas/${ids.alfa11}`);
    expect(titulosNovos(segunda.body.entregas)).toEqual([]);
    expect(segunda.body.documentosNovos).toBe(0);

    // Vale para todos os usuários da empresa (o rastreio é da entrega)
    const d = await dashboard(fin);
    expect(d.resumo.documentosNovos).toBe(1); // sobra o DAS de 10/2026
    expect(titulosNovos(d.rotinas[0].entregas)).toEqual([]);
    expect(titulosNovos(d.painel.documentosRecentes)).toEqual(['DAS 10-2026']);
    const c = await disponibilizados(resp);
    expect(c.body.novos).toBe(0);
    expect(c.body.novosEmOutrasCompetencias).toEqual([{ chave: '2026-10', rotulo: '10/2026', novos: 1 }]);
  });

  it('baixar o arquivo também tira o selo (sem abrir a rotina)', async () => {
    expect((await fin.get(`/api/cliente/empresas/${ids.alfa}/arquivos/${ids.arquivoDas10}`)).status).toBe(200);
    const e = await prisma.entrega.findUniqueOrThrow({ where: { id: ids.das10 } });
    expect(e.baixadaEm).not.toBeNull();
    expect(e.visualizadaEm).toBeNull();
    expect((await dashboard(resp)).resumo.documentosNovos).toBe(0);
    expect((await disponibilizados(resp, '2026-10')).body).toMatchObject({ novos: 0, novosEmOutrasCompetencias: [] });
  });

  it('pré-visualizar tira o selo; guia substituída sai do contador e a nova entra como "Novo"', async () => {
    const antiga = await publicar(ids.alfa11, 'DAS 11-2026 complementar');
    expect((await dashboard(resp)).resumo.documentosNovos).toBe(1);
    // Substituída antes de o cliente abrir: só a nova conta
    const nova = await publicar(ids.alfa11, 'DAS 11-2026 complementar (atualizada)', { substituiEntregaId: antiga });
    let d = await dashboard(resp);
    expect(d.resumo.documentosNovos).toBe(1);
    expect(titulosNovos(d.rotinas[0].entregas)).toEqual(['DAS 11-2026 complementar (atualizada)']);
    const lista = (await disponibilizados(resp)).body.entregas as { titulo: string; novo: boolean; substituida: boolean }[];
    expect(lista.at(-1)).toMatchObject({ titulo: 'DAS 11-2026 complementar', novo: false, substituida: true });

    const arquivo = await prisma.arquivo.findFirstOrThrow({ where: { entregaId: nova } });
    expect((await resp.get(`/api/cliente/empresas/${ids.alfa}/arquivos/${arquivo.id}?inline=1`)).status).toBe(200);
    d = await dashboard(resp);
    expect(d.resumo.documentosNovos).toBe(0);
  });
});
