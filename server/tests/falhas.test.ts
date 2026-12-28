import crypto from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { ClienteHttp, PDF, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Bloco 9 — Testes de falha (dados sintéticos): duplo clique / dois pedidos ao mesmo tempo não duplicam nada,
 * arquivo inválido, vazio, grande demais e com nome estranho, sessão expirada e mensagens sem detalhe técnico.
 */
const pdfUnico = () => Buffer.concat([PDF, Buffer.from(`\n%${crypto.randomUUID()}\n`)]);
const ordenar = (xs: number[]) => [...xs].sort((a, b) => a - b);

describe('Bloco 9 — falhas e concorrência', () => {
  let admin: ClienteHttp;
  let ana: ClienteHttp;
  let cliente: ClienteHttp;
  let A: { id: string; cnpj: string; razaoSocial: string };
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    ids.ana = (await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    A = await criarEmpresa({ razaoSocial: 'Comercial Falhas Ltda', responsavelFiscalId: ids.ana });
    const u = await criarUsuario({ email: 'resp@falhas.test' });
    ids.cliente = u.id;
    await vincular(u.id, A, 'RESPONSAVEL');
    admin = await logar('admin@gcf.test');
    ana = await logar('ana@gcf.test');
    cliente = await logar('resp@falhas.test');

    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    expect((await admin.post(`/api/interno/empresas/${A.id}/rotinas`, { tipoRotinaId: das.id })).status).toBe(201);
    expect((await admin.post('/api/interno/competencias/abrir', { competencia: '2026-10' })).status).toBe(200);
    ids.rotina = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: A.id } })).id;
    const st = await ana.post(`/api/interno/rotinas/${ids.rotina}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Teste de falhas' });
    expect(st.status, JSON.stringify(st.body)).toBe(200);
  });

  const publicar = (conteudo: Buffer, extra: Record<string, string> = {}) =>
    ana.upload(`/api/interno/rotinas/${ids.rotina}/entregas`, { nome: 'DAS 10-2026.pdf', conteudo }, { tipo: 'GUIA', titulo: 'DAS 10/2026', valorCentavos: '12345', vencimento: '2026-12-20', ...extra });

  it('publicar a mesma guia duas vezes ao mesmo tempo (duplo clique) cria uma só entrega', async () => {
    const antes = await prisma.entrega.count({ where: { rotinaCompetenciaId: ids.rotina } });
    const arquivo = pdfUnico();
    const rs = await Promise.all([publicar(arquivo), publicar(arquivo)]);
    expect(ordenar(rs.map((r) => r.status))).toEqual([201, 409]);
    expect(rs.find((r) => r.status === 409)!.body.erro).toMatch(/já foi publicad/i);
    expect(await prisma.entrega.count({ where: { rotinaCompetenciaId: ids.rotina } })).toBe(antes + 1);
    ids.entrega = rs.find((r) => r.status === 201)!.body.id;
  });

  it('disponibilizar duas vezes ao mesmo tempo avisa o cliente uma vez só', async () => {
    const r = await publicar(pdfUnico(), { prontaParaEnvio: 'true', titulo: 'Recibo 10/2026', tipo: 'RECIBO' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const avisosAntes = await prisma.notificacao.count({ where: { usuarioId: ids.cliente } });
    const rs = await Promise.all([ana.post(`/api/interno/entregas/${r.body.id}/disponibilizar`, {}), ana.post(`/api/interno/entregas/${r.body.id}/disponibilizar`, {})]);
    expect(ordenar(rs.map((x) => x.status))).toEqual([200, 422]);
    expect(await prisma.notificacao.count({ where: { usuarioId: ids.cliente } })).toBe(avisosAntes + 1);
    expect(await prisma.auditLog.count({ where: { acao: 'entrega.disponibilizada', entidadeId: r.body.id } })).toBe(1);
  });

  it('cliente: enviar o mesmo documento avulso duas vezes ao mesmo tempo grava um só', async () => {
    const conteudo = pdfUnico();
    const enviar = () => cliente.upload(`/api/cliente/empresas/${A.id}/documentos/avulso`, { nome: 'extrato.pdf', conteudo }, { rotinaCompetenciaId: ids.rotina, descricao: 'Extrato de outubro' });
    const rs = await Promise.all([enviar(), enviar()]);
        expect(ordenar(rs.map((r) => r.status))).toEqual([201, 409]);
    const sha = crypto.createHash('sha256').update(conteudo).digest('hex');
    expect(await prisma.arquivo.count({ where: { sha256: sha } })).toBe(1);
  });

  it('cliente: informar o pagamento duas vezes ao mesmo tempo registra uma vez', async () => {
    const informar = () => cliente.upload(`/api/cliente/empresas/${A.id}/entregas/${ids.entrega}/pagamento`, { nome: 'comprovante.pdf', conteudo: pdfUnico() }, { dataPagamento: '2026-11-18' });
    const rs = await Promise.all([informar(), informar()]);
        expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect([409, 422]).toContain(rs.find((r) => r.status !== 200)!.status);
    expect(rs.find((r) => r.status !== 200)!.body.erro).toMatch(/pagamento/i);
    expect(await prisma.historicoPagamento.count({ where: { entregaId: ids.entrega, de: 'NAO_INFORMADO' } })).toBe(1);
  });

  it('equipe: mudar o status duas vezes ao mesmo tempo grava um histórico', async () => {
    const antes = await prisma.historicoStatus.count({ where: { rotinaCompetenciaId: ids.rotina } });
    const atual = (await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.rotina } })).status;
    const para = atual === 'AGUARDANDO_CLIENTE' ? 'EM_ANDAMENTO' : 'AGUARDANDO_CLIENTE';
    const rs = await Promise.all([admin.post(`/api/interno/rotinas/${ids.rotina}/status`, { para, justificativa: 'Duplo clique' }), admin.post(`/api/interno/rotinas/${ids.rotina}/status`, { para, justificativa: 'Duplo clique' })]);
    expect(rs.some((r) => r.status === 200)).toBe(true);
    expect(await prisma.historicoStatus.count({ where: { rotinaCompetenciaId: ids.rotina } })).toBe(antes + 1);
  });

  it('equipe: cadastrar a mesma empresa duas vezes ao mesmo tempo cria uma só', async () => {
    const cnpj = cnpjTeste();
    const criar = () => admin.post('/api/interno/empresas', { razaoSocial: 'Duplo Clique Ltda', cnpj, regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís' });
    const rs = await Promise.all([criar(), criar()]);
        expect(ordenar(rs.map((r) => r.status))).toEqual([201, 409]);
    expect(await prisma.empresa.count({ where: { cnpj } })).toBe(1);
  });

  it('duas pessoas aprovando o mesmo pedido de acesso ao mesmo tempo: aprova uma vez e avisa o cliente uma vez', async () => {
    await criarUsuario({ email: 'admin2@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const admin2 = await logar('admin2@gcf.test');
    const novo = await criarUsuario({ email: 'novo@falhas.test' });
    const v = await vincular(novo.id, A, 'RESPONSAVEL', 'SOLICITADO');
    const rs = await Promise.all([admin.post(`/api/interno/vinculos/${v.id}/aprovar`, { perfil: 'RESPONSAVEL' }), admin2.post(`/api/interno/vinculos/${v.id}/aprovar`, { perfil: 'RESPONSAVEL' })]);
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    expect(await prisma.notificacao.count({ where: { usuarioId: novo.id, tipo: 'VINCULO_APROVADO' } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { acao: 'vinculo.aprovado', entidadeId: v.id } })).toBe(1);
  });

  it('duas pessoas disponibilizando a mesma entrega: uma disponibiliza, a outra recebe aviso claro', async () => {
    await criarUsuario({ email: 'bia@gcf.test', nome: 'Bia', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const bia = await logar('bia@gcf.test');
    if ((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.rotina } })).status !== 'EM_ANDAMENTO') {
      expect((await bia.post(`/api/interno/rotinas/${ids.rotina}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Voltar à apuração' })).status).toBe(200);
    }
    const r = await publicar(pdfUnico(), { prontaParaEnvio: 'true', titulo: 'Recibo extra', tipo: 'RECIBO' });
    expect(r.status).toBe(201);
    const rs = await Promise.all([ana.post(`/api/interno/entregas/${r.body.id}/disponibilizar`, {}), bia.post(`/api/interno/entregas/${r.body.id}/disponibilizar`, {})]);
    expect(ordenar(rs.map((x) => x.status)), JSON.stringify(rs.map((x) => x.body))).toEqual([200, 422]);
    expect(rs.find((x) => x.status === 422)!.body.erro).toMatch(/já disponibilizada/);
  });

  describe('arquivos com problema', () => {
    const enviar = (nome: string, conteudo: Buffer) => cliente.upload(`/api/cliente/empresas/${A.id}/documentos/avulso`, { nome, conteudo }, { rotinaCompetenciaId: ids.rotina, descricao: 'Teste de arquivo' });

    it('vazio, inválido e grande demais: mensagem clara em português, nada gravado', async () => {
      const antes = await prisma.arquivo.count();
      const vazio = await enviar('vazio.pdf', Buffer.alloc(0));
      expect(vazio.status).toBe(400);
      expect(vazio.body.erro).toBe('O arquivo está vazio.');
      const falso = await enviar('nota.pdf', Buffer.from('MZ\x90\x00 isto é um executável renomeado'));
      expect(falso.status).toBe(400);
      expect(falso.body.erro).toMatch(/não corresponde a um PDF válido/);
      const exe = await enviar('programa.exe', Buffer.from('MZ\x90\x00'));
      expect(exe.status).toBe(400);
      expect(exe.body.erro).toMatch(/Tipo de arquivo não permitido/);
      const grande = await enviar('grande.pdf', Buffer.concat([PDF, Buffer.alloc(26 * 1024 * 1024, 0x20)]));
      expect(grande.status).toBe(413);
      expect(grande.body.erro).toMatch(/maior que o limite de 25 MB/);
      expect(await prisma.arquivo.count()).toBe(antes);
    });

    it('nome com caractere de controle: recusado com mensagem clara (não é erro do servidor)', async () => {
      const r = await enviar('guia\u0007.pdf', pdfUnico());
      expect(r.status).toBe(400);
      expect(r.body.erro).toMatch(/Não foi possível receber o arquivo/);
    });

    it('nome estranho: grava com nome limpo (sem caminho)', async () => {
      const r = await enviar('../../etc/çãõ #1% guia (cópia).pdf', pdfUnico());
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const a = await prisma.arquivo.findFirstOrThrow({ orderBy: { criadoEm: 'desc' } });
      expect(a.nomeOriginal).not.toMatch(/[\\/]/);
      expect(a.nomeOriginal).toContain('çãõ #1% guia');
      expect(a.nomeOriginal).toMatch(/\.pdf$/);
    });
  });

  it('sessão expirada no meio do envio: 401 com mensagem em português e nada gravado', async () => {
    const outro = await logar('resp@falhas.test');
    await prisma.sessao.deleteMany({ where: { usuarioId: ids.cliente } });
    const antes = await prisma.arquivo.count();
    const r = await outro.upload(`/api/cliente/empresas/${A.id}/documentos/avulso`, { nome: 'tarde.pdf', conteudo: pdfUnico() }, { rotinaCompetenciaId: ids.rotina, descricao: 'Enviado depois de expirar' });
    expect(r.status).toBe(401);
    expect(r.body.erro).toMatch(/sessão/i);
    expect(['SESSAO_EXPIRADA', 'NAO_AUTENTICADO']).toContain(r.body.codigo);
    expect(await prisma.arquivo.count()).toBe(antes);
    cliente = await logar('resp@falhas.test');
  });
});
