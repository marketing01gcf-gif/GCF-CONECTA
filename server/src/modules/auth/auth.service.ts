import type { Request, Response } from 'express';
import type { Usuario } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { AppError, erro } from '../../lib/erros';
import { sha256, tokenAleatorio } from '../../lib/cripto';
import { MENSAGEM_CONTEXTO_LOGIN, ROTA_LOGIN, TERMO_VERSAO_ATUAL, contextoDoTipo, type ContextoLogin } from '../../../../shared/dominio';
import { exigirSenhaForte, gerarHashSenha, obterHashFicticio, verificarSenha } from './senha';
import { criarSessao, encerrarSessao, encerrarSessoesDoUsuario, limparCookieSessao } from './sessao.service';
import { auditar } from '../auditoria/auditoria.service';
import { enviarEmailDireto } from '../notificacoes/canais';
import { calcularAcessosExternos } from '../acesso/acesso.service';
import { obterConfig } from '../config/config.service';
import { decifrar } from '../../lib/cripto';
import { verificarTotp } from './totp';
import { enviarConfirmacaoEmail } from './confirmacaoEmail.service';

const MSG_LOGIN_INVALIDO = 'E-mail ou senha inválidos.';

export function usuarioPublico(u: Usuario) {
  return {
    id: u.id,
    nome: u.nome,
    email: u.email,
    telefone: u.telefone,
    tipo: u.tipo,
    perfilInterno: u.perfilInterno,
    status: u.status,
    mfaAtivo: u.mfaAtivo,
    ultimoAcesso: u.ultimoAcesso,
    termoVersao: u.termoVersao,
    criadoEm: u.criadoEm,
    /** 8.4 — e-mail confirmado por link (clientes) */
    emailConfirmado: !!u.emailConfirmadoEm,
  };
}

export async function cadastrar(
  req: Request,
  res: Response,
  dados: { nome: string; email: string; telefone?: string | null; senha: string },
) {
  exigirSenhaForte(dados.senha, dados.email);
  const existente = await prisma.usuario.findUnique({ where: { email: dados.email } });
  if (existente) {
    await auditar({ req, usuarioId: null, usuarioEmail: dados.email, acao: 'usuario.cadastro_duplicado' });
    throw erro.conflito('Este e-mail já possui cadastro. Use "Esqueci minha senha" para recuperar o acesso.');
  }
  const usuario = await prisma.usuario.create({
    data: {
      nome: dados.nome,
      email: dados.email,
      telefone: dados.telefone ?? null,
      senhaHash: await gerarHashSenha(dados.senha),
      tipo: 'EXTERNO',
      status: 'ATIVO',
      termoAceitoEm: new Date(),
      termoVersao: TERMO_VERSAO_ATUAL,
      senhaAlteradaEm: new Date(),
      ultimoAcesso: new Date(),
    },
  });
  await auditar({ req, usuarioId: usuario.id, usuarioEmail: usuario.email, acao: 'usuario.cadastro', entidade: 'Usuario', entidadeId: usuario.id, depois: { nome: usuario.nome, email: usuario.email } });
  await auditar({ req, usuarioId: usuario.id, usuarioEmail: usuario.email, acao: 'termo.aceite', entidade: 'Usuario', entidadeId: usuario.id, depois: { versao: TERMO_VERSAO_ATUAL } });
  await criarSessao(req, res, usuario.id, true);
  // 8.4 — link de confirmação do e-mail (não bloqueia o cadastro se o envio falhar)
  await enviarConfirmacaoEmail(req, usuario).catch((e) => console.error('[cadastro] falha ao gerar confirmação de e-mail', e));
  return usuario;
}

