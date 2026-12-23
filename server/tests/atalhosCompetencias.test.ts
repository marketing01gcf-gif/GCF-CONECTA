import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { executarAlertasDiarios } from '../src/jobs/alertas';
import { hoje, somarDias, somarMeses } from '../src/lib/datas';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D355 (achados A-11/C-9, C-10/E-24, CN1, V1 e V2 da auditoria) — os números de atalho contam TODAS as competências, e o
 * link abre o Painel com `competencia=todas` e a mesma regra: o número da tela é o total da lista que ele abre.
 */
describe('D355 — números de atalho contam todas as competências', () => {
  const agora = hoje();
  const chave = (meses: number) => {
    const c = somarMeses(agora.getUTCFullYear(), agora.getUTCMonth() + 1, meses);
    return `${c.ano}-${String(c.mes).padStart(2, '0')}`;
  };
  const ANTERIOR = chave(-2);
  const RECENTE = chave(-1);
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let semCompetencias: Record<string, unknown>;
  const ids: Record<string, string> = {};

  type Linha = { id: string; competencia: string; empresa: { razaoSocial: string } };
  const painel = async (quem: ClienteHttp, q: string) => {
    const r = await quem.get(`/api/interno/painel?porPagina=100&${q}`);
    expect(r.status, `${q} ${JSON.stringify(r.body)}`).toBe(200);
    return r.body as { competencia: unknown; todasCompetencias?: boolean; total: number; totalEmpresas?: number; itens: Linha[]; resumo: Record<string, unknown> & { porStatus: Record<string, number> } };
  };
  const total = async (quem: ClienteHttp, q: string) => (await painel(quem, q)).total;
  const cartoes = async (quem: ClienteHttp, q = '') => (await quem.get(`/api/interno/visao-geral${q}`)).body.operacao.cartoes;

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', nome: 'Administrador', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', nome: 'Gestora', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    ids.ana = (await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.bruno = (await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    const alfa = await criarEmpresa({ razaoSocial: 'Alfa da Ana', responsavelFiscalId: ids.ana });
    const gama = await criarEmpresa({ razaoSocial: 'Gama da Ana', responsavelFiscalId: ids.ana });
    const beta = await criarEmpresa({ razaoSocial: 'Beta do Bruno', responsavelFiscalId: ids.bruno });
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
    semCompetencias = (await gestor.get('/api/interno/painel?competencia=todas')).body;

    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    expect((await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [alfa.id, gama.id, beta.id] })).status).toBe(200);
    for (const c of [ANTERIOR, RECENTE]) expect((await admin.post('/api/interno/competencias/abrir', { competencia: c })).status).toBe(200);

    /** Datas em dias a partir de hoje; `recomendada` só para as que contam em "Perto da data recomendada". */
    const ajustar = async (nome: string, empresaId: string, competencia: string, status: string, prazo: number, vencimento: number, recomendada?: number) => {
      const [ano, mes] = competencia.split('-').map(Number);
      const r = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, competencia: { ano, mes } } });
      ids[nome] = r.id;
      await prisma.rotinaCompetencia.update({
        where: { id: r.id },
        data: { status, prazoInterno: somarDias(agora, prazo), vencimentoFiscal: somarDias(agora, vencimento), dataRecomendada: recomendada === undefined ? null : somarDias(agora, recomendada) },
      });
      return r;
    };
    const alfaAnterior = await ajustar('alfaAnterior', alfa.id, ANTERIOR, 'AGUARDANDO_CLIENTE', -5, -1, -3);
    const alfaRecente = await ajustar('alfaRecente', alfa.id, RECENTE, 'EM_ANDAMENTO', -1, 0); // atrasada, com vencimento hoje
    await ajustar('gamaAnterior', gama.id, ANTERIOR, 'AGUARDANDO_CLIENTE', 0, 5); //                vence hoje
    await ajustar('gamaRecente', gama.id, RECENTE, 'EM_ANDAMENTO', 2, 9, 1); //                     próximos 3 dias
    await ajustar('betaAnterior', beta.id, ANTERIOR, 'AGUARDANDO_CLIENTE', 3, 3);
    await ajustar('betaRecente', beta.id, RECENTE, 'AGUARDANDO_CLIENTE', 30, 40, 1);

    // Para conferir: uma guia importada na competência anterior e um documento ainda sem rotina
    await prisma.entrega.create({ data: { rotinaCompetenciaId: alfaAnterior.id, empresaId: alfa.id, competenciaId: alfaAnterior.competenciaId, tipo: 'GUIA', titulo: 'DAS importado', aguardandoConferencia: true, controlePagamento: false } });
    await prisma.itemConferencia.create({ data: { origem: 'DOCUMENTO', motivo: 'SEM_CORRESPONDENCIA', titulo: 'Extrato solto', mensagem: 'Teste', empresaId: alfa.id } });
  });

  it('competencia=todas lista as rotinas de todas as competências; os cartões somam as duas', async () => {
    const todas = await painel(gestor, 'competencia=todas');
    expect(todas).toMatchObject({ competencia: null, todasCompetencias: true, total: 6 });
    expect(new Set(todas.itens.map((i) => i.competencia)).size).toBe(2);
    const [a, r] = [await painel(gestor, `competencia=${ANTERIOR}`), await painel(gestor, `competencia=${RECENTE}`)];
    for (const k of ['rotinas', 'atrasadasCliente', 'atrasadasInterno', 'novosArquivos', 'prontosParaEnvio', 'documentoNaoLocalizado', 'proximasDaRecomendada', 'naoLidasCliente'])
      expect(todas.resumo[k], k).toBe((a.resumo[k] as number) + (r.resumo[k] as number));
    for (const s of ['AGUARDANDO_CLIENTE', 'EM_ANDAMENTO']) expect(todas.resumo.porStatus[s], s).toBe((a.resumo.porStatus[s] ?? 0) + (r.resumo.porStatus[s] ?? 0));
    // Agrupado: a mesma empresa aparece uma vez, com as rotinas das duas competências
    expect(await painel(gestor, 'competencia=todas&agrupar=true&ordenar=urgencia')).toMatchObject({ total: 6, totalEmpresas: 3 });
    expect(todas.resumo.empresas).toBe(3);
  });

  it('sem escolher a competência, o Painel continua na mais recente; valor inválido é recusado', async () => {
    const padrao = await painel(gestor, '');
    expect(padrao.total).toBe(3);
    expect(padrao.todasCompetencias).toBeUndefined();
    expect((await gestor.get('/api/interno/painel?competencia=qualquer')).status).toBe(400);
    // A reconciliação é de UMA competência
    expect((await gestor.get('/api/interno/painel?competencia=todas&reconciliacao=ESPERADAS')).status).toBe(400);
    // Antes de abrir a primeira competência, "todas" também não quebra
    expect(semCompetencias).toMatchObject({ competencia: null, resumo: null, total: 0 });
    expect(semCompetencias.todasCompetencias).toBeUndefined();
  });

  it('Minhas atividades: "Aguardando o cliente" é o total do link (A-11/C-9), sempre na própria carteira', async () => {
    for (const [quem, esperado] of [[ana, 2], [bruno, 2]] as const) {
      expect((await quem.get('/api/interno/minha-carteira')).body.aguardandoCliente.total).toBe(esperado);
      expect(await total(quem, 'competencia=todas&aguardandoCliente=true&minhaCarteira=true')).toBe(esperado);
    }
    // Isolamento da carteira (D252): "todas" não abre a carteira dos outros
    expect((await painel(ana, 'competencia=todas')).itens.map((i) => i.empresa.razaoSocial).sort()).toEqual(['Alfa da Ana', 'Alfa da Ana', 'Gama da Ana', 'Gama da Ana']);
    expect(await total(ana, `competencia=todas&responsavelId=${ids.bruno}`)).toBe(4);
  });

  it('D517 — avisos do menu: o número de cada tela, só da carteira do Fiscal; a Gestora e o cliente não têm', async () => {
    const menu = async (quem: ClienteHttp) => (await quem.get('/api/interno/pendencias-menu')).body;
    await criarUsuario({ email: 'supervisora@gcf.test', nome: 'Supervisora', tipo: 'INTERNO', perfilInterno: 'SUPERVISOR' });
    const supervisora = await logar('supervisora@gcf.test');
    expect(await menu(ana)).toEqual({ atrasadas: 2, guiasVencidas: 0, comprovantes: 0, conferencia: 0, documentos: 0, acessos: 0 });
    expect(await menu(bruno)).toEqual({ atrasadas: 0, guiasVencidas: 0, comprovantes: 0, conferencia: 0, documentos: 0, acessos: 0 });
    expect(await menu(supervisora)).toMatchObject({ atrasadas: 2, conferencia: 2 });
    expect(await menu(gestor)).toEqual({ atrasadas: 0, guiasVencidas: 0, comprovantes: 0, conferencia: 0, documentos: 0, acessos: 0 });
    // Os mesmos números das telas
    expect((await painel(ana, 'competencia=todas&faixa=ATRASADAS')).total).toBe(2);
    expect((await supervisora.get('/api/interno/conferencia')).body.total + (await supervisora.get('/api/interno/guias-importadas/contagem')).body.total).toBe(2);
    // Pedido de acesso de cliente: só quem aprova
    const cliente = await criarUsuario({ email: 'pede@cliente.test' });
    const { id: empresaId, cnpj } = await prisma.empresa.findFirstOrThrow();
    await prisma.vinculoUsuarioEmpresa.create({ data: { usuarioId: cliente.id, empresaId, cnpj, origem: 'SOLICITACAO', perfil: 'RESPONSAVEL', status: 'SOLICITADO' } });
    expect((await menu(admin)).acessos).toBe(1);
    expect((await menu(supervisora)).acessos).toBe(0);
    expect((await (await logar('pede@cliente.test')).get('/api/interno/pendencias-menu')).status).toBe(403);
    await prisma.vinculoUsuarioEmpresa.deleteMany();
  });

  it('Gestão: cada contador da faixa é o total do Painel com a mesma faixa (CN1)', async () => {
    const esperado = { ATRASADAS: ['alfaAnterior', 'alfaRecente'], HOJE: ['gamaAnterior'], PROXIMOS_3: ['gamaRecente', 'betaAnterior'] };
    for (const resp of ['', `&responsavelId=${ids.ana}`]) {
      const v = (await gestor.get(`/api/interno/vencimentos?escopo=escritorio${resp}`)).body;
      for (const faixa of ['ATRASADAS', 'HOJE', 'PROXIMOS_3'] as const) {
        const p = await painel(gestor, `competencia=todas&faixa=${faixa}${resp}`);
        expect(p.total, faixa + resp).toBe(v.contadores[faixa]);
        if (!resp) expect(p.itens.map((i) => i.id).sort(), faixa).toEqual(esperado[faixa].map((n) => ids[n]).sort());
      }
      // Sem faixa escolhida, a lista da Gestão é "Atrasadas e vencendo em até 3 dias"
      expect(await total(gestor, `competencia=todas&faixa=TODAS${resp}`), resp).toBe(v.total);
    }
    expect((await gestor.get('/api/interno/painel?faixa=OUTRA')).status).toBe(400);
  });

  it('Gestão: "Perto da data recomendada" é o total do link (V1)', async () => {
    for (const [resp, esperado] of [['', 3], [`responsavelId=${ids.ana}`, 2]] as const) {
      expect((await cartoes(gestor, `?${resp}`)).proximasDaRecomendada, resp).toBe(esperado);
      expect(await total(gestor, `competencia=todas&proximasDaRecomendada=true&${resp}`), resp).toBe(esperado);
    }
  });

  it('Gestão da Gestora: "Para conferir" conta as rotinas de todas as competências (V2)', async () => {
    for (const [resp, esperado] of [
      ['', { paraConferir: 1, documentosSemRotina: 1 }],
      [`responsavelId=${ids.ana}`, { paraConferir: 1, documentosSemRotina: 1 }],
      [`responsavelId=${ids.bruno}`, { paraConferir: 0, documentosSemRotina: 0 }],
    ] as const) {
      // A competência escolhida na tela não muda estes números
      for (const comp of ['', `competencia=${RECENTE}&`, `competencia=${ANTERIOR}&`]) expect((await cartoes(gestor, `?${comp}${resp}`)).rotinasNoPainel, comp + resp).toEqual(esperado);
      for (const filtro of ['paraConferir'] as const) expect(await total(gestor, `competencia=todas&${filtro}=true&${resp}`), filtro + resp).toBe(esperado[filtro]);
    }
  });

  it('avisos diários de atraso, prazo e data recomendada abrem o Painel com todas as competências (C-10/E-24)', async () => {
    await executarAlertasDiarios(agora);
    const aviso = (tipo: string, usuarioId: string) => prisma.notificacao.findFirstOrThrow({ where: { tipo, usuarioId }, orderBy: { criadoEm: 'desc' } });
    const abrir = async (link: string) => {
      const url = new URL(link, 'http://localhost');
      expect(url.pathname).toBe('/interno/painel');
      expect(url.searchParams.get('competencia'), link).toBe('todas');
      return (await painel(ana, url.searchParams.toString())).itens.map((i) => i.id).sort();
    };
    const lista = (...nomes: string[]) => nomes.map((n) => ids[n]).sort();
    const atraso = await aviso('ROTINA_ATRASADA', ids.ana);
    expect(atraso.titulo).toContain('2 rotina(s)');
    expect(await abrir(atraso.link!)).toEqual(lista('alfaAnterior', 'alfaRecente'));
    const prazo = await abrir((await aviso('PRAZO_INTERNO_PROXIMO', ids.ana)).link!);
    for (const id of lista('gamaAnterior', 'gamaRecente')) expect(prazo).toContain(id);
    expect(await abrir((await aviso('DATA_RECOMENDADA', ids.ana)).link!)).toEqual(lista('alfaAnterior', 'gamaRecente'));
  });
});
