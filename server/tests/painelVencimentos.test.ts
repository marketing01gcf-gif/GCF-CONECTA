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

  // ─── D328 — "primeiro o que é mais urgente" ───
  type Linha = { id: string; empresa: { id: string; razaoSocial: string; responsavelFiscal?: { nome: string } | null } };
  const nomes = (itens: Linha[]) => [...new Set(itens.map((l) => l.empresa.razaoSocial))];

  it('ordem de urgência no Painel: atrasadas primeiro, pela data mais próxima; dentro da empresa, pela data', async () => {
    const url = `/api/interno/painel?competencia=${competencia}&ordenar=urgencia`;
    const p = (await gestor.get(`${url}&agrupar=true`)).body;
    // Gama e Alfa têm atrasada (Gama venceu ontem; Alfa vence hoje); a Beta só tem rotina no prazo
    expect(nomes(p.itens)).toEqual(['Gama Ltda', 'Alfa Ltda', 'Beta Ltda']);
    // Alfa: vence hoje, em 5 e em 10 dias. Beta: a em aberto antes da que já está disponível
    expect(p.itens.map((l: Linha) => l.id)).toEqual([ids.gamaDas, ids.alfaIss, ids.alfaDas, ids.alfaIcms, ids.betaDas, ids.betaIss]);
    expect(p.itens[0].empresa.responsavelFiscal.nome).toBe('Bruno');
    // A paginação continua por empresa, na mesma ordem
    expect(nomes((await gestor.get(`${url}&agrupar=true&porPagina=1&pagina=2`)).body.itens)).toEqual(['Alfa Ltda']);
    // Sem agrupar: rotina a rotina (as duas atrasadas, as em aberto pela data e a disponível no fim), com a paginação
    const plano = (await gestor.get(url)).body.itens.map((l: Linha) => l.id);
    expect(plano).toEqual([ids.gamaDas, ids.alfaDas, ids.alfaIss, ids.betaDas, ids.alfaIcms, ids.betaIss]);
    expect((await gestor.get(`${url}&porPagina=2&pagina=2`)).body.itens.map((l: Linha) => l.id)).toEqual(plano.slice(2, 4));
  });

  it('Painel sem agrupar, por nome da empresa: os acentos não mudam a ordem, com e sem página', async () => {
    await prisma.empresa.update({ where: { id: ids.beta }, data: { razaoSocial: 'Ágil Ltda' } });
    const url = `/api/interno/painel?competencia=${competencia}&ordenar=empresa`;
    const lista = async (u: string) => (await gestor.get(u)).body.itens.map((l: Linha) => l.id);
    const tudo = await lista(url);
    expect(nomes((await gestor.get(url)).body.itens)).toEqual(['Ágil Ltda', 'Alfa Ltda', 'Gama Ltda']);
    expect(tudo).toHaveLength(6);
    expect(await lista(`${url}&porPagina=2&pagina=2`)).toEqual(tudo.slice(2, 4));
    await prisma.empresa.update({ where: { id: ids.beta }, data: { razaoSocial: 'Beta Ltda' } });
  });

  it('a lista de vencimentos segue o número da empresa e, sem número, o nome (D550)', async () => {
    expect(nomes((await gestor.get('/api/interno/vencimentos')).body.itens)).toEqual(['Alfa Ltda', 'Beta Ltda', 'Gama Ltda']);
  });

  it('Empresas: ordem de urgência e a situação de cada empresa (só quando a tela pede)', async () => {
    const vazia = await criarEmpresa({ razaoSocial: 'Aurora Ltda', responsavelFiscalId: ids.ana });
    const simples = (await gestor.get('/api/interno/empresas')).body;
    expect(simples.itens.map((e: { razaoSocial: string }) => e.razaoSocial)).toEqual(['Alfa Ltda', 'Aurora Ltda', 'Beta Ltda', 'Gama Ltda']);
    expect(simples.itens[0].situacao).toBeUndefined();

    const r = (await gestor.get('/api/interno/empresas?ordenar=urgencia&comSituacao=true')).body;
    expect(r.itens.map((e: { razaoSocial: string }) => e.razaoSocial)).toEqual(['Gama Ltda', 'Alfa Ltda', 'Beta Ltda', 'Aurora Ltda']);
    const [, alfa, beta, aurora] = r.itens;
    expect(alfa.situacao.rotinas.map((l: Linha) => l.id)).toEqual([ids.alfaIss, ids.alfaDas, ids.alfaIcms]);
    expect(alfa.situacao.rotinas[1].atraso).toBe('INTERNO');
    // A concluída não vem na lista, mas conta no total
    expect(beta.situacao.rotinas.map((l: Linha) => l.id)).toEqual([ids.betaDas]);
    expect(beta.situacao.total).toBe(2);
    expect(aurora.situacao).toEqual({ total: 0, semMovimento: null, rotinas: [] });

    // Agrupada por grupo e com paginação, a ordem é a mesma dentro do grupo ("Sem grupo", aqui)
    const g = (await gestor.get('/api/interno/empresas?ordenar=urgencia&agrupar=true&porPagina=2&pagina=1')).body;
    expect(g.itens.map((e: { razaoSocial: string }) => e.razaoSocial)).toEqual(['Gama Ltda', 'Alfa Ltda']);
    expect(g.grupos).toEqual([{ id: null, nome: 'Sem grupo', numero: null, total: 4 }]);
    await prisma.empresa.delete({ where: { id: vazia.id } });
  });

  it('Empresas por nome: os acentos não mudam a ordem, com e sem página', async () => {
    const criadas = [await criarEmpresa({ razaoSocial: 'Zeta Ltda' }), await criarEmpresa({ razaoSocial: 'Ótica Ltda' }), await criarEmpresa({ razaoSocial: 'Água Ltda' })];
    const ordem = ['Água Ltda', 'Alfa Ltda', 'Beta Ltda', 'Gama Ltda', 'Ótica Ltda', 'Zeta Ltda'];
    const pedir = async (parametros: string) => (await gestor.get(`/api/interno/empresas${parametros}`)).body;
    const lista = (p: { itens: { razaoSocial: string }[] }) => p.itens.map((e) => e.razaoSocial);
    expect(lista(await pedir('?ordenar=empresa'))).toEqual(ordem);
    const segunda = await pedir('?ordenar=empresa&porPagina=2&pagina=3');
    expect(lista(segunda)).toEqual(ordem.slice(4));
    expect(segunda.total).toBe(6);
    await prisma.empresa.deleteMany({ where: { id: { in: criadas.map((e) => e.id) } } });
  });

  it('Empresas para o Fiscal: só a carteira; de uma empresa alheia, só a rotina dele (na situação e na ordem)', async () => {
    const daAna = (await ana.get('/api/interno/empresas?ordenar=urgencia&comSituacao=true')).body;
    expect(daAna.itens.map((e: { id: string }) => e.id)).toEqual([ids.alfa, ids.beta]);

    // Bruno passa a responder só pelo ICMS da Alfa, que é da carteira da Ana
    const { rotinaEmpresaId } = await prisma.rotinaCompetencia.update({ where: { id: ids.alfaIcms }, data: { responsavelId: ids.bruno } });
    await prisma.rotinaEmpresa.update({ where: { id: rotinaEmpresaId }, data: { responsavelId: ids.bruno } });
    const doBruno = (await bruno.get('/api/interno/empresas?ordenar=urgencia&comSituacao=true')).body;
    expect(doBruno.itens.map((e: { id: string }) => e.id)).toEqual([ids.gama, ids.alfa]);
    const alfa = doBruno.itens[1];
    expect(alfa.situacao.rotinas.map((l: Linha) => l.id)).toEqual([ids.alfaIcms]);
    expect(alfa.situacao.total).toBe(1);

    await prisma.rotinaCompetencia.update({ where: { id: ids.alfaIcms }, data: { responsavelId: null } });
    await prisma.rotinaEmpresa.update({ where: { id: rotinaEmpresaId }, data: { responsavelId: null } });
    expect((await cliente.get('/api/interno/empresas?comSituacao=true')).status).toBe(403);
  });

  it('nada vencendo: contadores zerados e lista vazia; cliente não acessa', async () => {
    for (const id of [ids.alfaDas, ids.alfaIss, ids.alfaIcms, ids.betaDas, ids.gamaDas]) await datas(id, 20, 25);
    const r = (await gestor.get('/api/interno/vencimentos')).body;
    expect(r.contadores).toEqual({ ATRASADAS: 0, HOJE: 0, PROXIMOS_3: 0 });
    expect(r.itens).toEqual([]);
    expect((await cliente.get('/api/interno/vencimentos')).status).toBe(403);
  });
});
