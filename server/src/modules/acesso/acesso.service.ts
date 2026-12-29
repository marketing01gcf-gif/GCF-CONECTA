import type { Request } from 'express';
import type { Prisma, Usuario } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import type { PerfilExterno } from '../../../../shared/dominio';
import {
  type Capacidade,
  type CapacidadeExterna,
  capacidadesDoPerfilExterno,
  capacidadesDoPerfilInterno,
  PERFIS_QUE_OPERAM,
  perfilQueNaoResponde,
} from './capacidades';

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

/**
 * Capabilities globais de um usuário interno.
 * D252: o Fiscal vê e opera SOMENTE a própria carteira — 'carteira.visualizarTudo' é de Gestor, Supervisor e Administrador
 * (a antiga configuração "carteira.fiscalVisualizaTodas" deixou de existir).
 */
export async function capacidadesInternas(usuario: Pick<Usuario, 'tipo' | 'perfilInterno'>): Promise<Set<Capacidade>> {
  if (usuario.tipo !== 'INTERNO') return new Set();
  return new Set<Capacidade>(capacidadesDoPerfilInterno(usuario.perfilInterno));
}

/** D252: quem não tem 'carteira.visualizarTudo' (o Fiscal) fica preso à própria carteira em toda a API interna. */
export function restritoACarteira(req: Request): boolean {
  return !req.auth!.capacidades.has('carteira.visualizarTudo');
}

type UsuarioInterno = Pick<Usuario, 'id' | 'tipo' | 'perfilInterno'>;

/** O perfil trabalha nas rotinas? O Gestor não: ele acompanha e decide (D319). */
const perfilOpera = (u: UsuarioInterno) => (PERFIS_QUE_OPERAM as string[]).includes(u.perfilInterno ?? '');
/** O perfil enxerga o escritório inteiro? (Gestor, Supervisor e Administrador) */
const perfilVeTudo = (u: UsuarioInterno) => capacidadesDoPerfilInterno(u.perfilInterno).includes('carteira.visualizarTudo');

/**
 * D324 e D607 — quem pode responder por empresa, grupo ou rotina: Fiscal ou Supervisor, ativos. O Gestor só consulta e o
 * Administrador cuida do cadastro: uma carteira no nome deles ficaria sem ninguém para tocar.
 */
export async function exigirResponsavelValido(id: string): Promise<{ id: string; nome: string }> {
  const u = await prisma.usuario.findFirst({ where: { id, tipo: 'INTERNO', status: 'ATIVO' }, select: { id: true, nome: true, perfilInterno: true } });
  if (!u) throw erro.requisicao('Responsável inválido.');
  const recusado = perfilQueNaoResponde(u.perfilInterno);
  if (recusado) throw erro.requisicao(`${u.nome} é do perfil ${recusado} e não pode ser responsável por carteira. Escolha um Fiscal.`);
  return { id: u.id, nome: u.nome };
}

/** D252: empresa fora da carteira não existe para o Fiscal (404, como no isolamento entre empresas). */
export async function exigirEmpresaVisivel(req: Request, empresaId: string): Promise<void> {
  if (restritoACarteira(req) && !(await podeOperarEmpresa(req.auth!.usuario, empresaId))) throw erro.naoEncontrado('Empresa não encontrada.');
}

/**
 * D252: a rotina está na carteira de quem responde por ela ou pela empresa dela — a mesma regra de
 * `filtroCarteiraRotina` (listas). Responder por OUTRA rotina da mesma empresa não basta.
 * O Administrador e o Supervisor operam todas (D602); o Gestor não opera nenhuma (D319), só consulta — quem confere a visibilidade é
 * `restritoACarteira`.
 */
export async function podeOperarRotina(
  usuario: UsuarioInterno,
  rotina: { empresaId: string; responsavelId: string | null },
): Promise<boolean> {
  if (usuario.tipo !== 'INTERNO' || !perfilOpera(usuario)) return false;
  if (perfilVeTudo(usuario)) return true;
  if (rotina.responsavelId === usuario.id) return true;
  const empresa = await prisma.empresa.findUnique({ where: { id: rotina.empresaId }, select: { responsavelFiscalId: true } });
  return !!empresa && empresa.responsavelFiscalId === usuario.id;
}

/**
 * D252: filtro de arquivos da carteira. Arquivo ligado a rotina (direto, pela entrega, pelo pedido de documento ou
 * como comprovante) segue a rotina; arquivo sem rotina segue a empresa (a rota confere a empresa antes).
 */
export function filtroArquivoDaCarteira(usuarioId: string): Prisma.ArquivoWhereInput {
  const daCarteira: Prisma.RotinaCompetenciaWhereInput = { OR: [{ responsavelId: usuarioId }, { empresa: { responsavelFiscalId: usuarioId } }] };
  return {
    OR: [
      { rotinaCompetenciaId: null, entregaId: null, solicitacaoId: null, comprovanteEntregaId: null },
      { rotinaCompetencia: daCarteira },
      { entrega: { rotinaCompetencia: daCarteira } },
      { solicitacao: { rotinaCompetencia: daCarteira } },
      { comprovanteEntrega: { rotinaCompetencia: daCarteira } },
    ],
  };
}

/** D252: o arquivo está na carteira? (mesma regra de `filtroArquivoDaCarteira`, para um arquivo só) */
export async function arquivoNaCarteira(usuario: UsuarioInterno, arquivoId: string): Promise<boolean> {
  if (usuario.tipo !== 'INTERNO') return false;
  // Consulta (D319): Gestor e Administrador abrem os arquivos do escritório todo
  if (perfilVeTudo(usuario)) return true;
  const a = await prisma.arquivo.findFirst({ where: { AND: [{ id: arquivoId }, filtroArquivoDaCarteira(usuario.id)] }, select: { empresaId: true } });
  return !!a && (await podeOperarEmpresa(usuario, a.empresaId));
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

/** Rotinas visíveis a quem NÃO vê toda a carteira: as suas ou de empresas sob sua responsabilidade. */
export function filtroCarteiraRotina(usuarioId: string): Prisma.RotinaCompetenciaWhereInput {
  return { OR: [{ responsavelId: usuarioId }, { empresa: { responsavelFiscalId: usuarioId } }] };
}

/**
 * D317 — filtro "Responsável": quem responde pela rotina ou, quando ela não tem responsável próprio, pela empresa. Cada
 * rotina conta para uma pessoa só (a mesma regra da tabela "Carteiras dos fiscais"), então os números somam sem repetir.
 */
export function filtroResponsavelRotina(responsavelId: string) {
  return { OR: [{ responsavelId }, { responsavelId: null, empresa: { responsavelFiscalId: responsavelId } }] };
}

/** O usuário interno pode OPERAR (alterar status, publicar, analisar) nesta empresa? O Gestor, em nenhuma (D319). */
export async function podeOperarEmpresa(
  usuario: UsuarioInterno,
  empresaId: string,
  responsavelRotinaId?: string | null,
): Promise<boolean> {
  if (usuario.tipo !== 'INTERNO' || !perfilOpera(usuario)) return false;
  if (perfilVeTudo(usuario)) return true;
  if (responsavelRotinaId && responsavelRotinaId === usuario.id) return true;
  const empresa = await prisma.empresa.findUnique({
    where: { id: empresaId },
    select: { responsavelFiscalId: true, rotinas: { where: { responsavelId: usuario.id, ativa: true }, select: { id: true }, take: 1 } },
  });
  if (!empresa) return false;
  return empresa.responsavelFiscalId === usuario.id || empresa.rotinas.length > 0;
}
