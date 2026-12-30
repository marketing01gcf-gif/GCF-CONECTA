import { Router } from 'express';
import { validar, z, zEmail, zPaginacao } from '../../lib/validacao';
import { requireCap } from '../../middleware/autenticacao';
import { PERFIS_INTERNOS, STATUS_USUARIO, TIPOS_USUARIO } from '../../../../shared/dominio';
import * as usuarios from './usuarios.service';
import { restritoACarteira } from '../acesso/acesso.service';

export const rotasUsuarios = Router();

rotasUsuarios.get('/equipe', async (req, res) => {
  const equipe = await usuarios.listarEquipe();
  // D252: o Fiscal não escolhe nem filtra por outro responsável — a lista dele traz só ele mesmo
  res.json(restritoACarteira(req) ? equipe.filter((u) => u.id === req.auth!.usuario.id) : equipe);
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

// D603 — o Administrador cria qualquer perfil; o Supervisor, só Fiscal (regra no serviço)
rotasUsuarios.post('/usuarios', requireCap('usuario.gerenciar', 'usuario.criarFiscal'), async (req, res) => {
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

// D613 — o Supervisor só bloqueia e desbloqueia usuário do perfil Fiscal (regra no serviço)
rotasUsuarios.patch('/usuarios/:id', requireCap('usuario.gerenciar', 'usuario.gerenciarFiscal'), async (req, res) => {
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

// Item 2 — "Redefinir senha": senha temporária gerada (volta UMA vez nesta resposta) ou digitada; troca obrigatória no
// próximo acesso. Só o Administrador (D601), e nunca para si mesmo (regra no serviço). D613 — o Supervisor gera a senha
// temporária só de usuário do perfil Fiscal (regra no serviço).
rotasUsuarios.post('/usuarios/:id/senha-temporaria', requireCap('usuario.redefinirSenha', 'usuario.gerenciarFiscal'), async (req, res) => {
  const dados = validar(
    z.discriminatedUnion('modo', [
      z.object({ modo: z.literal('GERAR') }),
      z.object({ modo: z.literal('DIGITAR'), senha: z.string().min(1, 'Informe a senha').max(128) }),
    ]),
    req.body,
  );
  res.json(await usuarios.definirSenhaTemporaria(req, String(req.params.id), dados));
});

// Link de nova senha (por e-mail, ou exibido uma vez quando o e-mail está desligado) — só Administrador
rotasUsuarios.post('/usuarios/:id/redefinir-senha', requireCap('usuario.gerenciar'), async (req, res) => {
  res.json(await usuarios.resetarSenha(req, String(req.params.id)));
});

rotasUsuarios.post('/usuarios/:id/redefinir-mfa', requireCap('usuario.gerenciar'), async (req, res) => {
  await usuarios.resetarMfa(req, String(req.params.id));
  res.json({ ok: true });
});
