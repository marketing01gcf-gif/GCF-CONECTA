import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { comparacaoSegura, tokenAleatorio } from '../lib/cripto';
import { erro } from '../lib/erros';

/**
 * Proteção CSRF por "double submit": o token fica num cookie httpOnly e o
 * front o envia no header X-CSRF-Token (obtido em GET /api/auth/csrf).
 * Um site de terceiros não consegue ler o token nem definir o header.
 */
export const COOKIE_CSRF = 'gcf_csrf';
const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function emitirTokenCsrf(req: Request, res: Response): string {
  let token: string | undefined = req.cookies?.[COOKIE_CSRF];
  if (!token || token.length < 32) {
    token = tokenAleatorio(32);
    res.cookie(COOKIE_CSRF, token, {
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: 'strict',
      path: '/',
    });
  }
  return token;
}

export function verificarCsrf(req: Request, _res: Response, next: NextFunction) {
  if (METODOS_SEGUROS.has(req.method)) return next();
  const cookie: string | undefined = req.cookies?.[COOKIE_CSRF];
  const header = req.get('x-csrf-token');
  if (!cookie || !header || !comparacaoSegura(cookie, header)) {
    throw erro.proibido('Sessão de segurança inválida. Recarregue a página e tente novamente.');
  }
  next();
}
