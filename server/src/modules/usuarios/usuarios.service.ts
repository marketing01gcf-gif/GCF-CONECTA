import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { tokenAleatorio } from '../../lib/cripto';
import type { PerfilInterno, StatusUsuario } from '../../../../shared/dominio';
import { exigirSenhaForte, gerarHashSenha, gerarSenhaTemporaria } from '../auth/senha';
import { criarTokenSenha, usuarioPublico } from '../auth/auth.service';
import { encerrarSessoesDoUsuario } from '../auth/sessao.service';
import { PERFIS_QUE_OPERAM } from '../acesso/capacidades';
import { auditar } from '../auditoria/auditoria.service';
import { enviarEmailDireto } from '../notificacoes/canais';
import { redefinirMfaDeUsuario } from '../auth/mfa.service';

export async function listarUsuarios(f: {
  tipo?: string;
  status?: string;
  busca?: string;
  perfilInterno?: string;
  pagina: number;
  porPagina: number;
}) {
  const where = {
    ...(f.tipo ? { tipo: f.tipo } : {}),
    ...(f.status ? { status: f.status } : {}),
    ...(f.perfilInterno ? { perfilInterno: f.perfilInterno } : {}),
    ...(f.busca ? { OR: [{ email: { contains: f.busca.toLowerCase() } }, { nome: { contains: f.busca } }] } : {}),
  };
  const [itens, total] = await Promise.all([
    prisma.usuario.findMany({
      where,
      orderBy: [{ tipo: 'desc' }, { nome: 'asc' }],
      skip: (f.pagina - 1) * f.porPagina,
      take: f.porPagina,
      include: { _count: { select: { vinculos: { where: { status: 'APROVADO' } } } } },
    }),
    prisma.usuario.count({ where }),
  ]);
  return {
    itens: itens.map((u) => ({
      ...usuarioPublico(u),
      bloqueadoTemporariamente: !!u.bloqueadoAte && u.bloqueadoAte.getTime() > Date.now(),
      /** Está com senha temporária: ainda não trocou */
      trocaSenhaObrigatoria: u.trocarSenhaObrigatoria,
      vinculosAprovados: u._count.vinculos,
    })),
    total,
    pagina: f.pagina,
    porPagina: f.porPagina,
  };
}

/** Lista simples de quem pode responder por uma carteira (para selects de responsável): Fiscal e Administrador ativos (D324). */
export async function listarEquipe() {
  return prisma.usuario.findMany({
    where: { tipo: 'INTERNO', status: 'ATIVO', perfilInterno: { in: PERFIS_QUE_OPERAM } },
    select: { id: true, nome: true, email: true, perfilInterno: true },
    orderBy: { nome: 'asc' },
  });
}

export async function detalharUsuario(id: string) {
  const u = await prisma.usuario.findUnique({
    where: { id },
    include: {
      vinculos: {
        include: { empresa: { select: { id: true, razaoSocial: true, cnpj: true } } },
        orderBy: { criadoEm: 'desc' },
      },
      _count: { select: { sessoes: true } },
    },
  });
  if (!u) throw erro.naoEncontrado('Usuário não encontrado.');
  return {
    ...usuarioPublico(u),
    bloqueadoAte: u.bloqueadoAte,
    termoAceitoEm: u.termoAceitoEm,
    trocaSenhaObrigatoria: u.trocarSenhaObrigatoria,
    sessoesAtivas: u._count.sessoes,
    vinculos: u.vinculos,
  };
}

