import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, PDF, abrirEntregasDaRotina, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D349 (GN1 da auditoria) — o calendário do cliente continua mostrando "Guia vence" até o pagamento ser informado:
 * "Confirmar recebimento" não esconde o vencimento de uma guia ainda sem pagamento.
 */
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe('Calendário do cliente: vencimento da guia até o pagamento', () => {
  let alfa: { id: string; cnpj: string };
  let rotina: string;
  let guia: string;
  let resp: ClienteHttp;

  const eventoDaGuia = async () => {
    const r = await resp.get(`/api/cliente/empresas/${alfa.id}/calendario?de=${iso(hoje())}&ate=${iso(somarDias(hoje(), 30))}`);
    expect(r.status).toBe(200);
    return (r.body as { tipo: string; titulo: string; concluido: boolean }[]).find((e) => e.tipo === 'GUIA_VENCE');
  };

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
    const uResp = await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' });
    await vincular(uResp.id, alfa, 'RESPONSAVEL');
    const admin = await logar('admin@gcf.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    rotina = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } })).id;
    await prisma.rotinaCompetencia.update({ where: { id: rotina }, data: { status: 'EM_ANDAMENTO' } });
    const ana = await logar('ana@gcf.test');
    const r = await ana.upload(`/api/interno/rotinas/${rotina}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS 11/2026', vencimento: iso(somarDias(hoje(), 10)) });
    expect(r.status).toBe(201);
    guia = r.body.id;
    resp = await logar('resp@alfa.test');
  });

  it('guia disponível e sem pagamento: "Guia vence" pendente', async () => {
    expect(await eventoDaGuia()).toMatchObject({ titulo: 'Guia vence — DAS 11/2026', concluido: false });
  });

  it('recebimento confirmado SEM pagamento: o vencimento continua pendente no calendário (antes sumia)', async () => {
    await abrirEntregasDaRotina(resp, alfa.id, rotina);
    expect((await resp.post(`/api/cliente/empresas/${alfa.id}/rotinas/${rotina}/confirmar`)).status).toBe(200);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotina } })).status).toBe('RECEBIMENTO_CONFIRMADO');
    expect(await eventoDaGuia()).toMatchObject({ concluido: false });
  });

  it('pagamento informado (com comprovante): o vencimento sai do calendário', async () => {
    const r = await resp.upload(`/api/cliente/empresas/${alfa.id}/entregas/${guia}/pagamento`, { nome: 'comprovante.pdf', conteudo: Buffer.concat([PDF, Buffer.from('comprovante')]) }, { dataPagamento: iso(hoje()) });
    expect(r.status).toBe(200);
    expect(await eventoDaGuia()).toMatchObject({ concluido: true });
  });
});
