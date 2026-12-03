import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { Prisma } from '@prisma/client';
import { AppError } from '../lib/erros';
import { env } from '../config/env';
import { registrarErro } from '../modules/sistema/erros.service';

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

  // Envio de arquivo que chegou quebrado (formulário multipart malformado, conexão cortada, nome inválido)
  if (err instanceof Error && /^(Malformed part header|Unexpected end of form|Multipart: Boundary not found|Malformed urlencoded form)/i.test(err.message)) {
    res.status(400).json({ erro: 'Não foi possível receber o arquivo. Envie de novo; se continuar, renomeie o arquivo com um nome simples.', codigo: 'ENVIO_INVALIDO' });
    return;
  }

  // JSON malformado no corpo
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ erro: 'Corpo da requisição inválido.', codigo: 'JSON_INVALIDO' });
    return;
  }

  // Erros 4xx do Express/body-parser (ex.: corpo grande demais): mensagem em português, sem detalhe técnico
  const status = typeof err === 'object' && err !== null ? Number((err as { status?: unknown; statusCode?: unknown }).status ?? (err as { statusCode?: unknown }).statusCode) : NaN;
  if (status >= 400 && status < 500) {
    res.status(status).json(
      status === 413
        ? { erro: 'O conteúdo enviado é grande demais.', codigo: 'GRANDE_DEMAIS' }
        : { erro: 'Não foi possível processar o pedido. Confira os dados e tente novamente.', codigo: 'REQUISICAO_INVALIDA' },
    );
    return;
  }

  console.error(`[erro] ${req.method} ${req.originalUrl}`, err);
  // Bloco 9: fica no registro de erros da /saude (sem corpo da requisição); o usuário vê só a mensagem em português
  void registrarErro({
    origem: 'SERVIDOR',
    mensagem: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    detalhe: err instanceof Error ? (err.stack ?? null) : null,
    rota: req.originalUrl,
    metodo: req.method,
    status: 500,
    usuarioId: req.auth?.usuario.id ?? null,
  });
  res.status(500).json({ erro: 'Algo deu errado do nosso lado. Tente novamente em instantes; se continuar, avise o escritório.', codigo: 'ERRO_INTERNO' });
}
