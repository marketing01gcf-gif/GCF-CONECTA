import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D339 — na Gestão, os cartões "Divergências críticas" e "Para conferir" da Gestora contam ROTINAS da competência e abrem
 * o Painel só para consulta, com `?divergenciaCritica=true` ou `?paraConferir=true`: o número do cartão é o total da lista.
 * O que a lista não mostra (outras competências e documentos da Conferência sem rotina) vem à parte.
 */
describe('D339 — cartões da Gestão que abrem o Painel filtrado', () => {
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  const ids: Record<string, string> = {};

  const rotinaDe = (empresaId: string, competencia: string) =>
    prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, competencia: { ano: Number(competencia.slice(0, 4)), mes: Number(competencia.slice(5)) } } });
  const divergencia = async (rotinaId: string, gravidade: 'CRITICA' | 'ATENCAO', status = 'ABERTA') => {
    const r = await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } });
    await prisma.divergencia.create({ data: { rotinaCompetenciaId: r.id, empresaId: r.empresaId, competenciaId: r.competenciaId, tipo: 'ENTREGA_ATRASADA', gravidade, status, mensagem: 'Teste' } });
  };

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
    Object.assign(ids, { alfa: alfa.id, gama: gama.id, beta: beta.id });
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');

    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    expect((await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [alfa.id, gama.id, beta.id] })).status).toBe(200);
    for (const c of ['2026-10', '2026-11']) expect((await admin.post('/api/interno/competencias/abrir', { competencia: c })).status).toBe(200);
    // A abertura já reavalia as rotinas (prazos de outubro vencidos geram divergência): o teste parte só das que cria
    await prisma.divergencia.deleteMany();

    // Divergências: duas críticas na mesma rotina contam uma rotina; Atenção e resolvida não contam
    const alfa11 = await rotinaDe(alfa.id, '2026-11');
    await divergencia(alfa11.id, 'CRITICA');
    await divergencia(alfa11.id, 'CRITICA');
    await divergencia((await rotinaDe(gama.id, '2026-11')).id, 'ATENCAO');
    await divergencia((await rotinaDe(gama.id, '2026-10')).id, 'CRITICA');
    await divergencia((await rotinaDe(beta.id, '2026-11')).id, 'CRITICA');
    await divergencia((await rotinaDe(beta.id, '2026-11')).id, 'CRITICA', 'RESOLVIDA');

    // Para conferir: guia importada (Alfa 11), documento ligado à rotina (Beta 11), guia em outra competência (Gama 10)
    const guia = (r: { id: string; empresaId: string; competenciaId: string }) =>
      prisma.entrega.create({ data: { rotinaCompetenciaId: r.id, empresaId: r.empresaId, competenciaId: r.competenciaId, tipo: 'GUIA', titulo: 'DAS importado', aguardandoConferencia: true, controlePagamento: false } });
    await guia(alfa11);
    await guia(await rotinaDe(gama.id, '2026-10'));
    const beta11 = await rotinaDe(beta.id, '2026-11');
    await prisma.itemConferencia.create({ data: { origem: 'DOCUMENTO', motivo: 'NAO_IDENTIFICADO', titulo: 'Extrato', mensagem: 'Teste', empresaId: beta.id, rotinaCompetenciaId: beta11.id } });
    // Documentos sem rotina: um da empresa da Ana, um sem empresa (não é de ninguém); um já vinculado não conta
    await prisma.itemConferencia.create({ data: { origem: 'DOCUMENTO', motivo: 'SEM_CORRESPONDENCIA', titulo: 'Extrato solto', mensagem: 'Teste', empresaId: alfa.id } });
    await prisma.itemConferencia.create({ data: { origem: 'DEMANDA', motivo: 'EMPRESA_NAO_ENCONTRADA', titulo: 'Sem empresa', mensagem: 'Teste' } });
    await prisma.itemConferencia.create({ data: { origem: 'DOCUMENTO', motivo: 'SEM_CORRESPONDENCIA', titulo: 'Já vinculado', mensagem: 'Teste', empresaId: alfa.id, status: 'VINCULADO' } });
  });

  const cartoes = async (quem: ClienteHttp, q: string) => (await quem.get(`/api/interno/visao-geral${q}`)).body.operacao.cartoes;
  const totalPainel = async (quem: ClienteHttp, q: string) => {
    const r = await quem.get(`/api/interno/painel${q}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.total as number;
  };

  it('o número do cartão é o total da lista do Painel, para o escritório e por responsável', async () => {
    for (const [resp, esperado] of [
      ['', { criticas: 2, criticasFora: 1, conferir: 2, conferirFora: 1, semRotina: 2 }],
      [`&responsavelId=${ids.ana}`, { criticas: 1, criticasFora: 1, conferir: 1, conferirFora: 1, semRotina: 1 }],
      [`&responsavelId=${ids.bruno}`, { criticas: 1, criticasFora: 0, conferir: 1, conferirFora: 0, semRotina: 0 }],
    ] as const) {
      const n = (await cartoes(gestor, `?competencia=2026-11${resp}`)).rotinasNoPainel;
      expect(n, resp).toEqual({
        divergenciaCritica: { naCompetencia: esperado.criticas, outrasCompetencias: esperado.criticasFora },
        paraConferir: { naCompetencia: esperado.conferir, outrasCompetencias: esperado.conferirFora, documentosSemRotina: esperado.semRotina },
      });
      expect(await totalPainel(gestor, `?competencia=2026-11&divergenciaCritica=true${resp}`), resp).toBe(n.divergenciaCritica.naCompetencia);
      expect(await totalPainel(gestor, `?competencia=2026-11&paraConferir=true${resp}`), resp).toBe(n.paraConferir.naCompetencia);
      // "Outras competências" é o que o Painel mostra nas outras competências com o mesmo filtro
      expect(await totalPainel(gestor, `?competencia=2026-10&divergenciaCritica=true${resp}`), resp).toBe(n.divergenciaCritica.outrasCompetencias);
      expect(await totalPainel(gestor, `?competencia=2026-10&paraConferir=true${resp}`), resp).toBe(n.paraConferir.outrasCompetencias);
    }
  });

  it('a lista traz as rotinas certas: crítica aberta, e guia ou documento aguardando conferência', async () => {
    const empresas = async (q: string) => ((await gestor.get(`/api/interno/painel?competencia=2026-11&${q}`)).body.itens as { empresa: { razaoSocial: string } }[]).map((i) => i.empresa.razaoSocial).sort();
    expect(await empresas('divergenciaCritica=true')).toEqual(['Alfa da Ana', 'Beta do Bruno']);
    expect(await empresas('paraConferir=true')).toEqual(['Alfa da Ana', 'Beta do Bruno']);
    // "Com divergência" (qualquer gravidade) continua igual: conta também a de Atenção
    expect(await empresas('comDivergencia=true')).toEqual(['Alfa da Ana', 'Beta do Bruno', 'Gama da Ana']);
  });

  it('para o Fiscal e o Administrador nada muda; o Fiscal continua na carteira dele e a Gestora segue sem as telas de operação', async () => {
    const doAdmin = await cartoes(admin, '?competencia=2026-11');
    expect(doAdmin.divergencias.CRITICA).toBe(4); // divergências (não rotinas) abertas, em todas as competências, como antes
    expect(doAdmin.conferencia + doAdmin.guiasParaConferir).toBe(5);
    expect((await cartoes(ana, '?competencia=2026-11')).rotinasNoPainel).toBeNull();
    // O filtro novo no Painel respeita a carteira (D252)
    expect(await totalPainel(ana, '?competencia=2026-11&divergenciaCritica=true')).toBe(1);
    expect(await totalPainel(bruno, '?competencia=2026-11&divergenciaCritica=true')).toBe(1);
    expect(((await bruno.get('/api/interno/painel?competencia=2026-11&paraConferir=true')).body.itens as { empresa: { razaoSocial: string } }[]).map((i) => i.empresa.razaoSocial)).toEqual(['Beta do Bruno']);
    for (const rota of ['divergencias', 'conferencia', 'guias-importadas/contagem']) expect((await gestor.get(`/api/interno/${rota}`)).status, rota).toBe(403);
  });
});
