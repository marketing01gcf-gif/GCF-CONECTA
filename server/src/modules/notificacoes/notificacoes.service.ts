import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../lib/prisma';
import { auditar } from '../auditoria/auditoria.service';
import { canais, type MensagemCanal } from './canais';
import type { TipoNotificacao } from './templates';
import { capacidadesDoPerfilExterno, type Capacidade, type CapacidadeExterna } from '../acesso/capacidades';
import { calcularAcessosExternos, capacidadesInternas } from '../acesso/acesso.service';

export interface NovaNotificacao {
  tipo: TipoNotificacao;
  titulo: string;
  /** D553 — título só dentro do portal (sino e Notificações); o e-mail continua com `titulo` */
  tituloNoPortal?: string;
  mensagem: string;
  link?: string | null;
  empresaId?: string | null;
  /**
   * Cliente: permissão exigida na empresa do evento (ex.: 'entrega.visualizar'). Conferida de novo
   * aqui, na hora do envio, junto com o vínculo — além do filtro de quem chamou.
   */
  capacidade?: CapacidadeExterna;
  /** Rotinas (RotinaCompetencia) ligadas ao aviso: a equipe vê nelas a confirmação de leitura do cliente. */
  rotinaIds?: string[];
  /** Itens ligados (Entrega ou SolicitacaoDocumento). */
  itensIds?: string[];
  /** D556 — só no sino e em Notificações, sem e-mail. */
  soNoPortal?: boolean;
}

function jsonIds(ids?: string[]): string | null {
  const unicos = [...new Set((ids ?? []).filter(Boolean))];
  return unicos.length ? JSON.stringify(unicos) : null;
}

