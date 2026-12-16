import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import request from 'supertest';
import { ClienteHttp, PDF, abrirEntregasDaRotina, criarEmpresa, criarUsuario, limparBanco, logar, obterApp, vincular } from './helpers';

/**
 * D331 — filtro "Não lidas pelo cliente" do Painel: rotinas com aviso que ninguém da empresa confirmou ("Li e estou ciente")
 * ou com documento publicado que o cliente ainda não abriu ou não confirmou.
 *
 * Cenário: Alfa (Clara e Davi) e Beta (Bia) são da Ana; Gama (Gil) é do Bruno. O parcelamento não pede documento: a
 * abertura da competência só avisa o cliente pelo DAS. Dados 100% sintéticos.
 */
describe('D331 — Painel: "Não lidas pelo cliente"', () => {
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let clara: ClienteHttp;
  let bia: ClienteHttp;
  const ids: Record<string, string> = {};

  const URL = '/api/interno/painel?competencia=2026-11&porPagina=50';
  /** Rotinas do filtro para quem pede; confere também que o número da caixa (resumo) é o mesmo da lista. */
  const naoLidas = async (c: ClienteHttp, extra = '') => {
    const r = await c.get(`${URL}&naoLidasCliente=true${extra}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    if (!extra) expect(r.body.resumo.naoLidasCliente).toBe(r.body.total);
    return (r.body.itens as { id: string }[]).map((l) => l.id).sort();
  };
  const lista = (...nomes: string[]) => nomes.map((n) => ids[n]).sort();
  /** Confirma ("Li e estou ciente") todos os avisos da pessoa naquela empresa. */
  const confirmarAvisos = async (c: ClienteHttp, usuarioId: string, empresaId: string) => {
    for (const n of await prisma.notificacao.findMany({ where: { usuarioId, empresaId, leituraConfirmadaEm: null } }))
      expect((await c.post(`/api/cliente/empresas/${empresaId}/notificacoes/${n.id}/confirmar-leitura`)).status).toBe(200);
  };
  /** Cada guia é um arquivo diferente: o sistema recusa publicar o mesmo duas vezes seguidas. */
  let guias = 0;
  const publicar = async (rotinaId: string, campos: Record<string, string> = {}) => {
    const r = await admin.upload(`/api/interno/rotinas/${rotinaId}/entregas`, { nome: 'guia.pdf', conteudo: Buffer.concat([PDF, Buffer.from(`\n% guia ${++guias}`)]) }, { tipo: 'GUIA', titulo: 'Guia de teste', ...campos });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return (await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: rotinaId }, orderBy: { publicadoEm: 'desc' } })).id;
  };

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const uBruno = await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const alfa = await criarEmpresa({ razaoSocial: 'Alfa Filtro Teste Ltda', responsavelFiscalId: uAna.id });
    const beta = await criarEmpresa({ razaoSocial: 'Beta Filtro Teste Ltda', responsavelFiscalId: uAna.id });
    const gama = await criarEmpresa({ razaoSocial: 'Gama Filtro Teste Ltda', responsavelFiscalId: uBruno.id });
    const uClara = await criarUsuario({ email: 'clara@cliente.test', nome: 'Clara Cliente' });
    const uDavi = await criarUsuario({ email: 'davi@cliente.test', nome: 'Davi Cliente' });
    const uBia = await criarUsuario({ email: 'bia@cliente.test', nome: 'Bia Cliente' });
    const uGil = await criarUsuario({ email: 'gil@cliente.test', nome: 'Gil Cliente' });
    await vincular(uClara.id, alfa);
    await vincular(uDavi.id, alfa);
    await vincular(uBia.id, beta);
    await vincular(uGil.id, gama);
    Object.assign(ids, { ana: uAna.id, bruno: uBruno.id, alfa: alfa.id, beta: beta.id, gama: gama.id, clara: uClara.id, davi: uDavi.id, bia: uBia.id });

    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
    clara = await logar('clara@cliente.test');
    bia = await logar('bia@cliente.test');

    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    const parc = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'PARCELAMENTO' } });
    expect((await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [alfa.id, beta.id, gama.id] })).status).toBe(200);
    expect((await admin.post(`/api/interno/empresas/${alfa.id}/rotinas`, { tipoRotinaId: parc.id })).status).toBe(201);
    expect((await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' })).status).toBe(200);
    const rotina = async (empresaId: string, tipoRotinaId: string) => (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, tipoRotinaId } })).id;
    ids.dasAlfa = await rotina(alfa.id, das.id);
    ids.parcAlfa = await rotina(alfa.id, parc.id);
    ids.dasBeta = await rotina(beta.id, das.id);
    ids.dasGama = await rotina(gama.id, das.id);
    // Ponto de partida conhecido: cada DAS com um aviso (o da abertura da competência) para cada pessoa da empresa
    for (const [rotinaId, pessoas] of [[ids.dasAlfa, 2], [ids.dasBeta, 1], [ids.dasGama, 1]] as const)
      expect(await prisma.notificacao.count({ where: { rotinaIds: { contains: rotinaId }, usuario: { tipo: 'EXTERNO' } } })).toBe(pessoas);
  });

  it('aviso sem confirmação entra; rotina sem aviso e sem guia publicada, não. Sem o filtro, a lista não muda', async () => {
    expect(await naoLidas(gestor)).toEqual(lista('dasAlfa', 'dasBeta', 'dasGama'));
    const tudo = await gestor.get(URL);
    expect(tudo.body.total).toBe(4);
    expect(tudo.body.resumo.naoLidasCliente).toBe(3);
  });

  it('carteira: o Fiscal vê e conta só as dele, mesmo pedindo outro responsável; Gestor e Administrador veem todas', async () => {
    expect(await naoLidas(ana)).toEqual(lista('dasAlfa', 'dasBeta'));
    expect(await naoLidas(bruno)).toEqual(lista('dasGama'));
    expect(await naoLidas(ana, `&responsavelId=${ids.bruno}&minhaCarteira=false`)).toEqual(lista('dasAlfa', 'dasBeta'));
    expect(await naoLidas(ana, '&busca=Gama')).toEqual([]);
    const agrupado = await ana.get(`${URL}&naoLidasCliente=true&agrupar=true`);
    expect(JSON.stringify(agrupado.body)).not.toContain('Gama Filtro');
    expect(await naoLidas(admin)).toEqual(lista('dasAlfa', 'dasBeta', 'dasGama'));
    expect(await naoLidas(gestor, `&responsavelId=${ids.bruno}`)).toEqual(lista('dasGama'));
  });

  it('o cliente não usa o Painel (403) e quem não entrou recebe 401', async () => {
    expect((await clara.get(`${URL}&naoLidasCliente=true`)).status).toBe(403);
    expect((await request(obterApp()).get(`${URL}&naoLidasCliente=true`)).status).toBe(401);
  });

  it('marcar como lida pelo sino não basta; confirmar ("Li e estou ciente") tira, e uma pessoa da empresa é suficiente', async () => {
    expect((await clara.post(`/api/notificacoes/ler-todas?empresaId=${ids.alfa}`)).status).toBe(200);
    expect(await naoLidas(ana)).toEqual(lista('dasAlfa', 'dasBeta'));
    await confirmarAvisos(clara, ids.clara, ids.alfa);
    // O Davi, da mesma empresa, não confirmou: o aviso já conta como lido pelo cliente
    expect(await prisma.notificacao.count({ where: { usuarioId: ids.davi, leituraConfirmadaEm: null, rotinaIds: { not: null } } })).toBe(1);
    expect(await naoLidas(ana)).toEqual(lista('dasBeta'));
  });

  it('isolamento: a confirmação de uma empresa não mexe na outra, e cliente de outra empresa não confirma por ela', async () => {
    const daBeta = await prisma.notificacao.findFirstOrThrow({ where: { usuarioId: ids.bia, empresaId: ids.beta } });
    expect((await clara.post(`/api/cliente/empresas/${ids.beta}/notificacoes/${daBeta.id}/confirmar-leitura`)).status).toBe(404);
    expect((await clara.post(`/api/cliente/empresas/${ids.alfa}/notificacoes/${daBeta.id}/confirmar-leitura`)).status).toBe(404);
    expect(await naoLidas(gestor)).toEqual(lista('dasBeta', 'dasGama'));
    await confirmarAvisos(bia, ids.bia, ids.beta);
    expect(await naoLidas(gestor)).toEqual(lista('dasGama'));
  });

  it('um aviso novo da mesma rotina traz a rotina de volta, mesmo com o anterior confirmado', async () => {
    const tipoDoc = await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true } });
    expect((await ana.post(`/api/interno/rotinas/${ids.dasBeta}/solicitacoes`, { tipoDocumentoId: tipoDoc.id, titulo: 'Extrato bancário de teste' })).status).toBe(201);
    expect(await naoLidas(ana)).toEqual(lista('dasBeta'));
    await confirmarAvisos(bia, ids.bia, ids.beta);
    expect(await naoLidas(ana)).toEqual([]);
  });

  it('guia: pronta para envio não conta; publicada conta até o cliente abrir E confirmar o recebimento', async () => {
    expect((await admin.post(`/api/interno/rotinas/${ids.parcAlfa}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Início da apuração no teste' })).status).toBe(200);
    const guia = await publicar(ids.parcAlfa, { prontaParaEnvio: 'true' });
    expect(await naoLidas(ana)).toEqual([]);
    expect((await admin.post('/api/interno/entregas/disponibilizar', { entregaIds: [guia] })).status).toBe(200);
    expect(await naoLidas(ana)).toEqual(lista('parcAlfa'));

    // Aviso confirmado, guia ainda fechada: continua
    await confirmarAvisos(clara, ids.clara, ids.alfa);
    expect(await naoLidas(ana)).toEqual(lista('parcAlfa'));
    // Aberta, sem confirmar: continua
    await abrirEntregasDaRotina(clara, ids.alfa, ids.parcAlfa);
    expect((await prisma.entrega.findUniqueOrThrow({ where: { id: guia } })).abertaEm).not.toBeNull();
    expect(await naoLidas(ana)).toEqual(lista('parcAlfa'));
    // Confirmada: sai
    expect((await clara.post(`/api/cliente/empresas/${ids.alfa}/entregas/${guia}/confirmar`)).status).toBe(200);
    expect(await naoLidas(ana)).toEqual([]);
  });

  it('guia confirmada, mas com o aviso dela sem "Li e estou ciente": continua na lista', async () => {
    const guia = await publicar(ids.parcAlfa);
    await abrirEntregasDaRotina(clara, ids.alfa, ids.parcAlfa);
    expect((await clara.post(`/api/cliente/empresas/${ids.alfa}/entregas/${guia}/confirmar`)).status).toBe(200);
    expect(await naoLidas(ana)).toEqual(lista('parcAlfa'));
    await confirmarAvisos(clara, ids.clara, ids.alfa);
    expect(await naoLidas(ana)).toEqual([]);
  });

  it('guia substituída ou cancelada não conta: só a que vale para o cliente', async () => {
    const antiga = await publicar(ids.parcAlfa);
    const nova = await publicar(ids.parcAlfa, { substituiEntregaId: antiga });
    await confirmarAvisos(clara, ids.clara, ids.alfa);
    expect(await naoLidas(ana)).toEqual(lista('parcAlfa'));
    await abrirEntregasDaRotina(clara, ids.alfa, ids.parcAlfa);
    expect((await clara.post(`/api/cliente/empresas/${ids.alfa}/entregas/${nova}/confirmar`)).status).toBe(200);
    // A antiga nunca foi confirmada e não segura mais a rotina na lista
    expect(await prisma.confirmacaoRecebimento.count({ where: { entregaId: antiga } })).toBe(0);
    expect(await naoLidas(ana)).toEqual([]);

    const cancelada = await publicar(ids.parcAlfa);
    await confirmarAvisos(clara, ids.clara, ids.alfa);
    expect(await naoLidas(ana)).toEqual(lista('parcAlfa'));
    expect((await admin.post(`/api/interno/entregas/${cancelada}/cancelar`, { motivo: 'Guia publicada por engano no teste' })).status).toBe(200);
    await confirmarAvisos(clara, ids.clara, ids.alfa);
    expect(await naoLidas(ana)).toEqual([]);
  });

  it('combina com os outros filtros e com a paginação, agrupado ou não', async () => {
    // Uma guia publicada em duas empresas da Ana e o aviso da Gama ainda sem confirmar
    expect((await admin.post(`/api/interno/rotinas/${ids.dasBeta}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Documentos recebidos fora do portal' })).status).toBe(200);
    await publicar(ids.dasBeta);
    await publicar(ids.parcAlfa);
    expect(await naoLidas(gestor)).toEqual(lista('parcAlfa', 'dasBeta', 'dasGama'));
    expect(await naoLidas(gestor, '&status=DISPONIVEL')).toEqual(lista('parcAlfa', 'dasBeta'));
    expect(await naoLidas(gestor, '&busca=Beta')).toEqual(lista('dasBeta'));

    const p1 = (await gestor.get('/api/interno/painel?competencia=2026-11&naoLidasCliente=true&agrupar=true&ordenar=empresa&porPagina=2&pagina=1')).body;
    const p2 = (await gestor.get('/api/interno/painel?competencia=2026-11&naoLidasCliente=true&agrupar=true&ordenar=empresa&porPagina=2&pagina=2')).body;
    expect([p1.totalEmpresas, p1.total]).toEqual([3, 3]);
    expect([...p1.itens, ...p2.itens].map((l: { id: string }) => l.id)).toEqual([ids.parcAlfa, ids.dasBeta, ids.dasGama]);
  });
});
