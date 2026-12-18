import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { hoje, somarDias, somarMeses } from '../src/lib/datas';
import { indicadoresDoProcesso } from '../src/modules/indicadores/indicadores.service';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

const iso = (d: Date) => d.toISOString().slice(0, 10);

describe('Bloco 7 — indicadores do processo (função pura)', () => {
  const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
  const guia = (o: Partial<Parameters<typeof indicadoresDoProcesso>[1][number]>) => ({
    tipo: 'GUIA',
    publicadoEm: dia('2026-12-01'),
    disponibilizadaEm: dia('2026-12-03'),
    visualizadaEm: null,
    substituidaEm: null,
    controlePagamento: true,
    vencimento: dia('2026-12-10'),
    pagamentoStatus: 'NAO_INFORMADO',
    pagamentoInformadoEm: null,
    ...o,
  });

  it('pagamento no prazo, depois do vencimento, vencida sem pagamento e guia ainda no prazo (fora da conta)', () => {
    const r = indicadoresDoProcesso(
      [],
      [
        guia({ pagamentoStatus: 'INFORMADO', pagamentoInformadoEm: new Date('2026-12-10T20:00:00Z'), visualizadaEm: dia('2026-12-04') }), // 17h em Brasília: no dia do vencimento
        guia({ pagamentoStatus: 'CONFERIDO', pagamentoInformadoEm: new Date('2026-12-11T13:00:00Z') }),
        guia({}), // vencida sem pagamento
        guia({ vencimento: dia('2026-12-30') }), // ainda no prazo: não entra
        guia({ substituidaEm: dia('2026-12-05'), visualizadaEm: dia('2026-12-04') }), // substituída: só conta no tempo
        guia({ tipo: 'RECIBO', controlePagamento: false, vencimento: null, publicadoEm: dia('2026-12-01'), disponibilizadaEm: dia('2026-12-02') }),
      ],
      [],
      dia('2026-12-15'),
    );
    expect(r.guiasComPagamentoDevido).toBe(3);
    expect(r.pagamentosNoPrazo).toBe(1);
    expect(r.pagamentosAposVencimento).toBe(1);
    expect(r.guiasVencidasSemPagamento).toBe(1);
    expect(r.percentualPagamentosNoPrazo).toBeCloseTo(1 / 3);
    expect(r.entregasDisponibilizadas).toBe(5);
    expect(r.entregasVisualizadas).toBe(1);
    expect(r.percentualVisualizacao).toBeCloseTo(0.2);
    // Tempos: 5 guias com 2 dias + recibo com 1 dia
    expect(r.tempoMedioIdentificacaoDisponibilizacaoDias).toBeCloseTo(11 / 6);
  });

  it('evidência, data recomendada (regra geral × preferência) e divergências por tipo', () => {
    const r = indicadoresDoProcesso(
      [
        { evidencia: 'IDENTIFICADA', disponibilizadoEm: dia('2026-12-05'), dataRecomendada: dia('2026-12-10'), dataRecomendadaOrigem: 'PREFERENCIA', recomendadaNaoAtendidaEm: null },
        { evidencia: 'IDENTIFICADA', disponibilizadoEm: dia('2026-12-12'), dataRecomendada: dia('2026-12-10'), dataRecomendadaOrigem: 'PREFERENCIA', recomendadaNaoAtendidaEm: dia('2026-12-12') },
        { evidencia: 'IDENTIFICADA', disponibilizadoEm: dia('2026-12-12'), dataRecomendada: dia('2026-12-11'), dataRecomendadaOrigem: 'REGRA_GERAL', recomendadaNaoAtendidaEm: dia('2026-12-12') },
        { evidencia: 'NAO_LOCALIZADA', disponibilizadoEm: null, dataRecomendada: dia('2026-12-10'), dataRecomendadaOrigem: 'REGRA_GERAL', recomendadaNaoAtendidaEm: null },
      ],
      [],
      [
        { tipo: 'ENTREGA_ATRASADA', status: 'ABERTA', _count: { _all: 2 } },
        { tipo: 'ENTREGA_ATRASADA', status: 'RESOLVIDA', _count: { _all: 1 } },
        { tipo: 'CONCLUIDO_SEM_EVIDENCIA', status: 'RESOLVIDA', _count: { _all: 3 } },
      ],
      dia('2026-12-15'),
    );
    expect(r.taxaEvidenciaIdentificada).toBeCloseTo(0.75);
    expect(r.evidencias).toEqual({ IDENTIFICADA: 3, NAO_LOCALIZADA: 1 });
    expect(r.rotinasComDataRecomendada).toBe(3); // só as disponibilizadas
    expect(r.recomendadasNaoAtendidas).toBe(2);
    expect(r.percentualRecomendadaAtendida).toBeCloseTo(1 / 3);
    expect(r.rotinasComPreferencia).toBe(2);
    expect(r.preferenciasNaoAtendidas).toBe(1);
    expect(r.divergenciasTotal).toBe(6);
    expect(r.divergenciasPorTipo).toEqual({ ENTREGA_ATRASADA: { abertas: 2, resolvidas: 1 }, CONCLUIDO_SEM_EVIDENCIA: { abertas: 0, resolvidas: 3 } });
  });
});

