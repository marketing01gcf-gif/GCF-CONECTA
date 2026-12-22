import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { contarRotinasPorFiltro, guiasParaPagar, proximosPrazos } from '../../shared/inicioCliente';
import { abrirEntregasDaRotina, ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D400 a D402 — Início do cliente: os números dos cartões saem da resposta do painel (shared/inicioCliente.ts) e precisam
 * bater com o que o servidor aceita e com o que cada perfil vê.
 */
const iso = (d: Date) => d.toISOString().slice(0, 10);
const PEDIDOS = 10;
/** Documentos que faltam enviar, de todas as competências, segundo o painel */
const documentosParaEnviar = (d: { painel: { pendencias: { documentosPendentes: number; complementosSolicitados: number } | null } }) => (d.painel.pendencias ? d.painel.pendencias.documentosPendentes + d.painel.pendencias.complementosSolicitados : 0);

describe('Início do cliente', () => {
  let alfa: { id: string; cnpj: string };
  let rotinaAntiga: string;
  let rotinaAtual: string;
  let resp: ClienteHttp;
  let fin: ClienteHttp;
  let adm: ClienteHttp;

  const painel = async (quem: ClienteHttp, competencia?: string) => {
    const r = await quem.get(`/api/cliente/empresas/${alfa.id}/dashboard${competencia ? `?competencia=${competencia}` : ''}`);
    expect(r.status).toBe(200);
    return r.body;
  };

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
    for (const [email, perfil] of [['resp@alfa.test', 'RESPONSAVEL'], ['fin@alfa.test', 'FINANCEIRO'], ['adm@alfa.test', 'ADMINISTRATIVO']]) await vincular((await criarUsuario({ email })).id, alfa, perfil);

    const admin = await logar('admin@gcf.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id] });
    for (const competencia of ['2026-10', '2026-11']) expect((await admin.post('/api/interno/competencias/abrir', { competencia })).status).toBeLessThan(300);
    const daCompetencia = async (mes: number) => (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id, competencia: { ano: 2026, mes } } })).id;
    rotinaAntiga = await daCompetencia(10);
    rotinaAtual = await daCompetencia(11);

    const ana = await logar('ana@gcf.test');
    const tipoDoc = await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true } });
    // Outubro: os pedidos da equipe, mais do que os 8 que o Início antigo mostrava
    for (let i = 1; i <= PEDIDOS; i++) {
      const r = await ana.post(`/api/interno/rotinas/${rotinaAntiga}/solicitacoes`, { tipoDocumentoId: tipoDoc.id, titulo: `Documento ${i}`, obrigatorio: true, prazo: iso(somarDias(hoje(), i)) });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    }
    // Novembro: sem documento pendente e com a guia publicada, ainda fechada
    for (const s of await prisma.solicitacaoDocumento.findMany({ where: { rotinaCompetenciaId: rotinaAtual } })) {
      expect((await ana.post(`/api/interno/solicitacoes/${s.id}/aceitar`, { recebidoForaPortal: true })).status).toBe(200);
    }
    if ((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaAtual } })).status !== 'EM_ANDAMENTO') {
      const r = await ana.post(`/api/interno/rotinas/${rotinaAtual}/status`, { para: 'EM_ANDAMENTO' });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    const guia = await ana.upload(`/api/interno/rotinas/${rotinaAtual}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS 11/2026', vencimento: iso(somarDias(hoje(), 20)) });
    expect(guia.status, JSON.stringify(guia.body)).toBe(201);
    [resp, fin, adm] = [await logar('resp@alfa.test'), await logar('fin@alfa.test'), await logar('adm@alfa.test')];
  });

  it('D400: "Próximos prazos" conta todos os prazos dos 30 dias, sem o corte de 8', async () => {
    const { total, prazos } = proximosPrazos<{ tipo: string; atrasado: boolean; concluido: boolean }>((await painel(resp)).painel);
    expect(prazos.filter((p) => p.tipo === 'PRAZO_DOCUMENTOS')).toHaveLength(PEDIDOS);
    expect(total).toBe(PEDIDOS + 1); // e o vencimento da guia
  });

  it('D524: o Início conta os documentos a enviar de todas as competências, seja qual for a aberta, e bate com as listas da consulta de pedidos', async () => {
    const daAntiga = await prisma.solicitacaoDocumento.count({ where: { rotinaCompetenciaId: rotinaAntiga, status: 'PENDENTE' } });
    expect(daAntiga).toBeGreaterThanOrEqual(PEDIDOS);
    const atual = await painel(resp, '2026-11');
    expect(documentosParaEnviar(atual)).toBe(daAntiga);
    expect(atual.painel.pendencias.competencia).toBe('2026-10');
    expect(documentosParaEnviar(await painel(resp, '2026-10'))).toBe(daAntiga);
    const central = (c = '') => resp.get(`/api/cliente/empresas/${alfa.id}/documentos${c}`).then((r) => r.body);
    const aberta = await central();
    const outras = await Promise.all(aberta.pendentesEmOutrasCompetencias.map((c: { chave: string }) => central(`?competencia=${c.chave}`)));
    const naLista = [aberta, ...outras].flatMap((d) => d.solicitacoes.filter((s: { status: string }) => ['PENDENTE', 'COMPLEMENTO_SOLICITADO'].includes(s.status)));
    expect(naLista).toHaveLength(daAntiga);
    expect(documentosParaEnviar(await painel(fin, '2026-11'))).toBe(0); // o Financeiro não vê pedidos
  });

  it('cada perfil conta só o que vê: o Administrativo não recebe guias', async () => {
    expect(guiasParaPagar((await painel(resp)))).toMatchObject({ total: 1, vencidas: 0 });
    expect(guiasParaPagar((await painel(fin)))).toMatchObject({ total: 1 });
    const doAdm = await painel(adm);
    expect(guiasParaPagar(doAdm)).toMatchObject({ total: 0, guias: [] });
    expect(doAdm.painel.prazos.some((p: { tipo: string }) => p.tipo === 'GUIA_VENCE')).toBe(false);
  });

  it('D402: com a guia fechada o servidor recusa confirmar; aberta, confirma', async () => {
    const confirmar = () => resp.post(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAtual}/confirmar`);
    const [fechada] = (await painel(resp, '2026-11')).rotinas;
    expect(fechada.dependeDoCliente).toBe(true);
    expect(fechada.podeConfirmar).toBe(false);
    expect((await confirmar()).status).toBe(422);

    await abrirEntregasDaRotina(resp, alfa.id, rotinaAtual);
    const [aberta] = (await painel(resp, '2026-11')).rotinas;
    expect(aberta.podeConfirmar).toBe(true);
    expect((await confirmar()).status).toBe(200);

    // Confirmada e ainda sem pagamento: sai do "Depende de você", não entra em "Em dia" e continua em "Guias para pagar"
    const depois = await painel(resp, '2026-11');
    expect(contarRotinasPorFiltro(depois.rotinas)).toMatchObject({ todas: 1, depende: 0, 'em-dia': 0, GUIA_DISPONIVEL: 1 });
    expect(guiasParaPagar(depois).total).toBe(1);
  });
});
