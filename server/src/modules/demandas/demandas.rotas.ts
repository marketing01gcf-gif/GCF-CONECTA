import { Router } from 'express';
import { erro } from '../../lib/erros';
import { requireCap } from '../../middleware/autenticacao';
import { receberArquivo, sanitizarNome } from '../arquivos/upload';
import * as demandas from './demandas.service';
import { validar, z, zBoolQuery, zCompetencia, zId, zPaginacao } from '../../lib/validacao';
import { GRAVIDADES, MOTIVOS_CONFERENCIA, ORIGENS_CONFERENCIA, TIPOS_DIVERGENCIA, TIPOS_ENTREGA } from '../../../../shared/dominio';
import { listarDivergencias } from '../divergencias/divergencias.consulta';
import { resolverDivergencia } from '../divergencias/divergencias.acoes';
import * as conferencia from '../conferencia/conferencia.service';
import { exigirEmpresaVisivel, restritoACarteira } from '../acesso/acesso.service';

/** Montado em /api/interno: importação de demandas, divergências e área de conferência (Bloco 3). */
export const rotasGestorFiscal = Router();

// ─── Importação de demandas do gestor atual (CSV/XLSX) ───
rotasGestorFiscal.get('/demandas/importacao/modelo', requireCap('demanda.importar'), async (req, res) => {
  const formato = req.query.formato === 'csv' ? 'csv' : 'xlsx';
  const conteudo = await demandas.gerarModeloDemandas(formato);
  res.setHeader('Content-Type', formato === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="modelo-importacao-demandas.${formato}"`);
  res.send(conteudo);
});

function planilha(req: Express.Request) {
  const f = req.file;
  if (!f) throw erro.requisicao('Selecione a planilha.');
  const nome = sanitizarNome(f.originalname);
  if (!/\.(xlsx|csv|txt)$/i.test(nome)) throw erro.requisicao('Envie um arquivo .xlsx ou .csv.');
  return { conteudo: f.buffer, nome };
}

rotasGestorFiscal.post('/demandas/importacao/previa', requireCap('demanda.importar'), receberArquivo, async (req, res) => {
  const { conteudo, nome } = planilha(req);
  res.json(await demandas.previaDemandas(conteudo, nome));
});

rotasGestorFiscal.post('/demandas/importacao/confirmar', requireCap('demanda.importar'), receberArquivo, async (req, res) => {
  const { conteudo, nome } = planilha(req);
  res.json(await demandas.confirmarDemandas(req, conteudo, nome));
});

// ─── Divergências ───
// D319 — a lista é de quem resolve; o Gestor acompanha a quantidade pela Gestão
rotasGestorFiscal.get('/divergencias', requireCap('divergencia.resolver'), async (req, res) => {
  const f = validar(
    zPaginacao.extend({
      status: z.enum(['ABERTA', 'RESOLVIDA']).default('ABERTA'),
      gravidade: z.enum(GRAVIDADES).optional(),
      tipo: z.enum(TIPOS_DIVERGENCIA).optional(),
      responsavelId: zId.optional(),
      competencia: zCompetencia.optional(),
      minhaCarteira: zBoolQuery,
      empresaId: zId.optional(),
      busca: z.string().trim().max(120).optional(),
    }),
    req.query,
  );
  // D252: o Fiscal fica sempre na própria carteira; o filtro de responsável é só do Administrador
  if (restritoACarteira(req)) f.responsavelId = undefined;
  res.json(await listarDivergencias(req.auth!.usuario.id, !restritoACarteira(req), f));
});

rotasGestorFiscal.post('/divergencias/:id/resolver', requireCap('divergencia.resolver'), async (req, res) => {
  const { conclusao } = validar(z.object({ conclusao: z.string().trim().min(10, 'Informe a conclusão (mínimo de 10 caracteres).').max(2000) }), req.body);
  await resolverDivergencia(req, String(req.params.id), conclusao);
  res.json({ ok: true });
});

// ─── Área de conferência ───
rotasGestorFiscal.get('/conferencia', requireCap('conferencia.operar'), async (req, res) => {
  const f = validar(
    zPaginacao.extend({
      status: z.enum(['PENDENTE', 'RESOLVIDO']).default('PENDENTE'),
      origem: z.enum(ORIGENS_CONFERENCIA).optional(),
      motivo: z.enum(MOTIVOS_CONFERENCIA).optional(),
      busca: z.string().trim().max(120).optional(),
      minhaCarteira: zBoolQuery,
      responsavelId: zId.optional(),
    }),
    req.query,
  );
  // D252/D317: o filtro de responsável é só do Administrador
  if (restritoACarteira(req)) f.responsavelId = undefined;
  res.json(await conferencia.listarConferencia(req.auth!.usuario.id, !restritoACarteira(req), f));
});

rotasGestorFiscal.get('/conferencia/opcoes-vinculo', requireCap('conferencia.operar'), async (req, res) => {
  const f = validar(z.object({ empresaId: zId, competencia: zCompetencia.optional() }), req.query);
  // D252: empresa fora da carteira → 404; na empresa, só as rotinas da carteira do Fiscal
  await exigirEmpresaVisivel(req, f.empresaId);
  res.json(await conferencia.opcoesVinculo(f.empresaId, f.competencia, restritoACarteira(req) ? req.auth!.usuario.id : undefined));
});

rotasGestorFiscal.post('/conferencia/reprocessar', requireCap('conferencia.operar'), async (req, res) => {
  const { origem } = validar(z.object({ origem: z.enum(ORIGENS_CONFERENCIA) }), req.body);
  res.json(await conferencia.reprocessarPendentes(req, origem));
});

rotasGestorFiscal.post('/conferencia/:id/descartar', requireCap('conferencia.operar'), async (req, res) => {
  const { motivo } = validar(z.object({ motivo: z.string().trim().min(5, 'Informe o motivo do descarte (mínimo de 5 caracteres).').max(1000) }), req.body);
  await conferencia.descartarItem(req, String(req.params.id), motivo);
  res.json({ ok: true });
});

rotasGestorFiscal.post('/conferencia/:id/vincular', requireCap('conferencia.operar'), async (req, res) => {
  const d = validar(z.object({ rotinaCompetenciaId: zId, tipo: z.enum(TIPOS_ENTREGA).optional(), tipoEntregaId: zId.optional(), titulo: z.string().trim().min(2).max(150).optional() }), req.body);
  res.json(await conferencia.vincularItem(req, String(req.params.id), d.rotinaCompetenciaId, { tipo: d.tipo, tipoEntregaId: d.tipoEntregaId, titulo: d.titulo }));
});

rotasGestorFiscal.post('/conferencia/:id/reprocessar', requireCap('conferencia.operar'), async (req, res) => {
  res.json(await conferencia.reprocessarItem(req, String(req.params.id)));
});
