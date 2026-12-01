import type { Request } from 'express';
import { prisma, type Tx } from '../../lib/prisma';
import { AppError, erro } from '../../lib/erros';
import { auditar } from '../auditoria/auditoria.service';

/**
 * Responsabilidade por grupo empresarial (Bloco 1).
 *
 * - O grupo pode ter um responsável fiscal; as empresas do grupo seguem esse responsável.
 * - Uma empresa só pode ter responsável diferente do responsável do grupo como EXCEÇÃO
 *   autorizada pelo Administrador (capability 'responsabilidade.dividir'), com motivo.
 * - Toda tentativa de dividir o grupo (ficha, redistribuição em massa, importação,
 *   inclusão no grupo ou definição do responsável do grupo) passa por avaliarConflitos().
 * - Toda mudança de responsável gera HistoricoResponsabilidade (além do AuditLog).
 */

export type OrigemResponsabilidade = 'CADASTRO' | 'FICHA' | 'REDISTRIBUICAO' | 'IMPORTACAO' | 'GRUPO';

export interface PedidoDivisao {
  confirmarDivisao?: boolean;
  motivoDivisao?: string | null;
}

/** Mudança pretendida (antes de gravar). `empresaId` nulo = empresa nova. */
export interface MudancaResponsavel {
  empresaId: string | null;
  /** Chave estável da mudança (ex.: número da linha da planilha) quando não há empresaId */
  chave?: string;
  razaoSocial: string;
  responsavelAtualId: string | null;
  grupoAtualId: string | null;
  novoResponsavelId: string | null;
  novoGrupoId: string | null;
}

export interface ConflitoResponsabilidade {
  empresaId: string | null;
  chave?: string;
  razaoSocial: string;
  grupo: { id: string; nome: string };
  responsavelGrupo: { id: string; nome: string };
  novoResponsavel: { id: string; nome: string } | null;
  /** Quantidade de responsáveis distintos no grupo depois da mudança */
  responsaveisAposMudanca: number;
  mensagem: string;
}