export async function criarUsuarioInterno(req: Request, dados: { nome: string; email: string; telefone?: string | null; perfilInterno: PerfilInterno }) {
  if (await prisma.usuario.findUnique({ where: { email: dados.email } })) throw erro.conflito('Já existe um usuário com este e-mail.');
  const usuario = await prisma.usuario.create({
    data: {
      nome: dados.nome,
      email: dados.email,
      telefone: dados.telefone ?? null,
      // Senha aleatória inutilizável: o usuário define a própria pelo link.
      senhaHash: await gerarHashSenha(tokenAleatorio(32)),
      tipo: 'INTERNO',
      perfilInterno: dados.perfilInterno,
      status: 'ATIVO',
    },
  });
  const link = await criarTokenSenha(usuario.id, 'DEFINICAO', 72);
  const emailEnviado = await enviarEmailDireto(usuario.email, usuario.nome, {
    tipo: 'SENHA_DEFINICAO',
    titulo: 'Defina sua senha de acesso',
    mensagem: 'Sua conta da equipe GCF foi criada. Clique no botão para definir sua senha. O link vale por 72 horas.',
    link,
  }).catch(() => false);
  await auditar({ req, acao: 'usuario.criado', entidade: 'Usuario', entidadeId: usuario.id, depois: { nome: usuario.nome, email: usuario.email, perfilInterno: usuario.perfilInterno } });
  return { usuario: usuarioPublico(usuario), link: emailEnviado ? null : link, emailEnviado };
}

async function garantirOutroAdminAtivo(usuarioId: string) {
  const outros = await prisma.usuario.count({
    where: { tipo: 'INTERNO', perfilInterno: 'ADMIN', status: 'ATIVO', id: { not: usuarioId } },
  });
  if (outros === 0) throw erro.regra('Não é possível remover o último administrador ativo do sistema.');
}

export async function atualizarUsuario(
  req: Request,
  id: string,
  dados: { nome?: string; telefone?: string | null; status?: StatusUsuario; perfilInterno?: PerfilInterno; desbloquear?: boolean },
) {
  const atual = await prisma.usuario.findUnique({ where: { id } });
  if (!atual) throw erro.naoEncontrado('Usuário não encontrado.');
  const euMesmo = req.auth!.usuario.id === id;

  if (dados.status && dados.status !== 'ATIVO' && euMesmo) throw erro.regra('Você não pode bloquear ou revogar o próprio acesso.');
  if (dados.perfilInterno && atual.tipo !== 'INTERNO') throw erro.regra('Perfil interno só se aplica a usuários da equipe.');
  const perdeAdmin =
    atual.perfilInterno === 'ADMIN' &&
    atual.status === 'ATIVO' &&
    ((dados.status && dados.status !== 'ATIVO') || (dados.perfilInterno && dados.perfilInterno !== 'ADMIN'));
  if (perdeAdmin) await garantirOutroAdminAtivo(id);

  const atualizado = await prisma.usuario.update({
    where: { id },
    data: {
      ...(dados.nome !== undefined ? { nome: dados.nome } : {}),
      ...(dados.telefone !== undefined ? { telefone: dados.telefone } : {}),
      ...(dados.status ? { status: dados.status } : {}),
      ...(dados.perfilInterno ? { perfilInterno: dados.perfilInterno } : {}),
      ...(dados.desbloquear ? { bloqueadoAte: null, tentativasFalhas: 0 } : {}),
    },
  });

  // Revogação/bloqueio: efeito imediato — encerra todas as sessões.
  if ((dados.status && dados.status !== 'ATIVO') || (dados.perfilInterno && dados.perfilInterno !== atual.perfilInterno)) {
    await encerrarSessoesDoUsuario(id);
  }
  await auditar({
    req,
    acao: dados.status && dados.status !== atual.status ? `usuario.status_${dados.status.toLowerCase()}` : 'usuario.atualizado',
    entidade: 'Usuario',
    entidadeId: id,
    antes: { nome: atual.nome, telefone: atual.telefone, status: atual.status, perfilInterno: atual.perfilInterno },
    depois: dados,
  });
  return usuarioPublico(atualizado);
}