export async function login(req: Request, res: Response, email: string, senha: string, contexto: ContextoLogin = 'CLIENTE') {
  const usuario = await prisma.usuario.findUnique({ where: { email } });
  if (!usuario) {
    await verificarSenha(await obterHashFicticio(), senha); // tempo constante
    await auditar({ req, usuarioId: null, usuarioEmail: email, acao: 'login.falha', depois: { motivo: 'usuario_inexistente' } });
    throw erro.naoAutenticado(MSG_LOGIN_INVALIDO, 'LOGIN_INVALIDO');
  }

  if (usuario.bloqueadoAte && usuario.bloqueadoAte.getTime() > Date.now()) {
    await auditar({ req, usuarioId: usuario.id, usuarioEmail: email, acao: 'login.falha', depois: { motivo: 'bloqueio_temporario' } });
    const minutos = Math.ceil((usuario.bloqueadoAte.getTime() - Date.now()) / 60000);
    throw erro.muitasTentativas(`Acesso temporariamente bloqueado por excesso de tentativas. Tente novamente em ${minutos} minuto(s).`);
  }

  const ok = await verificarSenha(usuario.senhaHash, senha);
  if (!ok) {
    const tentativas = usuario.tentativasFalhas + 1;
    const bloquear = tentativas >= env.LOGIN_MAX_TENTATIVAS;
    await prisma.usuario.update({
      where: { id: usuario.id },
      data: bloquear
        ? { tentativasFalhas: 0, bloqueadoAte: new Date(Date.now() + env.LOGIN_BLOQUEIO_MINUTOS * 60000) }
        : { tentativasFalhas: tentativas },
    });
    await auditar({ req, usuarioId: usuario.id, usuarioEmail: email, acao: bloquear ? 'login.bloqueio_temporario' : 'login.falha', depois: { motivo: 'senha_incorreta', tentativas } });
    if (bloquear) {
      throw erro.muitasTentativas(`Acesso temporariamente bloqueado por excesso de tentativas. Tente novamente em ${env.LOGIN_BLOQUEIO_MINUTOS} minutos.`);
    }
    throw erro.naoAutenticado(MSG_LOGIN_INVALIDO, 'LOGIN_INVALIDO');
  }

  if (usuario.status !== 'ATIVO') {
    await auditar({ req, usuarioId: usuario.id, usuarioEmail: email, acao: 'login.negado', depois: { status: usuario.status } });
    throw erro.proibido('Seu acesso está desativado. Entre em contato com o escritório.');
  }

  // Tela certa (8.2): conferida só DEPOIS da senha (quem erra a senha recebe a mensagem genérica) e ANTES
  // do MFA. Não conta como tentativa falha nem cria sessão; o usuário é levado à tela certa.
  const contextoCerto = contextoDoTipo(usuario.tipo);
  if (contexto !== contextoCerto) {
    await auditar({ req, usuarioId: usuario.id, usuarioEmail: email, acao: 'login.contexto_incorreto', depois: { contexto, contextoCerto } });
    throw new AppError(403, MENSAGEM_CONTEXTO_LOGIN[contextoCerto], 'CONTEXTO_INCORRETO', { contextoCerto, rota: ROTA_LOGIN[contextoCerto] });
  }

  await prisma.usuario.update({
    where: { id: usuario.id },
    data: { tentativasFalhas: 0, bloqueadoAte: null, ultimoAcesso: new Date() },
  });
  // Nova sessão a cada login (evita fixação de sessão); encerra a anterior, se houver.
  if (req.auth) await encerrarSessao(req.auth.sessao.id);
  await criarSessao(req, res, usuario.id, !usuario.mfaAtivo);
  await auditar({ req, usuarioId: usuario.id, usuarioEmail: email, acao: 'login.sucesso', depois: { mfa: usuario.mfaAtivo, contexto } });
  return { mfaRequerido: usuario.mfaAtivo };
}

