import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { erro } from '../../lib/erros';
import { sha256, tokenAleatorio } from '../../lib/cripto';
import { auditar } from '../auditoria/auditoria.service';
import { enviarEmailDireto } from '../notificacoes/canais';
import { aprovarPendentesPorEmail } from '../vinculos/vinculos.service';

/**
 * 8.4 — Confirmação do e-mail do cliente por link.
 * Tabela própria (TokenConfirmacaoEmail) para não invalidar links de senha (criarTokenSenha
 * invalida todos os TokenSenha do usuário). O e-mail usa o tipo SISTEMA (sem texto de template
 * novo: o texto dos templates é de outra pessoa). A aprovação automática por e-mail de contato
 * (config vinculo.aprovarAutomaticoPorEmail) só vale para e-mail CONFIRMADO, e só a partir da confirmação.
 */

export const HORAS_VALIDADE_CONFIRMACAO = 48;

/** Cria o token (invalida os anteriores ainda não usados) e devolve o link. */
export async function criarTokenConfirmacao(usuarioId: string, email: string): Promise<string> {
  const token = tokenAleatorio(32);
  await prisma.tokenConfirmacaoEmail.updateMany({ where: { usuarioId, usadoEm: null }, data: { usadoEm: new Date() } });
  await prisma.tokenConfirmacaoEmail.create({
    data: { usuarioId, email, tokenHash: sha256(token), expiraEm: new Date(Date.now() + HORAS_VALIDADE_CONFIRMACAO * 3600 * 1000) },
  });
  return `${env.APP_URL}/confirmar-email?token=${encodeURIComponent(token)}`;
}

/** Envia (ou reenvia) o link de confirmação para o e-mail do próprio usuário. Só clientes (EXTERNO). */
export async function enviarConfirmacaoEmail(req: Request | undefined, usuario: { id: string; nome: string; email: string; tipo: string; emailConfirmadoEm: Date | null }) {
  if (usuario.tipo !== 'EXTERNO') return { enviado: false, jaConfirmado: false };
  if (usuario.emailConfirmadoEm) return { enviado: false, jaConfirmado: true };
  const link = await criarTokenConfirmacao(usuario.id, usuario.email);
  await enviarEmailDireto(usuario.email, usuario.nome, {
    tipo: 'SISTEMA',
    titulo: 'Confirme seu e-mail',
    mensagem: `Clique no botão abaixo para confirmar que este e-mail é seu. O link vale por ${HORAS_VALIDADE_CONFIRMACAO} horas. Se você não criou uma conta no Portal Fiscal GCF, ignore esta mensagem.`,
    link,
  }).catch((e) => console.error('[confirmacao-email] falha ao enviar e-mail', e));
  await auditar({ req, usuarioId: usuario.id, usuarioEmail: usuario.email, acao: 'email.confirmacao_enviada', entidade: 'Usuario', entidadeId: usuario.id });
  return { enviado: true, jaConfirmado: false };
}

/** Confirma o e-mail pelo link (não exige sessão: o link pode ser aberto em outro aparelho). */
export async function confirmarEmail(req: Request, token: string) {
  const registro = await prisma.tokenConfirmacaoEmail.findUnique({ where: { tokenHash: sha256(token) }, include: { usuario: true } });
  const invalido = 'Link inválido ou expirado. Entre no portal e peça um novo link de confirmação.';
  if (!registro || registro.expiraEm.getTime() < Date.now()) throw erro.regra(invalido, 'TOKEN_INVALIDO');
  // Já confirmado (ex.: duplo clique / link aberto de novo): resposta de sucesso, sem repetir nada
  if (registro.usadoEm) {
    if (registro.usuario.emailConfirmadoEm && registro.usuario.email === registro.email) return { confirmado: true, jaConfirmado: true };
    throw erro.regra(invalido, 'TOKEN_INVALIDO');
  }
  // O link vale para o e-mail ao qual foi enviado
  if (registro.usuario.email !== registro.email) throw erro.regra(invalido, 'TOKEN_INVALIDO');
  if (registro.usuario.status !== 'ATIVO') throw erro.proibido('Seu acesso está desativado. Entre em contato com o escritório.');
  const agora = new Date();
  const usado = await prisma.$transaction(async (tx) => {
    const r = await tx.tokenConfirmacaoEmail.updateMany({ where: { id: registro.id, usadoEm: null }, data: { usadoEm: agora } });
    if (r.count === 0) return false;
    await tx.usuario.update({ where: { id: registro.usuarioId }, data: { emailConfirmadoEm: registro.usuario.emailConfirmadoEm ?? agora } });
    return true;
  });
  if (!usado) return { confirmado: true, jaConfirmado: true };
  await auditar({ req, usuarioId: registro.usuarioId, usuarioEmail: registro.usuario.email, acao: 'email.confirmado', entidade: 'Usuario', entidadeId: registro.usuarioId });
  // Pedidos de acesso em análise passam a valer para a aprovação automática (se ligada)
  await aprovarPendentesPorEmail(req, registro.usuarioId);
  return { confirmado: true, jaConfirmado: false };
}