/** Gera link de redefinição de senha (enviado por e-mail ou exibido uma vez ao admin). */
export async function resetarSenha(req: Request, id: string) {
  const u = await prisma.usuario.findUnique({ where: { id } });
  if (!u) throw erro.naoEncontrado('Usuário não encontrado.');
  const link = await criarTokenSenha(u.id, 'DEFINICAO', 24);
  const emailEnviado = await enviarEmailDireto(u.email, u.nome, {
    tipo: 'SENHA_RECUPERACAO',
    titulo: 'Redefinição de senha solicitada pelo escritório',
    mensagem: 'O escritório gerou um link para você criar uma nova senha. O link vale por 24 horas.',
    link,
  }).catch(() => false);
  await auditar({ req, acao: 'usuario.reset_senha', entidade: 'Usuario', entidadeId: id, depois: { emailEnviado } });
  return { link: emailEnviado ? null : link, emailEnviado };
}

export async function resetarMfa(req: Request, id: string) {
  await redefinirMfaDeUsuario(req, id);
}

export type DadosSenhaTemporaria = { modo: 'GERAR' } | { modo: 'DIGITAR'; senha: string };

/**
 * Item 2 — "Redefinir senha" por Gestor/Administrador: define uma senha temporária para OUTRA pessoa (equipe ou cliente).
 * Regras: ninguém redefine a própria senha por aqui (usa "Meu perfil"); o Gestor só para Fiscais e clientes (Administrador
 * e Gestor → 403); o Administrador para qualquer outra pessoa. Efeitos, numa transação: novo hash, troca obrigatória no
 * próximo acesso, bloqueio por tentativas zerado, links de senha pendentes invalidados e TODAS as sessões da pessoa
 * encerradas. O MFA da pessoa continua valendo. A senha nunca é gravada (só o hash) nem vai para a auditoria; a gerada
 * volta UMA vez, nesta resposta.
 */
export async function definirSenhaTemporaria(req: Request, id: string, dados: DadosSenhaTemporaria) {
  const ator = req.auth!.usuario;
  if (ator.id === id) throw erro.regra('Para trocar a sua própria senha, use "Meu perfil".');
  const alvo = await prisma.usuario.findUnique({ where: { id } });
  if (!alvo) throw erro.naoEncontrado('Usuário não encontrado.');
  if (ator.perfilInterno !== 'ADMIN') {
    const permitido = alvo.tipo === 'EXTERNO' || (alvo.tipo === 'INTERNO' && alvo.perfilInterno === 'FISCAL');
    if (!permitido) throw erro.proibido('O Gestor só pode redefinir a senha de Fiscais e de clientes.');
  }

  let senha: string;
  if (dados.modo === 'GERAR') {
    senha = gerarSenhaTemporaria(alvo.email);
  } else {
    exigirSenhaForte(dados.senha, alvo.email);
    senha = dados.senha;
  }
  const senhaHash = await gerarHashSenha(senha);
  const modo = dados.modo === 'GERAR' ? 'GERADA' : 'DIGITADA';
  const agora = new Date();

  const sessoesEncerradas = await prisma.$transaction(async (tx) => {
    await tx.usuario.update({
      where: { id },
      data: { senhaHash, trocarSenhaObrigatoria: true, senhaAlteradaEm: agora, tentativasFalhas: 0, bloqueadoAte: null },
    });
    await tx.tokenSenha.updateMany({ where: { usuarioId: id, usadoEm: null }, data: { usadoEm: agora } });
    const { count } = await tx.sessao.deleteMany({ where: { usuarioId: id } });
    await auditar(
      {
        req,
        acao: 'usuario.senha_temporaria',
        entidade: 'Usuario',
        entidadeId: id,
        depois: { alvo: { id: alvo.id, email: alvo.email, tipo: alvo.tipo, perfilInterno: alvo.perfilInterno }, modo, sessoesEncerradas: count, trocaObrigatoria: true },
      },
      tx,
    );
    return count;
  });

  return { modo, sessoesEncerradas, ...(dados.modo === 'GERAR' ? { senhaTemporaria: senha } : {}) };
}
