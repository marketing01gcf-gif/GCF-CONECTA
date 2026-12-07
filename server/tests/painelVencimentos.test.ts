import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { hoje, somarDias, somarMeses } from '../src/lib/datas';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Ajustes do supervisor:
 *  item 2 — painel agrupado por empresa (paginação por empresa, a empresa nunca fica dividida entre páginas);
 *  item 3 — faixa de vencimento ("Atrasadas", "Vencem hoje", "Vencem nos próximos 3 dias"), prazo interno E vencimento.
 */
describe('Painel agrupado por empresa e faixa de vencimento', () => {
  const agora = hoje();
  const comp = somarMeses(agora.getUTCFullYear(), agora.getUTCMonth() + 1, 0);
  const competencia = `${comp.ano}-${String(comp.mes).padStart(2, '0')}`;
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let cliente: ClienteHttp;
  const ids = {} as Record<string, string>;

  /** Ajusta as datas de uma rotina (null = sem a data) e o status. */
  const datas = async (id: string, prazo: number | null, vencimento: number | null, status = 'EM_ANDAMENTO') =>
    prisma.rotinaCompetencia.update({
      where: { id },
      data: { status, prazoInterno: prazo === null ? null : somarDias(agora, prazo), vencimentoFiscal: vencimento === null ? null : somarDias(agora, vencimento) },
    });

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    ids.ana = (await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.bruno = (await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    const alfa = await criarEmpresa({ razaoSocial: 'Alfa Ltda', responsavelFiscalId: ids.ana });
    ids.alfa = alfa.id;
    ids.beta = (await criarEmpresa({ razaoSocial: 'Beta Ltda', responsavelFiscalId: ids.ana })).id;
    ids.gama = (await criarEmpresa({ razaoSocial: 'Gama Ltda', responsavelFiscalId: ids.bruno })).id;
    const u = await criarUsuario({ email: 'resp@alfa.test' });
    await vincular(u.id, alfa, 'RESPONSAVEL');
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
    cliente = await logar('resp@alfa.test');

    const tipo = async (codigo: string) => (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo } })).id;
    const das = await tipo('SIMPLES_DAS');
    const iss = await tipo('ISS');
    const icms = await tipo('ICMS');
    // Alfa: 3 rotinas; Beta: 2; Gama: 1
    for (const t of [das, iss, icms]) await admin.post(`/api/interno/empresas/${ids.alfa}/rotinas`, { tipoRotinaId: t });
    for (const t of [das, iss]) await admin.post(`/api/interno/empresas/${ids.beta}/rotinas`, { tipoRotinaId: t });
    await admin.post(`/api/interno/empresas/${ids.gama}/rotinas`, { tipoRotinaId: das });
    expect((await admin.post('/api/interno/competencias/abrir', { competencia })).status).toBe(200);
    const achar = async (empresaId: string, tipoRotinaId: string) => (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, tipoRotinaId } })).id;
    ids.alfaDas = await achar(ids.alfa, das);
    ids.alfaIss = await achar(ids.alfa, iss);
    ids.alfaIcms = await achar(ids.alfa, icms);
    ids.betaDas = await achar(ids.beta, das);
    ids.betaIss = await achar(ids.beta, iss);
    ids.gamaDas = await achar(ids.gama, das);

    // Faixas (prazo interno, vencimento) em dias a partir de hoje:
    await datas(ids.alfaDas, -2, 5); //                        atrasada (prazo interno passou)
    await datas(ids.alfaIss, 4, 0); //                         vence hoje (pelo vencimento fiscal)
    await datas(ids.alfaIcms, 2, 10, 'AGUARDANDO_CLIENTE'); // próximos 3 dias (pelo prazo interno)
    await datas(ids.betaDas, 3, 8); //                         próximos 3 dias (último dia da faixa)
    await datas(ids.betaIss, -5, -1, 'DISPONIVEL'); //          já disponível: não entra em nenhuma faixa
    await datas(ids.gamaDas, 0, -1); //                        atrasada (vencimento passou), mesmo com prazo hoje
  });

  it('painel agrupado: paginação por empresa (a empresa não se divide) e total de empresas', async () => {
    const p1 = (await gestor.get(`/api/interno/painel?competencia=${competencia}&agrupar=true&porPagina=2&pagina=1`)).body;
    expect(p1.totalEmpresas).toBe(3);
    expect(p1.total).toBe(6);
    expect(p1.itens.map((l: { empresa: { razaoSocial: string } }) => l.empresa.razaoSocial)).toEqual(['Alfa Ltda', 'Alfa Ltda', 'Alfa Ltda', 'Beta Ltda', 'Beta Ltda']);
    // Dentro da empresa, na ordem do catálogo (DAS antes de ICMS antes de ISS)
    expect(p1.itens.slice(0, 3).map((l: { rotina: { codigo: string } }) => l.rotina.codigo)).toEqual(['SIMPLES_DAS', 'ICMS', 'ISS']);
    const p2 = (await gestor.get(`/api/interno/painel?competencia=${competencia}&agrupar=true&porPagina=2&pagina=2`)).body;
    expect(p2.itens.map((l: { empresa: { razaoSocial: string } }) => l.empresa.razaoSocial)).toEqual(['Gama Ltda']);
    // Ordenar por prazo: a empresa com o prazo mais próximo primeiro (Beta tem o DISPONIVEL com prazo -5)
    const prazo = (await gestor.get(`/api/interno/painel?competencia=${competencia}&agrupar=true&ordenar=prazo`)).body;
    expect([...new Set(prazo.itens.map((l: { empresa: { razaoSocial: string } }) => l.empresa.razaoSocial))]).toEqual(['Beta Ltda', 'Alfa Ltda', 'Gama Ltda']);
    // Sem agrupar, a resposta continua como antes (sem totalEmpresas)
    const plano = (await gestor.get(`/api/interno/painel?competencia=${competencia}&porPagina=2`)).body;
    expect(plano.itens).toHaveLength(2);
    expect(plano.totalEmpresas).toBeUndefined();
  });

  it('painel agrupado do Fiscal na carteira dele (como a tela abre para o Fiscal)', async () => {
    const r = (await bruno.get(`/api/interno/painel?competencia=${competencia}&agrupar=true&minhaCarteira=true`)).body;
    expect(r.totalEmpresas).toBe(1);
    expect(r.itens.every((l: { empresa: { id: string } }) => l.empresa.id === ids.gama)).toBe(true);
  });

  it('faixa (escritório todo, Gestor): cada rotina numa faixa só; disponível não entra', async () => {
    const r = await gestor.get('/api/interno/vencimentos');
    expect(r.status).toBe(200);
    expect(r.body.escopo).toBe('escritorio');
    expect(r.body.contadores).toEqual({ ATRASADAS: 2, HOJE: 1, PROXIMOS_3: 2 });
    // Sem faixa escolhida: as três juntas, agrupadas por empresa
    expect(r.body.total).toBe(5);
    expect(r.body.totalEmpresas).toBe(3);
    expect(r.body.itens.some((l: { id: string }) => l.id === ids.betaIss)).toBe(false);
  });

  it('cada contador filtra a lista', async () => {
    const ids_ = async (faixa: string) => ((await gestor.get(`/api/interno/vencimentos?faixa=${faixa}`)).body.itens as { id: string }[]).map((l) => l.id).sort();
    expect(await ids_('ATRASADAS')).toEqual([ids.alfaDas, ids.gamaDas].sort());
    expect(await ids_('HOJE')).toEqual([ids.alfaIss]);
    expect(await ids_('PROXIMOS_3')).toEqual([ids.alfaIcms, ids.betaDas].sort());
  });

  it('o Fiscal vê só a carteira dele, mesmo pedindo o escritório', async () => {
    const r = (await ana.get('/api/interno/vencimentos?escopo=escritorio')).body;
    expect(r.escopo).toBe('carteira');
    expect(r.contadores).toEqual({ ATRASADAS: 1, HOJE: 1, PROXIMOS_3: 2 });
    expect(r.itens.every((l: { empresa: { id: string } }) => [ids.alfa, ids.beta].includes(l.empresa.id))).toBe(true);
    const b = (await bruno.get('/api/interno/vencimentos')).body;
    expect(b.contadores).toEqual({ ATRASADAS: 1, HOJE: 0, PROXIMOS_3: 0 });
    // Gestor pode olhar só a própria carteira (não responde por nenhuma empresa aqui)
    const g = (await gestor.get('/api/interno/vencimentos?escopo=carteira')).body;
    expect(g.contadores).toEqual({ ATRASADAS: 0, HOJE: 0, PROXIMOS_3: 0 });
  });

  it('nada vencendo: contadores zerados e lista vazia; cliente não acessa', async () => {
    for (const id of [ids.alfaDas, ids.alfaIss, ids.alfaIcms, ids.betaDas, ids.gamaDas]) await datas(id, 20, 25);
    const r = (await gestor.get('/api/interno/vencimentos')).body;
    expect(r.contadores).toEqual({ ATRASADAS: 0, HOJE: 0, PROXIMOS_3: 0 });
    expect(r.itens).toEqual([]);
    expect((await cliente.get('/api/interno/vencimentos')).status).toBe(403);
  });
});
