import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { guiaValidaUnica } from '../src/modules/pagamentos/pagamentos.service';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Correção dos críticos da auditoria (docs/AUDITORIA_INTEGRACAO.md) — a guia paga fica guardada.
 * D345 (B-1): guia com pagamento informado não é substituída (409), e a guia nova entra ao lado dela (complementar).
 */
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe('Guia paga fica guardada', () => {
  let alfa: { id: string; cnpj: string };
  let rotina: string;
  let ana: ClienteHttp;
  let admin: ClienteHttp;
  let resp: ClienteHttp;

  async function publicar(titulo: string, extras: Record<string, string> = {}) {
    const r = await ana.upload(`/api/interno/rotinas/${rotina}/entregas`, { nome: `${titulo}.pdf`, conteudo: Buffer.concat([PDF, Buffer.from(titulo)]) }, { tipo: 'GUIA', titulo, vencimento: iso(somarDias(hoje(), 10)), ...extras });
    return r;
  }
  async function publicarGuia(titulo: string) {
    const r = await publicar(titulo);
    expect(r.status).toBe(201);
    return r.body.id as string;
  }
  const pagar = (guiaId: string) =>
    resp.upload(`/api/cliente/empresas/${alfa.id}/entregas/${guiaId}/pagamento`, { nome: 'comprovante.pdf', conteudo: Buffer.concat([PDF, Buffer.from(guiaId)]) }, { dataPagamento: iso(hoje()) });

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
    const uResp = await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' });
    await vincular(uResp.id, alfa, 'RESPONSAVEL');
    admin = await logar('admin@gcf.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    rotina = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } })).id;
    await prisma.rotinaCompetencia.update({ where: { id: rotina }, data: { status: 'EM_ANDAMENTO' } });
    ana = await logar('ana@gcf.test');
    resp = await logar('resp@alfa.test');
  });

  it('D345 (B-1): substituir uma guia com pagamento informado responde 409 e a guia paga continua valendo, com o pagamento', async () => {
    const paga = await publicarGuia('DAS 11/2026');
    expect((await pagar(paga)).status).toBe(200);
    const r = await publicar('DAS 11/2026 (atualizada)', { substituiEntregaId: paga });
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('GUIA_COM_PAGAMENTO');
    expect(r.body.erro).toContain('Esta guia já tem pagamento informado');
    const depois = await prisma.entrega.findUniqueOrThrow({ where: { id: paga } });
    expect(depois).toMatchObject({ substituidaEm: null, substituidaPorId: null, canceladaEm: null, pagamentoStatus: 'COMPROVANTE_ANEXADO' });
    // Nada foi publicado: a guia nova não ficou pela metade
    expect(await prisma.entrega.count({ where: { rotinaCompetenciaId: rotina, titulo: 'DAS 11/2026 (atualizada)' } })).toBe(0);
    // A equipe continua vendo o pagamento para conferir
    const carteira = await ana.get('/api/interno/minha-carteira');
    expect(JSON.stringify(carteira.body)).toContain(paga);
  });

  it('D345: a guia complementar entra ao lado da paga (sem substituir) e o cliente vê as duas', async () => {
    const paga = (await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: rotina, titulo: 'DAS 11/2026' } })).id;
    const complementar = await publicarGuia('DAS 11/2026 (complementar)');
    const det = await resp.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotina}`);
    const guias = det.body.entregas.map((e: { id: string; substituida: boolean; pagamento: { status: string } }) => [e.id, e.substituida, e.pagamento.status]);
    expect(guias).toEqual(expect.arrayContaining([[paga, false, 'COMPROVANTE_ANEXADO'], [complementar, false, 'NAO_INFORMADO']]));
  });

  it('D345: a sugestão da importação nunca aponta para guia paga (guiaValidaUnica)', async () => {
    // Na rotina há a paga e a complementar (sem pagamento): a sugestão é a complementar
    const complementar = (await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: rotina, titulo: 'DAS 11/2026 (complementar)' } })).id;
    expect(await guiaValidaUnica(rotina)).toBe(complementar);
    expect((await pagar(complementar)).status).toBe(200);
    expect(await guiaValidaUnica(rotina)).toBeNull();
  });

  it('D345: pagamento informado depois de a substituição ser preparada — a publicação é recusada (409) e nada muda', async () => {
    const antiga = await publicarGuia('DAS 11/2026 (corrida)');
    const pronta = await publicar('DAS 11/2026 (corrida, atualizada)', { prontaParaEnvio: 'true', substituiEntregaId: antiga });
    expect(pronta.status).toBe(201);
    expect((await pagar(antiga)).status).toBe(200);
    const r = await ana.post(`/api/interno/entregas/${pronta.body.id}/disponibilizar`, { confirmarSugestao: true });
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('GUIA_COM_PAGAMENTO');
    expect(await prisma.entrega.findUniqueOrThrow({ where: { id: antiga } })).toMatchObject({ substituidaEm: null, pagamentoStatus: 'COMPROVANTE_ANEXADO' });
    expect((await prisma.entrega.findUniqueOrThrow({ where: { id: pronta.body.id } })).disponibilizadaEm).toBeNull();
    // Ajustar a entrega para apontar para a guia paga também é recusado
    const ajuste = await ana.patch(`/api/interno/entregas/${pronta.body.id}`, { substituiEntregaId: antiga });
    expect(ajuste.status).toBe(409);
    // Tirar a substituição e publicar: entra ao lado da paga
    expect((await ana.patch(`/api/interno/entregas/${pronta.body.id}`, { substituiEntregaId: null })).status).toBe(200);
    expect((await ana.post(`/api/interno/entregas/${pronta.body.id}/disponibilizar`, { confirmarSugestao: true })).status).toBe(200);
  });

  it('D345 (B-13): o cliente não informa pagamento numa guia substituída', async () => {
    const antiga = await publicarGuia('DAS 11/2026 (antiga)');
    expect((await publicar('DAS 11/2026 (nova)', { substituiEntregaId: antiga })).status).toBe(201);
    const r = await pagar(antiga);
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('GUIA_SUBSTITUIDA');
    expect((await prisma.entrega.findUniqueOrThrow({ where: { id: antiga } })).pagamentoStatus).toBe('NAO_INFORMADO');
  });

  it('D346 (GN2): cancelar uma guia com pagamento informado responde 409 e nada muda; nem o Administrador cancela', async () => {
    const paga = (await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: rotina, titulo: 'DAS 11/2026' } })).id;
    for (const quem of [ana, admin]) {
      const r = await quem.post(`/api/interno/entregas/${paga}/cancelar`, { motivo: 'Tentativa de cancelar a guia paga' });
      expect(r.status).toBe(409);
      expect(r.body.codigo).toBe('GUIA_COM_PAGAMENTO');
      expect(r.body.erro).toContain('Esta guia já tem pagamento informado');
    }
    expect(await prisma.entrega.findUniqueOrThrow({ where: { id: paga } })).toMatchObject({ canceladaEm: null, pagamentoStatus: 'COMPROVANTE_ANEXADO' });
    expect(await prisma.auditLog.count({ where: { acao: 'entrega.cancelada', entidadeId: paga } })).toBe(0);
    // A guia sem pagamento continua cancelável, e cancelar de novo não muda nada
    const semPagamento = await publicarGuia('DAS 11/2026 (sem pagamento)');
    expect((await ana.post(`/api/interno/entregas/${semPagamento}/cancelar`, { motivo: 'Publicada por engano' })).status).toBe(200);
    expect((await ana.post(`/api/interno/entregas/${semPagamento}/cancelar`, { motivo: 'Clique duplo' })).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { acao: 'entrega.cancelada', entidadeId: semPagamento } })).toBe(1);
  });

  it('D347 (GN3): cancelar a guia nova não reativa a antiga que ela substituiu', async () => {
    const antiga = await publicarGuia('ICMS 11/2026');
    const nova = await publicar('ICMS 11/2026 (atualizada)', { substituiEntregaId: antiga });
    expect(nova.status).toBe(201);
    expect((await ana.post(`/api/interno/entregas/${nova.body.id}/cancelar`, { motivo: 'Valor errado' })).status).toBe(200);
    const depois = await prisma.entrega.findUniqueOrThrow({ where: { id: antiga } });
    expect(depois.substituidaEm).not.toBeNull();
    expect(depois.substituidaPorId).toBe(nova.body.id);
    // O cliente não pode pagar a guia velha
    const r = await pagar(antiga);
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('GUIA_SUBSTITUIDA');
    const det = await resp.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotina}`);
    const velha = det.body.entregas.find((e: { id: string }) => e.id === antiga);
    expect(velha).toMatchObject({ substituida: true, pagamento: { podeInformar: false } });
  });

  it('D348: sem comprovante o pagamento não é informado; informado sem comprovante (dado antigo) não recebe baixa até o comprovante chegar', async () => {
    const guia = await publicarGuia('FGTS 11/2026');
    const sem = await resp.post(`/api/cliente/empresas/${alfa.id}/entregas/${guia}/pagamento`, { dataPagamento: iso(hoje()) });
    expect(sem.status).toBe(400);
    expect(sem.body.codigo).toBe('COMPROVANTE_OBRIGATORIO');
    expect((await prisma.entrega.findUniqueOrThrow({ where: { id: guia } })).pagamentoStatus).toBe('NAO_INFORMADO');
    // Dado antigo: pagamento informado sem comprovante (antes da D348)
    await prisma.entrega.update({ where: { id: guia }, data: { pagamentoStatus: 'INFORMADO', pagamentoData: hoje(), pagamentoInformadoEm: new Date() } });
    const baixa = await ana.post(`/api/interno/entregas/${guia}/pagamento/confirmar`);
    expect(baixa.status).toBe(422);
    expect(baixa.body.codigo).toBe('TRANSICAO_PAGAMENTO_INVALIDA');
    // D520 — só entra em "Comprovantes para dar baixa" quando há comprovante
    const paraBaixa = async () => (await ana.get('/api/interno/minha-carteira')).body.comprovantesParaBaixa.itens.map((i: { id: string }) => i.id);
    expect(await paraBaixa()).not.toContain(guia);
    // O cliente anexa o comprovante: aí sim a baixa acontece
    expect((await resp.upload(`/api/cliente/empresas/${alfa.id}/entregas/${guia}/comprovante`, { nome: 'comprovante-fgts.pdf', conteudo: Buffer.concat([PDF, Buffer.from('fgts')]) })).status).toBe(200);
    expect(await paraBaixa()).toContain(guia);
    expect((await ana.post(`/api/interno/entregas/${guia}/pagamento/confirmar`)).body.status).toBe('CONFIRMADO');
  });
});
