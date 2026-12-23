import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * D340 — redesenho da Análise de documentos: só apresentação. O que a tela nova lê da API:
 * - a fila traz o número da empresa ("474 · Empresa Alfa") e, no documento reenviado depois de um pedido de
 *   complemento, o motivo daquele pedido (etiqueta "complemento"); a ordem é a de quem espera há mais tempo;
 * - "Por tributação": os totais de cada tributação são a soma dos documentos, e o "em análise" de cada uma é o total
 *   da fila com a mesma tributação e competência (os números de hoje, sem mudança);
 * - o Fiscal só vê a carteira dele; a Gestora continua sem acesso (D319).
 * Dados SINTÉTICOS. Ana (Fiscal): Alfa (Simples) e Gama (Lucro Presumido). Bruno (Fiscal): Beta (Simples).
 */

type ItemFila = {
  id: string;
  titulo: string;
  ultimoEnvioEm: string;
  motivoComplemento: string | null;
  tipoDocumento: string | null;
  empresa: { id: string; numero: string | null; razaoSocial: string; grupo: { numero: number | null; nome: string } | null };
  arquivos: { id: string; substituido: boolean }[];
};
type Tributacao = {
  regime: string;
  documentos: { pendentes: number; emAnalise: number; recebidos: number }[];
  totais: { pendentes: number; emAnalise: number; recebidos: number };
};

const MOTIVO = 'Falta o extrato da conta poupança.';
const DIA = 86_400_000;

