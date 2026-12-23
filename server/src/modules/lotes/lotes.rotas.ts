import { Router } from 'express';
import multer from 'multer';
import { env } from '../../config/env';
import { erro } from '../../lib/erros';
import { validar, z, zBoolQuery, zId, zPaginacao, zTextoOpcional } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { TIPOS_ENTREGA } from '../../../../shared/dominio';
import { sanitizarNome } from '../arquivos/upload';
import { carregarVisivel } from '../conferencia/conferencia.service';
import * as lotes from './lotes.service';
import * as guiasImportadas from './guiasImportadas.service';
import * as padroes from './padroes.service';

/**
 * Montado em /api/interno — importação de documentos em lote (Bloco 4).
 *
 * Fluxo da tela (e do futuro agente local, que usará os mesmos endpoints):
 *   POST /lotes                → cria o lote
 *   POST /lotes/:id/arquivos   → envia até 20 arquivos por requisição (campo "caminhos": JSON com o caminho relativo de cada um)
 *   POST /lotes/:id/zip        → ou envia um ZIP
 *   POST /lotes/:id/concluir   → fecha o lote (resumo na auditoria)
 */
export const rotasLotes = Router();

const MAX_POR_ENVIO = 20;
const receberArquivosLote = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.UPLOAD_TAMANHO_MAXIMO_MB * 1024 * 1024, files: MAX_POR_ENVIO, fields: 5, fieldSize: 200 * 1024 } }).array('arquivo', MAX_POR_ENVIO);
const receberZipLote = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.LOTE_ZIP_TAMANHO_MAXIMO_MB * 1024 * 1024, files: 1, fields: 5 } }).single('arquivo');

// ─── Padrões de nome (leitura: equipe; edição: Administrador) ───
rotasLotes.get('/padroes-documento', async (_req, res) => {
  res.json(await padroes.listarPadroes());
});

const zPadrao = z.object({
  prefixo: z.string().trim().min(2).max(40),
  tipoRotinaId: zId,
  tipoEntrega: z.enum(TIPOS_ENTREGA).optional(),
  tipoEntregaId: zId.nullable().optional(),
  titulo: zTextoOpcional(150),
  ativo: z.boolean().optional(),
});
rotasLotes.post('/padroes-documento', requireCap('config.gerenciar'), async (req, res) => {
  res.status(201).json(await padroes.salvarPadrao(req, null, validar(zPadrao, req.body)));
});
rotasLotes.patch('/padroes-documento/:id', requireCap('config.gerenciar'), async (req, res) => {
  res.json(await padroes.salvarPadrao(req, String(req.params.id), validar(zPadrao.partial(), req.body)));
});

// ─── Lotes ───
rotasLotes.get('/lotes', requireCap('lote.importar'), async (req, res) => {
  const f = validar(zPaginacao, req.query);
  res.json(await lotes.listarLotes(req, f.pagina, f.porPagina));
});

rotasLotes.post('/lotes', requireCap('lote.importar'), async (req, res) => {
  const d = validar(z.object({ nome: zTextoOpcional(200) }), req.body ?? {});
  res.status(201).json(await lotes.criarLote(req, { nome: d.nome, origem: 'WEB' }));
});

rotasLotes.get('/lotes/:id', requireCap('lote.importar'), async (req, res) => {
  res.json(await lotes.obterLote(req, String(req.params.id)));
});

rotasLotes.post('/lotes/:id/arquivos', requireCap('lote.importar'), receberArquivosLote, async (req, res) => {
  const arquivos = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (arquivos.length === 0) throw erro.requisicao('Selecione ao menos um arquivo.');
  let caminhos: unknown = [];
  try {
    caminhos = req.body?.caminhos ? JSON.parse(String(req.body.caminhos)) : [];
  } catch {
    throw erro.requisicao('Campo "caminhos" inválido (esperado: lista JSON).');
  }
  const lista = validar(z.array(z.string().max(1000)).max(MAX_POR_ENVIO), caminhos);
  const entrada = arquivos.map((f, i) => ({ caminho: lista[i] || sanitizarNome(f.originalname), conteudo: f.buffer }));
  res.json(await lotes.adicionarArquivos(req, String(req.params.id), entrada));
});

rotasLotes.post('/lotes/:id/zip', requireCap('lote.importar'), receberZipLote, async (req, res) => {
  const f = req.file;
  if (!f) throw erro.requisicao('Selecione o arquivo ZIP.');
  const nome = sanitizarNome(f.originalname);
  if (!/\.zip$/i.test(nome)) throw erro.requisicao('Envie um arquivo .zip.');
  res.json(await lotes.adicionarZip(req, String(req.params.id), f.buffer, nome));
});

rotasLotes.post('/lotes/:id/concluir', requireCap('lote.importar'), async (req, res) => {
  const lote = await lotes.obterLote(req, String(req.params.id));
  if (lote.status === 'CONCLUIDO') return res.json(lote);
  res.json(await lotes.concluirLote(req, lote.id));
});

// ─── Arquivo de um item da conferência (pré-visualização / download auditados) ───
rotasLotes.get('/conferencia/:id/arquivo', requireCap('conferencia.operar'), async (req, res) => {
  const item = await carregarVisivel(req, String(req.params.id));
  const { inline } = validar(z.object({ inline: zBoolQuery }), req.query);
  await lotes.enviarArquivoDoItem(req, res, item, inline);
});

// ─── 8.8: guias importadas aguardando conferência ("Conferir e publicar") ───
rotasLotes.get('/guias-importadas', requireCap('conferencia.operar'), async (req, res) => {
  const f = validar(z.object({ rotina: zId.optional(), lote: zId.optional(), empresa: zId.optional(), responsavelId: zId.optional() }), req.query);
  res.json(await guiasImportadas.listarGuiasAguardando(req, { rotinaId: f.rotina, loteId: f.lote, empresaId: f.empresa, responsavelId: f.responsavelId }));
});

rotasLotes.get('/guias-importadas/contagem', requireCap('conferencia.operar'), async (req, res) => {
  const f = validar(z.object({ responsavelId: zId.optional() }), req.query);
  res.json({ total: await guiasImportadas.contarGuiasAguardando(req, f.responsavelId) });
});

rotasLotes.post('/guias-importadas/conferir', requireCap('conferencia.operar'), async (req, res) => {
  const d = validar(z.object({ entregaIds: z.array(zId).min(1).max(200) }), req.body);
  res.json(await guiasImportadas.conferirEPublicar(req, d.entregaIds));
});