/** Segunda etapa do login (TOTP). */
export async function verificarMfaLogin(req: Request, codigo: string) {
  const { usuario, sessao } = req.auth!;
  if (!usuario.mfaAtivo || !usuario.mfaSegredo) return;
  if (sessao.mfaVerificado) return;
  const passo = verificarTotp(decifrar(usuario.mfaSegredo), codigo, usuario.mfaUltimoPasso);
  if (passo === null) {
    const tentativas = usuario.tentativasFalhas + 1;
    const bloquear = tentativas >= env.LOGIN_MAX_TENTATIVAS;
    await prisma.usuario.update({
      where: { id: usuario.id },
      data: bloquear
        ? { tentativasFalhas: 0, bloqueadoAte: new Date(Date.now() + env.LOGIN_BLOQUEIO_MINUTOS * 60000) }
        : { tentativasFalhas: tentativas },
    });
    await auditar({ req, acao: 'mfa.falha', depois: { tentativas } });
    if (bloquear) {
      await encerrarSessoesDoUsuario(usuario.id);
      throw erro.muitasTentativas('Muitas tentativas inválidas. Faça login novamente em alguns minutos.');
    }
    throw erro.requisicao('Código inválido. Confira o aplicativo autenticador e tente novamente.');
  }
  await prisma.$transaction([
    prisma.usuario.update({ where: { id: usuario.id }, data: { mfaUltimoPasso: passo, tentativasFalhas: 0 } }),
    prisma.sessao.update({ where: { id: sessao.id }, data: { mfaVerificado: true } }),
  ]);
  await auditar({ req, acao: 'mfa.sucesso' });
}

export async function logout(req: Request, res: Response) {
  if (req.auth) {
    await encerrarSessao(req.auth.sessao.id);
    await auditar({ req, acao: 'logout' });
  }
  limparCookieSessao(res);
}

/** Cria token de senha e retorna o link (para e-mail ou exibição única ao admin). */
export async function criarTokenSenha(usuarioId: string, finalidade: 'RECUPERACAO' | 'DEFINICAO', horas: number) {
  const token = tokenAleatorio(32);
  await prisma.tokenSenha.updateMany({ where: { usuarioId, usadoEm: null }, data: { usadoEm: new Date() } });
  await prisma.tokenSenha.create({
    data: { usuarioId, tokenHash: sha256(token), finalidade, expiraEm: new Date(Date.now() + horas * 3600 * 1000) },
  });
  return `${env.APP_URL}/redefinir-senha?token=${encodeURIComponent(token)}`;
}

export async function solicitarRecuperacao(req: Request, email: string) {
  const usuario = await prisma.usuario.findUnique({ where: { email } });
  await auditar({ req, usuarioId: usuario?.id ?? null, usuarioEmail: email, acao: 'senha.recuperacao_solicitada', depois: { existe: !!usuario } });
  if (!usuario || usuario.status !== 'ATIVO') return; // resposta neutra
  const link = await criarTokenSenha(usuario.id, 'RECUPERACAO', 1);
  await enviarEmailDireto(usuario.email, usuario.nome, {
    tipo: 'SENHA_RECUPERACAO',
    titulo: 'Redefinição de senha',
    mensagem: 'Clique no botão abaixo para criar uma nova senha. O link vale por 1 hora. Se você não fez este pedido, ignore esta mensagem.',
    link,
  }).catch((e) => console.error('[recuperacao] falha ao enviar e-mail', e));
}

export async function redefinirSenha(req: Request, res: Response, token: string, novaSenha: string) {
  const registro = await prisma.tokenSenha.findUnique({ where: { tokenHash: sha256(token) }, include: { usuario: true } });
  if (!registro || registro.usadoEm || registro.expiraEm.getTime() < Date.now()) {
    throw erro.regra('Link inválido ou expirado. Solicite uma nova redefinição de senha.', 'TOKEN_INVALIDO');
  }
  if (registro.usuario.status !== 'ATIVO') throw erro.proibido('Seu acesso está desativado. Entre em contato com o escritório.');
  exigirSenhaForte(novaSenha, registro.usuario.email);
  await prisma.$transaction([
    prisma.usuario.update({
      where: { id: registro.usuarioId },
      // A senha nova foi escolhida pela própria pessoa: encerra uma eventual troca obrigatória (senha temporária)
      data: { senhaHash: await gerarHashSenha(novaSenha), senhaAlteradaEm: new Date(), tentativasFalhas: 0, bloqueadoAte: null, trocarSenhaObrigatoria: false },
    }),
    prisma.tokenSenha.update({ where: { id: registro.id }, data: { usadoEm: new Date() } }),
    prisma.sessao.deleteMany({ where: { usuarioId: registro.usuarioId } }),
  ]);
  limparCookieSessao(res);
  await auditar({ req, usuarioId: registro.usuarioId, usuarioEmail: registro.usuario.email, acao: 'senha.redefinida', depois: { finalidade: registro.finalidade } });
  return contextoDoTipo(registro.usuario.tipo);
}

