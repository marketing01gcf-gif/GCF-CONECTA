import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { canais, type MensagemCanal } from './canais';
import type { TipoNotificacao } from './templates';
import { capacidadesDoPerfilExterno, type Capacidade, type CapacidadeExterna } from '../acesso/capacidades';
import { calcularAcessosExternos, capacidadesInternas } from '../acesso/acesso.service';

export interface NovaNotificacao {
  tipo: TipoNotificacao;
  titulo: string;
  mensagem: string;
  link?: string | null;
  empresaId?: string | null;
  /**
   * Cliente: permissão exigida na empresa do evento (ex.: 'entrega.visualizar'). Conferida de novo
   * aqui, na hora do envio, junto com o vínculo — além do filtro de quem chamou.
   */
  capacidade?: CapacidadeExterna;
}

/**
 * Grava a notificação in-app para cada destinatário e dispara os canais
 * externos ativos (e-mail etc.) em segundo plano.
 *
 * Isolamento entre empresas (aviso de uma empresa):
 * - cliente (EXTERNO) só recebe se, AGORA, tem vínculo aprovado e ativo com a empresa do evento
 *   (e a permissão `capacidade`, quando informada) — vínculo removido para de receber na hora;
 * - o título leva o nome da empresa (um aviso por empresa, identificado como dela). Só o conteúdo
 *   muda: o texto dos templates de e-mail (templates.ts) continua o mesmo, e nenhum anexo é enviado.
 */
export async function notificar(usuarioIds: string[], n: NovaNotificacao): Promise<void> {
  const ids = [...new Set(usuarioIds.filter(Boolean))];
  if (ids.length === 0) return;
  const ativos = await prisma.usuario.findMany({
    where: { id: { in: ids }, status: 'ATIVO' },
    select: { id: true, nome: true, email: true, telefone: true, tipo: true },
  });
  const usuarios: typeof ativos = [];
  for (const u of ativos) {
    if (u.tipo === 'EXTERNO' && n.empresaId) {
      const acesso = (await calcularAcessosExternos(u.id)).get(n.empresaId);
      if (!acesso || (n.capacidade && !acesso.capacidades.has(n.capacidade))) continue;
    }
    usuarios.push(u);
  }
  if (usuarios.length === 0) return;
  const empresa = n.empresaId ? await prisma.empresa.findUnique({ where: { id: n.empresaId }, select: { razaoSocial: true } }) : null;
  const titulo = empresa && !n.titulo.includes(empresa.razaoSocial) ? `${n.titulo} — ${empresa.razaoSocial}` : n.titulo;

  await prisma.notificacao.createMany({
    data: usuarios.map((u) => ({
      usuarioId: u.id,
      tipo: n.tipo,
      titulo,
      mensagem: n.mensagem,
      link: n.link ?? null,
      empresaId: n.empresaId ?? null,
    })),
  });

  const canaisAtivos = canais.filter((c) => c.ativo());
  if (canaisAtivos.length === 0) return;
  const msg: MensagemCanal = { tipo: n.tipo, titulo, mensagem: n.mensagem, link: n.link };
  // Não bloqueia a requisição: entrega externa é "melhor esforço" e é registrada em log.
  void (async () => {
    for (const u of usuarios) {
      for (const canal of canaisAtivos) {
        try {
          await canal.enviar(u, msg);
        } catch (err) {
          console.error(`[notificacao:${canal.nome}] falha ao enviar para ${u.id}`, err);
        }
      }
    }
  })();
}

/**
 * Usuários de cliente (ATIVOS, vínculo APROVADO, empresa ATIVA) que têm a capability na empresa.
 * A decisão final usa a mesma regra do acesso às telas (`calcularAcessosExternos`): quem não
 * abre a empresa no portal também não recebe aviso dela.
 */
