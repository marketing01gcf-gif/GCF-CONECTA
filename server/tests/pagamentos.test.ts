import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { sincronizarDivergencias } from '../src/modules/divergencias/divergencias.service';
import { alertarGuiasVencidas } from '../src/modules/pagamentos/pagamentos.service';
import { MENSAGEM_GUIA_VENCIDA } from '../../shared/dominio';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Bloco 5 — pagamento de guias: status separado (NAO_INFORMADO → INFORMADO → COMPROVANTE_ANEXADO → CONFERIDO → CONFIRMADO),
 * ações do cliente e da equipe, guia vencida (download bloqueado NO SERVIDOR), nova guia/substituição, alertas e isolamento.
 */
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe('Pagamento de guias e guia vencida', () => {
  let alfa: { id: string; cnpj: string };
  let beta: { id: string; cnpj: string };
  let rotinaAlfa: string;
  let rotinaBeta: string;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let respAlfa: ClienteHttp;
  let finAlfa: ClienteHttp;
  let admAlfa: ClienteHttp;
  let respBeta: ClienteHttp;
  let ids: Record<string, string>;
  let guiaAlfa: string;
  let arquivoGuiaAlfa: string;
  let guiaBeta: string;
  let arquivoGuiaBeta: string;

  async function publicarGuia(fiscal: ClienteHttp, rotinaId: string, vencimento: Date, extras: Record<string, string> = {}) {
    const r = await fiscal.upload(`/api/interno/rotinas/${rotinaId}/entregas`, { nome: 'guia.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS 11/2026', prontaParaEnvio: 'true', vencimento: iso(vencimento), ...extras });
    expect(r.status).toBe(201);
    const disp = await fiscal.post(`/api/interno/entregas/${r.body.id}/disponibilizar`, { confirmarSugestao: true });
    expect(disp.status).toBe(200);
    const arquivo = await prisma.arquivo.findFirstOrThrow({ where: { entregaId: r.body.id } });
    return { entregaId: r.body.id as string, arquivoId: arquivo.id };
  }

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const uBruno = await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
    beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: uBruno.id });
    const uResp = await criarUsuario({ email: 'resp@alfa.test', nome: 'Renata' });
    await vincular(uResp.id, alfa, 'RESPONSAVEL');
    const uFin = await criarUsuario({ email: 'fin@alfa.test', nome: 'Fábio' });
    await vincular(uFin.id, alfa, 'FINANCEIRO');
    const uAdm = await criarUsuario({ email: 'adm@alfa.test' });
    await vincular(uAdm.id, alfa, 'ADMINISTRATIVO');
    const uBeta = await criarUsuario({ email: 'resp@beta.test', nome: 'Bianca' });
    await vincular(uBeta.id, beta, 'RESPONSAVEL');
    ids = { ana: uAna.id, bruno: uBruno.id, resp: uResp.id, fin: uFin.id, adm: uAdm.id, beta: uBeta.id };

    const admin = await logar('admin@gcf.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id, beta.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    rotinaAlfa = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id } })).id;
    rotinaBeta = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: beta.id } })).id;
    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
    respAlfa = await logar('resp@alfa.test');
    finAlfa = await logar('fin@alfa.test');
    admAlfa = await logar('adm@alfa.test');
    respBeta = await logar('resp@beta.test');

    ({ entregaId: guiaAlfa, arquivoId: arquivoGuiaAlfa } = await publicarGuia(ana, rotinaAlfa, somarDias(hoje(), 10)));
    ({ entregaId: guiaBeta, arquivoId: arquivoGuiaBeta } = await publicarGuia(bruno, rotinaBeta, somarDias(hoje(), 10)));
  });

  it('guia no prazo: cliente vê "pagamento não informado", pode informar e baixar; dashboard conta pendência', async () => {
    const d = await respAlfa.get(`/api/cliente/empresas/${alfa.id}/dashboard`);
    expect(d.body.resumo).toMatchObject({ pagamentosPendentes: 1, guiasVencidas: 0 });
    expect(d.body.pagamentos).toHaveLength(1);
    const e = d.body.rotinas[0].entregas[0];
    expect(e).toMatchObject({ vencida: false, bloqueio: null, substituida: false });
    expect(e.pagamento).toMatchObject({ status: 'NAO_INFORMADO', podeInformar: true, podeAnexar: false, podePedirNovaGuia: false });
    expect((await respAlfa.get(`/api/cliente/empresas/${alfa.id}/arquivos/${arquivoGuiaAlfa}`)).status).toBe(200);
    // Administrativo: não vê guias nem pagamentos e não informa pagamento
    const dAdm = await admAlfa.get(`/api/cliente/empresas/${alfa.id}/dashboard`);
    expect(dAdm.body.resumo).toMatchObject({ pagamentosPendentes: 0, guiasVencidas: 0 });
    expect(dAdm.body.pagamentos).toHaveLength(0);
    expect((await admAlfa.post(`/api/cliente/empresas/${alfa.id}/entregas/${guiaAlfa}/pagamento`, { dataPagamento: iso(hoje()) })).status).toBe(403);
  });

  it('informar pagamento: data futura recusada; sem comprovante recusado (D348); não informa duas vezes', async () => {
    const futura = await respAlfa.upload(`/api/cliente/empresas/${alfa.id}/entregas/${guiaAlfa}/pagamento`, { nome: 'comprovante.pdf', conteudo: PDF }, { dataPagamento: iso(somarDias(hoje(), 1)) });
    expect(futura.status).toBe(400);
    // D348: sem comprovante o pagamento não é informado, e nada muda
    const semComprovante = await respAlfa.post(`/api/cliente/empresas/${alfa.id}/entregas/${guiaAlfa}/pagamento`, { dataPagamento: iso(hoje()) });
    expect(semComprovante.status).toBe(400);
    expect(semComprovante.body.codigo).toBe('COMPROVANTE_OBRIGATORIO');
    expect(semComprovante.body.erro).toContain('Anexe o comprovante de pagamento');
    expect((await prisma.entrega.findUniqueOrThrow({ where: { id: guiaAlfa } })).pagamentoStatus).toBe('NAO_INFORMADO');
    expect(await prisma.historicoPagamento.count({ where: { entregaId: guiaAlfa } })).toBe(0);
    // Financeiro informa a data e anexa o comprovante no mesmo envio
    const ok = await finAlfa.upload(`/api/cliente/empresas/${alfa.id}/entregas/${guiaAlfa}/pagamento`, { nome: 'comprovante.pdf', conteudo: PDF }, { dataPagamento: iso(hoje()) });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('COMPROVANTE_ANEXADO');
    const e = await prisma.entrega.findUniqueOrThrow({ where: { id: guiaAlfa }, include: { comprovantes: true, historicoPagamento: true } });
    expect(e).toMatchObject({ pagamentoStatus: 'COMPROVANTE_ANEXADO', pagamentoInformadoPorId: ids.fin });
    expect(e.comprovantes).toHaveLength(1);
    expect(e.historicoPagamento.map((h) => [h.de, h.para, h.ator])).toEqual([['NAO_INFORMADO', 'COMPROVANTE_ANEXADO', 'CLIENTE']]);
    const dup = await respAlfa.post(`/api/cliente/empresas/${alfa.id}/entregas/${guiaAlfa}/pagamento`, { dataPagamento: iso(hoje()) });
    expect(dup.status).toBe(422);
    expect(dup.body.codigo).toBe('PAGAMENTO_JA_INFORMADO');
    // Comprovante anexado → notificação ao fiscal responsável
    expect(await prisma.notificacao.count({ where: { tipo: 'COMPROVANTE_ANEXADO', usuarioId: ids.ana } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { acao: 'pagamento.informado', entidadeId: guiaAlfa } })).toBe(1);
    // Etapa real: pagamento informado = "Pago" (na visão da equipe e do cliente)
    const painel = await ana.get('/api/interno/painel');
    expect(painel.body.itens.find((i: { id: string }) => i.id === rotinaAlfa).etapa).toBe('PAGO');
  });

  it('comprovante: só PDF ou imagem; o cliente baixa o comprovante, outra empresa não', async () => {
    const txt = await respAlfa.upload(`/api/cliente/empresas/${alfa.id}/entregas/${guiaAlfa}/comprovante`, { nome: 'comprovante.txt', conteudo: Buffer.from('pago') });
    expect(txt.status).toBe(400);
    const outro = await respAlfa.upload(`/api/cliente/empresas/${alfa.id}/entregas/${guiaAlfa}/comprovante`, { nome: 'comprovante2.pdf', conteudo: PDF });
    expect(outro.status).toBe(200);
    const comp = await prisma.arquivo.findFirstOrThrow({ where: { comprovanteEntregaId: guiaAlfa } });
    expect((await respAlfa.get(`/api/cliente/empresas/${alfa.id}/arquivos/${comp.id}`)).status).toBe(200);
    expect((await respBeta.get(`/api/cliente/empresas/${beta.id}/arquivos/${comp.id}`)).status).toBe(404);
    expect((await respBeta.get(`/api/cliente/empresas/${alfa.id}/arquivos/${comp.id}`)).status).toBe(404); // sem vínculo: a empresa "não existe"
    // Administrativo não vê comprovantes (não vê guias)
    expect((await admAlfa.get(`/api/cliente/empresas/${alfa.id}/arquivos/${comp.id}`)).status).toBe(403);
  });

  it('equipe: fiscal de outra carteira não confere; conferir → confirmar; transições inválidas recusadas', async () => {
    // D252: guia de outra carteira não existe para o Fiscal (404)
    expect((await bruno.post(`/api/interno/entregas/${guiaAlfa}/pagamento/conferir`)).status).toBe(404);
    expect((await respAlfa.post(`/api/interno/entregas/${guiaAlfa}/pagamento/conferir`)).status).toBe(403);
    expect((await ana.post(`/api/interno/entregas/${guiaAlfa}/pagamento/conferir`)).body.status).toBe('CONFERIDO');
    const de2 = await ana.post(`/api/interno/entregas/${guiaAlfa}/pagamento/conferir`);
    expect(de2.status).toBe(422);
    expect(de2.body.codigo).toBe('TRANSICAO_PAGAMENTO_INVALIDA');
    expect((await ana.post(`/api/interno/entregas/${guiaAlfa}/pagamento/confirmar`)).body.status).toBe('CONFIRMADO');
    const e = await prisma.entrega.findUniqueOrThrow({ where: { id: guiaAlfa } });
    expect(e.pagamentoConferidoPorId).toBe(ids.ana);
    expect(e.pagamentoConfirmadoPorId).toBe(ids.ana);
    // Confirmado não volta a ser recusado
    expect((await ana.post(`/api/interno/entregas/${guiaAlfa}/pagamento/recusar`, { motivo: 'Comprovante ilegível' })).status).toBe(422);
  });

  it('recusar exige motivo, volta para "não informado" e avisa quem informa pagamento', async () => {
    expect((await respBeta.upload(`/api/cliente/empresas/${beta.id}/entregas/${guiaBeta}/pagamento`, { nome: 'comprovante-beta.pdf', conteudo: Buffer.concat([PDF, Buffer.from('beta')]) }, { dataPagamento: iso(hoje()) })).status).toBe(200);
    expect((await bruno.post(`/api/interno/entregas/${guiaBeta}/pagamento/recusar`, { motivo: 'abc' })).status).toBe(400);
    const r = await bruno.post(`/api/interno/entregas/${guiaBeta}/pagamento/recusar`, { motivo: 'O pagamento não consta no extrato do e-CAC.' });
    expect(r.body.status).toBe('NAO_INFORMADO');
    expect(await prisma.notificacao.count({ where: { tipo: 'PAGAMENTO_RECUSADO', usuarioId: ids.beta } })).toBe(1);
    const det = await respBeta.get(`/api/cliente/empresas/${beta.id}/rotinas/${rotinaBeta}`);
    expect(det.body.entregas[0].pagamento).toMatchObject({ status: 'NAO_INFORMADO', recusaMotivo: 'O pagamento não consta no extrato do e-CAC.', podeInformar: true });
  });

  it('guia VENCIDA sem pagamento: download bloqueado no servidor (422 GUIA_VENCIDA); a equipe baixa; divergência e alerta único', async () => {
    await prisma.entrega.update({ where: { id: guiaBeta }, data: { vencimento: somarDias(hoje(), -1) } });
    const r = await respBeta.get(`/api/cliente/empresas/${beta.id}/arquivos/${arquivoGuiaBeta}`);
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ codigo: 'GUIA_VENCIDA', erro: MENSAGEM_GUIA_VENCIDA });
    expect((await respBeta.get(`/api/cliente/empresas/${beta.id}/arquivos/${arquivoGuiaBeta}?inline=1`)).status).toBe(422);
    expect(await prisma.auditLog.count({ where: { acao: 'arquivo.bloqueado', entidadeId: arquivoGuiaBeta } })).toBe(2);
    // Bloqueio não registra visualização/download
    expect((await prisma.entrega.findUniqueOrThrow({ where: { id: guiaBeta } })).downloads).toBe(0);
    expect((await bruno.get(`/api/interno/arquivos/${arquivoGuiaBeta}`)).status).toBe(200);

    const d = await respBeta.get(`/api/cliente/empresas/${beta.id}/dashboard`);
    expect(d.body.resumo).toMatchObject({ pagamentosPendentes: 0, guiasVencidas: 1 });
    expect(d.body.pagamentos[0]).toMatchObject({ vencida: true, bloqueio: { codigo: 'GUIA_VENCIDA' } });
    expect(d.body.pagamentos[0].pagamento.podePedirNovaGuia).toBe(true);

    await sincronizarDivergencias();
    const div = await prisma.divergencia.findFirstOrThrow({ where: { rotinaCompetenciaId: rotinaBeta, tipo: 'PAGAMENTO_NAO_INFORMADO', status: 'ABERTA' } });
    expect(div).toMatchObject({ gravidade: 'ATENCAO', referencia: guiaBeta });

    expect(await alertarGuiasVencidas()).toBe(1);
    expect(await alertarGuiasVencidas()).toBe(0); // uma única vez por guia
    const avisados = await prisma.notificacao.findMany({ where: { tipo: 'GUIA_VENCIDA' }, select: { usuarioId: true } });
    expect(avisados.map((n) => n.usuarioId).sort()).toEqual([ids.beta, ids.bruno].sort());
  });

  it('guia vencida JÁ paga: continua baixável e marcada como vencida/paga', async () => {
    await prisma.entrega.update({ where: { id: guiaAlfa }, data: { vencimento: somarDias(hoje(), -3) } });
    expect((await respAlfa.get(`/api/cliente/empresas/${alfa.id}/arquivos/${arquivoGuiaAlfa}`)).status).toBe(200);
    const det = await respAlfa.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaAlfa}`);
    expect(det.body.entregas[0]).toMatchObject({ vencida: true, bloqueio: null, pagamento: { status: 'CONFIRMADO' } });
    await sincronizarDivergencias();
    expect(await prisma.divergencia.count({ where: { rotinaCompetenciaId: rotinaAlfa, tipo: 'PAGAMENTO_NAO_INFORMADO' } })).toBe(0);
  });

  it('"Solicitar nova guia": só para guia vencida; um pedido aberto por guia; notifica o fiscal; isolamento', async () => {
    // Guia não vencida não precisa de nova guia
    const outra = await publicarGuia(ana, rotinaAlfa, somarDias(hoje(), 5));
    const valida = await respAlfa.post(`/api/cliente/empresas/${alfa.id}/entregas/${outra.entregaId}/nova-guia`, {});
    expect(valida.status).toBe(422);
    expect(valida.body.codigo).toBe('GUIA_VALIDA');
    await ana.post(`/api/interno/entregas/${outra.entregaId}/cancelar`, { motivo: 'Publicada só para o teste' });
    // Isolamento: a Alfa não alcança a guia da Beta
    expect((await respAlfa.post(`/api/cliente/empresas/${alfa.id}/entregas/${guiaBeta}/nova-guia`, {})).status).toBe(404);
    expect((await respAlfa.post(`/api/cliente/empresas/${beta.id}/entregas/${guiaBeta}/nova-guia`, {})).status).toBe(404);
    expect((await respAlfa.post(`/api/cliente/empresas/${alfa.id}/entregas/${guiaBeta}/pagamento`, { dataPagamento: iso(hoje()) })).status).toBe(404);

    const p = await respBeta.post(`/api/cliente/empresas/${beta.id}/entregas/${guiaBeta}/nova-guia`, { mensagem: 'Perdemos o prazo, por favor.' });
    expect(p.status).toBe(201);
    const de2 = await respBeta.post(`/api/cliente/empresas/${beta.id}/entregas/${guiaBeta}/nova-guia`, {});
    expect(de2.status).toBe(200);
    expect(de2.body.jaExistia).toBe(true);
    expect(await prisma.pedidoCliente.count({ where: { entregaId: guiaBeta } })).toBe(1);
    expect(await prisma.notificacao.count({ where: { tipo: 'PEDIDO_NOVA_GUIA', usuarioId: ids.bruno } })).toBe(1);
    const det = await respBeta.get(`/api/cliente/empresas/${beta.id}/rotinas/${rotinaBeta}`);
    expect(det.body.entregas[0].pagamento.pedidoNovaGuiaEm).not.toBeNull();

    // Pedidos na visão da equipe: Bruno vê; Ana não (D252: nem desmarcando a carteira) e o encerrar responde 404
    expect((await bruno.get('/api/interno/pedidos-cliente')).body).toHaveLength(1);
    expect((await ana.get('/api/interno/pedidos-cliente?minhaCarteira=true')).body).toHaveLength(0);
    expect((await ana.get('/api/interno/pedidos-cliente?minhaCarteira=false')).body).toHaveLength(0);
    expect((await ana.post(`/api/interno/pedidos-cliente/${p.body.pedido.id}/encerrar`, { resposta: 'Não é da minha carteira' })).status).toBe(404);
  });

  it('nova guia na mesma rotina SUBSTITUI a anterior: histórico preservado, pedido atendido, guia antiga bloqueada', async () => {
    const nova = await bruno.upload(`/api/interno/rotinas/${rotinaBeta}/entregas`, { nome: 'guia-atualizada.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS 11/2026 (atualizada)', vencimento: iso(somarDias(hoje(), 7)), substituiEntregaId: guiaBeta });
    expect(nova.status).toBe(201);
    const antiga = await prisma.entrega.findUniqueOrThrow({ where: { id: guiaBeta } });
    expect(antiga.substituidaPorId).toBe(nova.body.id);
    expect(antiga.canceladaEm).toBeNull(); // nunca apagada nem cancelada
    expect((await prisma.pedidoCliente.findFirstOrThrow({ where: { entregaId: guiaBeta } })).status).toBe('ATENDIDO');

    const r = await respBeta.get(`/api/cliente/empresas/${beta.id}/arquivos/${arquivoGuiaBeta}`);
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('GUIA_SUBSTITUIDA');
    const arquivoNovo = await prisma.arquivo.findFirstOrThrow({ where: { entregaId: nova.body.id } });
    expect((await respBeta.get(`/api/cliente/empresas/${beta.id}/arquivos/${arquivoNovo.id}`)).status).toBe(200);

    const det = await respBeta.get(`/api/cliente/empresas/${beta.id}/rotinas/${rotinaBeta}`);
    expect(det.body.entregas.map((e: { titulo: string; substituida: boolean }) => [e.titulo, e.substituida])).toEqual([
      ['DAS 11/2026 (atualizada)', false],
      ['DAS 11/2026', true],
    ]);
    expect(det.body.entregas[1].pagamento.podeInformar).toBe(false);
    const d = await respBeta.get(`/api/cliente/empresas/${beta.id}/dashboard`);
    expect(d.body.resumo).toMatchObject({ pagamentosPendentes: 1, guiasVencidas: 0 });
    // Divergência da guia antiga resolvida automaticamente
    expect(await prisma.divergencia.count({ where: { rotinaCompetenciaId: rotinaBeta, tipo: 'PAGAMENTO_NAO_INFORMADO', status: 'ABERTA' } })).toBe(0);
    // Substituir guia de OUTRA rotina é recusado
    const cruzada = await ana.upload(`/api/interno/rotinas/${rotinaAlfa}/entregas`, { nome: 'g.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'X', substituiEntregaId: nova.body.id });
    expect(cruzada.status).toBe(400);

    // D347 (GN3): cancelar a guia nova NÃO devolve a anterior; ela continua substituída e bloqueada
    expect((await bruno.post(`/api/interno/entregas/${nova.body.id}/cancelar`, { motivo: 'Guia emitida com erro' })).status).toBe(200);
    const antigaDepois = await prisma.entrega.findUniqueOrThrow({ where: { id: guiaBeta } });
    expect(antigaDepois.substituidaEm).not.toBeNull();
    expect(antigaDepois.substituidaPorId).toBe(nova.body.id);
    expect((await respBeta.get(`/api/cliente/empresas/${beta.id}/arquivos/${arquivoGuiaBeta}`)).status).toBe(422);
  });

  it('guia anterior ao controle de pagamento (controlePagamento = false): nunca bloqueia nem gera divergência', async () => {
    // Volta a guia da Beta a ser a válida (o teste anterior a deixou substituída), só para este cenário
    await prisma.entrega.update({ where: { id: guiaBeta }, data: { controlePagamento: false, substituidaEm: null, substituidaPorId: null } });
    expect((await respBeta.get(`/api/cliente/empresas/${beta.id}/arquivos/${arquivoGuiaBeta}`)).status).toBe(200);
    await sincronizarDivergencias();
    expect(await prisma.divergencia.count({ where: { rotinaCompetenciaId: rotinaBeta, tipo: 'PAGAMENTO_NAO_INFORMADO', status: 'ABERTA' } })).toBe(0);
    const d = await respBeta.get(`/api/cliente/empresas/${beta.id}/dashboard`);
    expect(d.body.resumo).toMatchObject({ pagamentosPendentes: 0, guiasVencidas: 0 });
  });
});