export async function alterarSenha(req: Request, res: Response, senhaAtual: string, novaSenha: string) {
  const { usuario, sessao } = req.auth!;
  if (!(await verificarSenha(usuario.senhaHash, senhaAtual))) {
    throw erro.requisicao(usuario.trocarSenhaObrigatoria ? 'Senha temporária incorreta.' : 'Senha atual incorreta.');
  }
  if (senhaAtual === novaSenha) {
    throw erro.requisicao(usuario.trocarSenhaObrigatoria ? 'A nova senha deve ser diferente da senha temporária.' : 'A nova senha deve ser diferente da atual.');
  }
  exigirSenhaForte(novaSenha, usuario.email);
  await prisma.usuario.update({
    where: { id: usuario.id },
    // Trocou a senha: encerra a troca obrigatória (senha temporária definida pelo escritório)
    data: { senhaHash: await gerarHashSenha(novaSenha), senhaAlteradaEm: new Date(), trocarSenhaObrigatoria: false },
  });
  // Invalida TODAS as sessões (inclusive a atual) e emite uma nova para este dispositivo.
  await encerrarSessoesDoUsuario(usuario.id);
  await criarSessao(req, res, usuario.id, sessao.mfaVerificado || !usuario.mfaAtivo);
  await auditar({ req, acao: 'senha.alterada', entidade: 'Usuario', entidadeId: usuario.id, depois: usuario.trocarSenhaObrigatoria ? { trocaObrigatoria: true } : undefined });
}

export async function dadosSessao(req: Request) {
  const { usuario, sessao, capacidades } = req.auth!;
  const mfaPendente = usuario.mfaAtivo && !sessao.mfaVerificado;
  const mfaConfiguracaoObrigatoria =
    usuario.tipo === 'INTERNO' && !usuario.mfaAtivo && (await obterConfig('mfa.obrigatorioInternos'));

  let empresas: unknown[] = [];
  if (usuario.tipo === 'EXTERNO' && !mfaPendente) {
    const acessos = await calcularAcessosExternos(usuario.id);
    const lista = await prisma.empresa.findMany({
      where: { id: { in: [...acessos.keys()] } },
      select: { id: true, razaoSocial: true, nomeFantasia: true, cnpj: true, grupo: { select: { id: true, nome: true } } },
      orderBy: { razaoSocial: 'asc' },
    });
    empresas = lista.map((e) => ({
      ...e,
      perfis: acessos.get(e.id)!.perfis,
      capacidades: [...acessos.get(e.id)!.capacidades],
    }));
  }

  return {
    usuario: usuarioPublico(usuario),
    capacidades: [...capacidades],
    mfaPendente,
    mfaConfiguracaoObrigatoria,
    /** Senha temporária (definida por Gestor/Administrador): troca obrigatória antes de usar o sistema (depois do MFA) */
    trocaSenhaObrigatoria: usuario.trocarSenhaObrigatoria,
    termoAtualizado: usuario.termoVersao === TERMO_VERSAO_ATUAL,
    empresas,
  };
}

export async function aceitarTermo(req: Request) {
  const { usuario } = req.auth!;
  await prisma.usuario.update({ where: { id: usuario.id }, data: { termoAceitoEm: new Date(), termoVersao: TERMO_VERSAO_ATUAL } });
  await auditar({ req, acao: 'termo.aceite', entidade: 'Usuario', entidadeId: usuario.id, depois: { versao: TERMO_VERSAO_ATUAL } });
}
