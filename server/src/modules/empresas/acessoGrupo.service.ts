import type { Request } from 'express';
import { prisma, type Tx } from '../../lib/prisma';
import { AppError } from '../../lib/erros';
import { auditar } from '../auditoria/auditoria.service';

/**
 * D354 (D-25 da auditoria) — acesso que se abre ao mudar a composição de um grupo.
 *
 * O Administrador do grupo (cliente) vê todas as empresas ativas do grupo (acesso.service.ts). Pôr uma empresa num grupo,
 * ou reativar uma que já está nele, pode então mostrar os dados de um cliente a outro, nos DOIS sentidos: quem administra
 * o grupo passa a ver a empresa que entra, e quem administra o grupo pela empresa que entra passa a ver as outras.
 *
 * Toda mudança de grupo (ficha, empresa nova, ficha do grupo e importação) passa por aqui antes de gravar.
 */

export interface MudancaDeGrupo {
  /** Nulo = empresa ainda não cadastrada */
  empresaId: string | null;
  /** Identifica a mudança para quem chamou (ex.: linha da planilha) */
  chave?: string;
  razaoSocial: string;
  grupoAtualId: string | null;
  ativaAntes: boolean;
  /** Grupo ainda não criado: qualquer texto que não seja o id de um grupo */
  novoGrupoId: string | null;
  ativaDepois: boolean;
}

/** Uma pessoa que passará a ver uma empresa. */
export interface AcessoAberto {
  pessoa: { id: string; nome: string };
  empresa: { id: string | null; razaoSocial: string };
  /** `true` = a empresa que entra no grupo; `false` = uma que já estava nele */
  entrando: boolean;
  /** Mudança que abre o acesso: a da empresa vista ou, se ela já estava no grupo, a da empresa pela qual a pessoa entra */
  chave: string;
}

export interface ConfirmacaoAcesso {
  confirmarAcessoGrupo?: boolean;
}

const grupoAntes = (m: MudancaDeGrupo) => (m.ativaAntes ? m.grupoAtualId : null);
const grupoDepois = (m: MudancaDeGrupo) => (m.ativaDepois ? m.novoGrupoId : null);

/** Quem passará a ver o quê se as mudanças forem gravadas. Quem já vê a empresa hoje não entra na lista. */
export async function acessosQueSeAbrem(mudancas: MudancaDeGrupo[], db: Tx = prisma): Promise<AcessoAberto[]> {
  const comChave = mudancas.map((m, i) => ({ ...m, chave: m.chave ?? m.empresaId ?? `nova:${i}` }));
  const destinos = [...new Set(comChave.filter((m) => grupoDepois(m) && grupoDepois(m) !== grupoAntes(m)).map((m) => grupoDepois(m)!))];
  if (destinos.length === 0) return [];

  const jaNosGrupos = await db.empresa.findMany({ where: { grupoId: { in: destinos }, ativa: true }, select: { id: true, razaoSocial: true, grupoId: true } });
  const mudando = new Set(comChave.map((m) => m.empresaId).filter((x): x is string => !!x));
  /** Composição de cada grupo de destino depois das mudanças */
  const depois = destinos.map((grupoId) => [
    ...jaNosGrupos.filter((e) => e.grupoId === grupoId && !mudando.has(e.id)).map((e) => ({ id: e.id as string | null, razaoSocial: e.razaoSocial, antes: grupoId as string | null, chave: null as string | null, entrando: false })),
    ...comChave.filter((m) => grupoDepois(m) === grupoId).map((m) => ({ id: m.empresaId, razaoSocial: m.razaoSocial, antes: grupoAntes(m), chave: m.chave as string | null, entrando: grupoAntes(m) !== grupoId })),
  ]);

  const idsDepois = depois.flat().map((e) => e.id).filter((x): x is string => !!x);
  const administradores = await db.usuario.findMany({
    where: { status: 'ATIVO', vinculos: { some: { status: 'APROVADO', perfil: 'ADMIN_GRUPO', empresaId: { in: idsDepois } } } },
    select: { id: true, nome: true, vinculos: { where: { status: 'APROVADO', empresaId: { not: null } }, select: { perfil: true, empresaId: true, empresa: { select: { grupoId: true, ativa: true } } } } },
    orderBy: { nome: 'asc' },
  });

  const abertos: AcessoAberto[] = [];
  for (const empresas of depois) {
    for (const u of administradores) {
      const administra = new Set(u.vinculos.filter((v) => v.perfil === 'ADMIN_GRUPO').map((v) => v.empresaId));
      const pelaQual = empresas.filter((e) => administra.has(e.id));
      if (pelaQual.length === 0) continue;
      const diretas = new Set(u.vinculos.map((v) => v.empresaId));
      const gruposQueJaVia = new Set(u.vinculos.filter((v) => v.perfil === 'ADMIN_GRUPO' && v.empresa?.ativa && v.empresa.grupoId).map((v) => v.empresa!.grupoId));
      for (const e of empresas) {
        if (diretas.has(e.id) || (e.antes && gruposQueJaVia.has(e.antes))) continue;
        abertos.push({
          pessoa: { id: u.id, nome: u.nome },
          empresa: { id: e.id, razaoSocial: e.razaoSocial },
          entrando: e.entrando,
          chave: e.entrando ? e.chave! : (pelaQual.find((p) => p.entrando)?.chave ?? e.chave ?? ''),
        });
      }
    }
  }
  return abertos;
}

