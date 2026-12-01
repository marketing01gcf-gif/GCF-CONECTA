import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Um usuário da Empresa Alfa não consegue listar, baixar ou confirmar nada da
 * Empresa Beta por nenhuma rota — trocando IDs na URL ou no corpo.
 */
describe('Isolamento multiempresa — rotinas, entregas e arquivos', () => {
  let alfa: { id: string; cnpj: string };
  let beta: { id: string; cnpj: string };
  let rotinaAlfa: string;
  let rotinaBeta: string;
  let arquivoBeta: string;
  let cliAlfa: ClienteHttp;

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa' });
    beta = await criarEmpresa({ razaoSocial: 'Empresa Beta' });
    const ua = await criarUsuario({ email: 'usuario@alfa.test' });
    await vincular(ua.id, alfa, 'RESPONSAVEL');
    const ub = await criarUsuario({ email: 'usuario@beta.test' });
    await vincular(ub.id, beta, 'RESPONSAVEL');

    const admin = await logar('admin@gcf.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id, beta.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    rotinaAlfa = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } })).id;
    rotinaBeta = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: beta.id } })).id;
    for (const id of [rotinaAlfa, rotinaBeta]) {
      await admin.post(`/api/interno/rotinas/${id}/status`, { para: 'EM_ANDAMENTO' });
      await admin.upload(`/api/interno/rotinas/${id}/entregas`, { nome: 'guia.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS' });
    }
    arquivoBeta = (await prisma.arquivo.findFirstOrThrow({ where: { empresaId: beta.id } })).id;
    cliAlfa = await logar('usuario@alfa.test');
  });

  it('não acessa o dashboard, competências nem rotinas da Beta', async () => {
    expect((await cliAlfa.get(`/api/cliente/empresas/${beta.id}/dashboard`)).status).toBe(404);
    expect((await cliAlfa.get(`/api/cliente/empresas/${beta.id}/competencias`)).status).toBe(404);
    expect((await cliAlfa.get(`/api/cliente/empresas/${beta.id}/rotinas/${rotinaBeta}`)).status).toBe(404);
  });

  it('não acessa rotina da Beta usando o empresaId da Alfa na URL', async () => {
    expect((await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaBeta}`)).status).toBe(404);
  });

  it('não baixa arquivo da Beta por nenhum caminho', async () => {
    expect((await cliAlfa.get(`/api/cliente/empresas/${beta.id}/arquivos/${arquivoBeta}`)).status).toBe(404);
    expect((await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/arquivos/${arquivoBeta}`)).status).toBe(404);
    expect((await cliAlfa.get(`/api/interno/arquivos/${arquivoBeta}`)).status).toBe(403);
  });

  it('não confirma recebimento da Beta (URL ou corpo)', async () => {
    expect((await cliAlfa.post(`/api/cliente/empresas/${beta.id}/rotinas/${rotinaBeta}/confirmar`)).status).toBe(404);
    expect((await cliAlfa.post(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaBeta}/confirmar`, { empresaId: beta.id })).status).toBe(404);
    const rc = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaBeta } });
    expect(rc.status).toBe('DISPONIVEL');
    expect(await prisma.confirmacaoRecebimento.count({ where: { entrega: { empresaId: beta.id } } })).toBe(0);
  });

  it('não chama nenhuma rota interna', async () => {
    expect((await cliAlfa.get('/api/interno/painel')).status).toBe(403);
    expect((await cliAlfa.post(`/api/interno/rotinas/${rotinaBeta}/status`, { para: 'PROGRAMADO', justificativa: 'tentativa indevida' })).status).toBe(403);
    expect((await cliAlfa.upload(`/api/interno/rotinas/${rotinaAlfa}/entregas`, { nome: 'x.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'x' })).status).toBe(403);
  });

  it('a visão do grupo só traz a própria empresa', async () => {
    const r = await cliAlfa.get('/api/cliente/empresas');
    expect(r.body.empresas.map((e: { id: string }) => e.id)).toEqual([alfa.id]);
    expect(r.body.empresas[0].resumo.total).toBe(1);
  });
});
