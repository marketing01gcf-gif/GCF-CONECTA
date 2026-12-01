import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { Prisma } from '@prisma/client';
import { AppError } from '../lib/erros';
import { env } from '../config/env';

/** Tratamento centralizado de erros da API (mensagens em português). */
export function tratadorErros(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return;

  if (err instanceof AppError) {
    res.status(err.status).json({ erro: err.message, codigo: err.codigo, detalhes: err.detalhes });
    return;
  }

  if (err instanceof multer.MulterError) {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? `Arquivo maior que o limite de ${env.UPLOAD_TAMANHO_MAXIMO_MB} MB.`
        : err.code === 'LIMIT_FILE_COUNT'
          ? 'Arquivos demais em um único envio.'
          : 'Não foi possível receber o arquivo.';
    res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ erro: msg, codigo: err.code });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({ erro: 'Já existe um registro com estes dados.', codigo: 'DUPLICADO' });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({ erro: 'Registro não encontrado.', codigo: 'NAO_ENCONTRADO' });
      return;
    }
  }

  // JSON malformado no corpo
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ erro: 'Corpo da requisição inválido.', codigo: 'JSON_INVALIDO' });
    return;
  }

  console.error(`[erro] ${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ erro: 'Erro interno. Tente novamente em instantes.', codigo: 'ERRO_INTERNO' });
}
