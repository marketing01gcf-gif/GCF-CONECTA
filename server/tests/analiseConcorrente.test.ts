import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D352 (A-1 / E-27 / D-23 da auditoria) — aceitar e pedir complemento ao mesmo tempo: só a primeira ação vale. A segunda
 * recebe 409 "Este documento já foi analisado por <nome>", sem gravar, sem auditar e sem avisar o cliente.
 */
const MOTIVO = 'Falta o extrato da conta poupança.';

describe('D352 — uma análise só por documento', () => {
  let alfa: { id: string; cnpj: string };
  let rotina: string;
  let sol: string;
  let uAna: string;
  let ana: ClienteHttp;
  let admin: ClienteHttp;
  let resp: ClienteHttp;

  const aceitar = (quem: ClienteHttp) => quem.post(`/api/interno/solicitacoes/${sol}/aceitar`);
  const complemento = (quem: ClienteHttp, extras: object = {}) => quem.post(`/api/interno/solicitacoes/${sol}/complemento`, { motivo: MOTIVO, ...extras });
  const documento = () => prisma.solicitacaoDocumento.findUniqueOrThrow({ where: { id: sol } });
  const auditorias = (acao: string) => prisma.auditLog.count({ where: { acao, entidadeId: sol } });
  const avisosDeComplemento = () => prisma.notificacao.count({ where: { tipo: 'COMPLEMENTO_SOLICITADO' } });

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', nome: 'Otto Administrador', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    uAna = (await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna });
    await vincular((await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' })).id, alfa, 'RESPONSAVEL');
    admin = await logar('admin@gcf.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    rotina = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } })).id;
    ana = await logar('ana@gcf.test');
    resp = await logar('resp@alfa.test');
  });

  // Cada cenário começa com um documento obrigatório em análise
  beforeEach(async () => {
    await prisma.solicitacaoDocumento.deleteMany({ where: { rotinaCompetenciaId: rotina } });
    await prisma.rotinaCompetencia.update({ where: { id: rotina }, data: { status: 'AGUARDANDO_CLIENTE' } });
    await prisma.notificacao.deleteMany({});
    const tipoDoc = await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true } });
    const r = await ana.post(`/api/interno/rotinas/${rotina}/solicitacoes`, { tipoDocumentoId: tipoDoc.id, titulo: 'Extrato do banco', obrigatorio: true });
    expect(r.status).toBe(201);
    sol = (await prisma.solicitacaoDocumento.findFirstOrThrow({ where: { rotinaCompetenciaId: rotina } })).id;
    const envio = await resp.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${sol}/arquivos`, { nome: 'extrato.pdf', conteudo: Buffer.concat([PDF, Buffer.from(sol)]) });
    expect(envio.status, JSON.stringify(envio.body)).toBe(201);
    expect((await documento()).status).toBe('EM_ANALISE');
  });

  it('aceito pela Ana: o complemento pedido depois, da tela desatualizada do Administrador, recebe 409 e nada muda', async () => {
    expect((await aceitar(ana)).status).toBe(200);
    const antes = await documento();
    const r = await complemento(admin);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ erro: 'Este documento já foi analisado por Ana Fiscal.', codigo: 'DOCUMENTO_JA_ANALISADO' });
    expect(await documento()).toEqual(antes);
    expect(await auditorias('documento.complemento_solicitado')).toBe(0);
    expect(await avisosDeComplemento()).toBe(0);
  });

  it('complemento pedido pelo Administrador: aceitar depois, da tela desatualizada da Ana, recebe 409 e o pedido continua', async () => {
    expect((await complemento(admin)).status).toBe(200);
    const r = await aceitar(ana);
    expect(r.status).toBe(409);
    expect(r.body.erro).toBe('Este documento já foi analisado por Otto Administrador.');
    expect(await documento()).toMatchObject({ status: 'COMPLEMENTO_SOLICITADO', motivoRecusa: MOTIVO });
    expect(await auditorias('documento.aceito')).toBe(0);
  });

  it('ao mesmo tempo: uma resposta 200 e uma 409, e o banco, a auditoria e o aviso ficam com a primeira', async () => {
    for (let rodada = 0; rodada < 3; rodada++) {
      await prisma.solicitacaoDocumento.update({ where: { id: sol }, data: { status: 'EM_ANALISE', motivoRecusa: null, analisadoPorId: null, analisadoEm: null } });
      await prisma.auditLog.deleteMany({ where: { entidadeId: sol, acao: { in: ['documento.aceito', 'documento.complemento_solicitado'] } } });
      await prisma.notificacao.deleteMany({});
      const [a, c] = await Promise.all([aceitar(ana), complemento(admin)]);
      expect([a.status, c.status].sort()).toEqual([200, 409]);
      const venceuAceite = a.status === 200;
      expect((await documento()).status).toBe(venceuAceite ? 'ACEITO' : 'COMPLEMENTO_SOLICITADO');
      expect(await auditorias('documento.aceito')).toBe(venceuAceite ? 1 : 0);
      expect(await auditorias('documento.complemento_solicitado')).toBe(venceuAceite ? 0 : 1);
      expect(await avisosDeComplemento()).toBe(venceuAceite ? 0 : 1);
    }
  });

  it('clique duplo em "Aceitar" da mesma pessoa: as duas respostas são 200 e há uma linha só na auditoria', async () => {
    const respostas = await Promise.all([aceitar(ana), aceitar(ana)]);
    expect(respostas.map((r) => r.status)).toEqual([200, 200]);
    expect((await aceitar(ana)).status).toBe(200);
    expect(await documento()).toMatchObject({ status: 'ACEITO', analisadoPorId: uAna });
    expect(await auditorias('documento.aceito')).toBe(1);
  });

  it('duas pessoas aceitando: só a primeira fica registrada; a segunda recebe 409 com o nome de quem aceitou', async () => {
    expect((await aceitar(ana)).status).toBe(200);
    const r = await aceitar(admin);
    expect(r.status).toBe(409);
    expect(r.body.erro).toContain('Ana Fiscal');
    expect((await documento()).analisadoPorId).toBe(uAna);
    expect(await auditorias('documento.aceito')).toBe(1);
  });

  it('clique duplo em "Pedir complemento": um pedido, uma auditoria e um aviso ao cliente', async () => {
    const respostas = await Promise.all([complemento(ana), complemento(ana)]);
    expect(respostas.map((r) => r.status)).toEqual([200, 200]);
    expect(await auditorias('documento.complemento_solicitado')).toBe(1);
    expect(await avisosDeComplemento()).toBe(1);
  });

  it('documento já aceito: pedir complemento só com a confirmação explícita (documentoAceito)', async () => {
    expect((await aceitar(ana)).status).toBe(200);
    expect((await complemento(ana)).status).toBe(409);
    expect((await documento()).status).toBe('ACEITO');
    expect((await complemento(ana, { documentoAceito: true })).status).toBe(200);
    expect(await documento()).toMatchObject({ status: 'COMPLEMENTO_SOLICITADO', motivoRecusa: MOTIVO });
    expect(await avisosDeComplemento()).toBe(1);
  });

  it('depois do complemento, o cliente envia de novo e a análise volta a valer', async () => {
    expect((await complemento(admin)).status).toBe(200);
    const envio = await resp.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${sol}/arquivos`, { nome: 'extrato-completo.pdf', conteudo: Buffer.concat([PDF, Buffer.from(`${sol}-2`)]) });
    expect(envio.status).toBe(201);
    expect((await aceitar(ana)).status).toBe(200);
    expect(await documento()).toMatchObject({ status: 'ACEITO', motivoRecusa: null, analisadoPorId: uAna });
  });
});
