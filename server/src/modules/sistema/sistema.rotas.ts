import { Router } from 'express';
import { requireCap } from '../../middleware/autenticacao';
import { limiteErrosTela } from '../../middleware/limites';
import { validar, z } from '../../lib/validacao';
import { estadoEnvioEmails } from '../notificacoes/canais';
import { registrarErro } from './erros.service';
import { estadoSistema } from './saude.service';

/** Bloco 9 — Saúde do sistema (só Administrador: capability `sistema.saude`). Montado em /api/interno. */
export const rotasSistemaInterno = Router();

rotasSistemaInterno.get('/sistema/saude', requireCap('sistema.saude'), async (_req, res) => {
  res.json(await estadoSistema());
});

/** Estado da chave ENVIO_EMAILS para o aviso fixo do Administrador. */
rotasSistemaInterno.get('/sistema/envio-emails', requireCap('sistema.saude'), (_req, res) => {
  res.json(estadoEnvioEmails());
});

/**
 * Erros de tela (falha ao desenhar, erro inesperado no navegador): vão para o registro da /saude.
 * Montado em /api (com ou sem sessão — a tela de login também pode falhar); limitado por IP.
 */
export const rotasErrosTela = Router();

const zErroTela = z.object({
  mensagem: z.string().trim().min(1).max(2000),
  detalhe: z.string().max(8000).optional(),
  rota: z.string().max(500).optional(),
});

rotasErrosTela.post('/erros-tela', limiteErrosTela, async (req, res) => {
  const dados = validar(zErroTela, req.body);
  await registrarErro({ origem: 'TELA', mensagem: dados.mensagem, detalhe: dados.detalhe, rota: dados.rota, usuarioId: req.auth?.usuario.id ?? null });
  res.status(204).end();
});
