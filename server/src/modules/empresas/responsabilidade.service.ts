import type { Request } from 'express';
import { prisma, type Tx } from '../../lib/prisma';
import { AppError, erro } from '../../lib/erros';
import { compararGrupos } from '../../../../shared/ordem';
import { auditar } from '../auditoria/auditoria.service';
import { exigirResponsavelValido, filtroCarteira } from '../acesso/acesso.service';

/**
 * Responsabilidade por grupo empresarial (Bloco 1).
 *
 * - O grupo pode ter um responsável fiscal; as empresas do grupo seguem esse responsável.
 * - Uma empresa só pode ter responsável diferente do responsável do grupo como EXCEÇÃO
 *   autorizada pelo Supervisor ou pelo Administrador (capability 'responsabilidade.dividir', D612), com motivo.
 * - Toda tentativa de dividir o grupo (ficha, redistribuição em massa, importação,
 *   inclusão no grupo ou definição do responsável do grupo) passa por avaliarConflitos().
 * - Toda mudança de responsável gera HistoricoResponsabilidade (além do AuditLog).
 *
 * 8.5 — o alerta de conflito oferece três saídas (decidirConflito):
 * - MANTER: o grupo continua com o fiscal atual e a troca é cancelada;
 * - REORGANIZAR: o grupo inteiro (responsável e todas as empresas) passa para o novo fiscal,
 *   com motivo, e as exceções deixam de existir (Supervisor ou Administrador: 'carteira.redistribuir', D533);
 * - EXCECAO: "continuar mesmo assim" — a empresa vira exceção autorizada (Supervisor ou Administrador, com motivo; D612).
 * As três ficam no histórico de responsabilidade (campo `decisao`) e na auditoria.
 */

export type OrigemResponsabilidade = 'CADASTRO' | 'FICHA' | 'REDISTRIBUICAO' | 'IMPORTACAO' | 'GRUPO';

export const RESOLUCOES_CONFLITO = ['MANTER', 'REORGANIZAR', 'EXCECAO'] as const;
export type ResolucaoConflito = (typeof RESOLUCOES_CONFLITO)[number];

export interface PedidoDivisao {
  /** Bloco 1 (continua valendo): equivale a resolucaoConflito = 'EXCECAO' com motivoDivisao */
  confirmarDivisao?: boolean;
  motivoDivisao?: string | null;
  /** 8.5 — saída escolhida no alerta de conflito */
  resolucaoConflito?: ResolucaoConflito;
  motivoResolucao?: string | null;
}

type Pessoa = { id: string; nome: string };

/** Grupo atingido pelo conflito: quem responde hoje e para quem a operação o levaria. */
export interface GrupoEmConflito {
  grupo: { id: string; nome: string };
  atual: Pessoa | null;
  /** Fiscal proposto pela operação (único); nulo quando não há para quem transferir o grupo */
  proposto: Pessoa | null;
  /** Empresas que já estão no grupo */
  empresas: number;
  /** Exceções autorizadas hoje no grupo */
  excecoes: number;
  /** Por que este grupo não pode ser reorganizado (quando não pode) */
  semReorganizar?: string;
}

export type DecisaoConflito =
  | { tipo: 'NENHUM' }
  | { tipo: 'MANTER'; conflitos: ConflitoResponsabilidade[]; grupos: GrupoEmConflito[] }
  | { tipo: 'REORGANIZAR' | 'EXCECAO'; motivo: string; conflitos: ConflitoResponsabilidade[]; grupos: GrupoEmConflito[] };

/** Marca gravada no histórico para a saída escolhida. */
export type MarcaDecisao = 'MANTIDO' | 'REORGANIZADO' | 'EXCECAO';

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

