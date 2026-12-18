import type { Request, Response, CookieOptions } from 'express';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { sha256, tokenAleatorio } from '../../lib/cripto';

export const COOKIE_SESSAO = 'gcf_sid';

function opcoesCookie(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    maxAge: env.SESSAO_DURACAO_MAXIMA_HORAS * 60 * 60 * 1000,
  };
}

export async function criarSessao(req: Request, res: Response, usuarioId: string, mfaVerificado: boolean) {
  const token = tokenAleatorio(32);
  const sessao = await prisma.sessao.create({
    data: {
      tokenHash: sha256(token),
      usuarioId,
      mfaVerificado,
      expiraEm: new Date(Date.now() + env.SESSAO_DURACAO_MAXIMA_HORAS * 60 * 60 * 1000),
      ip: req.ip ?? null,
      userAgent: (req.get('user-agent') ?? '').slice(0, 300) || null,
    },
  });
  res.cookie(COOKIE_SESSAO, token, opcoesCookie());
  return sessao;
}

export function limparCookieSessao(res: Response) {
  const { maxAge: _ignorado, ...opcoes } = opcoesCookie();
  res.clearCookie(COOKIE_SESSAO, opcoes);
}

export async function encerrarSessao(sessaoId: string) {
  await prisma.sessao.deleteMany({ where: { id: sessaoId } });
}

/** Invalida todas as sessões do usuário (revogação, bloqueio, troca de senha). */
export async function encerrarSessoesDoUsuario(usuarioId: string, excetoSessaoId?: string) {
  await prisma.sessao.deleteMany({
    where: { usuarioId, ...(excetoSessaoId ? { id: { not: excetoSessaoId } } : {}) },
  });
}

export async function limparSessoesExpiradas() {
  const limiteInatividade = new Date(Date.now() - env.SESSAO_INATIVIDADE_MINUTOS * 60 * 1000);
  const r = await prisma.sessao.deleteMany({
    where: { OR: [{ expiraEm: { lt: new Date() } }, { ultimaAtividade: { lt: limiteInatividade } }] },
  });
  await prisma.tokenSenha.deleteMany({ where: { expiraEm: { lt: new Date(Date.now() - 7 * 24 * 3600 * 1000) } } });
  return r.count;
}
