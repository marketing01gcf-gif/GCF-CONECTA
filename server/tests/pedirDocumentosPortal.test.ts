import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Ajustes de 10/12 — item 4 (D263–D265): "Pedir documentos ao cliente pelo portal" (liga/desliga por empresa).
 * Desligado: as rotinas não geram pedidos automáticos; os documentos exigidos nascem "recebido fora do portal";
 * o cliente não vê "Enviar documentos" nem pedidos e vai direto para "Escritório trabalhando". A equipe ainda pode
 * fazer pedido avulso. A mudança vale para as próximas competências; nas abertas, só se pedirem para aplicar.
 */
describe('D263–D265 — pedir documentos ao cliente pelo portal', () => {
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  let cliX: ClienteHttp;
  let cliY: ClienteHttp;
  const ids: Record<string, string> = {};

  const rotinaDe = (empresaId: string, ano: number, mes: number) => prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, competencia: { ano, mes } }, include: { solicitacoes: true } });
  const etapas = async (cli: ClienteHttp, empresaId: string, competencia: string) =>
    ((await cli.get(`/api/cliente/empresas/${empresaId}/dashboard?competencia=${competencia}`)).body.rotinas as { etapaCliente: { etapa: string } }[]).map((r) => r.etapaCliente.etapa);
  const pedidosDoCliente = async (cli: ClienteHttp, empresaId: string, competencia: string) =>
    ((await cli.get(`/api/cliente/empresas/${empresaId}/documentos?competencia=${competencia}`)).body.solicitacoes as { titulo: string; status: string }[]);

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const x = await criarEmpresa({ razaoSocial: 'Empresa X Pede Pelo Portal Ltda', responsavelFiscalId: uAna.id });
    const y = await criarEmpresa({ razaoSocial: 'Empresa Y Recebe Por Fora Ltda', responsavelFiscalId: uAna.id });
    Object.assign(ids, { x: x.id, y: y.id });
    const ux = await criarUsuario({ email: 'cliente@x.test' });
    await vincular(ux.id, x, 'RESPONSAVEL');
    const uy = await criarUsuario({ email: 'cliente@y.test' });
    await vincular(uy.id, y, 'RESPONSAVEL');

    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    ana = await logar('ana@gcf.test');
    cliX = await logar('cliente@x.test');
    cliY = await logar('cliente@y.test');
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [x.id, y.id] });
    const tipoDoc = await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true } });
    ids.tipoDoc = tipoDoc.id;
    for (const e of [x, y]) {
      const re = await prisma.rotinaEmpresa.findFirstOrThrow({ where: { empresaId: e.id } });
      expect((await admin.post(`/api/interno/rotinas-empresa/${re.id}/documentos`, { tipoDocumentoId: tipoDoc.id, obrigatorio: true })).status).toBe(201);
    }
  });

  it('desligar sem aplicar: só a empresa muda; o Fiscal e a Gestora não alteram a opção', async () => {
    expect((await ana.patch(`/api/interno/empresas/${ids.y}`, { pedirDocumentosPortal: false })).status).toBe(403);
    expect((await gestor.patch(`/api/interno/empresas/${ids.y}`, { pedirDocumentosPortal: false })).status).toBe(403); // D601
    const r = await admin.patch(`/api/interno/empresas/${ids.y}`, { pedirDocumentosPortal: false });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ pedirDocumentosPortal: false, rotinasAjustadas: null });
    expect(await prisma.auditLog.count({ where: { acao: 'empresa.atualizada', entidadeId: ids.y } })).toBe(1);
  });

  it('abrir a competência: desligada, os documentos nascem "recebido fora do portal" e a rotina começa programada', async () => {
    expect((await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' })).status).toBe(200);
    const rx = await rotinaDe(ids.x, 2026, 11);
    expect(rx.status).toBe('AGUARDANDO_CLIENTE');
    expect(rx.solicitacoes.length).toBeGreaterThan(0);
    expect(rx.solicitacoes.every((s) => s.status === 'PENDENTE')).toBe(true);
    ids.automaticosX = String(rx.solicitacoes.length);
    const ry = await rotinaDe(ids.y, 2026, 11);
    expect(ry.status).toBe('PROGRAMADO');
    expect(ry.solicitacoes.length).toBeGreaterThan(0);
    for (const s of ry.solicitacoes) expect(s).toMatchObject({ status: 'ACEITO', recebidoForaPortal: true, analisadoPorId: null, primeiroEnvioEm: null });
    expect(ry.docsAceitosEm).not.toBeNull();
    // O cliente da Y não recebe aviso de documentos, não vê pedidos e está em "Escritório trabalhando"
    expect(await prisma.notificacao.count({ where: { tipo: 'DOCUMENTO_SOLICITADO', empresaId: ids.y } })).toBe(0);
    expect(await prisma.notificacao.count({ where: { tipo: 'DOCUMENTO_SOLICITADO', empresaId: ids.x } })).toBe(1);
    expect(await pedidosDoCliente(cliY, ids.y, '2026-11')).toEqual([]);
    expect(await etapas(cliY, ids.y, '2026-11')).toEqual(['ESCRITORIO_TRABALHANDO']);
    const detalhe = await cliY.get(`/api/cliente/empresas/${ids.y}/rotinas/${ry.id}`);
    expect(detalhe.status).toBe(200);
    expect(detalhe.body.solicitacoes ?? []).toEqual([]);
    // O cliente da X continua com o pedido
    expect((await pedidosDoCliente(cliX, ids.x, '2026-11')).every((s) => s.status === 'PENDENTE')).toBe(true);
    expect(await etapas(cliX, ids.x, '2026-11')).toEqual(['ENVIAR_DOCUMENTOS']);
  });

  it('a equipe ainda pode fazer um pedido avulso para a empresa desligada', async () => {
    const ry = await rotinaDe(ids.y, 2026, 11);
    const r = await ana.post(`/api/interno/rotinas/${ry.id}/solicitacoes`, { tipoDocumentoId: ids.tipoDoc, titulo: 'Contrato de locação (pedido avulso)' });
    expect(r.status).toBe(201);
    const pedidos = await pedidosDoCliente(cliY, ids.y, '2026-11');
    expect(pedidos.map((p) => p.titulo)).toEqual(['Contrato de locação (pedido avulso)']);
    // A equipe vê os dois: o automático "recebido fora do portal" e o avulso pendente
    const interno = await ana.get(`/api/interno/rotinas/${ry.id}`);
    const solicitacoes = interno.body.solicitacoes as { titulo: string; status: string; recebidoForaPortal: boolean }[];
    expect(solicitacoes.some((s) => s.status === 'ACEITO' && s.recebidoForaPortal)).toBe(true);
    expect(solicitacoes.some((s) => s.status === 'PENDENTE' && s.titulo === 'Contrato de locação (pedido avulso)')).toBe(true);
  });

  it('D353 (DN2) — o Gestor não aplica nas rotinas abertas: 403 antes de gravar, e nada muda (nem a opção, nem a etapa)', async () => {
    const rotinaAntes = await rotinaDe(ids.x, 2026, 11);
    const r = await gestor.patch(`/api/interno/empresas/${ids.x}`, { pedirDocumentosPortal: false, aplicarRotinasAbertas: true });
    expect(r.status).toBe(403);
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: ids.x } })).pedirDocumentosPortal).toBe(true);
    const rotinaDepois = await rotinaDe(ids.x, 2026, 11);
    expect(rotinaDepois.status).toBe(rotinaAntes.status);
    expect(rotinaDepois.solicitacoes.map((s) => s.status)).toEqual(rotinaAntes.solicitacoes.map((s) => s.status));
    expect(await prisma.auditLog.count({ where: { acao: 'empresa.pedir_documentos_aplicado', empresaId: ids.x } })).toBe(0);
  });

  it('desligar aplicando nas rotinas abertas (Administrador): o pendente automático vira "recebido fora do portal"', async () => {
    const r = await admin.patch(`/api/interno/empresas/${ids.x}`, { pedirDocumentosPortal: false, aplicarRotinasAbertas: true });
    expect(r.status).toBe(200);
    expect(r.body.rotinasAjustadas).toEqual({ rotinas: 1, documentos: Number(ids.automaticosX) });
    const rx = await rotinaDe(ids.x, 2026, 11);
    for (const s of rx.solicitacoes) expect(s).toMatchObject({ status: 'ACEITO', recebidoForaPortal: true, analisadoPorId: null });
    expect(rx.status).toBe('DOCUMENTOS_EM_ANALISE');
    expect(await pedidosDoCliente(cliX, ids.x, '2026-11')).toEqual([]);
    expect(await etapas(cliX, ids.x, '2026-11')).toEqual(['ESCRITORIO_TRABALHANDO']);
  });

  it('religar aplicando: o pedido volta para o cliente, a rotina espera o cliente e ele recebe o aviso', async () => {
    const r = await admin.patch(`/api/interno/empresas/${ids.x}`, { pedirDocumentosPortal: true, aplicarRotinasAbertas: true });
    expect(r.body.rotinasAjustadas).toEqual({ rotinas: 1, documentos: Number(ids.automaticosX) });
    const rx = await rotinaDe(ids.x, 2026, 11);
    for (const s of rx.solicitacoes) expect(s).toMatchObject({ status: 'PENDENTE', recebidoForaPortal: false });
    expect(rx.status).toBe('AGUARDANDO_CLIENTE');
    expect((await pedidosDoCliente(cliX, ids.x, '2026-11')).every((s) => s.status === 'PENDENTE')).toBe(true);
    expect(await prisma.notificacao.count({ where: { tipo: 'DOCUMENTO_SOLICITADO', empresaId: ids.x, titulo: { startsWith: 'Documentos pedidos pelo escritório' } } })).toBe(1);
  });

  it('religar sem aplicar: as rotinas abertas ficam como estão; a próxima competência já pede pelo portal', async () => {
    const r = await admin.patch(`/api/interno/empresas/${ids.y}`, { pedirDocumentosPortal: true, aplicarRotinasAbertas: false });
    expect(r.body.rotinasAjustadas).toBeNull();
    const ry11 = await rotinaDe(ids.y, 2026, 11);
    expect(ry11.solicitacoes.find((s) => s.documentoExigidoId)).toMatchObject({ status: 'ACEITO', recebidoForaPortal: true });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-12' });
    const ry12 = await rotinaDe(ids.y, 2026, 12);
    expect(ry12.status).toBe('AGUARDANDO_CLIENTE');
    expect(ry12.solicitacoes.length).toBeGreaterThan(0);
    expect(ry12.solicitacoes.every((s) => s.status === 'PENDENTE')).toBe(true);
    ids.automaticosY12 = String(ry12.solicitacoes.length);
  });

  it('desligar aplicando não mexe no pedido avulso da equipe', async () => {
    const r = await admin.patch(`/api/interno/empresas/${ids.y}`, { pedirDocumentosPortal: false, aplicarRotinasAbertas: true });
    expect(r.body.rotinasAjustadas).toEqual({ rotinas: 1, documentos: Number(ids.automaticosY12) }); // só os automáticos de 12/2026
    const avulso = await prisma.solicitacaoDocumento.findFirstOrThrow({ where: { empresaId: ids.y, titulo: 'Contrato de locação (pedido avulso)' } });
    expect(avulso.status).toBe('PENDENTE');
  });

  it('D295 — Documentos diz se a empresa recebe pedidos pelo portal (botão "Enviar documento"); Pendências aponta a competência do pedido', async () => {
    const central = (cli: ClienteHttp, empresaId: string, filtro = '') => cli.get(`/api/cliente/empresas/${empresaId}/documentos${filtro}`);
    expect((await central(cliX, ids.x)).body.pedirDocumentosPortal).toBe(true);
    expect((await central(cliY, ids.y)).body.pedirDocumentosPortal).toBe(false);
    // Competência em que a empresa não tem rotina: a resposta vazia também diz
    expect((await central(cliY, ids.y, '?competencia=2026-01')).body).toMatchObject({ competencia: null, pedirDocumentosPortal: false });
    // Empresa de outra pessoa: 404, sem dizer nada
    const alheia = await central(cliX, ids.y);
    expect(alheia.status).toBe(404);
    expect(alheia.body.pedirDocumentosPortal).toBeUndefined();

    // Y: a competência mais recente é 12/2026, mas o único pedido pendente (o avulso da equipe) é de 11/2026
    const y = (await cliY.get(`/api/cliente/empresas/${ids.y}/dashboard`)).body;
    expect(y.competencia.chave).toBe('2026-12');
    expect(y.painel.pendencias).toEqual({ documentosPendentes: 1, complementosSolicitados: 0, competencia: '2026-11' });
  });
});
