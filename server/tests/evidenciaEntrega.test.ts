import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Bloco 2 — evidência, entrega "pronta para envio", disponibilização (individual/lote),
 * rastreio (disponibilizado, notificado, visualizado, baixado, confirmado) e etapa real.
 */
describe('Evidência, preparação e rastreio da entrega', () => {
  let alfa: { id: string; cnpj: string };
  let beta: { id: string; cnpj: string };
  let rotinaAlfa: string;
  let rotinaBeta: string;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let cliAlfa: ClienteHttp;
  let admAlfa: ClienteHttp;
  let cliBeta: ClienteHttp;
  let entregaPronta: string;
  let arquivoPronto: string;
  let usuarioCliAlfa: string;

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const uBruno = await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
    beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: uBruno.id });
    const ua = await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' });
    usuarioCliAlfa = ua.id;
    await vincular(ua.id, alfa, 'RESPONSAVEL');
    const uadm = await criarUsuario({ email: 'adm@alfa.test' });
    await vincular(uadm.id, alfa, 'ADMINISTRATIVO');
    const ub = await criarUsuario({ email: 'resp@beta.test' });
    await vincular(ub.id, beta, 'RESPONSAVEL');

    const admin = await logar('admin@gcf.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id, beta.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    rotinaAlfa = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } })).id;
    rotinaBeta = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: beta.id } })).id;
    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
    cliAlfa = await logar('resp@alfa.test');
    admAlfa = await logar('adm@alfa.test');
    cliBeta = await logar('resp@beta.test');
  });

  it('salva a entrega como "pronta para envio" mesmo com a rotina Programada: evidência identificada, status inalterado', async () => {
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfa } })).evidencia).toBe('NAO_LOCALIZADA');
    const r = await ana.upload(`/api/interno/rotinas/${rotinaAlfa}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS 11/2026', prontaParaEnvio: 'true', vencimento: '2026-12-21' });
    expect(r.status).toBe(201);
    entregaPronta = r.body.id;
    arquivoPronto = (await prisma.arquivo.findFirstOrThrow({ where: { entregaId: entregaPronta } })).id;
    const e = await prisma.entrega.findUniqueOrThrow({ where: { id: entregaPronta } });
    expect(e.disponibilizadaEm).toBeNull();
    const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfa } });
    expect(rc).toMatchObject({ status: 'PROGRAMADO', evidencia: 'IDENTIFICADA' });
    expect(await prisma.notificacao.count({ where: { tipo: 'ENTREGA_DISPONIVEL' } })).toBe(0);

    const painel = await ana.get('/api/interno/painel?prontoParaEnvio=true');
    expect(painel.body.resumo.prontosParaEnvio).toBe(1);
    expect(painel.body.itens).toHaveLength(1);
    expect(painel.body.itens[0]).toMatchObject({ id: rotinaAlfa, etapa: 'DOCUMENTO_PRONTO', prontasParaEnvio: 1, evidencia: 'IDENTIFICADA' });
  });

  it('o cliente NÃO vê a entrega pronta: dashboard, detalhe, download e calendário', async () => {
    const d = await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/dashboard`);
    expect(d.body.rotinas[0].entregas).toHaveLength(0);
    expect(d.body.rotinas[0].etapaReal).toBe('EM_PREPARACAO');
    const det = await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAlfa}`);
    expect(det.body.entregas).toHaveLength(0);
    expect((await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/arquivos/${arquivoPronto}`)).status).toBe(404);
    expect((await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/arquivos/${arquivoPronto}?inline=1`)).status).toBe(404);
    const cal = await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/calendario?de=2026-11-01&ate=2026-12-31`);
    expect(cal.body.filter((e: { tipo: string }) => e.tipo === 'GUIA_VENCE' || e.tipo === 'ENTREGA_DISPONIVEL')).toHaveLength(0);
    // Isolamento: a Beta não alcança a entrega da Alfa por nenhum caminho
    expect((await cliBeta.get(`/api/cliente/empresas/${beta.id}/arquivos/${arquivoPronto}`)).status).toBe(404);
    expect((await cliBeta.get(`/api/cliente/empresas/${alfa.id}/arquivos/${arquivoPronto}`)).status).toBe(404);
  });

  it('fiscal de outra carteira não ajusta nem disponibiliza', async () => {
    // D252: entrega de outra carteira não existe para o Fiscal (404) — nem título nem empresa na resposta
    expect((await bruno.patch(`/api/interno/entregas/${entregaPronta}`, { valorCentavos: 100 })).status).toBe(404);
    const r = await bruno.post(`/api/interno/entregas/${entregaPronta}/disponibilizar`, { confirmarSugestao: true });
    expect(r.status).toBe(404);
    const lote = await bruno.post('/api/interno/entregas/disponibilizar', { rotinaIds: [rotinaAlfa], confirmarSugestoes: true });
    expect(lote.body).toMatchObject({ disponibilizadas: 0 });
    expect(JSON.stringify(lote.body)).not.toContain('Alfa');
    expect((await prisma.entrega.findUniqueOrThrow({ where: { id: entregaPronta } })).disponibilizadaEm).toBeNull();
    // Cliente não usa as rotas internas
    expect((await cliAlfa.post('/api/interno/entregas/disponibilizar', { rotinaIds: [rotinaAlfa] })).status).toBe(403);
  });

  it('valor/vencimento sugeridos exigem confirmação; disponibilizar em lote leva a rotina até Disponível e notifica', async () => {
    await prisma.entrega.update({ where: { id: entregaPronta }, data: { sugestaoPendente: true, valorCentavos: 12345 } });
    const sem = await ana.post('/api/interno/entregas/disponibilizar', { rotinaIds: [rotinaAlfa] });
    expect(sem.body.disponibilizadas).toBe(0);
    expect(sem.body.ignoradas[0].motivo).toContain('Confirme o valor e o vencimento');

    const com = await ana.post('/api/interno/entregas/disponibilizar', { rotinaIds: [rotinaAlfa], confirmarSugestoes: true });
    expect(com.body).toMatchObject({ disponibilizadas: 1, ignoradas: [] });
    const e = await prisma.entrega.findUniqueOrThrow({ where: { id: entregaPronta } });
    expect(e.disponibilizadaEm).not.toBeNull();
    expect(e.sugestaoPendente).toBe(false);
    expect(e.notificadaEm).not.toBeNull();
    const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfa }, include: { historico: true } });
    expect(rc.status).toBe('DISPONIVEL');
    expect(rc.historico.map((h) => h.para)).toEqual(['PROGRAMADO', 'EM_ANDAMENTO', 'DISPONIVEL']);
    // Notifica quem vê guias (Responsável); o Administrativo não
    const notificados = await prisma.notificacao.findMany({ where: { tipo: 'ENTREGA_DISPONIVEL' }, select: { usuarioId: true } });
    expect(notificados.map((n) => n.usuarioId)).toEqual([usuarioCliAlfa]);
    // Já disponibilizada: não pode mais ser ajustada
    expect((await ana.patch(`/api/interno/entregas/${entregaPronta}`, { valorCentavos: 1 })).status).toBe(422);
  });

  it('em "Aguardando cliente" não disponibiliza (a decisão de iniciar a apuração é do fiscal)', async () => {
    await bruno.post(`/api/interno/rotinas/${rotinaBeta}/status`, { para: 'AGUARDANDO_CLIENTE' });
    const up = await bruno.upload(`/api/interno/rotinas/${rotinaBeta}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS Beta', prontaParaEnvio: 'true' });
    expect(up.status).toBe(201);
    const r = await bruno.post('/api/interno/entregas/disponibilizar', { entregaIds: [up.body.id] });
    expect(r.body.disponibilizadas).toBe(0);
    expect(r.body.ignoradas[0].motivo).toContain('aguarda documentos do cliente');
    const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaBeta } });
    expect(rc).toMatchObject({ status: 'AGUARDANDO_CLIENTE', evidencia: 'IDENTIFICADA' });
    // Publicar direto (sem "pronta") continua exigindo "Em andamento"
    const direto = await bruno.upload(`/api/interno/rotinas/${rotinaBeta}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS Beta' });
    expect(direto.status).toBe(422);
  });

  it('rastreio: visualizado ao abrir o detalhe, baixado com contagem; download NÃO confirma', async () => {
    // Administrativo não vê guias: abrir o detalhe não conta como visualização
    await admAlfa.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAlfa}`);
    expect((await prisma.entrega.findUniqueOrThrow({ where: { id: entregaPronta } })).visualizadaEm).toBeNull();

    await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAlfa}`);
    const v1 = await prisma.entrega.findUniqueOrThrow({ where: { id: entregaPronta } });
    expect(v1.visualizadaEm).not.toBeNull();
    expect(v1.visualizadaPorId).toBe(usuarioCliAlfa);
    await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAlfa}`);
    expect((await prisma.entrega.findUniqueOrThrow({ where: { id: entregaPronta } })).visualizadaEm?.getTime()).toBe(v1.visualizadaEm!.getTime());

    expect((await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/arquivos/${arquivoPronto}`)).status).toBe(200);
    const b1 = await prisma.entrega.findUniqueOrThrow({ where: { id: entregaPronta } });
    expect(b1.downloads).toBe(1);
    expect(b1.baixadaPorId).toBe(usuarioCliAlfa);
    await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/arquivos/${arquivoPronto}`);
    const b2 = await prisma.entrega.findUniqueOrThrow({ where: { id: entregaPronta } });
    expect(b2.downloads).toBe(2);
    expect(b2.baixadaEm?.getTime()).toBe(b1.baixadaEm!.getTime());
    // Download da equipe não conta
    await ana.get(`/api/interno/arquivos/${arquivoPronto}`);
    expect((await prisma.entrega.findUniqueOrThrow({ where: { id: entregaPronta } })).downloads).toBe(2);

    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfa } })).status).toBe('DISPONIVEL');
    expect(await prisma.confirmacaoRecebimento.count()).toBe(0);
    const painel = await ana.get('/api/interno/painel');
    expect(painel.body.itens.find((l: { id: string }) => l.id === rotinaAlfa).etapa).toBe('VISUALIZADO');
  });

  it('confirmação explícita: guia recebida sem pagamento informado = "Pagamento pendente" (Bloco 5); a tela interna mostra a linha do tempo completa', async () => {
    expect((await cliAlfa.post(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAlfa}/confirmar`)).status).toBe(200);
    const det = await ana.get(`/api/interno/rotinas/${rotinaAlfa}`);
    // Sem guia (só recibo/cálculo) a etapa seria "Recebido" — ver shared/etapa.test.ts
    expect(det.body.etapa).toBe('PAGAMENTO_PENDENTE');
    const e = det.body.entregas[0];
    expect(e).toMatchObject({ prontaParaEnvio: false, downloads: 2, visualizadaPor: { nome: 'Renata' }, baixadaPor: { nome: 'Renata' }, disponibilizadaPor: { nome: 'Ana' } });
    expect(e.notificadaEm).toBeTruthy();
    expect(e.confirmacoes).toHaveLength(1);
    const cli = await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/dashboard`);
    expect(cli.body.rotinas[0].etapaReal).toBe('PAGAMENTO_PENDENTE');
  });

  it('publicação manual continua nascendo disponibilizada; cancelar recalcula a evidência', async () => {
    const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfa } });
    expect(rc.status).toBe('RECEBIMENTO_CONFIRMADO');
    const r = await ana.upload(`/api/interno/rotinas/${rotinaAlfa}/entregas`, { nome: 'recibo.pdf', conteudo: PDF }, { tipo: 'RECIBO', titulo: 'Recibo PGDAS-D' });
    expect(r.status).toBe(201);
    const nova = await prisma.entrega.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(nova.disponibilizadaEm).not.toBeNull();
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfa } })).status).toBe('DISPONIVEL');

    await ana.post(`/api/interno/entregas/${r.body.id}/cancelar`, { motivo: 'Publicado por engano' });
    await ana.post(`/api/interno/entregas/${entregaPronta}/cancelar`, { motivo: 'Guia refeita' });
    const fim = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfa } });
    expect(fim).toMatchObject({ status: 'EM_ANDAMENTO', evidencia: 'NAO_LOCALIZADA' });
  });
});