/** "Grupo ABC" → "o Grupo ABC"; "ABC Participações" → "o grupo ABC Participações" */
function oGrupo(nome: string) {
  return /^grupo\b/i.test(nome.trim()) ? `o ${nome.trim()}` : `o grupo ${nome.trim()}`;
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

/** Reorganizar o grupo (transferir o grupo inteiro) é distribuir carteira: Supervisor ou Administrador (D533). */
export function podeReorganizar(req?: Request): boolean {
  return !!req?.auth?.capacidades.has('carteira.redistribuir');
}

/** Agrupa os conflitos por grupo: fiscal atual, fiscal proposto e o tamanho do grupo. */
export async function gruposDosConflitos(conflitos: ConflitoResponsabilidade[], db: Tx = prisma): Promise<GrupoEmConflito[]> {
  const porGrupo = new Map<string, ConflitoResponsabilidade[]>();
  for (const c of conflitos) porGrupo.set(c.grupo.id, [...(porGrupo.get(c.grupo.id) ?? []), c]);
  const ids = [...porGrupo.keys()];
  const empresas = await db.empresa.findMany({ where: { grupoId: { in: ids } }, select: { grupoId: true, responsavelExcecao: true } });
  return ids.map((id) => {
    const lista = porGrupo.get(id)!;
    const propostos = new Map(lista.map((c) => [c.novoResponsavel?.id ?? '', c.novoResponsavel]));
    const proposto = propostos.size === 1 ? ([...propostos.values()][0] ?? null) : null;
    const semReorganizar =
      propostos.size > 1
        ? 'a operação propõe fiscais diferentes para o mesmo grupo'
        : !proposto
          ? 'a troca deixa a empresa sem responsável, e não há para quem transferir o grupo'
          : undefined;
    const doGrupo = empresas.filter((e) => e.grupoId === id);
    return {
      grupo: lista[0].grupo,
      atual: lista[0].responsavelGrupo,
      proposto,
      empresas: doGrupo.length,
      excecoes: doGrupo.filter((e) => e.responsavelExcecao).length,
      ...(semReorganizar ? { semReorganizar } : {}),
    };
  });
}

function avaliarReorganizacao(req: Request | undefined, grupos: GrupoEmConflito[]): { pode: boolean; motivo?: string; semPermissao?: boolean } {
  if (!podeReorganizar(req)) return { pode: false, semPermissao: true, motivo: 'Somente o Supervisor ou o Administrador pode reorganizar o grupo.' };
  const bloqueado = grupos.find((g) => g.semReorganizar);
  if (bloqueado) return { pode: false, motivo: `Não é possível reorganizar ${oGrupo(bloqueado.grupo.nome)}: ${bloqueado.semReorganizar}.` };
  return { pode: true };
}

function exigirMotivo(texto: string | null | undefined, mensagem: string): string {
  const motivo = texto?.trim() ?? '';
  if (motivo.length < 10) throw erro.requisicao(mensagem);
  return motivo;
}

/**
 * Decide o que fazer com o conflito (8.5).
 * - sem resolução escolhida → 409 CONFLITO_RESPONSABILIDADE, com a lista, os grupos atingidos e o que o usuário pode escolher;
 * - MANTER → qualquer um que possa fazer a operação (a troca é cancelada e registrada);
 * - REORGANIZAR → 'carteira.redistribuir' + motivo; só quando cada grupo tem um único fiscal proposto;
 * - EXCECAO (ou confirmarDivisao) → Supervisor ou Administrador + motivo (D612; no Bloco 1, só o Administrador).
 */
export async function decidirConflito(
  req: Request | undefined,
  conflitos: ConflitoResponsabilidade[],
  pedido: PedidoDivisao = {},
  opcoes: { grupos?: GrupoEmConflito[]; mensagem?: string } = {},
): Promise<DecisaoConflito> {
  if (conflitos.length === 0) return { tipo: 'NENHUM' };
  const grupos = opcoes.grupos ?? (await gruposDosConflitos(conflitos));
  const tipo = pedido.resolucaoConflito ?? (pedido.confirmarDivisao ? 'EXCECAO' : undefined);
  const pode = podeDividir(req);
  const reorg = avaliarReorganizacao(req, grupos);
  if (!tipo) {
    const mensagem =
      opcoes.mensagem ??
      (conflitos.length === 1
        ? conflitos[0].mensagem
        : `Possível conflito de responsabilidade em ${conflitos.length} empresas: elas pertencem a grupo com responsável definido e a operação dividiria o grupo entre responsáveis.`);
    throw new AppError(409, pode ? mensagem : `${mensagem} Somente o Supervisor ou o Administrador pode confirmar a divisão.`, 'CONFLITO_RESPONSABILIDADE', {
      conflitos,
      grupos,
      podeConfirmar: pode,
      podeReorganizar: reorg.pode,
      ...(reorg.motivo ? { motivoSemReorganizar: reorg.motivo } : {}),
    });
  }
  if (tipo === 'MANTER') return { tipo, conflitos, grupos };
  if (tipo === 'REORGANIZAR') {
    if (!reorg.pode) throw new AppError(reorg.semPermissao ? 403 : 422, reorg.motivo!, 'REORGANIZACAO_NAO_PERMITIDA', { conflitos, grupos });
    const motivo = exigirMotivo(pedido.motivoResolucao ?? pedido.motivoDivisao, 'Informe o motivo da reorganização do grupo (mínimo de 10 caracteres).');
    return { tipo, motivo, conflitos, grupos };
  }
  if (!pode) throw new AppError(403, 'Somente o Supervisor ou o Administrador pode confirmar a divisão de um grupo entre responsáveis.', 'DIVISAO_NAO_AUTORIZADA', { conflitos });
  const motivo = exigirMotivo(pedido.motivoDivisao ?? pedido.motivoResolucao, 'Informe o motivo da divisão do grupo (mínimo de 10 caracteres).');
  return { tipo: 'EXCECAO', motivo, conflitos, grupos };
}

/** Motivo da divisão (só quando a saída foi "continuar mesmo assim"). */
export function motivoDaExcecao(d: DecisaoConflito): string | null {
  return d.tipo === 'EXCECAO' ? d.motivo : null;
}

/** Para a empresa da própria operação, quando o grupo foi reorganizado: motivo e marca do histórico. */
export function marcaReorganizacao(d: DecisaoConflito): { motivo?: string; decisao?: MarcaDecisao } {
  return d.tipo === 'REORGANIZAR' ? { motivo: d.motivo, decisao: 'REORGANIZADO' } : {};
}

export function textoGrupoMantido(c: Pick<ConflitoResponsabilidade, 'grupo' | 'responsavelGrupo' | 'novoResponsavel'>): string {
  const troca = c.novoResponsavel ? `Troca para ${c.novoResponsavel.nome} cancelada` : 'Retirada do responsável cancelada';
  return `${troca}: ${oGrupo(c.grupo.nome)} continua com ${c.responsavelGrupo.nome}.`;
}

/**
 * "Reorganizar o grupo" (8.5): o grupo inteiro passa para o fiscal proposto — o responsável do grupo
 * e todas as empresas (ativas ou não); as exceções deixam de existir.
 * `exceto`: empresas que a própria operação vai gravar logo em seguida (evita histórico duplicado).
 * Chamar ANTES de gravar a operação, dentro da mesma transação.
 */
export async function reorganizarGrupos(tx: Tx, req: Request | undefined, d: DecisaoConflito, origem: OrigemResponsabilidade, exceto: Set<string> = new Set()) {
  if (d.tipo !== 'REORGANIZAR') return;
  for (const g of d.grupos) await reorganizarGrupo(tx, req, { grupoId: g.grupo.id, paraId: g.proposto!.id, motivo: d.motivo, origem, exceto });
}

async function reorganizarGrupo(
  tx: Tx,
  req: Request | undefined,
  p: { grupoId: string; paraId: string; motivo: string; origem: OrigemResponsabilidade; exceto?: Set<string> },
) {
  const grupo = await tx.grupoEmpresarial.findUniqueOrThrow({
    where: { id: p.grupoId },
    select: { id: true, responsavelFiscalId: true, empresas: { select: { id: true, responsavelFiscalId: true, responsavelExcecao: true } } },
  });
  const usuarioId = req?.auth?.usuario.id ?? null;
  const transferidas = grupo.empresas.filter((e) => e.responsavelFiscalId !== p.paraId).length;
  const excecoesDesfeitas = grupo.empresas.filter((e) => e.responsavelExcecao).length;
  await tx.grupoEmpresarial.update({ where: { id: grupo.id }, data: { responsavelFiscalId: p.paraId } });
  await tx.historicoResponsabilidade.create({
    data: { alvo: 'GRUPO', grupoId: grupo.id, anteriorId: grupo.responsavelFiscalId, novoId: p.paraId, alteradoPorId: usuarioId, origem: p.origem, motivo: p.motivo, decisao: 'REORGANIZADO' },
  });
  for (const e of grupo.empresas) {
    if (p.exceto?.has(e.id)) continue;
    if (e.responsavelFiscalId !== p.paraId) await tx.empresa.update({ where: { id: e.id }, data: { responsavelFiscalId: p.paraId } });
    const atingida = e.responsavelFiscalId !== p.paraId || e.responsavelExcecao;
    await registrarMudancaEmpresa(tx, req, { empresaId: e.id, anteriorId: e.responsavelFiscalId, origem: p.origem, ...(atingida ? { motivo: p.motivo, decisao: 'REORGANIZADO' as const } : {}) });
  }
  await auditar(
    {
      req,
      acao: 'responsabilidade.grupo_reorganizado',
      entidade: 'GrupoEmpresarial',
      entidadeId: grupo.id,
      antes: { responsavelFiscalId: grupo.responsavelFiscalId },
      depois: { responsavelFiscalId: p.paraId, motivo: p.motivo, origem: p.origem, empresasNoGrupo: grupo.empresas.length, empresasTransferidas: transferidas, excecoesDesfeitas },
    },
    tx,
  );
}

/**
 * "Manter o grupo com o fiscal atual" (8.5): a troca foi cancelada pela operação; aqui fica o registro
 * no histórico de cada empresa (grupo do conflito) e na auditoria. `empresaCriadaId`: empresa nova (cadastro).
 */
export async function registrarGrupoMantido(tx: Tx, req: Request | undefined, d: DecisaoConflito, origem: OrigemResponsabilidade, empresaCriadaId?: string) {
  if (d.tipo !== 'MANTER') return;
  const usuarioId = req?.auth?.usuario.id ?? null;
  for (const c of d.conflitos) {
    const empresaId = c.empresaId ?? empresaCriadaId ?? null;
    if (!empresaId) continue;
    const atual = await tx.empresa.findUnique({ where: { id: empresaId }, select: { responsavelFiscalId: true } });
    await tx.historicoResponsabilidade.create({
      data: {
        alvo: 'EMPRESA',
        empresaId,
        grupoId: c.grupo.id,
        anteriorId: atual?.responsavelFiscalId ?? null,
        novoId: atual?.responsavelFiscalId ?? null,
        alteradoPorId: usuarioId,
        origem,
        motivo: textoGrupoMantido(c),
        decisao: 'MANTIDO',
      },
    });
  }
  for (const g of d.grupos) {
    const daqui = d.conflitos.filter((c) => c.grupo.id === g.grupo.id);
    const unica = daqui.length === 1 ? (daqui[0].empresaId ?? empresaCriadaId) : undefined;
    await auditar(
      {
        req,
        acao: 'responsabilidade.grupo_mantido',
        entidade: 'GrupoEmpresarial',
        entidadeId: g.grupo.id,
        ...(unica ? { empresaId: unica } : {}),
        depois: { origem, responsavelGrupoId: g.atual?.id ?? null, propostoId: g.proposto?.id ?? null, empresas: daqui.map((c) => c.empresaId ?? empresaCriadaId ?? c.razaoSocial) },
      },
      tx,
    );
  }
}

/**
 * Depois de gravar a empresa: atualiza a marcação de exceção e registra o histórico.
 * - responsável igual ao do grupo (ou grupo sem responsável) → remove a exceção;
 * - responsável diferente + divisão autorizada → marca a exceção com o motivo;
 * - histórico sempre que o responsável muda, a divisão é autorizada ou há uma decisão do alerta (8.5).
 */
export async function registrarMudancaEmpresa(
  tx: Tx,
  req: Request | undefined,
  p: {
    empresaId: string;
    anteriorId: string | null;
    origem: OrigemResponsabilidade;
    motivoDivisao?: string | null;
    motivo?: string | null;
    /** 8.5 — marca da saída escolhida no alerta (a exceção é marcada automaticamente) */
    decisao?: MarcaDecisao | null;
  },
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
  // D606 — as rotinas que estavam com o fiscal anterior e ainda não terminaram vão junto com a empresa (a guia disponível ainda
  // tem pagamento e comprovante para conferir). Ao abrir a competência, a rotina recebe o responsável da empresa; sem isto, ela
  // ficava com o anterior e a empresa aparecia para os dois. Não mudam: a terminada (recebimento confirmado), a delegada de
  // propósito no cadastro (D64) e a que está com outra pessoa.
  // Sem fiscal novo, as rotinas ficam com quem estava, para não ficarem sem ninguém.
  if (e.responsavelFiscalId && p.anteriorId !== e.responsavelFiscalId) {
    await tx.rotinaCompetencia.updateMany({
      where: { empresaId: e.id, OR: [{ responsavelId: null }, ...(p.anteriorId ? [{ responsavelId: p.anteriorId }] : [])], status: { not: 'RECEBIMENTO_CONFIRMADO' }, rotinaEmpresa: { responsavelId: null } },
      data: { responsavelId: e.responsavelFiscalId },
    });
  }
  if (p.anteriorId !== e.responsavelFiscalId || divisao || p.decisao) {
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
        decisao: divisao ? 'EXCECAO' : (p.decisao ?? null),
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
 * - caso contrário, empresas com outro responsável dividem o grupo → alerta com as três saídas (8.5):
 *   manter o fiscal atual (nada muda), reorganizar (= aplicar a todas, com motivo) ou exceção (Administrador).
 */
export async function definirResponsavelGrupo(
  req: Request,
  grupoId: string,
  novoId: string | null,
  opcoes: PedidoDivisao & { aplicarEmpresas?: boolean },
) {
  const grupo = await prisma.grupoEmpresarial.findUnique({
    where: { id: grupoId },
    include: {
      empresas: { select: { id: true, razaoSocial: true, responsavelFiscalId: true, ativa: true, responsavelExcecao: true } },
      responsavelFiscal: { select: { id: true, nome: true } },
    },
  });
  if (!grupo) throw erro.naoEncontrado('Grupo não encontrado.');
  const novo = novoId ? await exigirResponsavelValido(novoId) : null;

  const divergentes = novoId && !opcoes.aplicarEmpresas ? grupo.empresas.filter((e) => e.responsavelFiscalId !== novoId) : [];
  let decisao: DecisaoConflito = { tipo: 'NENHUM' };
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
    const mensagem = `Possível conflito de responsabilidade: ${grupo.nome} passará a ser atribuído ao fiscal ${novo.nome}, mas ${divergentes.length} empresa(s) do grupo continuam com outro responsável. O grupo ficará dividido entre ${numeral(Math.max(2, distintos))} responsáveis.`;
    const grupos: GrupoEmConflito[] = [
      {
        grupo: { id: grupo.id, nome: grupo.nome },
        atual: grupo.responsavelFiscal,
        proposto: novo,
        empresas: grupo.empresas.length,
        excecoes: grupo.empresas.filter((e) => e.responsavelExcecao).length,
      },
    ];
    decisao = await decidirConflito(req, conflitos, opcoes, { grupos, mensagem });
  }

  // Manter: a troca do responsável do grupo é cancelada (fica o registro)
  if (decisao.tipo === 'MANTER') {
    const atual = grupo.responsavelFiscal;
    await prisma.$transaction(async (tx) => {
      await tx.historicoResponsabilidade.create({
        data: {
          alvo: 'GRUPO',
          grupoId,
          anteriorId: grupo.responsavelFiscalId,
          novoId: grupo.responsavelFiscalId,
          alteradoPorId: req.auth!.usuario.id,
          origem: 'GRUPO',
          motivo: `Troca do responsável do grupo para ${novo!.nome} cancelada: ${oGrupo(grupo.nome)} continua ${atual ? `com ${atual.nome}` : 'sem responsável definido'}.`,
          decisao: 'MANTIDO',
        },
      });
      await auditar(
        {
          req,
          acao: 'responsabilidade.grupo_mantido',
          entidade: 'GrupoEmpresarial',
          entidadeId: grupoId,
          depois: { origem: 'GRUPO', responsavelGrupoId: grupo.responsavelFiscalId, propostoId: novoId, empresasDivergentes: divergentes.length },
        },
        tx,
      );
    });
    return { atualizado: false, mantido: true, empresasAtualizadas: 0, divisaoAutorizada: false, reorganizado: false };
  }

  const motivoDivisao = motivoDaExcecao(decisao);
  const aplicar = !!opcoes.aplicarEmpresas || decisao.tipo === 'REORGANIZAR';
  const atualizadas = aplicar && novoId ? grupo.empresas.filter((e) => e.responsavelFiscalId !== novoId).length : 0;
  await prisma.$transaction(async (tx) => {
    if (decisao.tipo === 'REORGANIZAR') {
      // Reorganizar: o grupo inteiro passa para o novo fiscal, com motivo; as exceções deixam de existir
      await reorganizarGrupos(tx, req, decisao, 'GRUPO');
    } else {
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
          decisao: motivoDivisao ? 'EXCECAO' : null,
        },
      });
      for (const e of grupo.empresas) {
        if (aplicar && novoId && e.responsavelFiscalId !== novoId) {
          await tx.empresa.update({ where: { id: e.id }, data: { responsavelFiscalId: novoId } });
        }
        const ehDivergente = divergentes.some((d) => d.id === e.id);
        await registrarMudancaEmpresa(tx, req, {
          empresaId: e.id,
          anteriorId: e.responsavelFiscalId,
          origem: 'GRUPO',
          motivoDivisao: ehDivergente ? motivoDivisao : null,
          motivo: aplicar ? `Responsável do grupo aplicado a todas as empresas` : null,
        });
      }
    }
    await auditar(
      {
        req,
        acao: 'grupo.responsavel_definido',
        entidade: 'GrupoEmpresarial',
        entidadeId: grupoId,
        antes: { responsavelFiscalId: grupo.responsavelFiscalId },
        depois: { responsavelFiscalId: novoId, aplicarEmpresas: aplicar, empresasDivergentes: divergentes.length, decisao: decisao.tipo, motivoDivisao },
      },
      tx,
    );
  }, { timeout: 30_000 });
  return { atualizado: true, mantido: false, empresasAtualizadas: atualizadas, divisaoAutorizada: !!motivoDivisao, reorganizado: decisao.tipo === 'REORGANIZAR' };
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
  /** D314 — "G54" nas telas da equipe; null = ainda sem número */
  numero: number | null;
  responsavelFiscal: { id: string; nome: string } | null;
  empresas: number;
  /** Responsáveis distintos entre o grupo e as empresas ativas */
  responsaveis: { id: string | null; nome: string; empresas: number }[];
  dividido: boolean;
  excecoes: number;
  /** Compatibilidade com o formato anterior de GET /grupos */
  _count: { empresas: number };
}