/** Uma linha por empresa, com as pessoas que passarão a vê-la (a que entra no grupo vem primeiro). */
export function agruparPorEmpresa(abertos: AcessoAberto[]) {
  const linhas = new Map<string, { empresa: AcessoAberto['empresa']; pessoas: AcessoAberto['pessoa'][] }>();
  for (const a of [...abertos].sort((x, y) => Number(y.entrando) - Number(x.entrando))) {
    const chave = a.empresa.id ?? `nova:${a.chave}`;
    const linha = linhas.get(chave) ?? { empresa: a.empresa, pessoas: [] };
    linha.pessoas.push(a.pessoa);
    linhas.set(chave, linha);
  }
  return [...linhas.values()];
}

const MAXIMO_NA_MENSAGEM = 5;

export function mensagemDeAcesso(abertos: AcessoAberto[]): string {
  const linhas = agruparPorEmpresa(abertos);
  const nomes = (l: (typeof linhas)[number]) => l.pessoas.map((p) => p.nome).join(', ');
  if (linhas.length === 1 && abertos[0].entrando) return `Estas pessoas passarão a ver esta empresa: ${nomes(linhas[0])}.`;
  const mostradas = linhas.slice(0, MAXIMO_NA_MENSAGEM).map((l) => `${l.empresa.razaoSocial}: ${nomes(l)}`);
  const resto = linhas.length - mostradas.length;
  return `Estas pessoas passarão a ver estas empresas — ${mostradas.join('; ')}${resto > 0 ? `; e mais ${resto} empresa(s)` : ''}.`;
}

/** 409 com a lista enquanto a equipe não confirmar. Chamar ANTES de gravar; devolve os acessos para `auditarAcessos`. */
export async function exigirAcessoConfirmado(mudancas: MudancaDeGrupo[], confirmacao: ConfirmacaoAcesso): Promise<AcessoAberto[]> {
  const abertos = await acessosQueSeAbrem(mudancas);
  if (abertos.length > 0 && !confirmacao.confirmarAcessoGrupo) {
    throw new AppError(409, mensagemDeAcesso(abertos), 'GRUPO_COM_ACESSO', { acessos: agruparPorEmpresa(abertos) });
  }
  return abertos;
}

/** Uma linha na auditoria por empresa que passou a ser vista. `empresaNovaId`: id das empresas criadas nesta operação, pela chave. */
export async function auditarAcessos(req: Request | undefined, abertos: AcessoAberto[], tx?: Tx, empresaNovaId: (chave: string) => string | null = () => null) {
  for (const chaveDaNova of new Set(abertos.filter((a) => !a.empresa.id).map((a) => a.chave))) {
    const id = empresaNovaId(chaveDaNova);
    for (const a of abertos) if (!a.empresa.id && a.chave === chaveDaNova) a.empresa = { ...a.empresa, id };
  }
  for (const l of agruparPorEmpresa(abertos)) {
    await auditar({ req, acao: 'grupo.acesso_liberado', entidade: 'Empresa', entidadeId: l.empresa.id ?? undefined, empresaId: l.empresa.id ?? undefined, depois: { empresa: l.empresa.razaoSocial, pessoas: l.pessoas } }, tx);
  }
}
