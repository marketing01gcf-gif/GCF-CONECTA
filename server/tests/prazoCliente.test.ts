import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { formatarData, hoje, somarDias } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { executarAlertasDiarios } from '../src/jobs/alertas';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D351 (A-9 da auditoria) — o prazo que vale para o cliente é o do PEDIDO; sem prazo no pedido, a data da rotina. A mesma
 * regra no Início, na rotina, em Documentos, no calendário e no lembrete diário. Antes, o Início e a rotina mostravam
 * "Prazo de envio vencido" pela data da rotina, com o prazo do pedido ainda aberto.
 */
const iso = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

interface Prazos {
  inicio: { prazoEnvio: string | null; atrasado: boolean };
  rotina: { prazoEnvio: string | null; atrasado: boolean; pedidos: Record<string, string | null> };
  documentos: { prazoEnvio: string | null; pedidos: Record<string, string | null> };
  proximos: { titulo: string; data: string; atrasado: boolean }[];
  calendario: { titulo: string; data: string; atraso: string | null }[];
}

describe('D351 — prazo do cliente: o do pedido; sem prazo, a data da rotina', () => {
  let alfa: { id: string; cnpj: string };
  let rotina: string;
  let tipoDoc: string;
  let uResp: string;
  let ana: ClienteHttp;
  let resp: ClienteHttp;

  const pedir = async (titulo: string, extras: { prazo?: string; obrigatorio?: boolean } = {}) => {
    const r = await ana.post(`/api/interno/rotinas/${rotina}/solicitacoes`, { tipoDocumentoId: tipoDoc, titulo, obrigatorio: true, ...extras });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };

  /** O mesmo prazo, lido em todas as telas do cliente. */
  const prazos = async (): Promise<Prazos> => {
    const d = (await resp.get(`/api/cliente/empresas/${alfa.id}/dashboard?competencia=2026-11`)).body;
    const r = (await resp.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotina}`)).body;
    const c = (await resp.get(`/api/cliente/empresas/${alfa.id}/documentos?competencia=2026-11`)).body;
    const cal = (await resp.get(`/api/cliente/empresas/${alfa.id}/calendario?de=${iso(somarDias(hoje(), -30))}&ate=${iso(somarDias(hoje(), 30))}`)).body;
    const dia = (x: string | null | undefined) => (x ? iso(x) : null);
    const porTitulo = (lista: { titulo: string; prazoEnvio?: string | null }[]) => Object.fromEntries(lista.map((s) => [s.titulo, dia(s.prazoEnvio)]));
    const doInicio = d.rotinas.find((x: { id: string }) => x.id === rotina);
    const daCentral = c.rotinas.find((x: { id: string }) => x.id === rotina);
    return {
      inicio: { prazoEnvio: dia(doInicio.prazoEnvio), atrasado: doInicio.documentosEmAtraso },
      rotina: { prazoEnvio: dia(r.prazoEnvio), atrasado: r.documentosEmAtraso, pedidos: porTitulo(r.solicitacoes) },
      documentos: { prazoEnvio: dia(daCentral.prazoEnvio), pedidos: porTitulo(c.solicitacoes) },
      proximos: d.painel.prazos.filter((p: { tipo: string }) => p.tipo === 'PRAZO_DOCUMENTOS').map((p: { titulo: string; data: string; atrasado: boolean }) => ({ titulo: p.titulo, data: iso(p.data), atrasado: p.atrasado })),
      calendario: cal
        .filter((e: { tipo: string; concluido: boolean }) => e.tipo === 'PRAZO_DOCUMENTOS' && !e.concluido)
        .map((e: { titulo: string; data: string; atraso: string | null }) => ({ titulo: e.titulo, data: iso(e.data), atraso: e.atraso })),
    };
  };

  const lembretes = async () => (await prisma.notificacao.findMany({ where: { usuarioId: uResp, tipo: 'PRAZO_DOCUMENTOS_PROXIMO' }, orderBy: { criadoEm: 'asc' } })).map((n) => n.mensagem);

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
    uResp = (await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' })).id;
    await vincular(uResp, alfa, 'RESPONSAVEL');
    const admin = await logar('admin@gcf.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    rotina = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } })).id;
    tipoDoc = (await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true } })).id;
    ana = await logar('ana@gcf.test');
    resp = await logar('resp@alfa.test');
  });

  // Cada cenário começa com a rotina em andamento, a data dela já passada (3 dias atrás) e nenhum documento pendente
  beforeEach(async () => {
    await prisma.solicitacaoDocumento.deleteMany({ where: { empresaId: alfa.id, avulsa: true } });
    await prisma.solicitacaoDocumento.updateMany({ where: { empresaId: alfa.id }, data: { status: 'ACEITO' } });
    await prisma.rotinaCompetencia.update({ where: { id: rotina }, data: { status: 'EM_ANDAMENTO', inicioPrevisto: somarDias(hoje(), -3) } });
    await prisma.alertaEnviado.deleteMany({});
    await prisma.notificacao.deleteMany({});
  });

  it('pedido com prazo aberto e data da rotina vencida: vale o prazo do pedido em todas as telas, sem "vencido"', async () => {
    const prazo = iso(somarDias(hoje(), 10));
    await pedir('Contrato social', { prazo });
    const p = await prazos();
    expect(p.inicio).toEqual({ prazoEnvio: prazo, atrasado: false });
    expect(p.rotina).toMatchObject({ prazoEnvio: prazo, atrasado: false });
    expect(p.rotina.pedidos['Contrato social']).toBe(prazo);
    expect(p.documentos.prazoEnvio).toBe(prazo);
    expect(p.documentos.pedidos['Contrato social']).toBe(prazo);
    expect(p.proximos).toEqual([{ titulo: expect.stringContaining('Contrato social'), data: prazo, atrasado: false }]);
    expect(p.calendario).toEqual([{ titulo: expect.stringContaining('Contrato social'), data: prazo, atraso: null }]);
  });

  it('prazo do pedido vencido: "vencido" em todas as telas, mesmo com a data da rotina ainda aberta', async () => {
    const prazo = somarDias(hoje(), -1);
    await prisma.rotinaCompetencia.update({ where: { id: rotina }, data: { inicioPrevisto: somarDias(hoje(), 8) } });
    await pedir('Contrato social', { prazo: iso(hoje()) });
    await prisma.solicitacaoDocumento.updateMany({ where: { empresaId: alfa.id, avulsa: true }, data: { prazo } });
    const p = await prazos();
    expect(p.inicio).toEqual({ prazoEnvio: iso(prazo), atrasado: true });
    expect(p.rotina).toMatchObject({ prazoEnvio: iso(prazo), atrasado: true });
    expect(p.documentos.prazoEnvio).toBe(iso(prazo));
    expect(p.proximos[0]).toMatchObject({ data: iso(prazo), atrasado: true });
    expect(p.calendario[0]).toMatchObject({ data: iso(prazo), atraso: 'CLIENTE' });
  });

  it('pedido sem prazo: vale a data da rotina, a mesma em todas as telas', async () => {
    const data = somarDias(hoje(), 4);
    await prisma.rotinaCompetencia.update({ where: { id: rotina }, data: { inicioPrevisto: data } });
    await pedir('Contrato social');
    const p = await prazos();
    expect(p.inicio).toEqual({ prazoEnvio: iso(data), atrasado: false });
    expect(p.rotina).toMatchObject({ prazoEnvio: iso(data), atrasado: false });
    expect(p.rotina.pedidos['Contrato social']).toBe(iso(data));
    expect(p.documentos.prazoEnvio).toBe(iso(data));
    expect(p.documentos.pedidos['Contrato social']).toBe(iso(data));
    expect(p.proximos).toEqual([{ titulo: expect.stringContaining('Contrato social'), data: iso(data), atrasado: false }]);
    expect(p.calendario).toEqual([{ titulo: expect.stringContaining('Contrato social'), data: iso(data), atraso: null }]);
  });

  it('dois pendentes: a rotina mostra o prazo mais próximo, e cada pedido mostra o dele', async () => {
    const perto = iso(somarDias(hoje(), 5));
    const longe = iso(somarDias(hoje(), 12));
    await pedir('Contrato social', { prazo: longe });
    await pedir('Extrato do banco', { prazo: perto });
    const p = await prazos();
    expect(p.inicio).toEqual({ prazoEnvio: perto, atrasado: false });
    expect(p.documentos.prazoEnvio).toBe(perto);
    expect(p.documentos.pedidos).toMatchObject({ 'Contrato social': longe, 'Extrato do banco': perto });
  });

  it('pedido automático ainda pendente segue a data da rotina: o prazo dele continua vencido', async () => {
    await prisma.solicitacaoDocumento.updateMany({ where: { empresaId: alfa.id, avulsa: false, obrigatorio: true }, data: { status: 'PENDENTE' } });
    await pedir('Contrato social', { prazo: iso(somarDias(hoje(), 10)) });
    const p = await prazos();
    expect(p.inicio).toEqual({ prazoEnvio: iso(somarDias(hoje(), -3)), atrasado: true });
    // O pedido automático continua fora de "Próximos prazos" e do calendário do cliente (D245)
    expect(p.proximos).toHaveLength(1);
    expect(p.calendario).toHaveLength(1);
  });

  it('pedido opcional não muda o prazo da rotina quando há obrigatório pendente', async () => {
    const obrigatorio = iso(somarDias(hoje(), 9));
    await pedir('Contrato social', { prazo: obrigatorio });
    await pedir('Documento opcional', { prazo: iso(somarDias(hoje(), 2)), obrigatorio: false });
    const p = await prazos();
    expect(p.inicio).toEqual({ prazoEnvio: obrigatorio, atrasado: false });
    expect(p.documentos.pedidos['Documento opcional']).toBe(iso(somarDias(hoje(), 2)));
  });

  it('lembrete diário: usa o prazo do pedido, uma vez por prazo', async () => {
    const prazo = somarDias(hoje(), 10);
    // A data da rotina está dentro da antecedência, mas o prazo do pedido não: hoje não há lembrete
    await prisma.rotinaCompetencia.update({ where: { id: rotina }, data: { inicioPrevisto: somarDias(hoje(), 1) } });
    await pedir('Contrato social', { prazo: iso(prazo) });
    expect((await executarAlertasDiarios(hoje())).prazosDocumentos).toBe(0);
    expect(await lembretes()).toEqual([]);
    // Na véspera do prazo do pedido, o lembrete sai com a data dele, e só uma vez
    expect((await executarAlertasDiarios(somarDias(prazo, -1))).prazosDocumentos).toBe(1);
    expect((await executarAlertasDiarios(somarDias(prazo, -1))).prazosDocumentos).toBe(0);
    const avisos = await lembretes();
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain(`enviar até ${formatarData(prazo)}`);
  });

  it('lembrete diário: pedido sem prazo é lembrado pela data da rotina', async () => {
    const data = somarDias(hoje(), 1);
    await prisma.rotinaCompetencia.update({ where: { id: rotina }, data: { inicioPrevisto: data } });
    await pedir('Contrato social');
    expect((await executarAlertasDiarios(hoje())).prazosDocumentos).toBe(1);
    expect((await lembretes())[0]).toContain(`enviar até ${formatarData(data)}`);
  });
});
