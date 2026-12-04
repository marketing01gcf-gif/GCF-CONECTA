import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { sha256 } from '../lib/cripto';
import { erro } from '../lib/erros';
import { COOKIE_SESSAO, limparCookieSessao } from '../modules/auth/sessao.service';
import { capacidadesInternas } from '../modules/acesso/acesso.service';
import { obterConfig } from '../modules/config/config.service';
import type { Capacidade } from '../modules/acesso/capacidades';

/**
 * Carrega a sessão a partir do cookie. Sessões expiradas (tempo absoluto ou
 * inatividade) ou de usuários não ATIVOS são removidas imediatamente.
 * Requisições com o header "X-Atividade-Passiva: 1" (ex.: contagem de
 * notificações em segundo plano) não renovam a inatividade.
 */
export async function carregarSessao(req: Request, res: Response, next: NextFunction) {
  const token: string | undefined = req.cookies?.[COOKIE_SESSAO];
  if (!token) return next();

  const sessao = await prisma.sessao.findUnique({ where: { tokenHash: sha256(token) }, include: { usuario: true } });
  if (!sessao) {
    limparCookieSessao(res);
    req.sessaoExpirada = true;
    return next();
  }

  const agora = Date.now();
  const inativa = agora - sessao.ultimaAtividade.getTime() > env.SESSAO_INATIVIDADE_MINUTOS * 60 * 1000;
  if (sessao.expiraEm.getTime() < agora || inativa || sessao.usuario.status !== 'ATIVO') {
    await prisma.sessao.deleteMany({ where: { id: sessao.id } });
    limparCookieSessao(res);
    req.sessaoExpirada = true;
    return next();
  }

  const passiva = req.get('x-atividade-passiva') === '1';
  if (!passiva && agora - sessao.ultimaAtividade.getTime() > 60 * 1000) {
    await prisma.sessao.update({ where: { id: sessao.id }, data: { ultimaAtividade: new Date() } });
  }

  const { usuario, ...dadosSessao } = sessao;
  req.auth = { sessao: dadosSessao, usuario, capacidades: await capacidadesInternas(usuario) };
  next();
}

interface OpcoesAuth {
  /** Permite acesso com MFA ainda não verificado nesta sessão (rota de verificação) */
  permitirMfaPendente?: boolean;
  /** Permite acesso quando o MFA é obrigatório e ainda não foi configurado */
  permitirSemMfaConfigurado?: boolean;
  /** Permite acesso com a troca de senha obrigatória pendente (senha temporária): /auth/me, verificação de MFA e a própria troca */
  permitirTrocaSenhaPendente?: boolean;
}

export function requireAuth(opcoes: OpcoesAuth = {}) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      throw req.sessaoExpirada
        ? erro.naoAutenticado('Sua sessão expirou. Entre novamente.', 'SESSAO_EXPIRADA')
        : erro.naoAutenticado('Faça login para continuar.');
    }
    const { usuario, sessao } = req.auth;
    if (usuario.mfaAtivo && !sessao.mfaVerificado && !opcoes.permitirMfaPendente) {
      throw erro.naoAutenticado('Informe o código de verificação em duas etapas.', 'MFA_REQUERIDO');
    }
    // Senha temporária (definida por Gestor/Administrador): depois do MFA, nada além da troca de senha
    if (usuario.trocarSenhaObrigatoria && !opcoes.permitirTrocaSenhaPendente) {
      throw erro.regra('Troque a senha temporária para continuar.', 'TROCA_SENHA_OBRIGATORIA');
    }
    if (
      usuario.tipo === 'INTERNO' &&
      !usuario.mfaAtivo &&
      !opcoes.permitirSemMfaConfigurado &&
      (await obterConfig('mfa.obrigatorioInternos'))
    ) {
      throw erro.regra('Configure a verificação em duas etapas para continuar.', 'MFA_CONFIGURACAO_OBRIGATORIA');
    }
    next();
  };
}

export function requireExterno(req: Request, _res: Response, next: NextFunction) {
  if (req.auth?.usuario.tipo !== 'EXTERNO') throw erro.proibido('Área exclusiva para clientes.');
  next();
}

export function requireInterno(req: Request, _res: Response, next: NextFunction) {
  if (req.auth?.usuario.tipo !== 'INTERNO' || !req.auth.capacidades.has('interno.acessar')) {
    throw erro.proibido('Área exclusiva da equipe GCF.');
  }
  next();
}

/** Exige uma (ou qualquer uma de várias) capability interna. */
export function requireCap(...caps: Capacidade[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const minhas = req.auth?.capacidades;
    if (!minhas || !caps.some((c) => minhas.has(c))) throw erro.proibido();
    next();
  };
}
