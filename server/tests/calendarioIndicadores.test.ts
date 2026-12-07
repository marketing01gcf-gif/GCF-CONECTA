import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { ClienteHttp, PDF, abrirEntregasDaRotina, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

describe('Calendário e indicadores', () => {
  let alfa: { id: string; cnpj: string };
  let beta: { id: string; cnpj: string };
  let admin: ClienteHttp;
  let resp: ClienteHttp;
  let rotinaDas: string;
  let rotinaParc: string;

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    const adm = await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'fiscal@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: adm.id });
    beta = await criarEmpresa({ razaoSocial: 'Empresa Beta' });
    const u = await criarUsuario({ email: 'resp@alfa.test' });
    await vincular(u.id, alfa, 'RESPONSAVEL');
    const fin = await criarUsuario({ email: 'fin@alfa.test' });
    await vincular(fin.id, alfa, 'FINANCEIRO');
    admin = await logar('admin@gcf.test');
    resp = await logar('resp@alfa.test');

    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    const parc = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'PARCELAMENTO' } });
    await admin.post(`/api/interno/empresas/${alfa.id}/rotinas`, { tipoRotinaId: das.id });
    await admin.post(`/api/interno/empresas/${alfa.id}/rotinas`, { tipoRotinaId: parc.id, descricao: 'PGFN' });
    await admin.post(`/api/interno/empresas/${beta.id}/rotinas`, { tipoRotinaId: das.id });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    rotinaDas = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id, tipoRotina: { codigo: 'SIMPLES_DAS' } } })).id;
    rotinaParc = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id, tipoRotina: { codigo: 'PARCELAMENTO' } } })).id;

    // DAS: cliente envia o extrato pelo portal; equipe aceita, apura e publica; cliente confirma.
    const sol = await prisma.solicitacaoDocumento.findFirstOrThrow({ where: { rotinaCompetenciaId: rotinaDas, obrigatorio: true } });
    await resp.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${sol.id}/arquivos`, { nome: 'extrato.pdf', conteudo: PDF });
    await admin.post(`/api/interno/solicitacoes/${sol.id}/aceitar`);
    await admin.post(`/api/interno/rotinas/${rotinaDas}/status`, { para: 'EM_ANDAMENTO' });
    await admin.upload(`/api/interno/rotinas/${rotinaDas}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS 11/2026', vencimento: '2026-12-21' });
    await abrirEntregasDaRotina(resp, alfa.id, rotinaDas);
    await resp.post(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaDas}/confirmar`);
    // Parcelamento: publicado, ainda não confirmado
    await admin.post(`/api/interno/rotinas/${rotinaParc}/status`, { para: 'EM_ANDAMENTO' });
    await admin.upload(`/api/interno/rotinas/${rotinaParc}/entregas`, { nome: 'parcela.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'Parcela PGFN', vencimento: '2026-12-28' });
  });

  it('calendário do cliente: só o que a equipe pediu (com o prazo dela) ou publicou — sem prazos automáticos nem prazo interno', async () => {
    const periodo = 'de=2026-12-01&ate=2026-12-31';
    const antes = (await resp.get(`/api/cliente/empresas/${alfa.id}/calendario?${periodo}`)).body as { tipo: string }[];
    // O pedido de documentos da configuração do DAS (prazo automático da rotina) não aparece
    expect(antes.some((e) => e.tipo === 'PRAZO_DOCUMENTOS')).toBe(false);

    // A equipe pede um documento com prazo: ele entra no calendário do cliente
    const tipoDoc = await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true } });
    const prazo = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
    const pedido = await admin.post(`/api/interno/rotinas/${rotinaParc}/solicitacoes`, { tipoDocumentoId: tipoDoc.id, titulo: 'Extrato do parcelamento', obrigatorio: false, prazo });
    expect(pedido.status).toBe(201);
    expect((await admin.post(`/api/interno/rotinas/${rotinaParc}/solicitacoes`, { tipoDocumentoId: tipoDoc.id, prazo: '2020-01-01' })).status).toBe(400);

    const r = await resp.get(`/api/cliente/empresas/${alfa.id}/calendario?de=${new Date().toISOString().slice(0, 10)}&ate=2026-12-31`);
    expect(r.status).toBe(200);
    const tipos = new Set(r.body.map((e: { tipo: string }) => e.tipo));
    expect(tipos.has('VENCIMENTO')).toBe(false);
    expect(tipos.has('PRAZO_DOCUMENTOS')).toBe(true);
    expect(r.body.find((e: { tipo: string }) => e.tipo === 'PRAZO_DOCUMENTOS')).toMatchObject({ titulo: expect.stringContaining('Extrato do parcelamento'), concluido: false });
    expect(tipos.has('GUIA_VENCE')).toBe(true);
    expect(tipos.has('PRAZO_INTERNO')).toBe(false);
    // A equipe continua vendo os vencimentos das rotinas no calendário dela
    expect((await admin.get('/api/interno/calendario?de=2026-12-01&ate=2026-12-31')).body.some((e: { tipo: string }) => e.tipo === 'VENCIMENTO')).toBe(true);
  });

  it('Financeiro não vê prazos de documentos; Beta é inacessível', async () => {
    const fin = await logar('fin@alfa.test');
    const r = await fin.get(`/api/cliente/empresas/${alfa.id}/calendario?de=2026-12-01&ate=2026-12-31`);
    expect(r.body.some((e: { tipo: string }) => e.tipo === 'PRAZO_DOCUMENTOS')).toBe(false);
    expect((await resp.get(`/api/cliente/empresas/${beta.id}/calendario?de=2026-12-01&ate=2026-12-31`)).status).toBe(404);
    expect((await resp.get(`/api/cliente/empresas/${alfa.id}/calendario?de=2026-01-01&ate=2026-12-31`)).status).toBe(400);
  });

  it('calendário interno traz prazos internos e vencimentos da carteira', async () => {
    const r = await admin.get('/api/interno/calendario?de=2026-12-01&ate=2026-12-31');
    expect(r.status).toBe(200);
    expect(r.body.some((e: { tipo: string; empresa: { razaoSocial: string } }) => e.tipo === 'PRAZO_INTERNO' && e.empresa.razaoSocial === 'Empresa Beta')).toBe(true);
  });

  it('indicadores calculam portal, confirmação e resolvidas', async () => {
    const r = await admin.get('/api/interno/indicadores?competencia=2026-11');
    expect(r.status).toBe(200);
    const a = r.body.atual;
    expect(a.rotinas).toBe(3);
    expect(a.percentualViaPortal).toBe(1); // o único documento recebido veio pelo portal
    expect(a.taxaConfirmacao).toBeCloseTo(0.5); // DAS confirmado, parcelamento disponível
    expect(a.solicitacoes).toBeGreaterThanOrEqual(2);
    expect(a.solicitacoesResolvidas).toBe(1);
    expect(a.tempoMedioEnvioDias).not.toBeNull();
    expect(a.tempoMedioDocumentacaoAtePublicacaoDias).not.toBeNull();
    expect(r.body.serie).toHaveLength(1);
    expect(r.body.porRotina.length).toBe(2);
    const filtrado = await admin.get(`/api/interno/indicadores?competencia=2026-11&tipoRotinaId=${(await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'PARCELAMENTO' } })).id}`);
    expect(filtrado.body.atual.rotinas).toBe(1);
  });

  it('fiscal não acessa indicadores nem auditoria', async () => {
    const f = await logar('fiscal@gcf.test');
    expect((await f.get('/api/interno/indicadores')).status).toBe(403);
    expect((await f.get('/api/interno/auditoria')).status).toBe(403);
  });
});
