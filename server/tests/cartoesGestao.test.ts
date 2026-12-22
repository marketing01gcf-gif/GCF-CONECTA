import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D339 — na Gestão, o cartão "Para conferir" da Gestora conta ROTINAS e abre o Painel só para consulta, com
 * `?paraConferir=true`: o número do cartão é o total da lista. (D522: "Divergências críticas" saiu do sistema.)
 * D355 — conta todas as competências (`?competencia=todas`); os documentos da Conferência sem rotina vêm à parte.
 */
describe('D339 — cartões da Gestão que abrem o Painel filtrado', () => {
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  const ids: Record<string, string> = {};

  const rotinaDe = (empresaId: string, competencia: string) =>
    prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, competencia: { ano: Number(competencia.slice(0, 4)), mes: Number(competencia.slice(5)) } } });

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
    const alfa11 = await rotinaDe(alfa.id, '2026-11');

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
      ['', { paraConferir: 3, documentosSemRotina: 2 }],
      [`&responsavelId=${ids.ana}`, { paraConferir: 2, documentosSemRotina: 1 }],
      [`&responsavelId=${ids.bruno}`, { paraConferir: 1, documentosSemRotina: 0 }],
    ] as const) {
      const n = (await cartoes(gestor, `?competencia=2026-11${resp}`)).rotinasNoPainel;
      expect(n, resp).toEqual(esperado);
      for (const filtro of ['paraConferir'] as const) {
        expect(await totalPainel(gestor, `?competencia=todas&${filtro}=true${resp}`), filtro + resp).toBe(n[filtro]);
        // É a soma do que o Painel mostra em cada competência com o mesmo filtro
        const porCompetencia = [await totalPainel(gestor, `?competencia=2026-10&${filtro}=true${resp}`), await totalPainel(gestor, `?competencia=2026-11&${filtro}=true${resp}`)];
        expect(porCompetencia[0] + porCompetencia[1], filtro + resp).toBe(n[filtro]);
      }
    }
  });

  it('a lista traz as rotinas certas: guia ou documento aguardando conferência', async () => {
    const empresas = async (q: string) => ((await gestor.get(`/api/interno/painel?competencia=2026-11&${q}`)).body.itens as { empresa: { razaoSocial: string } }[]).map((i) => i.empresa.razaoSocial).sort();
    expect(await empresas('paraConferir=true')).toEqual(['Alfa da Ana', 'Beta do Bruno']);
  });

  it('para o Fiscal e o Administrador nada muda; o Fiscal continua na carteira dele e a Gestora segue sem as telas de operação', async () => {
    const doAdmin = await cartoes(admin, '?competencia=2026-11');
    expect(doAdmin.conferencia + doAdmin.guiasParaConferir).toBe(5);
    expect((await cartoes(ana, '?competencia=2026-11')).rotinasNoPainel).toBeNull();
    // O filtro novo no Painel respeita a carteira (D252)
    expect(((await bruno.get('/api/interno/painel?competencia=2026-11&paraConferir=true')).body.itens as { empresa: { razaoSocial: string } }[]).map((i) => i.empresa.razaoSocial)).toEqual(['Beta do Bruno']);
    for (const rota of ['conferencia', 'guias-importadas/contagem']) expect((await gestor.get(`/api/interno/${rota}`)).status, rota).toBe(403);
  });
});