export function lerIds(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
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
  const comEmpresa = (t: string) => (empresa && !t.includes(empresa.razaoSocial) ? `${t} — ${empresa.razaoSocial}` : t);

  await prisma.notificacao.createMany({
    data: usuarios.map((u) => ({
      usuarioId: u.id,
      tipo: n.tipo,
      titulo: comEmpresa(n.tituloNoPortal ?? n.titulo),
      mensagem: n.mensagem,
      link: n.link ?? null,
      empresaId: n.empresaId ?? null,
      rotinaIds: jsonIds(n.rotinaIds),
      itensIds: jsonIds(n.itensIds),
    })),
  });

  const canaisAtivos = canais.filter((c) => c.ativo());
  if (canaisAtivos.length === 0 || n.soNoPortal) return;
  const msg: MensagemCanal = { tipo: n.tipo, titulo: comEmpresa(n.titulo), mensagem: n.mensagem, link: n.link };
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
 * Avisa a equipe do que o cliente fez numa rotina: o responsável por ela e o fiscal da empresa. Empresa sem fiscal ativo (D556): o
 * aviso vai também para o sino dos Supervisores, que veem todas as carteiras e podem dar a empresa a um fiscal.
 */
export async function avisarEquipeDaRotina(rotina: { responsavelId: string | null; empresa: { responsavelFiscalId: string | null } }, n: NovaNotificacao): Promise<void> {
  const fiscalId = rotina.empresa.responsavelFiscalId;
  const ids = [rotina.responsavelId, fiscalId].filter((x): x is string => !!x);
  await notificar(ids, n);
  if (fiscalId && (await prisma.usuario.count({ where: { id: fiscalId, status: 'ATIVO' } })) > 0) return;
  const supervisores = await prisma.usuario.findMany({ where: { tipo: 'INTERNO', perfilInterno: 'SUPERVISOR', status: 'ATIVO', id: { notIn: ids } }, select: { id: true } });
  await notificar(
    supervisores.map((s) => s.id),
    { ...n, mensagem: `${n.mensagem}\nEsta empresa está sem fiscal. Para escolher um, abra "Distribuição".`, soNoPortal: true },
  );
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

/** D522 — as divergências saíram do sistema: os avisos antigos delas continuam guardados, mas não aparecem nem contam. */
const TIPOS_FORA_DE_USO = ['DIVERGENCIA_CRITICA'];

function filtroEscopo(usuarioId: string, escopo: EscopoNotificacoes): Prisma.NotificacaoWhereInput {
  if (escopo.tipo === 'INTERNO') return { usuarioId, tipo: { notIn: TIPOS_FORA_DE_USO } };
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

/**
 * Cliente confirma a leitura ("Li e estou ciente") de uma notificação da empresa aberta.
 * Só a do PRÓPRIO usuário e da empresa `empresaId` (ou geral, sem empresa, que aparece na lista
 * dessa empresa). Outra pessoa, outra empresa ou inexistente: null — a rota responde 404.
 * Idempotente: confirmar de novo devolve a data já gravada, sem nova auditoria.
 */
export async function confirmarLeitura(req: Request, usuarioId: string, empresaId: string, notificacaoId: string) {
  const n = await prisma.notificacao.findFirst({
    where: { id: notificacaoId, usuarioId, OR: [{ empresaId }, { empresaId: null }] },
    select: { id: true, titulo: true, lidaEm: true, leituraConfirmadaEm: true },
  });
  if (!n) return null;
  if (n.leituraConfirmadaEm) return { id: n.id, lidaEm: n.lidaEm, leituraConfirmadaEm: n.leituraConfirmadaEm };
  const agora = new Date();
  // Só grava se ninguém confirmou no meio do caminho (duas abas): evita auditoria duplicada
  const r = await prisma.notificacao.updateMany({
    where: { id: n.id, leituraConfirmadaEm: null },
    data: { leituraConfirmadaEm: agora, ...(n.lidaEm ? {} : { lidaEm: agora }) },
  });
  const atual = await prisma.notificacao.findUniqueOrThrow({ where: { id: n.id }, select: { id: true, lidaEm: true, leituraConfirmadaEm: true } });
  if (r.count > 0) {
    await auditar({
      req,
      acao: 'notificacao.leitura_confirmada',
      entidade: 'Notificacao',
      entidadeId: n.id,
      empresaId,
      depois: { titulo: n.titulo, confirmadaEm: atual.leituraConfirmadaEm },
    });
  }
  return atual;
}

/**
 * Equipe: avisos de usuários de CLIENTE ligados à rotina, com a confirmação de leitura.
 * A visibilidade é a da rotina (quem chama já conferiu a carteira).
 */
export async function leiturasClienteDaRotina(rotinaId: string) {
  const ns = await prisma.notificacao.findMany({
    where: { rotinaIds: { contains: `"${rotinaId}"` }, usuario: { tipo: 'EXTERNO' } },
    select: { id: true, titulo: true, criadoEm: true, lidaEm: true, leituraConfirmadaEm: true, itensIds: true, usuario: { select: { id: true, nome: true } } },
    orderBy: { criadoEm: 'desc' },
    take: 50,
  });
  return ns.map((n) => ({ ...n, itensIds: lerIds(n.itensIds) }));
}

/**
 * D331 — rotinas com algum aviso ao cliente que ninguém confirmou ("Li e estou ciente").
 * O mesmo aviso vai para várias pessoas da empresa (uma linha para cada, gravadas no mesmo instante): basta UMA confirmar,
 * como na linha do item (D278) e na confirmação de recebimento (D244). Marcar como lida pelo sino não conta (D277).
 * `desde`: abertura da competência; nenhum aviso das rotinas dela é mais antigo.
 * Não filtra carteira nem competência: quem chama combina os ids com o filtro de quem pede.
 */
export async function rotinasComAvisoNaoLido(desde: Date): Promise<string[]> {
  const linhas = await prisma.notificacao.findMany({
    where: { rotinaIds: { not: null }, criadoEm: { gte: desde }, usuario: { tipo: 'EXTERNO' } },
    select: { empresaId: true, titulo: true, criadoEm: true, rotinaIds: true, itensIds: true, leituraConfirmadaEm: true },
  });
  const avisos = new Map<string, { rotinaIds: string | null; lido: boolean }>();
  for (const l of linhas) {
    const chave = JSON.stringify([l.empresaId, l.titulo, l.criadoEm, l.rotinaIds, l.itensIds]);
    avisos.set(chave, { rotinaIds: l.rotinaIds, lido: !!l.leituraConfirmadaEm || !!avisos.get(chave)?.lido });
  }
  return [...new Set([...avisos.values()].filter((a) => !a.lido).flatMap((a) => lerIds(a.rotinaIds)))];
}

export async function marcarTodasLidas(usuarioId: string, escopo: EscopoNotificacoes) {
  await prisma.notificacao.updateMany({ where: { ...filtroEscopo(usuarioId, escopo), lidaEm: null }, data: { lidaEm: new Date() } });
}
