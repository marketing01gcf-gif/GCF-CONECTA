import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Ajustes do supervisor, item 4 — "Confirmar recebimento" por guia:
 * abrir/baixar NÃO confirma; o botão só aparece depois da primeira abertura; o clique registra quem, data/hora
 * (auditado) e respeita a empresa (guia de outra empresa → 404); a equipe vê "confirmado por <nome>".
 */
describe('Confirmar recebimento da guia', () => {
  let alfa: { id: string; cnpj: string };
  let beta: { id: string; cnpj: string };
  let rotinaAlfa: string;
  let entregaAlfa: string;
  let arquivoAlfa: string;
  let entregaBeta: string;
  let ana: ClienteHttp;
  let cliAlfa: ClienteHttp;
  let admAlfa: ClienteHttp;
  let cliBeta: ClienteHttp;

  const detalhe = async (quem: ClienteHttp) => (await quem.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAlfa}`)).body;
  const confirmar = (quem: ClienteHttp, empresaId: string, entregaId: string) => quem.post(`/api/cliente/empresas/${empresaId}/entregas/${entregaId}/confirmar`);

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
    beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: uAna.id });
    await vincular((await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' })).id, alfa, 'RESPONSAVEL');
    await vincular((await criarUsuario({ email: 'adm@alfa.test', nome: 'Otávio' })).id, alfa, 'ADMINISTRATIVO');
    await vincular((await criarUsuario({ email: 'resp@beta.test', nome: 'Bia' })).id, beta, 'RESPONSAVEL');

    const admin = await logar('admin@gcf.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id, beta.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    rotinaAlfa = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } })).id;
    const rotinaBeta = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: beta.id } })).id;
    ana = await logar('ana@gcf.test');
    for (const id of [rotinaAlfa, rotinaBeta]) await ana.post(`/api/interno/rotinas/${id}/status`, { para: 'EM_ANDAMENTO' });
    const pubA = await ana.upload(`/api/interno/rotinas/${rotinaAlfa}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS 11/2026', vencimento: '2026-12-21' });
    const pubB = await ana.upload(`/api/interno/rotinas/${rotinaBeta}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS 11/2026', vencimento: '2026-12-21' });
    expect([pubA.status, pubB.status]).toEqual([201, 201]);
    entregaAlfa = pubA.body.id;
    entregaBeta = pubB.body.id;
    arquivoAlfa = (await prisma.arquivo.findFirstOrThrow({ where: { entregaId: entregaAlfa } })).id;
    cliAlfa = await logar('resp@alfa.test');
    admAlfa = await logar('adm@alfa.test');
    cliBeta = await logar('resp@beta.test');
  });

  it('guia ainda não aberta: sem botão e a confirmação é recusada (422)', async () => {
    const d = await detalhe(cliAlfa);
    expect(d.podeConfirmar).toBe(false);
    expect(d.entregas[0]).toMatchObject({ id: entregaAlfa, aberta: false, podeConfirmar: false, confirmadaEm: null, confirmadaPor: null });
    // O passo do cliente continua pedindo "baixe e confirme"
    expect(d.etapaCliente).toMatchObject({ etapa: 'GUIA_DISPONIVEL', dependeDeVoce: true });
    const r = await confirmar(cliAlfa, alfa.id, entregaAlfa);
    expect(r.status).toBe(422);
    expect(r.body.erro?.mensagem ?? r.body.mensagem ?? JSON.stringify(r.body)).toMatch(/Abra ou baixe/);
    expect((await cliAlfa.post(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAlfa}/confirmar`)).status).toBe(422);
    expect(await prisma.confirmacaoRecebimento.count()).toBe(0);
  });

  it('o download da equipe não conta como abertura', async () => {
    await ana.get(`/api/interno/arquivos/${arquivoAlfa}`);
    expect((await prisma.entrega.findUniqueOrThrow({ where: { id: entregaAlfa } })).abertaEm).toBeNull();
  });

  it('abrir (pré-visualizar) a guia NÃO confirma, mas libera o botão', async () => {
    expect((await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/arquivos/${arquivoAlfa}?inline=true`)).status).toBe(200);
    const e = await prisma.entrega.findUniqueOrThrow({ where: { id: entregaAlfa } });
    expect(e.abertaEm).not.toBeNull();
    expect(e.baixadaEm).toBeNull();
    expect(await prisma.confirmacaoRecebimento.count()).toBe(0);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfa } })).status).toBe('DISPONIVEL');
    const d = await detalhe(cliAlfa);
    expect(d.entregas[0]).toMatchObject({ aberta: true, podeConfirmar: true, confirmadaEm: null });
    expect(d.podeConfirmar).toBe(true);
  });

  it('isolamento: guia de outra empresa ou empresa sem vínculo → 404; perfil sem permissão → 403', async () => {
    // Usuário da Beta tentando a guia da Alfa pela própria empresa: não revela que existe
    expect((await confirmar(cliBeta, beta.id, entregaAlfa)).status).toBe(404);
    // ...e pela empresa da Alfa: sem vínculo, a empresa "não existe" para ele (404, como em todas as rotas /api/cliente)
    expect((await confirmar(cliBeta, alfa.id, entregaAlfa)).status).toBe(404);
    // Usuário da Alfa tentando a guia da Beta pela Alfa
    expect((await confirmar(cliAlfa, alfa.id, entregaBeta)).status).toBe(404);
    // Administrativo não vê guias nem confirma
    expect((await confirmar(admAlfa, alfa.id, entregaAlfa)).status).toBe(403);
    expect(await prisma.confirmacaoRecebimento.count()).toBe(0);
  });

  it('confirma: registra quem, data/hora e IP, audita e conclui a rotina; repetir não duplica', async () => {
    const r = await confirmar(cliAlfa, alfa.id, entregaAlfa);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ jaConfirmada: false, confirmadaPor: 'Renata', rotinaConcluida: true });
    const c = await prisma.confirmacaoRecebimento.findFirstOrThrow({ where: { entregaId: entregaAlfa }, include: { usuario: true } });
    expect(c.usuario.email).toBe('resp@alfa.test');
    expect(c.ip).toBeTruthy();
    const log = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'entrega.recebimento_confirmado', entidadeId: entregaAlfa } });
    expect(log.usuarioId).toBe(c.usuarioId);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAlfa } })).status).toBe('RECEBIMENTO_CONFIRMADO');

    const de2 = await confirmar(cliAlfa, alfa.id, entregaAlfa);
    expect(de2.status).toBe(200);
    expect(de2.body.jaConfirmada).toBe(true);
    expect(await prisma.confirmacaoRecebimento.count({ where: { entregaId: entregaAlfa } })).toBe(1);

    const d = await detalhe(cliAlfa);
    expect(d.entregas[0]).toMatchObject({ podeConfirmar: false, confirmadaPor: 'Renata' });
    expect(d.entregas[0].confirmadaEm).toBeTruthy();
  });

  it('a equipe vê quem confirmou e quando; a responsável é avisada', async () => {
    const det = await ana.get(`/api/interno/rotinas/${rotinaAlfa}`);
    const e = det.body.entregas.find((x: { id: string }) => x.id === entregaAlfa);
    expect(e.confirmacoes).toHaveLength(1);
    expect(e.confirmacoes[0]).toMatchObject({ usuario: { nome: 'Renata' } });
    expect(e.abertaEm).toBeTruthy();
    expect(await prisma.notificacao.count({ where: { tipo: 'RECEBIMENTO_CONFIRMADO', usuario: { email: 'ana@gcf.test' } } })).toBeGreaterThan(0);
  });
});