describe('Bloco 7 — visão geral (operação e gestão) e painel do cliente', () => {
  const agora = hoje();
  const comp = somarMeses(agora.getUTCFullYear(), agora.getUTCMonth() + 1, 0);
  const competencia = `${comp.ano}-${String(comp.mes).padStart(2, '0')}`;
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let respAlfa: ClienteHttp;
  let admAlfa: ClienteHttp;
  let finAlfa: ClienteHttp;
  const ids = {} as Record<'ana' | 'bruno' | 'alfa' | 'beta' | 'gama' | 'grupo' | 'dasAlfa' | 'dasBeta' | 'dasGama' | 'guiaAlfa' | 'guiaBeta' | 'guiaGama', string>;

  const visao = async (c: ClienteHttp, q = '') => {
    const r = await c.get(`/api/interno/visao-geral?competencia=${competencia}${q}`);
    expect(r.status).toBe(200);
    return r.body;
  };

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    ids.ana = (await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.bruno = (await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    // Grupo dividido: Alfa (Ana, segue o grupo) e Gama (Bruno, exceção)
    ids.grupo = (await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Dividido', responsavelFiscalId: ids.ana } })).id;
    const alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: ids.ana, grupoId: ids.grupo });
    ids.alfa = alfa.id;
    ids.beta = (await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: ids.ana })).id;
    ids.gama = (await criarEmpresa({ razaoSocial: 'Empresa Gama', responsavelFiscalId: ids.bruno, grupoId: ids.grupo })).id;
    await prisma.empresa.update({ where: { id: ids.gama }, data: { responsavelExcecao: true } });
    await criarEmpresa({ razaoSocial: 'Empresa Inativa', responsavelFiscalId: ids.ana, ativa: false });

    const u1 = await criarUsuario({ email: 'resp@alfa.test' });
    await vincular(u1.id, alfa, 'RESPONSAVEL');
    const u2 = await criarUsuario({ email: 'adm@alfa.test' });
    await vincular(u2.id, alfa, 'ADMINISTRATIVO');
    const u3 = await criarUsuario({ email: 'fin@alfa.test' });
    await vincular(u3.id, alfa, 'FINANCEIRO');
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
    respAlfa = await logar('resp@alfa.test');
    admAlfa = await logar('adm@alfa.test');
    finAlfa = await logar('fin@alfa.test');

    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    for (const e of [ids.alfa, ids.beta, ids.gama]) await admin.post(`/api/interno/empresas/${e}/rotinas`, { tipoRotinaId: das.id });
    expect((await admin.post('/api/interno/competencias/abrir', { competencia })).status).toBe(200);
    const achar = async (empresaId: string) => (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId } })).id;
    ids.dasAlfa = await achar(ids.alfa);
    ids.dasBeta = await achar(ids.beta);
    ids.dasGama = await achar(ids.gama);

    // Guias publicadas (Alfa e Beta pela Ana; Gama pelo Bruno)
    const publicar = async (c: ClienteHttp, rotinaId: string, titulo: string) => {
      await c.post(`/api/interno/rotinas/${rotinaId}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Documentos recebidos por e-mail.' });
      const r = await c.upload(`/api/interno/rotinas/${rotinaId}/entregas`, { nome: 'guia.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo, valorCentavos: '15000', vencimento: iso(somarDias(agora, 15)) });
      expect(r.status).toBe(201);
      return r.body.id as string;
    };
    ids.guiaAlfa = await publicar(ana, ids.dasAlfa, 'DAS Alfa');
    ids.guiaBeta = await publicar(ana, ids.dasBeta, 'DAS Beta');
    ids.guiaGama = await publicar(bruno, ids.dasGama, 'DAS Gama');
    // Alfa: guia vencida ontem sem informação de pagamento; Beta: pagamento informado (a conferir); Gama: no prazo
    await prisma.entrega.update({ where: { id: ids.guiaAlfa }, data: { vencimento: somarDias(agora, -1) } });
    await prisma.entrega.update({ where: { id: ids.guiaBeta }, data: { pagamentoStatus: 'INFORMADO', pagamentoInformadoEm: new Date(), visualizadaEm: new Date() } });
    // Divergência crítica na Gama (carteira do Bruno)
    const gama = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.dasGama } });
    await prisma.divergencia.create({
      data: { rotinaCompetenciaId: gama.id, empresaId: ids.gama, competenciaId: gama.competenciaId, tipo: 'DOCUMENTO_INCOMPATIVEL', gravidade: 'CRITICA', mensagem: 'Teste', chaveAberta: `teste:${gama.id}` },
    });
    // Pedido de nova guia da Gama (cliente do Bruno)
    await prisma.pedidoCliente.create({ data: { tipo: 'NOVA_GUIA', empresaId: ids.gama, rotinaCompetenciaId: gama.id, entregaId: ids.guiaGama, mensagem: 'Preciso de uma nova guia', chaveAberta: `NOVA_GUIA:${ids.guiaGama}` } });
    // Alfa: vencimento fiscal em 10 dias (entra nos próximos prazos do cliente)
    await ana.patch(`/api/interno/rotinas/${ids.dasAlfa}`, { vencimentoFiscal: iso(somarDias(agora, 10)) });
  });

  it('fiscal vê a operação da própria carteira e não vê a gestão; sem permissão de ver tudo, nem pedindo o escritório', async () => {
    // A tela do Fiscal envia minhaCarteira=true por padrão (como o painel)
    const v = await visao(ana, '&minhaCarteira=true');
    expect(v.operacao.escopo).toBe('CARTEIRA');
    expect(v.operacao.competencia.chave).toBe(competencia);
    expect(v.gestao).toBeNull();
    const c = v.operacao.cartoes;
    expect(c.empresas).toBe(2); // Alfa e Beta (a inativa não conta)
    expect(c.divergencias.CRITICA).toBe(0);
    expect(c.solicitacoesClientes.novasGuias).toBe(0);
    expect(c.pagamentos).toEqual({ aConferir: 1, vencidosSemPagamento: 1, pendentesNoPrazo: 0 });
    expect(v.operacao.pedidos).toEqual([]);
    expect(v.operacao.pagamentosAConferir.map((p: { titulo: string }) => p.titulo)).toEqual(['DAS Beta']);
    expect(JSON.stringify(v)).not.toContain('Empresa Gama');

    // D252: o Fiscal fica na própria carteira mesmo pedindo o escritório (nunca a gestão); a configuração antiga saiu
    const restrito = await visao(ana, '&minhaCarteira=false');
    expect(restrito.operacao.escopo).toBe('CARTEIRA');
    expect(restrito.operacao.cartoes.empresas).toBe(2);
    expect(restrito.gestao).toBeNull();
    expect((await admin.put('/api/interno/configuracoes/carteira.fiscalVisualizaTodas', { valor: true })).status).toBe(404);

    const b = await visao(bruno, '&minhaCarteira=true');
    expect(b.operacao.cartoes.empresas).toBe(1);
    expect(b.operacao.cartoes.divergencias.CRITICA).toBe(1);
    expect(b.operacao.cartoes.solicitacoesClientes.novasGuias).toBe(1);
    expect(b.operacao.pedidos[0]).toMatchObject({ mensagem: 'Preciso de uma nova guia', guia: 'DAS Gama', empresa: { razaoSocial: 'Empresa Gama' } });
    expect(b.operacao.cartoes.pagamentos).toEqual({ aConferir: 0, vencidosSemPagamento: 0, pendentesNoPrazo: 1 });
    expect(JSON.stringify(b)).not.toMatch(/Empresa Alfa|Empresa Beta/);
  });

  it('"Minha carteira" (tela inicial do Fiscal): só a carteira de quem pede, mesmo com permissão de ver o escritório', async () => {
    const carteira = async (c: ClienteHttp) => {
      const r = await c.get('/api/interno/minha-carteira');
      expect(r.status).toBe(200);
      return r.body;
    };
    const a = await carteira(ana);
    expect(a.empresas).toBe(2); // Alfa e Beta (a inativa não conta)
    expect(a.pagamentosAConferir.total).toBe(1);
    expect(a.pagamentosAConferir.itens[0]).toMatchObject({ titulo: 'DAS Beta', empresa: { razaoSocial: 'Empresa Beta' } });
    // Divergências só da carteira (a crítica da Gama é do Bruno); a guia vencida da Alfa pode abrir uma automática
    expect(a.divergencias.porGravidade.CRITICA).toBe(0);
    for (const d of a.divergencias.itens) expect(['Empresa Alfa', 'Empresa Beta']).toContain(d.empresa.razaoSocial);
    expect(a.pedidosNovaGuia.total).toBe(0);
    expect(JSON.stringify(a)).not.toContain('Empresa Gama');

    const b = await carteira(bruno);
    expect(b.empresas).toBe(1);
    expect(b.divergencias.porGravidade.CRITICA).toBe(1);
    // Críticas primeiro
    expect(b.divergencias.itens[0]).toMatchObject({ gravidade: 'CRITICA', empresa: { razaoSocial: 'Empresa Gama' }, rotina: { id: ids.dasGama } });
    expect(b.pedidosNovaGuia.total).toBe(1);
    expect(b.pedidosNovaGuia.itens[0]).toMatchObject({ mensagem: 'Preciso de uma nova guia', guia: 'DAS Gama', empresa: { razaoSocial: 'Empresa Gama' } });
    expect(b.pagamentosAConferir.total).toBe(0);
    expect(JSON.stringify(b)).not.toMatch(/Empresa Alfa|Empresa Beta/);

    // Guia aguardando conferência entra em "Guias para conferir" só para o responsável
    const rotGama = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.dasGama } });
    const pendente = await prisma.entrega.create({
      data: { rotinaCompetenciaId: ids.dasGama, empresaId: ids.gama, competenciaId: rotGama.competenciaId, tipo: 'GUIA', titulo: 'DAS Gama (importada)', aguardandoConferencia: true, controlePagamento: false },
    });
    try {
      expect((await carteira(bruno)).guiasParaConferir).toMatchObject({ total: 1, itens: [{ titulo: 'DAS Gama (importada)', rotina: { id: ids.dasGama } }] });
      expect((await carteira(ana)).guiasParaConferir.total).toBe(0);
    } finally {
      await prisma.entrega.delete({ where: { id: pendente.id } });
    }

    // O Administrador também pode abrir a tela (só a carteira dele, vazia aqui); o Gestor não tem carteira (D324) e o cliente não entra
    expect((await carteira(admin)).empresas).toBe(0);
    expect((await gestor.get('/api/interno/minha-carteira')).status).toBe(403);
    expect((await respAlfa.get('/api/interno/minha-carteira')).status).toBe(403);
  });

  it('cartões ligados à rotina seguem a competência e batem com o painel', async () => {
    const v = await visao(ana);
    const painel = (q: string) => ana.get(`/api/interno/painel?competencia=${competencia}&minhaCarteira=true${q}`).then((r) => r.body.total as number);
    expect(v.operacao.cartoes.prontosParaEnvio).toBe(await painel('&prontoParaEnvio=true'));
    expect(v.operacao.cartoes.documentoNaoLocalizado).toBe(await painel('&documentoNaoLocalizado=true'));
    // Competência sem rotinas: zera os cartões da rotina, mas não os globais
    const vazia = await ana.get('/api/interno/visao-geral?competencia=2001-01');
    expect(vazia.status).toBe(200);
    expect(vazia.body.operacao.competencia).toBeNull();
    expect(vazia.body.operacao.cartoes.apuracoesPendentes).toBe(0);
    expect(vazia.body.operacao.cartoes.pagamentos.vencidosSemPagamento).toBe(1);
  });

  it('administrador e gestor: escritório todo por padrão, própria carteira sob pedido e painéis de gestão', async () => {
    for (const c of [admin, gestor]) {
      const v = await visao(c);
      expect(v.operacao.escopo).toBe('ESCRITORIO');
      expect(v.operacao.cartoes.empresas).toBe(3);
      expect(v.operacao.cartoes.divergencias.CRITICA).toBe(1);
      expect(v.gestao).not.toBeNull();
    }
    const minha = await visao(admin, '&minhaCarteira=true');
    expect(minha.operacao.escopo).toBe('CARTEIRA');
    expect(minha.operacao.cartoes.empresas).toBe(0);
    expect(minha.gestao).not.toBeNull(); // a gestão é sempre do escritório todo

    const g = (await visao(gestor)).gestao;
    expect(g.visaoGeral).toMatchObject({ empresasAtivas: 3, rotinas: 3 });
    // D357 — "Guia disponível" da Gestão é a soma dos dois cartões do Painel: "Guia disponível" e "Recebimento confirmado"
    const { porStatus } = (await gestor.get(`/api/interno/painel?competencia=${competencia}`)).body.resumo;
    expect(g.visaoGeral.confirmadas).toBe(porStatus.RECEBIMENTO_CONFIRMADO ?? 0);
    expect(g.visaoGeral.concluidas).toBe((porStatus.DISPONIVEL ?? 0) + (porStatus.RECEBIMENTO_CONFIRMADO ?? 0));
    // Cada empresa entra uma vez, pela situação mais grave
    expect(Object.values(g.empresasPorSituacao).reduce((s: number, n) => s + (n as number), 0)).toBe(3);
    expect(g.empresasPorSituacao.DIVERGENCIA_CRITICA).toBe(1);
    expect(g.divergencias.porGravidade.CRITICA).toBe(1);
    expect(g.divergencias.porTipo.DOCUMENTO_INCOMPATIVEL).toBe(1);
    expect(g.inadimplencia).toMatchObject({ guias: 1, empresas: 1, valorCentavos: 15000 });
    expect(g.inadimplencia.porEmpresa[0]).toMatchObject({ razaoSocial: 'Empresa Alfa', guias: 1 });

    const carga = Object.fromEntries(g.cargaPorFiscal.map((l: { usuario: { nome: string } | null }) => [l.usuario?.nome ?? '—', l]));
    // Só empresas ativas; a divergência da Ana é a automática "pagamento não informado" da guia vencida da Alfa
    expect(carga.Ana).toMatchObject({ empresas: 2, rotinas: 2, divergenciasAbertas: 1 });
    expect(carga.Bruno).toMatchObject({ empresas: 1, rotinas: 1, divergenciasAbertas: 1 });
    expect(g.gruposDivididos).toEqual([expect.objectContaining({ nome: 'Grupo Dividido', empresas: 2, excecoes: 1 })]);
  });

  it('entregas atrasadas aparecem na gestão; fiscal recebe 403 só nos indicadores', async () => {
    await ana.patch(`/api/interno/rotinas/${ids.dasBeta}`, { prazoInterno: iso(somarDias(agora, -2)) });
    // Beta já foi disponibilizada: não fica atrasada. Reabre outra rotina atrasada: a da Alfa ganha um parcelamento sem documento
    const parc = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'PARCELAMENTO' } });
    await admin.post(`/api/interno/empresas/${ids.alfa}/rotinas`, { tipoRotinaId: parc.id, descricao: 'PGFN' });
    await admin.post('/api/interno/competencias/abrir', { competencia });
    const pgfn = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids.alfa, tipoRotina: { codigo: 'PARCELAMENTO' } } });
    await ana.post(`/api/interno/rotinas/${pgfn.id}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Documentos recebidos por e-mail.' });
    await ana.patch(`/api/interno/rotinas/${pgfn.id}`, { prazoInterno: iso(somarDias(agora, -2)) });

    const g = (await visao(admin)).gestao;
    expect(g.entregasAtrasadas.total).toBeGreaterThanOrEqual(1);
    expect(g.entregasAtrasadas.lista.map((l: { id: string }) => l.id)).toContain(pgfn.id);
    expect(g.entregasAtrasadas.lista.map((l: { id: string }) => l.id)).not.toContain(ids.dasBeta);
    expect(g.empresasPorSituacao.ATRASADA).toBe(1);

    expect((await ana.get('/api/interno/indicadores')).status).toBe(403);
    expect((await respAlfa.get('/api/interno/visao-geral')).status).toBe(403);
  });

  it('indicadores do processo na competência (pagamento, visualização, evidência e divergências)', async () => {
    const r = await gestor.get(`/api/interno/indicadores?competencia=${competencia}`);
    expect(r.status).toBe(200);
    const a = r.body.atual;
    expect(a.entregasDisponibilizadas).toBe(3);
    expect(a.entregasVisualizadas).toBe(1);
    expect(a.percentualVisualizacao).toBeCloseTo(1 / 3);
    // Devidas: Alfa (vencida sem pagamento) e Beta (informada no prazo); Gama ainda no prazo
    expect(a).toMatchObject({ guiasComPagamentoDevido: 2, pagamentosNoPrazo: 1, guiasVencidasSemPagamento: 1 });
    expect(a.percentualPagamentosNoPrazo).toBeCloseTo(0.5);
    const identificadas = await prisma.rotinaCompetencia.count({ where: { competencia: { ano: comp.ano, mes: comp.mes }, evidencia: 'IDENTIFICADA' } });
    expect(a.evidenciasIdentificadas).toBe(identificadas);
    expect(a.taxaEvidenciaIdentificada).toBeCloseTo(identificadas / a.rotinas);
    expect(a.divergenciasPorTipo.DOCUMENTO_INCOMPATIVEL).toEqual({ abertas: 1, resolvidas: 0 });
    expect(a.tempoMedioIdentificacaoDisponibilizacaoDias).not.toBeNull();
    expect(r.body.serie.at(-1)).toMatchObject({ percentualVisualizacao: a.percentualVisualizacao });
    expect(r.body.serie.at(-1).divergenciasPorTipo).toBeUndefined();
  });

  it('painel do cliente: documentos recentes, próximos prazos, pendências e solicitações — só da própria empresa e sem dados internos', async () => {
    const d = await respAlfa.get(`/api/cliente/empresas/${ids.alfa}/dashboard`);
    expect(d.status).toBe(200);
    const p = d.body.painel;
    expect(p.documentosRecentes.map((x: { titulo: string }) => x.titulo)).toEqual(['DAS Alfa']);
    expect(p.documentosRecentes[0]).toMatchObject({ tipo: 'GUIA', visualizada: false, rotina: { id: ids.dasAlfa } });
    const pendentes = await prisma.solicitacaoDocumento.count({ where: { empresaId: ids.alfa, status: 'PENDENTE' } });
    expect(p.pendencias).toEqual({ documentosPendentes: pendentes, complementosSolicitados: 0, competencia: pendentes > 0 ? competencia : null });
    // Próximos prazos: só o que a equipe pediu ou publicou — o vencimento automático do DAS não aparece
    expect(p.prazos.some((x: { tipo: string }) => x.tipo === 'VENCIMENTO')).toBe(false);
    expect(p.prazos.some((x: { tipo: string }) => x.tipo === 'PRAZO_DOCUMENTOS')).toBe(false); // pedidos da configuração também não
    const tipoDoc = await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true } });
    const pedido = await admin.post(`/api/interno/rotinas/${ids.dasAlfa}/solicitacoes`, { tipoDocumentoId: tipoDoc.id, titulo: 'Contrato social atualizado', obrigatorio: false, prazo: iso(somarDias(agora, 10)) });
    expect(pedido.status).toBe(201);
    const comPedido = (await respAlfa.get(`/api/cliente/empresas/${ids.alfa}/dashboard`)).body.painel;
    expect(comPedido.prazos).toEqual(expect.arrayContaining([expect.objectContaining({ tipo: 'PRAZO_DOCUMENTOS', rotinaId: ids.dasAlfa, titulo: expect.stringContaining('Contrato social atualizado'), atrasado: false })]));
    expect(comPedido.prazos.every((x: { data: string }) => x.data >= iso(agora))).toBe(true);
    // Sem prazo definido pela equipe, o pedido não entra nos prazos
    await admin.post(`/api/interno/rotinas/${ids.dasAlfa}/solicitacoes`, { tipoDocumentoId: tipoDoc.id, titulo: 'Pedido sem prazo', obrigatorio: false });
    expect(JSON.stringify((await respAlfa.get(`/api/cliente/empresas/${ids.alfa}/dashboard`)).body.painel.prazos)).not.toContain('Pedido sem prazo');
    expect(p.solicitacoes.pedidos).toEqual([]); // o pedido é da Gama
    expect(JSON.stringify(d.body)).not.toMatch(/Empresa Gama|Empresa Beta|DAS Gama|DAS Beta/);
    expect(JSON.stringify(p)).not.toMatch(/dataRecomendada|prazoInterno|preferencia|responsavel|divergenc/i);

    // Envio avulso do cliente aparece nas solicitações
    const env = await respAlfa.upload(`/api/cliente/empresas/${ids.alfa}/documentos/avulso`, { nome: 'extrato.pdf', conteudo: PDF, tipo: 'application/pdf' }, { rotinaCompetenciaId: ids.dasAlfa, descricao: 'Extrato extra' });
    expect(env.status).toBe(201);
    const d2 = await respAlfa.get(`/api/cliente/empresas/${ids.alfa}/dashboard`);
    expect(d2.body.painel.solicitacoes.enviosAvulsos[0]).toMatchObject({ titulo: expect.stringContaining('Extrato extra'), rotina: { id: ids.dasAlfa } });
  });

  it('painel do cliente respeita o perfil: Administrativo sem entregas/guias; Financeiro sem documentos', async () => {
    const adm = (await admAlfa.get(`/api/cliente/empresas/${ids.alfa}/dashboard`)).body.painel;
    expect(adm.documentosRecentes).toEqual([]);
    expect(adm.solicitacoes.pedidos).toEqual([]);
    expect(adm.prazos.some((x: { tipo: string }) => x.tipo === 'GUIA_VENCE')).toBe(false);
    expect(adm.pendencias).not.toBeNull();

    const fin = (await finAlfa.get(`/api/cliente/empresas/${ids.alfa}/dashboard`)).body.painel;
    expect(fin.documentosRecentes).toHaveLength(1);
    expect(fin.pendencias).toBeNull();
    expect(fin.solicitacoes.enviosAvulsos).toEqual([]);
    expect(fin.prazos.some((x: { tipo: string }) => x.tipo === 'PRAZO_DOCUMENTOS')).toBe(false);

    // Isolamento: outra empresa → 404
    expect((await respAlfa.get(`/api/cliente/empresas/${ids.gama}/dashboard`)).status).toBe(404);
  });
});