const NUMERAIS = ['nenhum', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis'];
const numeral = (n: number) => NUMERAIS[n] ?? String(n);

/** "Grupo ABC" → "ao Grupo ABC"; "ABC Participações" → "ao grupo ABC Participações" */
function aoGrupo(nome: string) {
  return /^grupo\b/i.test(nome.trim()) ? `ao ${nome.trim()}` : `ao grupo ${nome.trim()}`;
}

export function mensagemConflito(c: Omit<ConflitoResponsabilidade, 'mensagem'>, sujeito = 'esta empresa'): string {
  const inicio = `Possível conflito de responsabilidade: ${sujeito} pertence ${aoGrupo(c.grupo.nome)}, atualmente atribuído ao fiscal ${c.responsavelGrupo.nome}.`;
  if (!c.novoResponsavel) return `${inicio} Deixar a empresa sem responsável fará com que o grupo deixe de ter um responsável único.`;
  return `${inicio} A atribuição a ${c.novoResponsavel.nome} fará com que o grupo seja dividido entre ${numeral(Math.max(2, c.responsaveisAposMudanca))} responsáveis.`;
}

/**
 * Avalia as mudanças pretendidas e devolve os conflitos (empresa que ficaria com
 * responsável diferente do responsável do grupo). Mudanças que não alteram
 * responsável nem grupo nunca geram conflito (ex.: editar o nome de uma empresa
 * que já é exceção autorizada).
 */
export async function avaliarConflitos(mudancas: MudancaResponsavel[], db: Tx = prisma): Promise<ConflitoResponsabilidade[]> {
  const gruposIds = [...new Set(mudancas.map((m) => m.novoGrupoId).filter((g): g is string => !!g))];
  if (gruposIds.length === 0) return [];
  const grupos = await db.grupoEmpresarial.findMany({
    where: { id: { in: gruposIds }, responsavelFiscalId: { not: null } },
    select: {
      id: true,
      nome: true,
      responsavelFiscalId: true,
      responsavelFiscal: { select: { id: true, nome: true } },
      empresas: { where: { ativa: true }, select: { id: true, responsavelFiscalId: true } },
    },
  });
  const porId = new Map(grupos.map((g) => [g.id, g]));

  const candidatas = mudancas.filter((m) => {
    const g = m.novoGrupoId ? porId.get(m.novoGrupoId) : undefined;
    if (!g) return false;
    const mudou = m.novoResponsavelId !== m.responsavelAtualId || m.novoGrupoId !== m.grupoAtualId;
    return mudou && m.novoResponsavelId !== g.responsavelFiscalId;
  });
  if (candidatas.length === 0) return [];

  const idsNovos = [...new Set(candidatas.map((m) => m.novoResponsavelId).filter((x): x is string => !!x))];
  const nomes = new Map((await db.usuario.findMany({ where: { id: { in: idsNovos } }, select: { id: true, nome: true } })).map((u) => [u.id, u.nome]));

  // Responsáveis distintos de cada grupo depois de aplicar TODAS as mudanças
  const distintosPorGrupo = new Map<string, number>();
  for (const g of grupos) {
    const final = new Map<string, string | null>(g.empresas.map((e) => [e.id, e.responsavelFiscalId]));
    mudancas.forEach((m, i) => {
      const chave = m.empresaId ?? `nova:${m.chave ?? i}`;
      if (m.novoGrupoId === g.id) final.set(chave, m.novoResponsavelId);
      else if (m.grupoAtualId === g.id) final.delete(chave);
    });
    const distintos = new Set<string>([g.responsavelFiscalId!]);
    for (const r of final.values()) if (r) distintos.add(r);
    distintosPorGrupo.set(g.id, distintos.size);
  }

  return candidatas.map((m) => {
    const g = porId.get(m.novoGrupoId!)!;
    const base = {
      empresaId: m.empresaId,
      chave: m.chave,
      razaoSocial: m.razaoSocial,
      grupo: { id: g.id, nome: g.nome },
      responsavelGrupo: g.responsavelFiscal!,
      novoResponsavel: m.novoResponsavelId ? { id: m.novoResponsavelId, nome: nomes.get(m.novoResponsavelId) ?? 'outro fiscal' } : null,
      responsaveisAposMudanca: distintosPorGrupo.get(g.id) ?? 2,
    };
    return { ...base, mensagem: mensagemConflito(base, candidatas.length === 1 ? 'esta empresa' : `a empresa ${m.razaoSocial}`) };
  });
}

export function podeDividir(req?: Request): boolean {
  return !!req?.auth?.capacidades.has('responsabilidade.dividir');
}

/**
 * Bloqueia a operação quando há conflito sem autorização.
 * - sem confirmação → 409 CONFLITO_RESPONSABILIDADE (com a lista e se o usuário pode confirmar);
 * - confirmação por quem não é Administrador → 403;
 * - confirmação sem motivo → 400.
 * Devolve o motivo validado (ou null quando não há conflito).
 */
export function exigirAutorizacaoDivisao(req: Request | undefined, conflitos: ConflitoResponsabilidade[], pedido: PedidoDivisao = {}): string | null {
  if (conflitos.length === 0) return null;
  const pode = podeDividir(req);
  if (!pedido.confirmarDivisao) {
    const mensagem =
      conflitos.length === 1
        ? conflitos[0].mensagem
        : `Possível conflito de responsabilidade em ${conflitos.length} empresas: elas pertencem a grupo com responsável definido e a operação dividiria o grupo entre responsáveis.`;
    throw new AppError(409, pode ? mensagem : `${mensagem} Somente o Administrador pode confirmar a divisão.`, 'CONFLITO_RESPONSABILIDADE', { conflitos, podeConfirmar: pode });
  }
  if (!pode) throw new AppError(403, 'Somente o Administrador pode confirmar a divisão de um grupo entre responsáveis.', 'DIVISAO_NAO_AUTORIZADA', { conflitos });
  const motivo = pedido.motivoDivisao?.trim() ?? '';
  if (motivo.length < 10) throw erro.requisicao('Informe o motivo da divisão do grupo (mínimo de 10 caracteres).');
  return motivo;
}

/**
 * Depois de gravar a empresa: atualiza a marcação de exceção e registra o histórico.
 * - responsável igual ao do grupo (ou grupo sem responsável) → remove a exceção;
 * - responsável diferente + divisão autorizada → marca a exceção com o motivo;
 * - histórico sempre que o responsável muda ou a divisão é autorizada.
 */
export async function registrarMudancaEmpresa(
  tx: Tx,
  req: Request | undefined,
  p: { empresaId: string; anteriorId: string | null; origem: OrigemResponsabilidade; motivoDivisao?: string | null; motivo?: string | null },
) {
  const e = await tx.empresa.findUniqueOrThrow({
    where: { id: p.empresaId },
    select: { id: true, responsavelFiscalId: true, grupoId: true, responsavelExcecao: true, grupo: { select: { responsavelFiscalId: true } } },
  });
  const respGrupo = e.grupo?.responsavelFiscalId ?? null;
  const divergente = !!respGrupo && e.responsavelFiscalId !== respGrupo;
  const usuarioId = req?.auth?.usuario.id ?? null;
  if (divergente && p.motivoDivisao) {
    await tx.empresa.update({
      where: { id: e.id },
      data: { responsavelExcecao: true, responsavelExcecaoMotivo: p.motivoDivisao, responsavelExcecaoPorId: usuarioId, responsavelExcecaoEm: new Date() },
    });
  } else if (!divergente && e.responsavelExcecao) {
    await tx.empresa.update({ where: { id: e.id }, data: { responsavelExcecao: false, responsavelExcecaoMotivo: null, responsavelExcecaoPorId: null, responsavelExcecaoEm: null } });
  }
  const divisao = divergente && !!p.motivoDivisao;
  if (p.anteriorId !== e.responsavelFiscalId || divisao) {
    await tx.historicoResponsabilidade.create({
      data: {
        alvo: 'EMPRESA',
        empresaId: e.id,
        grupoId: e.grupoId,
        anteriorId: p.anteriorId,
        novoId: e.responsavelFiscalId,
        alteradoPorId: usuarioId,
        origem: p.origem,
        motivo: (divisao ? p.motivoDivisao : p.motivo) ?? null,
        divisaoAutorizada: divisao,
      },
    });
  }
  if (divisao) {
    await auditar(
      {
        req,
        acao: 'responsabilidade.divisao_autorizada',
        entidade: 'Empresa',
        entidadeId: e.id,
        empresaId: e.id,
        depois: { grupoId: e.grupoId, responsavelGrupoId: respGrupo, responsavelEmpresaId: e.responsavelFiscalId, motivo: p.motivoDivisao, origem: p.origem },
      },
      tx,
    );
  }
}

/**
 * Define (ou remove) o responsável do grupo.
 * - aplicarEmpresas: todas as empresas do grupo passam para o novo responsável (sem conflito);
 * - caso contrário, empresas com outro responsável dividem o grupo → exige autorização do Administrador.
 */
export async function definirResponsavelGrupo(
  req: Request,
  grupoId: string,
  novoId: string | null,
  opcoes: PedidoDivisao & { aplicarEmpresas?: boolean },
) {
  const grupo = await prisma.grupoEmpresarial.findUnique({
    where: { id: grupoId },
    include: { empresas: { select: { id: true, razaoSocial: true, responsavelFiscalId: true, ativa: true } }, responsavelFiscal: { select: { id: true, nome: true } } },
  });
  if (!grupo) throw erro.naoEncontrado('Grupo não encontrado.');
  let novo: { id: string; nome: string } | null = null;
  if (novoId) {
    novo = await prisma.usuario.findFirst({ where: { id: novoId, tipo: 'INTERNO', status: 'ATIVO' }, select: { id: true, nome: true } });
    if (!novo) throw erro.requisicao('Responsável fiscal inválido.');
  }

  const divergentes = novoId && !opcoes.aplicarEmpresas ? grupo.empresas.filter((e) => e.responsavelFiscalId !== novoId) : [];
  let motivoDivisao: string | null = null;
  if (divergentes.length > 0 && novo) {
    const distintos = new Set([novo.id, ...grupo.empresas.filter((e) => e.ativa).map((e) => e.responsavelFiscalId).filter((x): x is string => !!x)]).size;
    const conflitos: ConflitoResponsabilidade[] = divergentes.map((e) => {
      const base = {
        empresaId: e.id,
        razaoSocial: e.razaoSocial,
        grupo: { id: grupo.id, nome: grupo.nome },
        responsavelGrupo: novo!,
        novoResponsavel: null,
        responsaveisAposMudanca: distintos,
      };
      return { ...base, mensagem: `A empresa ${e.razaoSocial} continuaria com outro responsável.` };
    });
    if (!opcoes.confirmarDivisao) {
      const pode = podeDividir(req);
      const mensagem = `Possível conflito de responsabilidade: ${grupo.nome} passará a ser atribuído ao fiscal ${novo.nome}, mas ${divergentes.length} empresa(s) do grupo continuam com outro responsável. O grupo ficará dividido entre ${numeral(Math.max(2, distintos))} responsáveis. Aplique o responsável a todas as empresas ou confirme a divisão.`;
      throw new AppError(409, pode ? mensagem : `${mensagem} Somente o Administrador pode confirmar a divisão.`, 'CONFLITO_RESPONSABILIDADE', { conflitos, podeConfirmar: pode });
    }
    motivoDivisao = exigirAutorizacaoDivisao(req, conflitos, opcoes);
  }

  await prisma.$transaction(async (tx) => {
    await tx.grupoEmpresarial.update({ where: { id: grupoId }, data: { responsavelFiscalId: novoId } });
    await tx.historicoResponsabilidade.create({
      data: {
        alvo: 'GRUPO',
        grupoId,
        anteriorId: grupo.responsavelFiscalId,
        novoId,
        alteradoPorId: req.auth!.usuario.id,
        origem: 'GRUPO',
        motivo: motivoDivisao,
        divisaoAutorizada: !!motivoDivisao,
      },
    });
    for (const e of grupo.empresas) {
      if (opcoes.aplicarEmpresas && novoId && e.responsavelFiscalId !== novoId) {
        await tx.empresa.update({ where: { id: e.id }, data: { responsavelFiscalId: novoId } });
      }
      const ehDivergente = divergentes.some((d) => d.id === e.id);
      await registrarMudancaEmpresa(tx, req, {
        empresaId: e.id,
        anteriorId: e.responsavelFiscalId,
        origem: 'GRUPO',
        motivoDivisao: ehDivergente ? motivoDivisao : null,
        motivo: opcoes.aplicarEmpresas ? `Responsável do grupo aplicado a todas as empresas` : null,
      });
    }
    await auditar(
      {
        req,
        acao: 'grupo.responsavel_definido',
        entidade: 'GrupoEmpresarial',
        entidadeId: grupoId,
        antes: { responsavelFiscalId: grupo.responsavelFiscalId },
        depois: { responsavelFiscalId: novoId, aplicarEmpresas: !!opcoes.aplicarEmpresas, empresasDivergentes: divergentes.length, motivoDivisao },
      },
      tx,
    );
  }, { timeout: 30_000 });
  return { atualizado: true, empresasAtualizadas: opcoes.aplicarEmpresas ? grupo.empresas.filter((e) => e.responsavelFiscalId !== novoId).length : 0, divisaoAutorizada: !!motivoDivisao };
}

// ─────────── Consultas ───────────

const incluirHistorico = {
  anterior: { select: { id: true, nome: true } },
  novo: { select: { id: true, nome: true } },
  alteradoPor: { select: { id: true, nome: true } },
  empresa: { select: { id: true, razaoSocial: true } },
  grupo: { select: { id: true, nome: true } },
} as const;

export function historicoEmpresa(empresaId: string) {
  return prisma.historicoResponsabilidade.findMany({ where: { empresaId }, include: incluirHistorico, orderBy: { criadoEm: 'desc' }, take: 200 });
}

/** Histórico do grupo: alterações do próprio grupo e das empresas enquanto estavam nele. */
export function historicoGrupo(grupoId: string) {
  return prisma.historicoResponsabilidade.findMany({ where: { grupoId }, include: incluirHistorico, orderBy: { criadoEm: 'desc' }, take: 300 });
}

export interface ResumoGrupo {
  id: string;
  nome: string;
  responsavelFiscal: { id: string; nome: string } | null;
  empresas: number;
  /** Responsáveis distintos entre o grupo e as empresas ativas */
  responsaveis: { id: string | null; nome: string; empresas: number }[];
  dividido: boolean;
  excecoes: number;
  /** Compatibilidade com o formato anterior de GET /grupos */
  _count: { empresas: number };
}

/** Grupos com o resumo de responsabilidade. "Dividido" = mais de um responsável (grupo + empresas ativas). */
export async function resumoGrupos(f: { divididos?: boolean } = {}): Promise<ResumoGrupo[]> {
  const grupos = await prisma.grupoEmpresarial.findMany({
    include: {
      responsavelFiscal: { select: { id: true, nome: true } },
      empresas: { select: { ativa: true, responsavelExcecao: true, responsavelFiscal: { select: { id: true, nome: true } } } },
    },
    orderBy: { nome: 'asc' },
  });
  const lista = grupos.map((g) => {
    const mapa = new Map<string, { id: string | null; nome: string; empresas: number }>();
    if (g.responsavelFiscal) mapa.set(g.responsavelFiscal.id, { ...g.responsavelFiscal, empresas: 0 });
    for (const e of g.empresas.filter((x) => x.ativa)) {
      const chave = e.responsavelFiscal?.id ?? '__sem__';
      const atual = mapa.get(chave) ?? { id: e.responsavelFiscal?.id ?? null, nome: e.responsavelFiscal?.nome ?? 'Sem responsável', empresas: 0 };
      atual.empresas++;
      mapa.set(chave, atual);
    }
    const responsaveis = [...mapa.values()].sort((a, b) => b.empresas - a.empresas);
    return {
      id: g.id,
      nome: g.nome,
      responsavelFiscal: g.responsavelFiscal,
      empresas: g.empresas.length,
      responsaveis,
      dividido: responsaveis.length > 1,
      excecoes: g.empresas.filter((e) => e.responsavelExcecao).length,
      _count: { empresas: g.empresas.length },
    };
  });
  return f.divididos ? lista.filter((g) => g.dividido) : lista;
}
