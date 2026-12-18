import type { Request } from 'express';
import rateLimit, { ipKeyGenerator, type Options } from 'express-rate-limit';
import { env } from '../config/env';

// Limites de requisições (armazenamento em memória: rode uma única instância do Node,
// ou troque por um store compartilhado — ex.: Redis — ao escalar horizontalmente).
//
// Atenção: toda a equipe do escritório costuma sair pelo MESMO IP público. Por isso os
// limites sensíveis combinam IP + conta (ou sessão), e o teto apenas por IP é folgado.

function limite(janelaMin: number, max: number, mensagem: string, extra: Partial<Options> = {}) {
  return rateLimit({
    windowMs: janelaMin * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => env.RATE_LIMIT_DESATIVADO,
    message: { erro: mensagem, codigo: 'MUITAS_TENTATIVAS' },
    ...extra,
  });
}

const ip = (req: Request) => ipKeyGenerator(req.ip ?? '0.0.0.0');
const emailDoCorpo = (req: Request) => String((req.body as { email?: unknown } | undefined)?.email ?? '').trim().toLowerCase().slice(0, 254);

/** Login: 10 tentativas por conta+IP e 200 por IP a cada 15 min (o bloqueio da conta é tratado à parte). */
const loginPorConta = limite(15, 10, 'Muitas tentativas de login para esta conta. Aguarde 15 minutos.', { keyGenerator: (req) => `login:${ip(req)}:${emailDoCorpo(req)}` });
const loginPorIp = limite(15, 200, 'Muitas tentativas de login a partir desta rede. Aguarde alguns minutos.', { keyGenerator: (req) => `login-ip:${ip(req)}` });
export const limiteLogin = [loginPorIp, loginPorConta];

/** MFA: por sessão (cada pessoa tem a sua), com teto por IP. */
export const limiteMfa = [
  limite(15, 300, 'Muitas verificações a partir desta rede. Aguarde alguns minutos.', { keyGenerator: (req) => `mfa-ip:${ip(req)}` }),
  limite(15, 10, 'Muitas tentativas de verificação. Aguarde 15 minutos.', { keyGenerator: (req) => `mfa:${req.auth?.sessao.id ?? ip(req)}` }),
];

export const limiteCadastro = limite(60, 20, 'Muitos cadastros a partir desta rede. Tente novamente mais tarde.', { keyGenerator: (req) => `cadastro:${ip(req)}` });

/** Recuperação de senha: por e-mail+IP (evita spam para uma mesma conta) e teto por IP. */
export const limiteRecuperacao = [
  limite(15, 50, 'Muitas solicitações a partir desta rede. Aguarde alguns minutos.', { keyGenerator: (req) => `rec-ip:${ip(req)}` }),
  limite(15, 5, 'Muitas solicitações para este e-mail. Aguarde alguns minutos e tente novamente.', { keyGenerator: (req) => `rec:${ip(req)}:${emailDoCorpo(req) || 'token'}` }),
];

/** 8.4 — confirmação de e-mail (enviar link / abrir link): teto por IP e por conta (ou IP, no link público). */
export const limiteConfirmacaoEmail = [
  limite(15, 50, 'Muitas solicitações a partir desta rede. Aguarde alguns minutos.', { keyGenerator: (req) => `conf-ip:${ip(req)}` }),
  limite(15, 10, 'Muitos pedidos de confirmação de e-mail. Aguarde alguns minutos e tente novamente.', { keyGenerator: (req) => `conf:${req.auth?.usuario.id ?? ip(req)}` }),
];

/** Solicitação de acesso a CNPJ: por usuário (dificulta enumeração de CNPJs). */
export const limiteSolicitacaoAcesso = limite(60, 20, 'Muitas solicitações de acesso. Tente novamente mais tarde.', { keyGenerator: (req) => `vinculo:${req.auth?.usuario.id ?? ip(req)}` });

/** Teto geral da API por IP — folgado para o escritório inteiro atrás de um único IP. */
export const limiteGeralApi = limite(1, 1500, 'Muitas requisições. Aguarde um instante.', { keyGenerator: (req) => `api:${ip(req)}` });

/** Erros de tela enviados pelo navegador para o registro da /saude (Bloco 9): 30 por IP a cada 10 min. */
export const limiteErrosTela = limite(10, 30, 'Muitos registros de erro.', { keyGenerator: (req) => `erro-tela:${ip(req)}` });
