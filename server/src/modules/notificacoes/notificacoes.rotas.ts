import { Router } from 'express';
import { validar, z, zBoolQuery, zPaginacao } from '../../lib/validacao';
import * as n from './notificacoes.service';

// Montado em /api/notificacoes (qualquer usuário autenticado; sempre filtrado pelo próprio usuário)
export const rotasNotificacoes = Router();

rotasNotificacoes.get('/', async (req, res) => {
  const f = validar(zPaginacao.extend({ naoLidas: zBoolQuery }), req.query);
  res.json(await n.listarNotificacoes(req.auth!.usuario.id, f.pagina, f.porPagina, f.naoLidas));
});

rotasNotificacoes.get('/contagem', async (req, res) => {
  res.json({ naoLidas: await n.contarNaoLidas(req.auth!.usuario.id) });
});

rotasNotificacoes.post('/:id/lida', async (req, res) => {
  validar(z.object({ id: z.string().min(1).max(64) }), req.params);
  await n.marcarLida(req.auth!.usuario.id, String(req.params.id));
  res.json({ ok: true });
});

rotasNotificacoes.post('/ler-todas', async (req, res) => {
  await n.marcarTodasLidas(req.auth!.usuario.id);
  res.json({ ok: true });
});
