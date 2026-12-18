import { beforeAll, describe, expect, it } from 'vitest';
import type { Prisma } from '@prisma/client';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Item 4 (tributação) — "Documentos por tributação" (GET /api/interno/documentos/por-tributacao) e o filtro
 * "Tributação" (parâmetro `regime`) da fila de Análise de documentos. Dados SINTÉTICOS.
 *
 * Cenário: Ana e Bruno são Fiscais.
 * - Simples da Ana (Simples Nacional), MEI da Ana (MEI) e Presumido da Ana (Lucro Presumido): carteira da Ana.
 * - Simples do Bruno (Simples Nacional) e Real do Bruno (Lucro Real): carteira do Bruno.
 * - Mista do Bruno (Simples Nacional): empresa do Bruno, mas a Ana responde pelo Parcelamento dela. Para a Ana entram
 *   a empresa e o Parcelamento; o DAS do Bruno (e os documentos dele) ficam de fora — a mesma regra do Painel e da fila.
 * Competências 10/2026 (tudo recebido) e 11/2026 (situações variadas, abaixo).
 */

type Documento = { tipoDocumentoId: string; nome: string; empresas: number; pendentes: number; emAnalise: number; recebidos: number; recebidosForaPortal: number };
type Tributacao = {
  regime: string;
  rotulo: string;
  empresas: number;
  rotinas: { tipoRotinaId: string; nome: string; empresas: number }[];
  documentos: Documento[];
  totais: { pendentes: number; emAnalise: number; recebidos: number };
};
type Resposta = { competencia: { chave: string; rotulo: string } | null; tributacoes: Tributacao[] };

/** Visão sem os ids (para comparar com o esperado). */
function resumo(r: Resposta) {
  return r.tributacoes.map((t) => ({
    regime: t.regime,
    rotulo: t.rotulo,
    empresas: t.empresas,
    rotinas: t.rotinas.map((x) => [x.nome, x.empresas]),
    documentos: t.documentos.map((d) => [d.nome, d.empresas, d.pendentes, d.emAnalise, d.recebidos, d.recebidosForaPortal]),
    totais: t.totais,
  }));
}

const DAS = 'Simples Nacional / DAS';
const EXTRATOS = 'Extratos bancários';
const FATURAMENTO = 'Relatório de faturamento';
const NF_ENTRADA = 'Notas fiscais de entrada (XML)';
const NF_SAIDA = 'Notas fiscais de saída (XML)';
const NF_SERVICO = 'Notas fiscais de serviço';

