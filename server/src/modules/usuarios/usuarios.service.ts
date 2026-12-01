import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { tokenAleatorio } from '../../lib/cripto';
import type { PerfilInterno, StatusUsuario } from '../../../../shared/dominio';
import { gerarHashSenha } from '../auth/senha';
import { criarTokenSenha, usuarioPublico } from '../auth/auth.service';
import { encerrarSessoesDoUsuario } from '../auth/sessao.service';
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
      vinculosAprovados: u._count.vinculos,
    })),
    total,
    pagina: f.pagina,
    porPagina: f.porPagina,
  };
}

/** Lista simples de usuários internos ativos (para selects de responsável). */
export async function listarEquipe() {
  return prisma.usuario.findMany({
    where: { tipo: 'INTERNO', status: 'ATIVO' },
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
