import { prisma } from '../../lib/prisma';
import { canais, type MensagemCanal } from './canais';
import type { TipoNotificacao } from './templates';
import { capacidadesDoPerfilExterno, type Capacidade, type CapacidadeExterna } from '../acesso/capacidades';
import { capacidadesInternas } from '../acesso/acesso.service';

export interface NovaNotificacao {
  tipo: TipoNotificacao;
  titulo: string;
  mensagem: string;
  link?: string | null;
  empresaId?: string | null;
}

/**
 * Grava a notificação in-app para cada destinatário e dispara os canais
 * externos ativos (e-mail etc.) em segundo plano.
 */
export async function notificar(usuarioIds: string[], n: NovaNotificacao): Promise<void> {
  const ids = [...new Set(usuarioIds.filter(Boolean))];
  if (ids.length === 0) return;
  const usuarios = await prisma.usuario.findMany({
    where: { id: { in: ids }, status: 'ATIVO' },
    select: { id: true, nome: true, email: true, telefone: true },
  });
  if (usuarios.length === 0) return;

  await prisma.notificacao.createMany({
    data: usuarios.map((u) => ({
      usuarioId: u.id,
      tipo: n.tipo,
      titulo: n.titulo,
      mensagem: n.mensagem,
      link: n.link ?? null,
      empresaId: n.empresaId ?? null,
    })),
  });

  const ativos = canais.filter((c) => c.ativo());
  if (ativos.length === 0) return;
  const msg: MensagemCanal = { tipo: n.tipo, titulo: n.titulo, mensagem: n.mensagem, link: n.link };
  // Não bloqueia a requisição: entrega externa é "melhor esforço" e é registrada em log.
  void (async () => {
    for (const u of usuarios) {
      for (const canal of ativos) {
        try {
          await canal.enviar(u, msg);
        } catch (err) {
          console.error(`[notificacao:${canal.nome}] falha ao enviar para ${u.id}`, err);
        }
      }
    }
  })();
}

/** Usuários de cliente (ATIVOS, vínculo APROVADO) que têm a capability na empresa. */
export async function usuariosClienteComCapacidade(empresaId: string, cap: CapacidadeExterna): Promise<string[]> {
  const empresa = await prisma.empresa.findUnique({ where: { id: empresaId }, select: { grupoId: true } });
  if (!empresa) return [];
  const vinculos = await prisma.vinculoUsuarioEmpresa.findMany({
    where: {
      status: 'APROVADO',
      usuario: { status: 'ATIVO' },
      OR: [
        { empresaId },
        ...(empresa.grupoId ? [{ perfil: 'ADMIN_GRUPO', empresa: { grupoId: empresa.grupoId, ativa: true } }] : []),
      ],
    },
    select: { usuarioId: true, perfil: true },
  });
  return vinculos.filter((v) => capacidadesDoPerfilExterno(v.perfil).includes(cap)).map((v) => v.usuarioId);
}

/** Usuários internos ATIVOS que possuem a capability. */
export async function usuariosInternosComCapacidade(cap: Capacidade): Promise<string[]> {
  const internos = await prisma.usuario.findMany({
    where: { tipo: 'INTERNO', status: 'ATIVO' },
    select: { id: true, tipo: true, perfilInterno: true },
  });
  const ids: string[] = [];
  for (const u of internos) if ((await capacidadesInternas(u)).has(cap)) ids.push(u.id);
  return ids;
}

export async function listarNotificacoes(usuarioId: string, pagina: number, porPagina: number, somenteNaoLidas: boolean) {
  const where = { usuarioId, ...(somenteNaoLidas ? { lidaEm: null } : {}) };
  const [itens, total, naoLidas] = await Promise.all([
    prisma.notificacao.findMany({
      where,
      orderBy: { criadoEm: 'desc' },
      skip: (pagina - 1) * porPagina,
      take: porPagina,
    }),
    prisma.notificacao.count({ where }),
    prisma.notificacao.count({ where: { usuarioId, lidaEm: null } }),
  ]);
  return { itens, total, naoLidas, pagina, porPagina };
}

export async function contarNaoLidas(usuarioId: string) {
  return prisma.notificacao.count({ where: { usuarioId, lidaEm: null } });
}

export async function marcarLida(usuarioId: string, id: string) {
  // Filtra por usuarioId: ninguém marca notificação de outra pessoa.
  await prisma.notificacao.updateMany({ where: { id, usuarioId, lidaEm: null }, data: { lidaEm: new Date() } });
}

export async function marcarTodasLidas(usuarioId: string) {
  await prisma.notificacao.updateMany({ where: { usuarioId, lidaEm: null }, data: { lidaEm: new Date() } });
}