describe('Documentos por tributação e filtro "Tributação" da fila', () => {
  let admin: ClienteHttp;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  const ids: Record<string, string> = {};

  /** Empresas que nunca entram em nenhuma contagem da Ana. */
  const doBruno = () => [ids.simplesBruno, ids.realBruno];

  async function pedido(empresaId: string, mes: number, titulo: string) {
    return prisma.solicitacaoDocumento.findFirstOrThrow({ where: { empresaId, titulo, rotinaCompetencia: { competencia: { ano: 2026, mes } } } });
  }
  async function marcar(empresaId: string, titulo: string, dados: Prisma.SolicitacaoDocumentoUpdateInput) {
    const s = await pedido(empresaId, 11, titulo);
    await prisma.solicitacaoDocumento.update({ where: { id: s.id }, data: dados });
  }
  const emAnalise = () => ({ status: 'EM_ANALISE', primeiroEnvioEm: new Date(), ultimoEnvioEm: new Date() });

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestora@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const uBruno = await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });

    const simplesAna = await criarEmpresa({ razaoSocial: 'Simples da Ana', regime: 'SIMPLES_NACIONAL', responsavelFiscalId: uAna.id });
    const meiAna = await criarEmpresa({ razaoSocial: 'MEI da Ana', regime: 'MEI', responsavelFiscalId: uAna.id });
    const presumidoAna = await criarEmpresa({ razaoSocial: 'Presumido da Ana', regime: 'LUCRO_PRESUMIDO', responsavelFiscalId: uAna.id });
    const simplesBruno = await criarEmpresa({ razaoSocial: 'Simples do Bruno', regime: 'SIMPLES_NACIONAL', responsavelFiscalId: uBruno.id });
    const realBruno = await criarEmpresa({ razaoSocial: 'Real do Bruno', regime: 'LUCRO_REAL', responsavelFiscalId: uBruno.id });
    const mista = await criarEmpresa({ razaoSocial: 'Mista do Bruno', regime: 'SIMPLES_NACIONAL', responsavelFiscalId: uBruno.id });
    Object.assign(ids, { simplesAna: simplesAna.id, meiAna: meiAna.id, presumidoAna: presumidoAna.id, simplesBruno: simplesBruno.id, realBruno: realBruno.id, mista: mista.id });
    // Cliente da Simples do Bruno: a rota é só da equipe
    const cliente = await criarUsuario({ email: 'cliente@simples-bruno.test' });
    await vincular(cliente.id, simplesBruno);

    admin = await logar('admin@gcf.test');
    const tipo = (codigo: string) => prisma.tipoRotina.findUniqueOrThrow({ where: { codigo } });
    const [das, icms, iss, parc] = await Promise.all([tipo('SIMPLES_DAS'), tipo('ICMS'), tipo('ISS'), tipo('PARCELAMENTO')]);
    expect((await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [simplesAna.id, meiAna.id, simplesBruno.id, mista.id] })).status).toBe(200);
    expect((await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: icms.id, empresaIds: [presumidoAna.id, realBruno.id] })).status).toBe(200);
    expect((await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: iss.id, empresaIds: [presumidoAna.id] })).status).toBe(200);
    expect((await admin.post(`/api/interno/empresas/${mista.id}/rotinas`, { tipoRotinaId: parc.id, responsavelId: uAna.id })).status).toBe(201);
    for (const competencia of ['2026-10', '2026-11']) expect((await admin.post('/api/interno/competencias/abrir', { competencia })).status).toBe(200);

    // 10/2026: tudo recebido
    const outubro = await prisma.competencia.findUniqueOrThrow({ where: { ano_mes: { ano: 2026, mes: 10 } } });
    await prisma.solicitacaoDocumento.updateMany({ where: { competenciaId: outubro.id }, data: { status: 'ACEITO', analisadoEm: new Date() } });

    // 11/2026: situações variadas
    await marcar(simplesAna.id, EXTRATOS, emAnalise());
    await marcar(simplesAna.id, FATURAMENTO, { status: 'ACEITO', recebidoForaPortal: true, analisadoEm: new Date() });
    await marcar(simplesBruno.id, EXTRATOS, { status: 'ACEITO', analisadoEm: new Date() });
    await marcar(simplesBruno.id, FATURAMENTO, { status: 'COMPLEMENTO_SOLICITADO', motivoRecusa: 'Falta a filial.' });
    await marcar(presumidoAna.id, NF_ENTRADA, emAnalise());
    await marcar(presumidoAna.id, NF_SAIDA, { status: 'ACEITO', analisadoEm: new Date() });
    await marcar(realBruno.id, NF_SAIDA, emAnalise());
    // Envio avulso do cliente da Simples da Ana (em análise, como na fila)
    const outro = await prisma.tipoDocumento.findUniqueOrThrow({ where: { nome: 'Outro documento' } });
    const rcAna = await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: simplesAna.id, tipoRotinaId: das.id, competencia: { ano: 2026, mes: 11 } } });
    await prisma.solicitacaoDocumento.create({
      data: { rotinaCompetenciaId: rcAna.id, empresaId: simplesAna.id, competenciaId: rcAna.competenciaId, tipoDocumentoId: outro.id, titulo: 'Contrato de locação', obrigatorio: false, avulsa: true, origem: 'CLIENTE', ...emAnalise() },
    });

    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
  });

  it('Administrador: cada tributação com empresas, rotinas configuradas e documentos da competência (padrão: a mais recente)', async () => {
    const r = await admin.get('/api/interno/documentos/por-tributacao');
    expect(r.status).toBe(200);
    expect(r.body.competencia).toEqual({ chave: '2026-11', rotulo: '11/2026' });
    // Na ordem de REGIMES (Simples, Presumido, Real, MEI); por documento: [nome, empresas, pendentes, em análise, recebidos, fora do portal]
    expect(resumo(r.body)).toEqual([
      {
        regime: 'SIMPLES_NACIONAL',
        rotulo: 'Simples Nacional',
        empresas: 3,
        rotinas: [[DAS, 3], ['Parcelamento', 1]],
        documentos: [
          [EXTRATOS, 3, 1, 1, 1, 0],
          [FATURAMENTO, 3, 2, 0, 1, 1],
          ['Outro documento', 1, 0, 1, 0, 0],
        ],
        totais: { pendentes: 3, emAnalise: 2, recebidos: 2 },
      },
      {
        regime: 'LUCRO_PRESUMIDO',
        rotulo: 'Lucro Presumido',
        empresas: 1,
        rotinas: [['ICMS', 1], ['ISS', 1]],
        documentos: [
          [NF_ENTRADA, 1, 0, 1, 0, 0],
          [NF_SAIDA, 1, 0, 0, 1, 0],
          [NF_SERVICO, 1, 1, 0, 0, 0],
        ],
        totais: { pendentes: 1, emAnalise: 1, recebidos: 1 },
      },
      {
        regime: 'LUCRO_REAL',
        rotulo: 'Lucro Real',
        empresas: 1,
        rotinas: [['ICMS', 1]],
        documentos: [
          [NF_ENTRADA, 1, 1, 0, 0, 0],
          [NF_SAIDA, 1, 0, 1, 0, 0],
        ],
        totais: { pendentes: 1, emAnalise: 1, recebidos: 0 },
      },
      {
        regime: 'MEI',
        rotulo: 'MEI',
        empresas: 1,
        rotinas: [[DAS, 1]],
        documentos: [
          [EXTRATOS, 1, 1, 0, 0, 0],
          [FATURAMENTO, 1, 1, 0, 0, 0],
        ],
        totais: { pendentes: 2, emAnalise: 0, recebidos: 0 },
      },
    ]);
    // O padrão é a competência mais recente: o mesmo que pedir 11/2026
    const novembro = await admin.get('/api/interno/documentos/por-tributacao?competencia=2026-11');
    expect(novembro.body).toEqual(r.body);
  });

  it('Fiscal: só a carteira dela — empresa de outra carteira não entra em nenhuma contagem', async () => {
    const r = await ana.get('/api/interno/documentos/por-tributacao?competencia=2026-11');
    expect(r.status).toBe(200);
    // Sem Lucro Real (só o Bruno tem); no Simples, a Simples da Ana e a Mista (pelo Parcelamento dela). Os pedidos do
    // DAS do Bruno (Simples do Bruno e Mista) ficam de fora: nenhum pendente nem recebido dele aparece.
    expect(resumo(r.body)).toEqual([
      {
        regime: 'SIMPLES_NACIONAL',
        rotulo: 'Simples Nacional',
        empresas: 2,
        rotinas: [[DAS, 1], ['Parcelamento', 1]],
        documentos: [
          [EXTRATOS, 1, 0, 1, 0, 0],
          ['Outro documento', 1, 0, 1, 0, 0],
          [FATURAMENTO, 1, 0, 0, 1, 1],
        ],
        totais: { pendentes: 0, emAnalise: 2, recebidos: 1 },
      },
      {
        regime: 'LUCRO_PRESUMIDO',
        rotulo: 'Lucro Presumido',
        empresas: 1,
        rotinas: [['ICMS', 1], ['ISS', 1]],
        documentos: [
          [NF_ENTRADA, 1, 0, 1, 0, 0],
          [NF_SAIDA, 1, 0, 0, 1, 0],
          [NF_SERVICO, 1, 1, 0, 0, 0],
        ],
        totais: { pendentes: 1, emAnalise: 1, recebidos: 1 },
      },
      {
        regime: 'MEI',
        rotulo: 'MEI',
        empresas: 1,
        rotinas: [[DAS, 1]],
        documentos: [
          [EXTRATOS, 1, 1, 0, 0, 0],
          [FATURAMENTO, 1, 1, 0, 0, 0],
        ],
        totais: { pendentes: 2, emAnalise: 0, recebidos: 0 },
      },
    ]);
    const texto = JSON.stringify(r.body);
    for (const id of doBruno()) expect(texto).not.toContain(id);

    // O Bruno, do outro lado: o Simples dele e o Lucro Real, sem nada da Ana. A Mista é empresa dele, então entra
    // inteira (o DAS e também o Parcelamento que a Ana faz) — a mesma regra do Painel
    const b = await bruno.get('/api/interno/documentos/por-tributacao?competencia=2026-11');
    expect(b.body.tributacoes.map((t: Tributacao) => [t.regime, t.empresas])).toEqual([['SIMPLES_NACIONAL', 2], ['LUCRO_REAL', 1]]);
    expect(b.body.tributacoes[0].rotinas.map((x: { nome: string; empresas: number }) => [x.nome, x.empresas])).toEqual([[DAS, 2], ['Parcelamento', 1]]);
    expect(b.body.tributacoes[0].documentos.map((d: Documento) => [d.nome, d.empresas, d.pendentes, d.emAnalise, d.recebidos])).toEqual([
      [EXTRATOS, 2, 1, 0, 1],
      [FATURAMENTO, 2, 2, 0, 0],
    ]);
    const textoBruno = JSON.stringify(b.body);
    for (const id of [ids.simplesAna, ids.meiAna, ids.presumidoAna]) expect(textoBruno).not.toContain(id);
  });

  it('o número de empresas é o do Painel com ?regime= e o "em análise" é o da fila com ?regime= (mesmo recorte)', async () => {
    for (const quem of [admin, ana, bruno]) {
      const r = await quem.get('/api/interno/documentos/por-tributacao?competencia=2026-11');
      expect(r.body.tributacoes.length).toBeGreaterThan(0);
      for (const t of r.body.tributacoes as Tributacao[]) {
        const painel = await quem.get(`/api/interno/painel?competencia=2026-11&regime=${t.regime}&porPagina=1`);
        expect(painel.status).toBe(200);
        expect(painel.body.resumo.empresas, t.regime).toBe(t.empresas);
        const fila = await quem.get(`/api/interno/documentos/fila?competencia=2026-11&regime=${t.regime}&porPagina=100`);
        expect(fila.status).toBe(200);
        expect(fila.body.total, t.regime).toBe(t.totais.emAnalise);
      }
    }
  });

  it('parâmetro competência: 10/2026 tem tudo recebido; competência inválida dá 400; sem competência aberta, lista vazia', async () => {
    const r = await admin.get('/api/interno/documentos/por-tributacao?competencia=2026-10');
    expect(r.status).toBe(200);
    expect(r.body.competencia).toEqual({ chave: '2026-10', rotulo: '10/2026' });
    expect(r.body.tributacoes.map((t: Tributacao) => [t.regime, t.empresas])).toEqual([['SIMPLES_NACIONAL', 3], ['LUCRO_PRESUMIDO', 1], ['LUCRO_REAL', 1], ['MEI', 1]]);
    for (const t of r.body.tributacoes as Tributacao[]) {
      expect(t.totais.pendentes, t.regime).toBe(0);
      expect(t.totais.emAnalise, t.regime).toBe(0);
      expect(t.totais.recebidos, t.regime).toBe(t.documentos.reduce((s, d) => s + d.empresas, 0));
    }
    // O Fiscal, em 10/2026, continua só com a carteira dela
    const a = await ana.get('/api/interno/documentos/por-tributacao?competencia=2026-10');
    expect(a.body.tributacoes.map((t: Tributacao) => [t.regime, t.empresas])).toEqual([['SIMPLES_NACIONAL', 2], ['LUCRO_PRESUMIDO', 1], ['MEI', 1]]);

    expect((await admin.get('/api/interno/documentos/por-tributacao?competencia=2026-13')).status).toBe(400);
    expect((await admin.get('/api/interno/documentos/por-tributacao?competencia=novembro')).status).toBe(400);
    const vazia = await admin.get('/api/interno/documentos/por-tributacao?competencia=2027-05');
    expect(vazia.status).toBe(200);
    expect(vazia.body).toEqual({ competencia: null, tributacoes: [] });
  });

  it('D358: na Gestão, o Gestor e o Administrador veem os mesmos números; com um responsável, só o que é dele; Fiscal e cliente não entram', async () => {
    const naGestao = '/api/interno/visao-geral/documentos-por-tributacao';
    const daAnalise = (await admin.get('/api/interno/documentos/por-tributacao?competencia=2026-11')).body;
    const gestora = await logar('gestora@gcf.test');
    for (const quem of [admin, gestora]) {
      const r = await quem.get(`${naGestao}?competencia=2026-11`);
      expect(r.status).toBe(200);
      expect(r.body).toEqual(daAnalise);
      // Sem competência, a mais recente (a mesma da Gestão)
      expect((await quem.get(naGestao)).body).toEqual(daAnalise);
    }
    // O filtro "Responsável" da Gestão (D317): quem responde pela rotina, a mesma regra do Painel que o número abre
    for (const email of ['ana@gcf.test', 'bruno@gcf.test']) {
      const { id } = await prisma.usuario.findUniqueOrThrow({ where: { email } });
      const r = await gestora.get(`${naGestao}?competencia=2026-11&responsavelId=${id}`);
      expect(r.status).toBe(200);
      expect(r.body.tributacoes.length).toBeGreaterThan(0);
      for (const t of r.body.tributacoes as Tributacao[]) {
        const painel = (await gestora.get(`/api/interno/painel?competencia=2026-11&regime=${t.regime}&responsavelId=${id}&porPagina=1`)).body;
        expect(t.empresas, `${email} ${t.regime}`).toBe(painel.resumo.empresas);
      }
      // Só o que é dela: a Ana não tem empresa de Lucro Real, que é do Bruno
      if (email === 'ana@gcf.test') expect(r.body).toEqual((await ana.get('/api/interno/documentos/por-tributacao?competencia=2026-11')).body);
      expect((r.body.tributacoes as Tributacao[]).some((t) => t.regime === 'LUCRO_REAL'), email).toBe(email === 'bruno@gcf.test');
    }
    expect((await gestora.get(`${naGestao}?competencia=2026-13`)).status).toBe(400);
    expect((await gestora.get(`${naGestao}?competencia=2027-05`)).body).toEqual({ competencia: null, tributacoes: [] });
    // É da Gestão: o Fiscal não vê o escritório, e a Análise de documentos continua fechada para o Gestor (D320)
    expect((await ana.get(naGestao)).status).toBe(403);
    expect((await (await logar('cliente@simples-bruno.test')).get(naGestao)).status).toBe(403);
    expect((await new ClienteHttp().get(naGestao)).status).toBe(401);
    expect((await gestora.get('/api/interno/documentos/por-tributacao')).status).toBe(403);
  });

  it('a rota é só da equipe: cliente recebe 403 e quem não entrou, 401', async () => {
    const cliente = await logar('cliente@simples-bruno.test');
    expect((await cliente.get('/api/interno/documentos/por-tributacao')).status).toBe(403);
    expect((await new ClienteHttp().get('/api/interno/documentos/por-tributacao')).status).toBe(401);
  });

  it('fila com ?regime=: só a tributação pedida e, para o Fiscal, só a carteira dele', async () => {
    type ItemFila = { id: string; titulo: string; empresa: { id: string; razaoSocial: string; cnpj: string; regime: string } };
    const fila = async (quem: ClienteHttp, extra = '') => {
      const r = await quem.get(`/api/interno/documentos/fila?porPagina=100${extra}`);
      expect(r.status).toBe(200);
      return r.body as { itens: ItemFila[]; total: number };
    };
    // Administrador: cada tributação só com as empresas dela (o item traz a tributação da empresa)
    const simples = await fila(admin, '&regime=SIMPLES_NACIONAL');
    expect(simples.itens.map((i) => i.titulo).sort()).toEqual(['Contrato de locação', EXTRATOS]);
    expect(simples.itens.every((i) => i.empresa.regime === 'SIMPLES_NACIONAL' && i.empresa.id === ids.simplesAna)).toBe(true);
    const real = await fila(admin, '&regime=LUCRO_REAL');
    expect(real.itens.map((i) => [i.empresa.id, i.titulo])).toEqual([[ids.realBruno, NF_SAIDA]]);
    expect(real.itens[0].empresa.regime).toBe('LUCRO_REAL');
    expect((await fila(admin, '&regime=MEI')).total).toBe(0);
    expect((await fila(admin)).total).toBe(4);

    // Fiscal: a tributação pedida, só da carteira dela (o Lucro Real do Bruno não aparece nem pedindo)
    expect((await fila(ana, '&regime=LUCRO_REAL')).total).toBe(0);
    const presumido = await fila(ana, '&regime=LUCRO_PRESUMIDO');
    expect(presumido.itens.map((i) => [i.empresa.id, i.titulo])).toEqual([[ids.presumidoAna, NF_ENTRADA]]);
    const todasDela = await fila(ana, '&minhaCarteira=false');
    expect(todasDela.total).toBe(3);
    const texto = JSON.stringify(todasDela);
    for (const id of doBruno()) expect(texto).not.toContain(id);
    // E o Bruno, pedindo o Simples, não vê os da Ana
    expect((await fila(bruno, '&regime=SIMPLES_NACIONAL')).total).toBe(0);

    // Tributação fora da lista: 400 (o parâmetro continua `regime`, como no Painel e em Empresas)
    expect((await admin.get('/api/interno/documentos/fila?regime=SIMPLES')).status).toBe(400);
  });
});