export async function usuariosClienteComCapacidade(empresaId: string, cap: CapacidadeExterna): Promise<string[]> {
  const empresa = await prisma.empresa.findUnique({ where: { id: empresaId }, select: { grupoId: true, ativa: true } });
  if (!empresa?.ativa) return [];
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
  const candidatos = [...new Set(vinculos.filter((v) => capacidadesDoPerfilExterno(v.perfil).includes(cap)).map((v) => v.usuarioId))];
  const ids: string[] = [];
  for (const id of candidatos) if ((await calcularAcessosExternos(id)).get(empresaId)?.capacidades.has(cap)) ids.push(id);
  return ids;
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

/**
 * O que a pessoa pode ver das próprias notificações.
 * - Equipe (INTERNO): todas.
 * - Cliente (EXTERNO): as gerais (sem empresa) e as da EMPRESA ABERTA, que precisa estar entre os
 *   acessos atuais (a rota confere). Uma empresa por vez: nunca uma lista juntando empresas.
 *   Sem empresa aberta, só as gerais. Vínculo removido: as notificações daquela empresa somem.
 */
export type EscopoNotificacoes = { tipo: 'INTERNO' } | { tipo: 'EXTERNO'; empresaId: string | null; acessiveis: string[] };

function filtroEscopo(usuarioId: string, escopo: EscopoNotificacoes): Prisma.NotificacaoWhereInput {
  if (escopo.tipo === 'INTERNO') return { usuarioId };
  return { usuarioId, OR: [{ empresaId: null }, ...(escopo.empresaId ? [{ empresaId: escopo.empresaId }] : [])] };
}

export async function listarNotificacoes(usuarioId: string, escopo: EscopoNotificacoes, pagina: number, porPagina: number, somenteNaoLidas: boolean) {
  const base = filtroEscopo(usuarioId, escopo);
  const where = { ...base, ...(somenteNaoLidas ? { lidaEm: null } : {}) };
  const [itens, total, naoLidas] = await Promise.all([
    prisma.notificacao.findMany({
      where,
      orderBy: { criadoEm: 'desc' },
      skip: (pagina - 1) * porPagina,
      take: porPagina,
    }),
    prisma.notificacao.count({ where }),
    prisma.notificacao.count({ where: { ...base, lidaEm: null } }),
  ]);
  // Cada aviso aparece identificado com a empresa a que pertence
  const empresaIds = [...new Set(itens.map((i) => i.empresaId).filter((x): x is string => !!x))];
  const empresas = new Map(
    (await prisma.empresa.findMany({ where: { id: { in: empresaIds } }, select: { id: true, razaoSocial: true } })).map((e) => [e.id, e.razaoSocial]),
  );
  return {
    itens: itens.map((i) => ({ ...i, empresa: i.empresaId ? { id: i.empresaId, razaoSocial: empresas.get(i.empresaId) ?? '' } : null })),
    total,
    naoLidas,
    pagina,
    porPagina,
  };
}

export async function contarNaoLidas(usuarioId: string, escopo: EscopoNotificacoes) {
  return prisma.notificacao.count({ where: { ...filtroEscopo(usuarioId, escopo), lidaEm: null } });
}

/**
 * Marca como lida. Notificação de outra pessoa ou (cliente) de empresa sem acesso atual: false
 * — a rota responde 404, sem revelar que existe.
 */
export async function marcarLida(usuarioId: string, escopo: EscopoNotificacoes, id: string): Promise<boolean> {
  const where: Prisma.NotificacaoWhereInput =
    escopo.tipo === 'INTERNO' ? { id, usuarioId } : { id, usuarioId, OR: [{ empresaId: null }, { empresaId: { in: escopo.acessiveis } }] };
  const n = await prisma.notificacao.findFirst({ where, select: { id: true, lidaEm: true } });
  if (!n) return false;
  if (!n.lidaEm) await prisma.notificacao.update({ where: { id: n.id }, data: { lidaEm: new Date() } });
  return true;
}

export async function marcarTodasLidas(usuarioId: string, escopo: EscopoNotificacoes) {
  await prisma.notificacao.updateMany({ where: { ...filtroEscopo(usuarioId, escopo), lidaEm: null }, data: { lidaEm: new Date() } });
}