describe('Análise de documentos (D340): o que a tela nova lê da API', () => {
  let admin: ClienteHttp;
  let ana: ClienteHttp;
  let gestora: ClienteHttp;
  const ids: Record<string, string> = {};
  let envios = 0;
  /** Um PDF diferente a cada envio (o mesmo arquivo repetido é recusado). */
  const pdf = () => Buffer.concat([PDF, Buffer.from(`\n% envio ${++envios}`)]);

  async function extratos(empresaId: string) {
    return prisma.solicitacaoDocumento.findFirstOrThrow({ where: { empresaId, titulo: 'Extratos bancários' } });
  }

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestora@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const uBruno = await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', regime: 'SIMPLES_NACIONAL', responsavelFiscalId: uAna.id });
    const gama = await criarEmpresa({ razaoSocial: 'Empresa Gama', regime: 'LUCRO_PRESUMIDO', responsavelFiscalId: uAna.id });
    const beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', regime: 'SIMPLES_NACIONAL', responsavelFiscalId: uBruno.id });
    await prisma.empresa.update({ where: { id: alfa.id }, data: { numero: '474' } });
    Object.assign(ids, { alfa: alfa.id, gama: gama.id, beta: beta.id });
    for (const [email, empresa] of [['resp@alfa.test', alfa], ['resp@gama.test', gama], ['resp@beta.test', beta]] as const) {
      const u = await criarUsuario({ email });
      await vincular(u.id, empresa);
    }

    admin = await logar('admin@gcf.test');
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    expect((await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [alfa.id, gama.id, beta.id] })).status).toBe(200);
    expect((await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' })).status).toBe(200);

    // Os três clientes enviam os extratos
    for (const [email, empresaId] of [['resp@alfa.test', alfa.id], ['resp@gama.test', gama.id], ['resp@beta.test', beta.id]] as const) {
      const cliente = await logar(email);
      const s = await extratos(empresaId);
      expect((await cliente.upload(`/api/cliente/empresas/${empresaId}/solicitacoes/${s.id}/arquivos`, { nome: 'extratos.pdf', conteudo: pdf() })).status).toBe(201);
    }
    // Alfa: a Ana pede complemento e o cliente reenvia → volta à fila com o motivo daquele pedido
    ana = await logar('ana@gcf.test');
    const sAlfa = await extratos(alfa.id);
    expect((await ana.post(`/api/interno/solicitacoes/${sAlfa.id}/complemento`, { motivo: MOTIVO })).status).toBe(200);
    const respAlfa = await logar('resp@alfa.test');
    expect((await respAlfa.upload(`/api/cliente/empresas/${alfa.id}/solicitacoes/${sAlfa.id}/arquivos`, { nome: 'poupanca.pdf', conteudo: pdf() })).status).toBe(201);
    // Gama: o cliente troca o arquivo por uma versão nova (a anterior fica como "versão anterior")
    const sGama = await extratos(gama.id);
    const anterior = await prisma.arquivo.findFirstOrThrow({ where: { solicitacaoId: sGama.id } });
    const respGama = await logar('resp@gama.test');
    expect((await respGama.upload(`/api/cliente/empresas/${gama.id}/solicitacoes/${sGama.id}/arquivos`, { nome: 'extratos-v2.pdf', conteudo: pdf() }, { substituiArquivoId: anterior.id })).status).toBe(201);
    // Há quanto tempo cada um espera: Gama há 3 dias, Beta há 2, Alfa há 1
    const agora = Date.now();
    for (const [empresaId, dias] of [[gama.id, 3], [beta.id, 2], [alfa.id, 1]] as const) {
      await prisma.solicitacaoDocumento.update({ where: { id: (await extratos(empresaId)).id }, data: { ultimoEnvioEm: new Date(agora - dias * DIA) } });
    }
    gestora = await logar('gestora@gcf.test');
  });

  it('D530 — por empresa: a página conta empresas, na ordem de quem espera há mais tempo, com o tipo e o grupo', async () => {
    const grupo = await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo da Alfa', numero: 54 } });
    await prisma.empresa.update({ where: { id: ids.alfa }, data: { grupoId: grupo.id } });
    const fila = async (quem: ClienteHttp, q = '') => (await quem.get(`/api/interno/documentos/fila?porEmpresa=true${q}`)).body as { itens: ItemFila[]; total: number; totalEmpresas: number };
    const nomes = (r: { itens: ItemFila[] }) => [...new Set(r.itens.map((i) => i.empresa.razaoSocial))];
    const tudo = await fila(admin);
    expect(nomes(tudo)).toEqual(['Empresa Gama', 'Empresa Beta', 'Empresa Alfa']);
    expect(tudo).toMatchObject({ total: tudo.itens.length, totalEmpresas: 3 });
    // Uma empresa por página: vem com todos os documentos dela, e nenhum documento some nem se repete
    const paginas = await Promise.all([1, 2, 3, 4].map((p) => fila(admin, `&porPagina=1&pagina=${p}`)));
    expect(paginas.map(nomes)).toEqual([['Empresa Gama'], ['Empresa Beta'], ['Empresa Alfa'], []]);
    expect(paginas.flatMap((p) => p.itens.map((i) => i.id))).toEqual(tudo.itens.map((i) => i.id));
    const alfa = tudo.itens.find((i) => i.empresa.id === ids.alfa)!;
    expect(alfa.empresa.grupo).toMatchObject({ numero: 54, nome: 'Grupo da Alfa' });
    expect(alfa.tipoDocumento).toBe('Extratos bancários');
    expect(tudo.itens[0].empresa.grupo).toBeNull();
    // O Fiscal só recebe a carteira dele, também na contagem de empresas
    const daAna = await fila(ana);
    expect(nomes(daAna)).toEqual(['Empresa Gama', 'Empresa Alfa']);
    expect(daAna.totalEmpresas).toBe(2);
  });

  it('fila: quem espera há mais tempo primeiro, com o número da empresa, o motivo do complemento e a versão nova', async () => {
    const r = await admin.get('/api/interno/documentos/fila?porPagina=50');
    expect(r.status).toBe(200);
    const itens = r.body.itens as ItemFila[];
    const extratosNaFila = itens.filter((i) => i.titulo === 'Extratos bancários');
    expect(extratosNaFila.map((i) => i.empresa.razaoSocial)).toEqual(['Empresa Gama', 'Empresa Beta', 'Empresa Alfa']);
    // A lista toda está em ordem de envio (o mais antigo primeiro)
    const datas = itens.map((i) => new Date(i.ultimoEnvioEm).getTime());
    expect(datas).toEqual([...datas].sort((a, b) => a - b));

    const [gama, beta, alfa] = extratosNaFila;
    expect(alfa.empresa.numero).toBe('474');
    expect(beta.empresa.numero).toBeNull();
    // "complemento": só o reenviado depois do pedido
    expect(alfa.motivoComplemento).toBe(MOTIVO);
    expect(beta.motivoComplemento).toBeNull();
    expect(gama.motivoComplemento).toBeNull();
    // "nova versão": só o que teve o arquivo trocado
    expect(gama.arquivos.some((a) => a.substituido)).toBe(true);
    expect(alfa.arquivos.some((a) => a.substituido)).toBe(false);
  });

  it('Fiscal: a fila só tem a carteira dela', async () => {
    const r = await ana.get('/api/interno/documentos/fila?porPagina=50');
    expect(r.status).toBe(200);
    const empresas = new Set((r.body.itens as ItemFila[]).map((i) => i.empresa.id));
    expect(empresas).toEqual(new Set([ids.alfa, ids.gama]));
    expect(r.body.total).toBe((r.body.itens as ItemFila[]).length);
  });

  it('"Por tributação": os totais são a soma dos documentos e o "em análise" de cada tributação é o total da fila com o mesmo recorte', async () => {
    for (const quem of [admin, ana]) {
      const r = await quem.get('/api/interno/documentos/por-tributacao?competencia=2026-11');
      expect(r.status).toBe(200);
      const tributacoes = r.body.tributacoes as Tributacao[];
      expect(tributacoes.length).toBeGreaterThan(0);
      let emAnaliseNaTela = 0;
      for (const t of tributacoes) {
        const soma = (campo: 'pendentes' | 'emAnalise' | 'recebidos') => t.documentos.reduce((s, d) => s + d[campo], 0);
        expect(t.totais).toEqual({ pendentes: soma('pendentes'), emAnalise: soma('emAnalise'), recebidos: soma('recebidos') });
        const fila = await quem.get(`/api/interno/documentos/fila?regime=${t.regime}&competencia=2026-11&porPagina=1`);
        expect(fila.body.total, t.regime).toBe(t.totais.emAnalise);
        emAnaliseNaTela += t.totais.emAnalise;
      }
      // Somadas, as tributações dão o número da aba "Aguardando análise" da competência
      const toda = await quem.get('/api/interno/documentos/fila?competencia=2026-11&porPagina=1');
      expect(toda.body.total).toBe(emAnaliseNaTela);
    }
  });

  it('a Gestora continua sem acesso à Análise de documentos (D319)', async () => {
    expect((await gestora.get('/api/interno/documentos/fila')).status).toBe(403);
    expect((await gestora.get('/api/interno/documentos/por-tributacao')).status).toBe(403);
  });
});
