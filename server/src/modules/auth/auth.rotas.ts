import { Router } from 'express';
import { validar, z, zEmail } from '../../lib/validacao';
import { CONTEXTOS_LOGIN, ROTA_LOGIN } from '../../../../shared/dominio';
import { requireAuth } from '../../middleware/autenticacao';
import { emitirTokenCsrf } from '../../middleware/csrf';
import { limiteCadastro, limiteConfirmacaoEmail, limiteLogin, limiteMfa, limiteRecuperacao } from '../../middleware/limites';
import * as auth from './auth.service';
import * as mfa from './mfa.service';
import { confirmarEmail, enviarConfirmacaoEmail } from './confirmacaoEmail.service';

export const rotasAuth = Router();

rotasAuth.get('/csrf', (req, res) => {
  res.json({ csrfToken: emitirTokenCsrf(req, res) });
});

const zSenha = z.string().min(1, 'Informe a senha').max(128);

rotasAuth.post('/cadastro', limiteCadastro, async (req, res) => {
  const dados = validar(
    z.object({
      nome: z.string().trim().min(3, 'Informe seu nome completo').max(120),
      email: zEmail,
      telefone: z
        .string()
        .trim()
        .max(20)
        .optional()
        .nullable()
        .transform((v) => (v ? v.replace(/[^\d+]/g, '') : null)),
      senha: zSenha,
      aceiteTermos: z.literal(true, { message: 'É necessário aceitar o termo de uso e a política de privacidade' }),
    }),
    req.body,
  );
  const usuario = await auth.cadastrar(req, res, dados);
  res.status(201).json({ usuario: auth.usuarioPublico(usuario) });
});

rotasAuth.post('/login', ...limiteLogin, async (req, res) => {
  // contexto: tela de onde veio o login (8.2). Sem ele, vale a tela do cliente.
  const { email, senha, contexto } = validar(z.object({ email: zEmail, senha: zSenha, contexto: z.enum(CONTEXTOS_LOGIN).default('CLIENTE') }), req.body);
  const r = await auth.login(req, res, email, senha, contexto);
  res.json(r);
});

rotasAuth.post('/mfa/verificar', ...limiteMfa, requireAuth({ permitirMfaPendente: true, permitirSemMfaConfigurado: true, permitirTrocaSenhaPendente: true }), async (req, res) => {
  const { codigo } = validar(z.object({ codigo: z.string().trim().min(6).max(8) }), req.body);
  await auth.verificarMfaLogin(req, codigo);
  res.json({ ok: true });
});

rotasAuth.post('/logout', async (req, res) => {
  await auth.logout(req, res);
  res.json({ ok: true });
});

rotasAuth.get('/me', requireAuth({ permitirMfaPendente: true, permitirSemMfaConfigurado: true, permitirTrocaSenhaPendente: true }), async (req, res) => {
  res.json(await auth.dadosSessao(req));
});

rotasAuth.post('/termo/aceitar', requireAuth({ permitirSemMfaConfigurado: true }), async (req, res) => {
  await auth.aceitarTermo(req);
  res.json({ ok: true });
});

rotasAuth.post('/senha/esqueci', ...limiteRecuperacao, async (req, res) => {
  const { email } = validar(z.object({ email: zEmail }), req.body);
  await auth.solicitarRecuperacao(req, email);
  res.json({
    mensagem: 'Se o e-mail estiver cadastrado, você receberá as instruções para redefinir a senha em instantes.',
  });
});

rotasAuth.post('/senha/redefinir', ...limiteRecuperacao, async (req, res) => {
  const { token, senha } = validar(z.object({ token: z.string().min(20).max(200), senha: zSenha }), req.body);
  const contexto = await auth.redefinirSenha(req, res, token, senha);
  // A tela leva ao login certo (cliente ou equipe) depois de redefinir
  res.json({ mensagem: 'Senha redefinida com sucesso. Entre com a nova senha.', rotaLogin: ROTA_LOGIN[contexto] });
});

// 8.4 — confirmação do e-mail por link
rotasAuth.post('/email/enviar-confirmacao', ...limiteConfirmacaoEmail, requireAuth({ permitirSemMfaConfigurado: true }), async (req, res) => {
  const r = await enviarConfirmacaoEmail(req, req.auth!.usuario);
  res.json({
    ...r,
    mensagem: r.jaConfirmado ? 'Seu e-mail já está confirmado.' : 'Enviamos um link de confirmação para o seu e-mail. Ele vale por 48 horas.',
  });
});

rotasAuth.post('/email/confirmar', ...limiteConfirmacaoEmail, async (req, res) => {
  const { token } = validar(z.object({ token: z.string().min(20).max(200) }), req.body);
  const r = await confirmarEmail(req, token);
  res.json({ ...r, mensagem: 'E-mail confirmado. Obrigado!' });
});

// Também a troca obrigatória da senha temporária (o MFA, se a pessoa tiver, vem antes: sem permitirMfaPendente)
rotasAuth.post('/senha/alterar', requireAuth({ permitirSemMfaConfigurado: true, permitirTrocaSenhaPendente: true }), async (req, res) => {
  const { senhaAtual, novaSenha } = validar(z.object({ senhaAtual: zSenha, novaSenha: zSenha }), req.body);
  await auth.alterarSenha(req, res, senhaAtual, novaSenha);
  res.json({ mensagem: 'Senha alterada. Outras sessões abertas foram encerradas.' });
});

rotasAuth.post('/mfa/configurar', requireAuth({ permitirSemMfaConfigurado: true }), async (req, res) => {
  res.json(await mfa.iniciarConfiguracaoMfa(req));
});

rotasAuth.post('/mfa/ativar', ...limiteMfa, requireAuth({ permitirSemMfaConfigurado: true }), async (req, res) => {
  const { codigo } = validar(z.object({ codigo: z.string().trim().min(6).max(8) }), req.body);
  await mfa.ativarMfa(req, codigo);
  res.json({ mensagem: 'Verificação em duas etapas ativada.' });
});

rotasAuth.post('/mfa/desativar', ...limiteMfa, requireAuth(), async (req, res) => {
  const { senha, codigo } = validar(z.object({ senha: zSenha, codigo: z.string().trim().min(6).max(8) }), req.body);
  await mfa.desativarMfa(req, senha, codigo);
  res.json({ mensagem: 'Verificação em duas etapas desativada.' });
});
