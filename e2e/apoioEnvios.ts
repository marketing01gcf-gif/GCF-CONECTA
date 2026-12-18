import { expect, type APIRequestContext } from '@playwright/test';
import { apiComo } from './apoio';

/**
 * Apoio dos roteiros 56 e 57 (D344, "Meus envios" do cliente). Tudo SINTÉTICO: o PDF é um esqueleto com uma marca, e os
 * envios são feitos pela API da tela (as mesmas rotas que o portal usa), como o cliente e a equipe fariam.
 */
export const CLIENTE = 'responsavel@alfa.local';
export const EQUIPE = 'admin@gcf.local';

/** PDF mínimo; a marca muda o conteúdo (o portal não grava o mesmo arquivo duas vezes seguidas). */
export const pdfSintetico = (marca: string) => Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'), Buffer.from(`%${marca}-${Date.now()}-${Math.random()}`)]);

export interface SolicitacaoApi {
  id: string;
  titulo: string;
  status: string;
  aceitoEm: string | null;
  motivoRecusa: string | null;
  rotina: { id: string; nome: string };
  arquivos: { id: string; nome: string; substituido: boolean; enviadoPor: string | null; criadoEm: string }[];
}
export interface CentralApi {
  competencia: { chave: string; rotulo: string } | null;
  competencias: { chave: string; rotulo: string }[];
  solicitacoes: SolicitacaoApi[];
  rotinas: { id: string; nome: string }[];
}

async function cabecalho(api: APIRequestContext) {
  return { 'x-csrf-token': ((await (await api.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken };
}

/** Empresa da sessão cujo nome começa com `inicio` (ex.: "Empresa Alfa"). */
export async function empresaDaSessao(api: APIRequestContext, inicio: string) {
  const me = (await (await api.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  return me.empresas.find((e) => e.razaoSocial.startsWith(inicio))!;
}

export async function central(api: APIRequestContext, empresaId: string, competencia?: string) {
  const r = await api.get(`/api/cliente/empresas/${empresaId}/documentos${competencia ? `?competencia=${competencia}` : ''}`);
  expect(r.status()).toBe(200);
  return (await r.json()) as CentralApi;
}

/** O que a aba "Meus envios" lista: tudo o que não é pedido pendente. */
export const enviosDe = (c: CentralApi) => c.solicitacoes.filter((s) => s.status !== 'PENDENTE');

/** O cliente manda um "Outro documento" na competência padrão; devolve o envio (a solicitação avulsa criada). */
export async function enviarAvulso(cliente: APIRequestContext, empresaId: string, descricao: string) {
  const antes = await central(cliente, empresaId);
  const r = await cliente.post(`/api/cliente/empresas/${empresaId}/documentos/avulso`, {
    headers: await cabecalho(cliente),
    multipart: { rotinaCompetenciaId: antes.rotinas[0].id, descricao, arquivo: { name: 'documento-sintetico.pdf', mimeType: 'application/pdf', buffer: pdfSintetico(descricao) } },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await central(cliente, empresaId)).solicitacoes.find((s) => s.titulo === descricao)!;
}

export async function aceitar(equipe: APIRequestContext, solicitacaoId: string) {
  const r = await equipe.post(`/api/interno/solicitacoes/${solicitacaoId}/aceitar`, { headers: await cabecalho(equipe), data: {} });
  expect(r.status(), await r.text()).toBe(200);
}

/** Pede o complemento. Vale também para um documento já aceito (`documentoAceito`, D352): os roteiros usam os dois casos. */
export async function pedirComplemento(equipe: APIRequestContext, solicitacaoId: string, motivo: string) {
  const r = await equipe.post(`/api/interno/solicitacoes/${solicitacaoId}/complemento`, { headers: await cabecalho(equipe), data: { motivo, documentoAceito: true } });
  expect(r.status(), await r.text()).toBe(200);
}

/**
 * Deixa a Alfa com um envio em cada situação, além do que o seed já tem em análise: um aceito e um com complemento
 * pedido. Usado pelos prints de antes e depois (roteiro 56), para as duas fases mostrarem os mesmos dados.
 */
export async function prepararEnviosDaAlfa() {
  const cliente = await apiComo(CLIENTE);
  const equipe = await apiComo(EQUIPE);
  const alfa = await empresaDaSessao(cliente, 'Empresa Alfa');
  const aceito = await enviarAvulso(cliente, alfa.id, 'Extrato bancário de novembro');
  await aceitar(equipe, aceito.id);
  const complemento = await enviarAvulso(cliente, alfa.id, 'Notas fiscais de entrada');
  await pedirComplemento(equipe, complemento.id, 'Faltaram as notas do dia 28 em diante. Envie o arquivo completo, por favor.');
  await cliente.dispose();
  await equipe.dispose();
  return { alfaId: alfa.id };
}
