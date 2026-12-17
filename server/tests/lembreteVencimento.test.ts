import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { executarAlertasDiarios } from '../src/jobs/alertas';
import { ClienteHttp, PDF, abrirEntregasDaRotina, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D350 (E-21 da auditoria) — o lembrete diário "Vencimento próximo" vai só para guias recebidas e NÃO pagas: a guia com
 * recebimento confirmado e sem pagamento é lembrada; a guia paga (ou substituída) nunca.
 */
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe('Lembrete "Vencimento próximo"', () => {
  let alfa: { id: string; cnpj: string };
  let resp: ClienteHttp;
  let uResp: string;

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
    uResp = (await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' })).id;
    await vincular(uResp, alfa, 'RESPONSAVEL');
    const admin = await logar('admin@gcf.test');
    for (const codigo of ['SIMPLES_DAS', 'PARCELAMENTO', 'ICMS']) {
      const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo } });
      await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id] });
    }
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    await prisma.rotinaCompetencia.updateMany({ where: { empresaId: alfa.id }, data: { status: 'EM_ANDAMENTO' } });
    const ana = await logar('ana@gcf.test');
    resp = await logar('resp@alfa.test');
    const rotinaDe = async (codigo: string) => (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id, tipoRotina: { codigo } } })).id;
    const publicar = async (rotina: string, titulo: string, extras: Record<string, string> = {}) => {
      const r = await ana.upload(`/api/interno/rotinas/${rotina}/entregas`, { nome: `${titulo}.pdf`, conteudo: Buffer.concat([PDF, Buffer.from(titulo)]) }, { tipo: 'GUIA', titulo, vencimento: iso(somarDias(hoje(), 2)), ...extras });
      expect(r.status).toBe(201);
      return r.body.id as string;
    };

    // 1. Recebida (recebimento confirmado) e NÃO paga: tem de ser lembrada
    const das = await rotinaDe('SIMPLES_DAS');
    await publicar(das, 'Guia recebida e não paga');
    await abrirEntregasDaRotina(resp, alfa.id, das);
    expect((await resp.post(`/api/cliente/empresas/${alfa.id}/rotinas/${das}/confirmar`)).status).toBe(200);

    // 2. Paga (pagamento informado com comprovante), sem confirmar o recebimento: nunca é lembrada
    const parcelamento = await rotinaDe('PARCELAMENTO');
    const paga = await publicar(parcelamento, 'Guia já paga');
    const pg = await resp.upload(`/api/cliente/empresas/${alfa.id}/entregas/${paga}/pagamento`, { nome: 'comprovante.pdf', conteudo: Buffer.concat([PDF, Buffer.from('pago')]) }, { dataPagamento: iso(hoje()) });
    expect(pg.status).toBe(200);

    // 3. Substituída por uma guia atualizada: só a nova é lembrada
    const icms = await rotinaDe('ICMS');
    const antiga = await publicar(icms, 'Guia substituída');
    await publicar(icms, 'Guia atualizada', { substituiEntregaId: antiga });
  });

  it('lembra a guia recebida e não paga e a atualizada; nunca a paga nem a substituída', async () => {
    const r = await executarAlertasDiarios(hoje());
    expect(r.vencimentos).toBe(2);
    const avisos = await prisma.notificacao.findMany({ where: { usuarioId: uResp, tipo: 'VENCIMENTO_PROXIMO' } });
    const texto = avisos.map((a) => a.mensagem).join('\n');
    expect(texto).toContain('Guia recebida e não paga');
    expect(texto).toContain('Guia atualizada');
    expect(texto).not.toContain('Guia já paga');
    expect(texto).not.toContain('Guia substituída');
  });
});
