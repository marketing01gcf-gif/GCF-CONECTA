import type { Request } from 'express';
import type { Usuario } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import type { PerfilExterno } from '../../../../shared/dominio';
import {
  type Capacidade,
  type CapacidadeExterna,
  capacidadesDoPerfilExterno,
  capacidadesDoPerfilInterno,
} from './capacidades';
import { obterConfig } from '../config/config.service';

export interface AcessoEmpresa {
  empresaId: string;
  perfis: PerfilExterno[];
  capacidades: Set<CapacidadeExterna>;
  /** DIRETO = vínculo com a própria empresa; GRUPO = via Administrador do grupo */
  via: 'DIRETO' | 'GRUPO';
}

/**
 * Empresas que um usuário EXTERNO pode acessar, com as capabilities efetivas.
 * Fonte única de verdade para o isolamento multiempresa:
 * - somente vínculos APROVADOS, usuário ATIVO e empresas ATIVAS;
 * - perfil ADMIN_GRUPO estende o acesso às empresas ativas do mesmo grupo.
 */
export async function calcularAcessosExternos(usuarioId: string): Promise<Map<string, AcessoEmpresa>> {
  const vinculos = await prisma.vinculoUsuarioEmpresa.findMany({
    where: { usuarioId, status: 'APROVADO', empresaId: { not: null }, usuario: { status: 'ATIVO' } },
    select: { perfil: true, empresaId: true, empresa: { select: { id: true, ativa: true, grupoId: true } } },
  });

  const mapa = new Map<string, AcessoEmpresa>();
  const adicionar = (empresaId: string, perfil: PerfilExterno, via: 'DIRETO' | 'GRUPO') => {
    const atual = mapa.get(empresaId) ?? { empresaId, perfis: [], capacidades: new Set(), via };
    if (!atual.perfis.includes(perfil)) atual.perfis.push(perfil);
    for (const c of capacidadesDoPerfilExterno(perfil)) atual.capacidades.add(c);
    if (via === 'DIRETO') atual.via = 'DIRETO';
    mapa.set(empresaId, atual);
  };

  const gruposAdmin = new Set<string>();
  for (const v of vinculos) {
    if (!v.empresa || !v.empresa.ativa) continue;
    adicionar(v.empresa.id, v.perfil as PerfilExterno, 'DIRETO');
    if (v.perfil === 'ADMIN_GRUPO' && v.empresa.grupoId) gruposAdmin.add(v.empresa.grupoId);
  }

  if (gruposAdmin.size > 0) {
    const doGrupo = await prisma.empresa.findMany({
      where: { grupoId: { in: [...gruposAdmin] }, ativa: true },
      select: { id: true },
    });
    for (const e of doGrupo) adicionar(e.id, 'ADMIN_GRUPO', mapa.has(e.id) ? 'DIRETO' : 'GRUPO');
  }
  return mapa;
}

/** Cache por requisição (evita recalcular em middlewares encadeados). */
export async function acessosDaRequisicao(req: Request): Promise<Map<string, AcessoEmpresa>> {
  const r = req as Request & { _acessos?: Map<string, AcessoEmpresa> };
  if (!r._acessos) r._acessos = await calcularAcessosExternos(req.auth!.usuario.id);
  return r._acessos;
}

/** Capabilities globais de um usuário interno (considera configurações). */
export async function capacidadesInternas(usuario: Pick<Usuario, 'tipo' | 'perfilInterno'>): Promise<Set<Capacidade>> {
  if (usuario.tipo !== 'INTERNO') return new Set();
  const caps = new Set<Capacidade>(capacidadesDoPerfilInterno(usuario.perfilInterno));
  if (usuario.perfilInterno === 'FISCAL' && (await obterConfig('carteira.fiscalVisualizaTodas'))) {
    caps.add('carteira.visualizarTudo');
  }
  return caps;
}

/**
 * Filtro Prisma de empresas visíveis a um usuário interno.
 * Quem não tem 'carteira.visualizarTudo' vê apenas a própria carteira
 * (responsável fiscal da empresa ou responsável por alguma rotina dela).
 */
export function filtroCarteira(usuarioId: string, visualizaTudo: boolean) {
  if (visualizaTudo) return {};
  return {
    OR: [{ responsavelFiscalId: usuarioId }, { rotinas: { some: { responsavelId: usuarioId, ativa: true } } }],
  };
}

/** O usuário interno pode OPERAR (alterar status, publicar, analisar) nesta empresa? */
export async function podeOperarEmpresa(
  usuario: Pick<Usuario, 'id' | 'tipo' | 'perfilInterno'>,
  empresaId: string,
  responsavelRotinaId?: string | null,
): Promise<boolean> {
  if (usuario.tipo !== 'INTERNO') return false;
  if (usuario.perfilInterno === 'ADMIN' || usuario.perfilInterno === 'GESTOR') return true;
  if (responsavelRotinaId && responsavelRotinaId === usuario.id) return true;
  const empresa = await prisma.empresa.findUnique({
    where: { id: empresaId },
    select: { responsavelFiscalId: true, rotinas: { where: { responsavelId: usuario.id, ativa: true }, select: { id: true }, take: 1 } },
  });
  if (!empresa) return false;
  return empresa.responsavelFiscalId === usuario.id || empresa.rotinas.length > 0;
}