/**
 * Grupos com o resumo de responsabilidade. "Dividido" = mais de um responsável (grupo + empresas ativas).
 * `somenteCarteiraDe` (D252, Fiscal): só os grupos com empresa da carteira dele, contando só essas empresas e sem
 * mostrar a divisão entre outros responsáveis.
 */
export async function resumoGrupos(f: { divididos?: boolean; somenteCarteiraDe?: string } = {}): Promise<ResumoGrupo[]> {
  const eu = f.somenteCarteiraDe;
  const daCarteira = eu ? filtroCarteira(eu, false) : {};
  const grupos = await prisma.grupoEmpresarial.findMany({
    where: eu ? { empresas: { some: daCarteira } } : {},
    include: {
      responsavelFiscal: { select: { id: true, nome: true } },
      empresas: { where: daCarteira, select: { ativa: true, responsavelExcecao: true, responsavelFiscal: { select: { id: true, nome: true } } } },
    },
  });
  grupos.sort(compararGrupos);
  if (eu) {
    const proprio = await prisma.usuario.findUnique({ where: { id: eu }, select: { id: true, nome: true } });
    return grupos.map((g) => {
      const ativas = g.empresas.filter((x) => x.ativa).length;
      return {
        id: g.id,
        nome: g.nome,
        numero: g.numero,
        responsavelFiscal: g.responsavelFiscal,
        empresas: g.empresas.length,
        responsaveis: proprio ? [{ ...proprio, empresas: ativas }] : [],
        dividido: false,
        excecoes: g.empresas.filter((e) => e.responsavelExcecao).length,
        _count: { empresas: g.empresas.length },
      };
    });
  }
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
      numero: g.numero,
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
