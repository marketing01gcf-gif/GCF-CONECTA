import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

describe('Rotinas, competência, publicação e confirmação', () => {
  let admin: ClienteHttp;
  let fiscalA: ClienteHttp;
  let fiscalB: ClienteHttp;
  let alfa: { id: string; cnpj: string };
  let rotinaAlfaId: string;
  let tipoDasId: string;

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const fa = await criarUsuario({ email: 'fiscal.a@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    await criarUsuario({ email: 'fiscal.b@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: fa.id });
    await criarEmpresa({ razaoSocial: 'Empresa Lucro Presumido', regime: 'LUCRO_PRESUMIDO' });

    const resp = await criarUsuario({ email: 'resp@alfa.test' });
    await vincular(resp.id, alfa, 'RESPONSAVEL');
    const fin = await criarUsuario({ email: 'fin@alfa.test' });
    await vincular(fin.id, alfa, 'FINANCEIRO');
    const adm = await criarUsuario({ email: 'adm@alfa.test' });
    await vincular(adm.id, alfa, 'ADMINISTRATIVO');

    admin = await logar('admin@gcf.test');
    fiscalA = await logar('fiscal.a@gcf.test');
    fiscalB = await logar('fiscal.b@gcf.test');
    tipoDasId = (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } })).id;
  });

  it('atribui rotina em lote por regime (somente Simples Nacional)', async () => {
    const r = await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipoDasId, regime: 'SIMPLES_NACIONAL', usarResponsavelDaEmpresa: true });
    expect(r.status).toBe(200);
    expect(r.body.criadas).toBe(1);
    const repetida = await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipoDasId, regime: 'SIMPLES_NACIONAL' });
    expect(repetida.body).toMatchObject({ criadas: 0, jaTinham: 1 });
  });

  it('fiscal não configura rotinas', async () => {
    expect((await fiscalA.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipoDasId, regime: 'MEI' })).status).toBe(403);
  });

  it('abertura de competência é idempotente', async () => {
    const r1 = await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    expect(r1.status).toBe(200);
    expect(r1.body.criadas).toBe(1);
    const r2 = await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    expect(r2.body).toMatchObject({ criadas: 0, jaExistentes: 1 });
    const rc = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } });
    expect(rc.status).toBe('PROGRAMADO');
    expect(rc.responsavelId).not.toBeNull();
    rotinaAlfaId = rc.id;
    expect(await prisma.historicoStatus.count({ where: { rotinaCompetenciaId: rc.id } })).toBe(1);
  });

  it('painel lista a rotina e o fiscal fora da carteira não a vê (D252)', async () => {
    const p = await fiscalA.get('/api/interno/painel?competencia=2026-11');
    expect(p.status).toBe(200);
    expect(p.body.itens).toHaveLength(1);
    expect(p.body.resumo.porStatus.PROGRAMADO).toBe(1);

    const minhaB = await fiscalB.get('/api/interno/painel?competencia=2026-11&minhaCarteira=true');
    expect(minhaB.body.itens).toHaveLength(0);
    // D252: nem desmarcando a carteira o Fiscal B vê a rotina do A; o detalhe e as ações respondem 404
    expect((await fiscalB.get('/api/interno/painel?competencia=2026-11&minhaCarteira=false')).body.itens).toHaveLength(0);
    expect((await fiscalB.get(`/api/interno/rotinas/${rotinaAlfaId}`)).status).toBe(404);
    expect((await fiscalB.post(`/api/interno/rotinas/${rotinaAlfaId}/status`, { para: 'EM_ANDAMENTO' })).status).toBe(404);
  });

  it('publicar exige rotina em andamento', async () => {
    const r = await fiscalA.upload(`/api/interno/rotinas/${rotinaAlfaId}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS 11/2026' });
    expect(r.status).toBe(422);
  });

  it('fiscal responsável inicia a apuração e registra observações', async () => {
    const r = await fiscalA.post(`/api/interno/rotinas/${rotinaAlfaId}/status`, { para: 'EM_ANDAMENTO' });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('EM_ANDAMENTO');
    const obs = await fiscalA.patch(`/api/interno/rotinas/${rotinaAlfaId}`, { observacoesInternas: 'SEGREDO INTERNO', observacoesCliente: 'Guia em preparação.' });
    expect(obs.status).toBe(200);
  });

  it('upload rejeita conteúdo que não corresponde à extensão', async () => {
    const r = await fiscalA.upload(`/api/interno/rotinas/${rotinaAlfaId}/entregas`, { nome: 'guia.pdf', conteudo: Buffer.from('<html>não é pdf</html>') }, { tipo: 'GUIA', titulo: 'DAS' });
    expect(r.status).toBe(400);
    const exe = await fiscalA.upload(`/api/interno/rotinas/${rotinaAlfaId}/entregas`, { nome: 'virus.exe', conteudo: Buffer.from('MZ') }, { tipo: 'GUIA', titulo: 'DAS' });
    expect(exe.status).toBe(400);
  });

  it('publica a entrega: rotina fica DISPONIVEL e o cliente é notificado', async () => {
    const r = await fiscalA.upload(
      `/api/interno/rotinas/${rotinaAlfaId}/entregas`,
      { nome: 'DAS novembro.pdf', conteudo: PDF },
      { tipo: 'GUIA', titulo: 'DAS 11/2026', valorCentavos: '123456', vencimento: '2026-12-21' },
    );
    expect(r.status).toBe(201);
    const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfaId } });
    expect(rc.status).toBe('DISPONIVEL');
    expect(rc.disponibilizadoEm).not.toBeNull();
    const arq = await prisma.arquivo.findFirstOrThrow({ where: { entregaId: r.body.id } });
    expect(arq.sha256).toHaveLength(64);
    expect(arq.chaveArmazenamento).not.toContain('DAS');
    const resp = await logar('resp@alfa.test');
    const n = await resp.get(`/api/notificacoes?empresaId=${alfa.id}`);
    expect(n.body.itens.some((x: { tipo: string }) => x.tipo === 'ENTREGA_DISPONIVEL')).toBe(true);
  });

  it('dashboard do cliente: cartões, sem observações internas', async () => {
    const resp = await logar('resp@alfa.test');
    const d = await resp.get(`/api/cliente/empresas/${alfa.id}/dashboard?competencia=2026-11`);
    expect(d.status).toBe(200);
    expect(d.body.resumo).toMatchObject({ concluidas: 1, aguardandoCliente: 0, total: 1 });
    // A guia ainda não foi aberta: o botão "Confirmar recebimento" não aparece (abrir/baixar não confirma sozinho)
    expect(d.body.rotinas[0].podeConfirmar).toBe(false);
    expect(d.body.rotinas[0].dependeDoCliente).toBe(true);
    expect(d.body.rotinas[0].observacoesCliente).toBe('Guia em preparação.');
    expect(JSON.stringify(d.body)).not.toContain('SEGREDO INTERNO');
    const det = await resp.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAlfaId}`);
    expect(JSON.stringify(det.body)).not.toContain('SEGREDO INTERNO');
    expect(det.body).not.toHaveProperty('responsavel');
    // O cliente vê o passo dele (shared/etapaCliente.ts), não a linha do tempo de status internos
    expect(det.body).not.toHaveProperty('linhaDoTempo');
    expect(det.body.etapaCliente).toMatchObject({ etapa: 'GUIA_DISPONIVEL', numero: 3, titulo: 'Guia disponível' });
  });

  it('Administrativo não vê guias nem confirma; Financeiro baixa e confirma', async () => {
    const adm = await logar('adm@alfa.test');
    const d = await adm.get(`/api/cliente/empresas/${alfa.id}/dashboard`);
    expect(d.body.rotinas[0].entregas).toHaveLength(0);
    const arquivo = await prisma.arquivo.findFirstOrThrow({ where: { empresaId: alfa.id, origem: 'ESCRITORIO' } });
    expect((await adm.get(`/api/cliente/empresas/${alfa.id}/arquivos/${arquivo.id}`)).status).toBe(403);
    expect((await adm.post(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAlfaId}/confirmar`)).status).toBe(403);

    const fin = await logar('fin@alfa.test');
    const dl = await fin.get(`/api/cliente/empresas/${alfa.id}/arquivos/${arquivo.id}`);
    expect(dl.status).toBe(200);
    expect(dl.headers['content-disposition']).toContain('attachment');
    expect(await prisma.auditLog.count({ where: { acao: 'arquivo.download', entidadeId: arquivo.id } })).toBe(1);

    const c = await fin.post(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAlfaId}/confirmar`);
    expect(c.status).toBe(200);
    const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfaId } });
    expect(rc.status).toBe('RECEBIMENTO_CONFIRMADO');
    const conf = await prisma.confirmacaoRecebimento.findFirstOrThrow({ where: { usuario: { email: 'fin@alfa.test' } } });
    expect(conf.ip).toBeTruthy();
  });

  it('reabrir exige justificativa e fica auditado; nova publicação volta para DISPONIVEL', async () => {
    expect((await fiscalA.post(`/api/interno/rotinas/${rotinaAlfaId}/status`, { para: 'EM_ANDAMENTO' })).status).toBe(400);
    const ok = await fiscalA.post(`/api/interno/rotinas/${rotinaAlfaId}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Guia emitida com valor errado' });
    expect(ok.status).toBe(200);
    expect(await prisma.auditLog.count({ where: { acao: 'rotina.status_retrocedido', entidadeId: rotinaAlfaId } })).toBe(1);
    const ent = await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: rotinaAlfaId } });
    expect((await fiscalA.post(`/api/interno/entregas/${ent.id}/cancelar`, { motivo: 'Valor incorreto' })).status).toBe(200);
    const nova = await fiscalA.upload(`/api/interno/rotinas/${rotinaAlfaId}/entregas`, { nome: 'das-corrigido.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS 11/2026 (corrigido)' });
    expect(nova.status).toBe(201);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfaId } })).status).toBe('DISPONIVEL');
    // A entrega cancelada não aparece mais para o cliente e não pode ser baixada
    const resp = await logar('resp@alfa.test');
    const d = await resp.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAlfaId}`);
    expect(d.body.entregas).toHaveLength(1);
    const arqCancelado = await prisma.arquivo.findFirstOrThrow({ where: { entregaId: ent.id } });
    const bloqueado = await resp.get(`/api/cliente/empresas/${alfa.id}/arquivos/${arqCancelado.id}`);
    expect([bloqueado.status, bloqueado.body.codigo]).toEqual([422, 'ENTREGA_CANCELADA']); // D404
  });
});
