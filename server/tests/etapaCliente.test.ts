import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { DESCRICAO_STATUS_ROTINA, ROTULO_STATUS_ROTINA } from '../../shared/dominio';
import { ETAPAS_DO_CLIENTE, textoFaltamPedidos } from '../../shared/etapaCliente';
import { ClienteHttp, PDF, abrirEntregasDaRotina, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Tela do cliente pelos 4 passos dele (shared/etapaCliente.ts): Enviar documentos → Escritório trabalhando →
 * Guia disponível → Pago ou Recebimento confirmado (D357). Nenhum texto de status interno chega ao cliente; a equipe continua vendo os status.
 * Também: regime e inscrições (IE/IM) da empresa na lista, na ficha, no painel e no cabeçalho do cliente.
 * Dados sintéticos.
 */
describe('Etapa do cliente (4 passos) e inscrições da empresa', () => {
  let alfa: { id: string; cnpj: string };
  let admin: ClienteHttp;
  let fiscal: ClienteHttp;
  let resp: ClienteHttp;
  let fin: ClienteHttp;
  let adm: ClienteHttp;
  let rotinaId: string;
  let solExtrato: string;

  const COMPETENCIA = '2026-11';
  const PERIODO = 'de=2026-11-15&ate=2027-01-10';
  /** Rótulos e descrições dos status internos: o cliente nunca lê nenhum deles */
  const TEXTOS_INTERNOS = (['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'] as const).flatMap((s) => [ROTULO_STATUS_ROTINA[s], DESCRICAO_STATUS_ROTINA[s]]);

  const dashboard = async (quem: ClienteHttp) => (await quem.get(`/api/cliente/empresas/${alfa.id}/dashboard?competencia=${COMPETENCIA}`)).body;
  const etapaNoPainel = async (quem: ClienteHttp) => (await dashboard(quem)).rotinas.find((r: { id: string }) => r.id === rotinaId).etapaCliente;
  const etapaNoDetalhe = async (quem: ClienteHttp) => (await quem.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaId}`)).body.etapaCliente;

  /** Painel, detalhe, calendário e seletor de empresas: sem nenhum texto de status interno */
  async function semStatusInterno(quem: ClienteHttp) {
    const respostas = [
      await quem.get('/api/cliente/empresas'),
      await quem.get(`/api/cliente/empresas/${alfa.id}`),
      await quem.get(`/api/cliente/empresas/${alfa.id}/dashboard?competencia=${COMPETENCIA}`),
      await quem.get(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaId}`),
      await quem.get(`/api/cliente/empresas/${alfa.id}/calendario?${PERIODO}`),
    ];
    for (const r of respostas) {
      expect(r.status).toBe(200);
      const json = JSON.stringify(r.body);
      for (const t of TEXTOS_INTERNOS) expect(json, `"${t}" não pode chegar ao cliente`).not.toContain(t);
    }
  }

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const f = await criarUsuario({ email: 'fiscal@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Teste Etapas Ltda', responsavelFiscalId: f.id, regime: 'SIMPLES_NACIONAL' });
    for (const [email, perfil] of [['resp@etapas.test', 'RESPONSAVEL'], ['fin@etapas.test', 'FINANCEIRO'], ['adm@etapas.test', 'ADMINISTRATIVO']] as const) {
      const u = await criarUsuario({ email });
      await vincular(u.id, alfa, perfil);
    }
    admin = await logar('admin@gcf.test');
    fiscal = await logar('fiscal@gcf.test');
    resp = await logar('resp@etapas.test');
    fin = await logar('fin@etapas.test');
    adm = await logar('adm@etapas.test');

    // DAS com os documentos padrão: extratos bancários (obrigatório) e relatório de faturamento (opcional)
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    expect((await admin.post(`/api/interno/empresas/${alfa.id}/rotinas`, { tipoRotinaId: das.id })).status).toBe(201);
    await admin.post('/api/interno/competencias/abrir', { competencia: COMPETENCIA });
    const rc = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id }, include: { solicitacoes: true } });
    rotinaId = rc.id;
    solExtrato = rc.solicitacoes.find((s) => s.titulo === 'Extratos bancários')!.id;
  });

  it('aguardando documentos: passo 1 "Enviar documentos" com o que falta; Financeiro não vê a lista', async () => {
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } })).status).toBe('AGUARDANDO_CLIENTE');

    const r = await etapaNoPainel(resp);
    expect(r).toMatchObject({ etapa: 'ENVIAR_DOCUMENTOS', numero: 1, titulo: 'Enviar documentos', situacao: 'Aguardando seus documentos.', acao: 'ENVIAR_DOCUMENTOS', dependeDeVoce: true });
    expect(r.faltam).toEqual(['Extratos bancários']); // só o obrigatório; o opcional não trava
    expect(r.proximoPasso).toBe('Falta 1 documento: Extratos bancários.');
    expect(await etapaNoDetalhe(resp)).toEqual(r);
    const d = await dashboard(resp);
    expect(d.rotinas[0].dependeDoCliente).toBe(true);
    expect(d.resumo.porEtapa).toEqual({ ENVIAR_DOCUMENTOS: 1, ESCRITORIO_TRABALHANDO: 0, GUIA_DISPONIVEL: 0, CONCLUIDO: 0 });

    // Administrativo envia documentos: vê a lista e o botão
    expect(await etapaNoPainel(adm)).toMatchObject({ etapa: 'ENVIAR_DOCUMENTOS', faltam: ['Extratos bancários'], acao: 'ENVIAR_DOCUMENTOS' });

    // Financeiro não vê pedidos de documentos: mesmo passo, sem lista e sem botão de envio
    const rf = await etapaNoPainel(fin);
    expect(rf).toMatchObject({ etapa: 'ENVIAR_DOCUMENTOS', faltam: [], acao: null });
    expect(JSON.stringify(rf)).not.toContain('Extratos bancários');

    // Calendário: passo do cliente, nunca o status interno
    const cal = (await resp.get(`/api/cliente/empresas/${alfa.id}/calendario?${PERIODO}`)).body as { rotinaId: string; tipo: string; etapa: string; concluido: boolean }[];
    const daRotina = cal.filter((e) => e.rotinaId === rotinaId);
    // Prazos automáticos da rotina (vencimento, "enviar documentos" da configuração) não aparecem ao cliente
    expect(daRotina.some((e) => e.tipo === 'VENCIMENTO')).toBe(false);
    expect(daRotina.every((e) => (ETAPAS_DO_CLIENTE as readonly string[]).includes(e.etapa))).toBe(true);
    const prazo = daRotina.find((e) => e.tipo === 'PRAZO_DOCUMENTOS');
    if (prazo) expect(prazo).toMatchObject({ etapa: 'ENVIAR_DOCUMENTOS', concluido: false });

    // Seletor de empresas: conta pelo passo do cliente
    const lista = (await resp.get('/api/cliente/empresas')).body.empresas;
    expect(lista[0].resumo).toMatchObject({ pendenciasCliente: 1, disponiveis: 0, emAndamento: 0, total: 1 });

    for (const quem of [resp, fin, adm]) await semStatusInterno(quem);
    // A equipe continua vendo o status interno
    expect((await fiscal.get(`/api/interno/rotinas/${rotinaId}`)).body.status).toBe('AGUARDANDO_CLIENTE');
  });

  it('documento obrigatório enviado: passo 2 "Escritório trabalhando" (o opcional aparece como sugestão)', async () => {
    expect((await resp.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${solExtrato}/arquivos`, { nome: 'extrato.pdf', conteudo: PDF })).status).toBe(201);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } })).status).toBe('DOCUMENTOS_EM_ANALISE');

    const r = await etapaNoPainel(resp);
    expect(r).toMatchObject({ etapa: 'ESCRITORIO_TRABALHANDO', numero: 2, titulo: 'Escritório trabalhando', situacao: 'Recebemos seus documentos. O escritório está conferindo.', dependeDeVoce: false });
    expect(r.proximoPasso).toContain('Relatório de faturamento (opcional)');
    expect(await etapaNoPainel(fin)).toMatchObject({ etapa: 'ESCRITORIO_TRABALHANDO', acao: null, proximoPasso: 'Nada a fazer agora. Você será avisado quando a guia estiver disponível.' });
    const cal = (await resp.get(`/api/cliente/empresas/${alfa.id}/calendario?${PERIODO}`)).body as { rotinaId: string; tipo: string; etapa: string; concluido: boolean }[];
    const prazo = cal.find((e) => e.rotinaId === rotinaId && e.tipo === 'PRAZO_DOCUMENTOS');
    if (prazo) expect(prazo).toMatchObject({ etapa: 'ESCRITORIO_TRABALHANDO', concluido: true });

    // Em andamento (interno) continua "Escritório trabalhando" para o cliente
    expect((await fiscal.post(`/api/interno/solicitacoes/${solExtrato}/aceitar`)).status).toBe(200);
    if ((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } })).status !== 'EM_ANDAMENTO') {
      expect((await fiscal.post(`/api/interno/rotinas/${rotinaId}/status`, { para: 'EM_ANDAMENTO' })).status).toBe(200);
    }
    expect(await etapaNoPainel(resp)).toMatchObject({ etapa: 'ESCRITORIO_TRABALHANDO', situacao: 'O escritório está preparando a apuração.' });
    expect((await dashboard(resp)).resumo.porEtapa).toMatchObject({ ENVIAR_DOCUMENTOS: 0, ESCRITORIO_TRABALHANDO: 1 });
    expect((await resp.get('/api/cliente/empresas')).body.empresas[0].resumo).toMatchObject({ pendenciasCliente: 0, emAndamento: 1 });

    for (const quem of [resp, fin, adm]) await semStatusInterno(quem);
  });

  it('guia publicada: passo 3 "Guia disponível" com baixar; o Administrativo não vê guias', async () => {
    const vencimento = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    const pub = await fiscal.upload(`/api/interno/rotinas/${rotinaId}/entregas`, { nome: 'das.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS 11/2026', valorCentavos: '12345', vencimento });
    expect(pub.status).toBe(201);

    const r = await etapaNoPainel(resp);
    expect(r).toMatchObject({ etapa: 'GUIA_DISPONIVEL', numero: 3, titulo: 'Guia disponível', acao: 'BAIXAR', dependeDeVoce: true });
    expect(r.proximoPasso).toMatch(/^Baixe a guia/);
    // Abrir/baixar não confirma; o botão "Confirmar recebimento" só aparece depois que a guia foi aberta
    expect((await dashboard(resp)).rotinas[0].podeConfirmar).toBe(false);
    await abrirEntregasDaRotina(resp, alfa.id, rotinaId);
    expect((await dashboard(resp)).rotinas[0].podeConfirmar).toBe(true);
    expect(await etapaNoPainel(resp)).toMatchObject({ etapa: 'GUIA_DISPONIVEL', dependeDeVoce: true });
    expect(await etapaNoPainel(fin)).toMatchObject({ etapa: 'GUIA_DISPONIVEL', acao: 'BAIXAR' });

    const ra = await etapaNoPainel(adm);
    expect(ra).toMatchObject({ etapa: 'GUIA_DISPONIVEL', acao: null, dependeDeVoce: false, proximoPasso: 'Quem recebe as guias na empresa já pode baixar a guia no portal.' });
    expect((await dashboard(adm)).rotinas[0].entregas).toHaveLength(0);

    expect((await dashboard(resp)).resumo.porEtapa).toMatchObject({ ESCRITORIO_TRABALHANDO: 0, GUIA_DISPONIVEL: 1 });
    expect((await resp.get('/api/cliente/empresas')).body.empresas[0].resumo).toMatchObject({ disponiveis: 1, emAndamento: 0 });
    for (const quem of [resp, fin, adm]) await semStatusInterno(quem);
  });

  it('recebimento confirmado: "Recebimento confirmado" (D357), ou ainda "Guia disponível" enquanto falta informar o pagamento', async () => {
    expect((await resp.post(`/api/cliente/empresas/${alfa.id}/rotinas/${rotinaId}/confirmar`)).status).toBe(200);
    const guia = await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: rotinaId, tipo: 'GUIA', canceladaEm: null } });
    const r = await etapaNoPainel(resp);
    if (guia.controlePagamento) {
      // Informar o pagamento é o que falta (confirmar o recebimento não é pagar)
      expect(r).toMatchObject({ etapa: 'GUIA_DISPONIVEL', situacao: 'Você confirmou o recebimento. Falta enviar o comprovante de pagamento da guia.' });
    } else {
      expect(r).toMatchObject({ etapa: 'CONCLUIDO', numero: 4, titulo: 'Recebimento confirmado', acao: null, dependeDeVoce: false });
    }
    expect((await dashboard(resp)).rotinas[0].podeConfirmar).toBe(false);
    for (const quem of [resp, fin, adm]) await semStatusInterno(quem);
    expect((await fiscal.get(`/api/interno/rotinas/${rotinaId}`)).body.status).toBe('RECEBIMENTO_CONFIRMADO');
  });

  it('empresa: IE e IM editáveis e listadas com o regime; regime no painel e no cabeçalho do cliente', async () => {
    const p = await admin.patch(`/api/interno/empresas/${alfa.id}`, { inscricaoEstadual: '12.345.678-9', inscricaoMunicipal: '' });
    expect(p.status).toBe(200);
    expect(await prisma.empresa.findUniqueOrThrow({ where: { id: alfa.id } })).toMatchObject({ inscricaoEstadual: '12.345.678-9', inscricaoMunicipal: null });

    const lista = await admin.get('/api/interno/empresas?busca=Etapas');
    expect(lista.status).toBe(200);
    expect(lista.body.itens.find((e: { id: string }) => e.id === alfa.id)).toMatchObject({ regime: 'SIMPLES_NACIONAL', inscricaoEstadual: '12.345.678-9', inscricaoMunicipal: null });
    const ficha = await admin.get(`/api/interno/empresas/${alfa.id}`);
    expect(ficha.body).toMatchObject({ regime: 'SIMPLES_NACIONAL', inscricaoEstadual: '12.345.678-9', inscricaoMunicipal: null, municipio: 'São Luís', uf: 'MA' });
    expect(ficha.body.responsavelFiscal).toMatchObject({ id: expect.any(String) });

    const painel = await admin.get(`/api/interno/painel?competencia=${COMPETENCIA}`);
    expect(painel.body.itens.find((l: { id: string }) => l.id === rotinaId).empresa.regime).toBe('SIMPLES_NACIONAL');

    expect((await resp.get(`/api/cliente/empresas/${alfa.id}`)).body.regime).toBe('SIMPLES_NACIONAL');
    expect((await resp.get('/api/cliente/empresas')).body.empresas[0].regime).toBe('SIMPLES_NACIONAL');
  });

  it('D554 — para a equipe, o que falta do cliente separa os obrigatórios dos opcionais', () => {
    const texto = (obrigatorios: number, opcionais: number) => textoFaltamPedidos({ obrigatorios, opcionais });
    expect([texto(0, 0), texto(1, 0), texto(2, 0), texto(1, 1), texto(2, 3), texto(0, 1), texto(0, 2)]).toEqual([
      '',
      'Falta 1 obrigatório',
      'Faltam 2 obrigatórios',
      'Falta 1 obrigatório (e 1 opcional)',
      'Faltam 2 obrigatórios (e 3 opcionais)',
      'Falta só 1 opcional',
      'Faltam só 2 opcionais',
    ]);
  });
});
