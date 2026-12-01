import { Router } from 'express';
import { validar, z, zEmail, zPaginacao } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { PERFIS_INTERNOS, STATUS_USUARIO, TIPOS_USUARIO } from '../../../../shared/dominio';
import * as usuarios from './usuarios.service';

export const rotasUsuarios = Router();

rotasUsuarios.get('/equipe', async (_req, res) => {
  res.json(await usuarios.listarEquipe());
});

rotasUsuarios.get('/usuarios', requireCap('usuario.visualizar'), async (req, res) => {
  const f = validar(
    zPaginacao.extend({
      tipo: z.enum(TIPOS_USUARIO).optional(),
      status: z.enum(STATUS_USUARIO).optional(),
      perfilInterno: z.enum(PERFIS_INTERNOS).optional(),
      busca: z.string().trim().max(100).optional(),
    }),
    req.query,
  );
  res.json(await usuarios.listarUsuarios(f));
});

rotasUsuarios.get('/usuarios/:id', requireCap('usuario.visualizar'), async (req, res) => {
  res.json(await usuarios.detalharUsuario(String(req.params.id)));
});

rotasUsuarios.post('/usuarios', requireCap('usuario.gerenciar'), async (req, res) => {
  const dados = validar(
    z.object({
      nome: z.string().trim().min(3).max(120),
      email: zEmail,
      telefone: z.string().trim().max(20).optional().nullable(),
      perfilInterno: z.enum(PERFIS_INTERNOS),
    }),
    req.body,
  );
  res.status(201).json(await usuarios.criarUsuarioInterno(req, dados));
});

rotasUsuarios.patch('/usuarios/:id', requireCap('usuario.gerenciar'), async (req, res) => {
  const dados = validar(
    z.object({
      nome: z.string().trim().min(3).max(120).optional(),
      telefone: z.string().trim().max(20).optional().nullable(),
      status: z.enum(STATUS_USUARIO).optional(),
      perfilInterno: z.enum(PERFIS_INTERNOS).optional(),
      desbloquear: z.boolean().optional(),
    }),
    req.body,
  );
  res.json(await usuarios.atualizarUsuario(req, String(req.params.id), dados));
});

rotasUsuarios.post('/usuarios/:id/redefinir-senha', requireCap('usuario.gerenciar'), async (req, res) => {
  res.json(await usuarios.resetarSenha(req, String(req.params.id)));
});

rotasUsuarios.post('/usuarios/:id/redefinir-mfa', requireCap('usuario.gerenciar'), async (req, res) => {
  await usuarios.resetarMfa(req, String(req.params.id));
  res.json({ ok: true });
});
