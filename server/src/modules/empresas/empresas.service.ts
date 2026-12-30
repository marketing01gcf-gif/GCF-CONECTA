import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { normalizarBusca } from '../../lib/texto';
import { cnpjValido, normalizarCnpj } from '../../../../shared/cnpj';
import { normalizarNumeroEmpresa, regimeAtendido, type Regime } from '../../../../shared/dominio';
import { grupoPorExtenso, numeroDoGrupoNaBusca } from '../../../../shared/grupo';
import { compararEmpresas, compararGrupos, compararPeloNome } from '../../../../shared/ordem';
import { auditar } from '../auditoria/auditoria.service';
import { exigirResponsavelValido, filtroCarteira } from '../acesso/acesso.service';
import { vincularSolicitacoesOrfas } from '../vinculos/vinculos.service';
import { comparadorPorUrgencia } from '../rotinas/urgencia';
import {
  avaliarConflitos,
  decidirConflito,
  marcaReorganizacao,
  motivoDaExcecao,
  registrarGrupoMantido,
  registrarMudancaEmpresa,
  reorganizarGrupos,
  resumoGrupos,
  type DecisaoConflito,
  type PedidoDivisao,
} from './responsabilidade.service';
import { recalcularDatasRecomendadas } from '../preventivo/preventivo.service';
import { definirEmailsContato, exigirEmailsContatoValidos } from './emailsContato.service';
import { auditarAcessos, exigirAcessoConfirmado, type ConfirmacaoAcesso } from './acessoGrupo.service';
import type { PreferenciaEntrega } from '../../../../shared/dominio';
import { aplicarRotinasDaTributacao } from '../rotinas/tributacao.service';
import { CODIGO_PARCELAMENTO, type OpcoesDaTributacao } from '../../../../shared/documentosApuracao';

export interface NovoGrupo {
  nome: string;
  numero?: number | null;
}

export interface DadosEmpresa {
  /** D260 — número interno (opcional; único quando preenchido) */
  numero?: string | null;
  /** D263 — pedir documentos ao cliente pelo portal (padrão: ligado) */
  pedirDocumentosPortal?: boolean;
  razaoSocial: string;
  nomeFantasia?: string | null;
  cnpj: string;
  regime: Regime;
  uf: string;
  municipio: string;
  inscricaoEstadual?: string | null;
  inscricaoMunicipal?: string | null;
  /** D316 — telefone (só os dígitos, com DDD) */
  telefone?: string | null;
  ativa?: boolean;
  responsavelFiscalId?: string | null;
  grupoId?: string | null;
  /** D354 — cria o grupo e põe a empresa nele (no lugar de `grupoId`) */
  novoGrupo?: NovoGrupo;
  /** Bloco 6 — preferência de entrega (antecipa a data recomendada) */
  preferenciaEntregaTipo?: PreferenciaEntrega | null;
  preferenciaEntregaValor?: number | null;
  preferenciaEntregaObservacao?: string | null;
  /** 8.4 — e-mails de contato (substitui a lista quando informado) */
  emailsContato?: string[];
}

/** Valida a combinação tipo/valor da preferência de entrega. Retorna os campos normalizados. */
export function normalizarPreferencia(tipo: string | null | undefined, valor: number | null | undefined) {
  if (!tipo) return { preferenciaEntregaTipo: null, preferenciaEntregaValor: null };
  if (tipo === 'ATE_DIA' && (!valor || valor < 1 || valor > 31)) throw erro.requisicao('Preferência "receber até o dia": informe um dia entre 1 e 31.');
  if (tipo === 'DIAS_ANTES' && (!valor || valor < 1 || valor > 60)) throw erro.requisicao('Preferência "dias antes do vencimento": informe de 1 a 60 dias.');
  return { preferenciaEntregaTipo: tipo as PreferenciaEntrega, preferenciaEntregaValor: tipo === 'PRIMEIRO_DIA_UTIL' ? null : (valor ?? null) };
}

const CAMPOS_PREFERENCIA = ['preferenciaEntregaTipo', 'preferenciaEntregaValor', 'preferenciaEntregaObservacao'] as const;

/** Texto de busca: número interno (D260) + razão social + fantasia + CNPJ, normalizados. */
export function montarBusca(e: { razaoSocial: string; nomeFantasia?: string | null; cnpj: string; numero?: string | null }) {
  return [e.numero ? e.numero.toLowerCase() : '', normalizarBusca(e.razaoSocial), normalizarBusca(e.nomeFantasia), e.cnpj.toLowerCase()].filter(Boolean).join(' ');
}

/** D260 — o número interno é único quando preenchido (mensagem clara em vez do erro do banco). */
export async function exigirNumeroLivre(numero: string | null | undefined, empresaId: string | null) {
  if (!numero) return;
  const outra = await prisma.empresa.findUnique({ where: { numero }, select: { id: true, razaoSocial: true } });
  if (outra && outra.id !== empresaId) throw erro.conflito(`O número ${numero} já é da empresa ${outra.razaoSocial}.`);
}

/**
 * Filtro de busca por número, razão social, nome fantasia ou CNPJ (com ou sem máscara). D313/D314: "G54" (ou "grupo 54")
 * traz as empresas do grupo 54, e o nome exato do grupo também vale — é o que a sugestão de um grupo sem número preenche.
 */
export function filtroBuscaEmpresa(busca?: string): Prisma.EmpresaWhereInput {
  if (!busca) return {};
  const t = normalizarBusca(busca);
  const semMascara = normalizarCnpj(busca);
  const grupo = numeroDoGrupoNaBusca(busca);
  return {
    OR: [
      { busca: { contains: t } },
      ...(grupo ? [{ grupo: { numero: Number(grupo) } }] : []),
      { grupo: { nome: busca.trim() } },
      ...(semMascara.length >= 3 && semMascara !== t.toUpperCase() ? [{ cnpj: { contains: semMascara } }] : []),
    ],
  };
}

/** D314 — o número do grupo é único. */
async function exigirNumeroDeGrupoLivre(numero: number | null | undefined, grupoId: string | null) {
  if (!numero) return;
  const outro = await prisma.grupoEmpresarial.findUnique({ where: { numero }, select: { id: true, nome: true } });
  if (outro && outro.id !== grupoId) throw erro.conflito(`O número G${numero} já é do grupo ${outro.nome}.`);
}

/** D354 — "Novo grupo" na ficha da empresa: número livre e nome que ainda não existe (senão é "Grupo existente"). */
async function exigirGrupoNovoValido(dados: Pick<DadosEmpresa, 'grupoId' | 'novoGrupo'>) {
  if (!dados.novoGrupo) return;
  if (dados.grupoId) throw erro.requisicao('Escolha um grupo existente ou crie um novo, não os dois.');
  await exigirNumeroDeGrupoLivre(dados.novoGrupo.numero, null);
  const nome = normalizarBusca(dados.novoGrupo.nome);
  const igual = (await prisma.grupoEmpresarial.findMany({ select: { nome: true, numero: true } })).find((g) => normalizarBusca(g.nome) === nome);
  if (igual) throw erro.conflito(`O grupo ${grupoPorExtenso(igual)} já existe. Escolha-o em "Grupo existente".`);
}

async function criarGrupoDaEmpresa(tx: Tx, req: Request | undefined, novo: NovoGrupo) {
  const g = await tx.grupoEmpresarial.create({ data: { nome: novo.nome, numero: novo.numero ?? null } });
  await auditar({ req, acao: 'grupo.criado', entidade: 'GrupoEmpresarial', entidadeId: g.id, depois: { nome: g.nome, numero: g.numero } }, tx);
  return g.id;
}

/** D324 — `responsavelAtualId`: a ficha envia o formulário inteiro; quem já responde pela empresa não é conferido de novo. */
export async function validarReferencias(dados: Partial<DadosEmpresa>, responsavelAtualId?: string | null) {
  if (dados.responsavelFiscalId && dados.responsavelFiscalId !== responsavelAtualId) await exigirResponsavelValido(dados.responsavelFiscalId);
  if (dados.grupoId) {
    const g = await prisma.grupoEmpresarial.findUnique({ where: { id: dados.grupoId } });
    if (!g) throw erro.requisicao('Grupo empresarial inválido.');
  }
}

const LIMITE_SUGESTOES_EMPRESA = 8;
const LIMITE_SUGESTOES_GRUPO = 4;

/**
 * D313 — sugestões enquanto a pessoa digita (a partir de 2 caracteres). O Fiscal só recebe empresas da carteira dele e
 * grupos com empresa da carteira (a contagem também é só dela): a sugestão nunca mostra mais do que a lista mostraria.
 */
export async function sugerirEmpresas(texto: string, usuarioId: string, visualizaTudo: boolean) {
  const busca = texto.trim();
  if (busca.length < 2) return { empresas: [], grupos: [] };
  const carteira = filtroCarteira(usuarioId, visualizaTudo);
  const t = normalizarBusca(busca);
  const digitos = /^\d{1,5}$/.test(busca) ? String(Number(busca)) : null;
  const doGrupo = numeroDoGrupoNaBusca(busca) ?? digitos;

  const select = { id: true, numero: true, razaoSocial: true, nomeFantasia: true, cnpj: true, ativa: true, busca: true, grupo: { select: { id: true, numero: true, nome: true } } } satisfies Prisma.EmpresaSelect;
  const [doNumero, parecidas, gruposVisiveis] = await Promise.all([
    // À parte: um número curto ("10") também casa com muitos CNPJs, e a empresa dele poderia ficar fora do limite de baixo
    prisma.empresa.findMany({ where: { AND: [carteira, { numero: normalizarNumeroEmpresa(busca) }] }, select }),
    prisma.empresa.findMany({ where: { AND: [carteira, filtroBuscaEmpresa(busca)] }, select }),
    prisma.grupoEmpresarial.findMany({
      where: { empresas: { some: carteira } },
      select: { id: true, numero: true, nome: true, _count: { select: { empresas: { where: carteira } } } },
    }),
  ]);

  const candidatas = [...doNumero, ...parecidas.filter((e) => !doNumero.some((n) => n.id === e.id))];

  // Primeiro o número exato, depois quem começa com o texto, depois o começo de uma palavra e por fim o resto
  const peso = (e: (typeof candidatas)[number]) => {
    if (doNumero.some((n) => n.id === e.id)) return 0;
    if (normalizarBusca(e.razaoSocial).startsWith(t) || normalizarBusca(e.nomeFantasia).startsWith(t)) return 1;
    return ` ${e.busca}`.includes(` ${t}`) ? 2 : 3;
  };
  const empresas = candidatas
    .map((e) => ({ e, p: peso(e) + (e.ativa ? 0 : 10) }))
    .sort((a, b) => a.p - b.p || compararEmpresas(a.e, b.e))
    .slice(0, LIMITE_SUGESTOES_EMPRESA)
    .map(({ e: { busca: _busca, ...e } }) => e);

  const grupos = gruposVisiveis
    .filter((g) => (doGrupo && g.numero && String(g.numero).startsWith(doGrupo)) || normalizarBusca(g.nome).includes(t))
    .sort((a, b) => Number(String(b.numero) === doGrupo) - Number(String(a.numero) === doGrupo) || compararGrupos(a, b))
    .slice(0, LIMITE_SUGESTOES_GRUPO)
    .map((g) => ({ id: g.id, numero: g.numero, nome: g.nome, empresas: g._count.empresas }));
  return { empresas, grupos };
}

/**
 * D317 — empresas por responsável fiscal, para o filtro "Responsável". Traz os fiscais ativos (mesmo sem empresa) e quem
 * mais tiver empresa na carteira; `semResponsavel` conta as que não têm ninguém.
 */
export async function empresasPorResponsavel(ativa?: boolean) {
  const contagem = await prisma.empresa.groupBy({ by: ['responsavelFiscalId'], where: ativa === undefined ? {} : { ativa }, _count: { _all: true } });
  const porId = new Map(contagem.map((c) => [c.responsavelFiscalId, c._count._all]));
  const pessoas = await prisma.usuario.findMany({
    where: { OR: [{ tipo: 'INTERNO', perfilInterno: 'FISCAL', status: 'ATIVO' }, { id: { in: [...porId.keys()].filter((x): x is string => !!x) } }] },
    select: { id: true, nome: true },
    orderBy: { nome: 'asc' },
  });
  return { responsaveis: pessoas.map((p) => ({ ...p, empresas: porId.get(p.id) ?? 0 })), semResponsavel: porId.get(null) ?? 0 };
}

/** 'numero' é a ordem padrão (D550) */
export type OrdemEmpresas = 'numero' | 'empresa' | 'urgencia';

export async function listarEmpresas(
  f: { busca?: string; regime?: string; ativa?: boolean; grupoId?: string; semGrupo?: boolean; responsavelId?: string; minhaCarteira?: boolean; temParcelamento?: 'sim' | 'nao'; agrupar?: boolean; ordenar?: OrdemEmpresas; pagina: number; porPagina: number },
  usuario: { id: string },
  visualizaTudo: boolean,
) {
  // D562 — "tem parcelamento" é ter uma rotina de parcelamento ativa, de qualquer modalidade (a desativada não conta)
  const parcelamentoAtivo = { ativa: true, tipoRotina: { codigo: CODIGO_PARCELAMENTO } } satisfies Prisma.RotinaEmpresaWhereInput;
  const where: Prisma.EmpresaWhereInput = {
    AND: [
      filtroCarteira(usuario.id, visualizaTudo && !f.minhaCarteira),
      filtroBuscaEmpresa(f.busca),
      f.regime ? { regime: f.regime } : {},
      f.ativa !== undefined ? { ativa: f.ativa } : {},
      // D261 — filtro "Grupo": um grupo ou "Sem grupo"
      f.semGrupo ? { grupoId: null } : f.grupoId ? { grupoId: f.grupoId } : {},
      f.responsavelId ? { responsavelFiscalId: f.responsavelId === 'sem' ? null : f.responsavelId } : {},
      f.temParcelamento === 'sim' ? { rotinas: { some: parcelamentoAtivo } } : f.temParcelamento === 'nao' ? { rotinas: { none: parcelamentoAtivo } } : {},
    ],
  };
  const include = {
    grupo: { select: { id: true, nome: true, numero: true } },
    responsavelFiscal: { select: { id: true, nome: true } },
    _count: { select: { vinculos: { where: { status: 'APROVADO' } } } },
  } satisfies Prisma.EmpresaInclude;
  // D328 — "primeiro o que é mais urgente": a ordem sai só das rotinas que a pessoa pode ver
  const porUrgencia = f.ordenar === 'urgencia' ? await comparadorPorUrgencia(where, visualizaTudo ? null : usuario.id) : null;
  const naOrdem = f.ordenar === 'empresa' ? compararPeloNome : compararEmpresas;
  const ordem = (a: EmpresaLeve, b: EmpresaLeve) => (porUrgencia?.(a, b) ?? 0) || naOrdem(a, b);
  if (f.agrupar) return listarAgrupadas(where, include, f.pagina, f.porPagina, ordem);
  // D260 — buscando pelo número, a empresa com esse número exato vem primeiro (o resto segue a ordem pedida)
  const numeroBuscado = f.busca ? f.busca.trim().toUpperCase() : '';
  const exata = (e: { numero: string | null }) => Number(!!numeroBuscado && e.numero === numeroBuscado);
  // A ordem é montada aqui, e não no banco: o SQLite poria "Ótica" depois de "Zeta"
  const leves = await prisma.empresa.findMany({ where, select: { id: true, numero: true, razaoSocial: true } });
  leves.sort((a, b) => exata(b) - exata(a) || ordem(a, b));
  const ids = leves.slice((f.pagina - 1) * f.porPagina, f.pagina * f.porPagina).map((e) => e.id);
  const itens = await prisma.empresa.findMany({ where: { id: { in: ids } }, include });
  return { itens: itens.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)), total: leves.length, pagina: f.pagina, porPagina: f.porPagina };
}

type EmpresaLeve = { id: string; numero: string | null; razaoSocial: string };

/** Dois grupos sem número e com o mesmo nome não podem se misturar na lista: o id desempata. */
const compararGruposDaLista = (a: { id: string; nome: string; numero: number | null }, b: { id: string; nome: string; numero: number | null }) => compararGrupos(a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Lista agrupada por grupo empresarial: grupos na ordem de `compararGrupos`, "Sem grupo" por último e, dentro de cada um,
 * a ordem pedida (D550: sem escolha, o número da empresa). A ordem é montada com uma consulta leve (id, nome e grupo de todas as empresas do filtro) e só a
 * página pedida é carregada inteira. `grupos` traz, para cada grupo que aparece na página, o total de empresas do
 * filtro nesse grupo (o cabeçalho mostra o total, mesmo quando o grupo continua na página seguinte).
 */
async function listarAgrupadas(where: Prisma.EmpresaWhereInput, include: Prisma.EmpresaInclude, pagina: number, porPagina: number, ordem: (a: EmpresaLeve, b: EmpresaLeve) => number) {
  const leves = await prisma.empresa.findMany({ where, select: { id: true, numero: true, razaoSocial: true, grupoId: true, grupo: { select: { id: true, nome: true, numero: true } } } });
  leves.sort((a, b) => {
    if (!a.grupo !== !b.grupo) return a.grupo ? -1 : 1;
    return (a.grupo && b.grupo ? compararGruposDaLista(a.grupo, b.grupo) : 0) || ordem(a, b);
  });
  const totais = new Map<string | null, number>();
  for (const e of leves) totais.set(e.grupoId, (totais.get(e.grupoId) ?? 0) + 1);
  const ids = leves.slice((pagina - 1) * porPagina, pagina * porPagina).map((e) => e.id);
  const linhas = await prisma.empresa.findMany({ where: { id: { in: ids } }, include });
  const porId = new Map(linhas.map((e) => [e.id, e]));
  const itens = ids.map((id) => porId.get(id)!).filter(Boolean);
  const grupos: { id: string | null; nome: string; numero: number | null; total: number }[] = [];
  for (const e of leves.slice((pagina - 1) * porPagina, pagina * porPagina)) {
    if (grupos.some((g) => g.id === e.grupoId)) continue;
    grupos.push({ id: e.grupoId, nome: e.grupo?.nome ?? 'Sem grupo', numero: e.grupo?.numero ?? null, total: totais.get(e.grupoId) ?? 0 });
  }
  return { itens, total: leves.length, pagina, porPagina, grupos };
}

export async function obterEmpresa(id: string) {
  const e = await prisma.empresa.findUnique({
    where: { id },
    include: {
      grupo: { select: { id: true, nome: true, numero: true, responsavelFiscal: { select: { id: true, nome: true } } } },
      responsavelFiscal: { select: { id: true, nome: true, email: true } },
      vinculos: {
        include: { usuario: { select: { id: true, nome: true, email: true, telefone: true, status: true, ultimoAcesso: true } } },
        orderBy: [{ status: 'asc' }, { criadoEm: 'desc' }],
      },
      emailsContato: { select: { email: true }, orderBy: { email: 'asc' } },
    },
  });
  if (!e) throw erro.naoEncontrado('Empresa não encontrada.');
  return { ...e, emailsContato: e.emailsContato.map((x) => x.email) };
}

/**
 * Cadastro manual. Empresa nova num grupo com responsável, sem responsável informado,
 * herda o responsável do grupo. Responsável diferente do grupo exige divisão autorizada.
 * D409 — com `tributacao`, a empresa já nasce com as rotinas da tributação dela.
 */
/** D567 — o que o cadastro responde a quem tenta gravar uma tributação que o GCF não atende (o MEI) */
export const MENSAGEM_TRIBUTACAO_NAO_ATENDIDA = 'O GCF não atende MEI. Escolha Simples Nacional, Lucro Presumido ou Lucro Real.';

/**
 * D567 — a API de cadastro também recusa o MEI (a D560 tinha tirado a opção só das telas e da importação). A empresa que
 * já é MEI, de antes da regra, continua podendo ser salva com a tributação dela: nada é apagado nem trocado sozinho.
 */
function exigirTributacaoAtendida(regime: string | undefined, atual?: string) {
  if (regime !== undefined && regime !== atual && !regimeAtendido(regime)) throw erro.regra(MENSAGEM_TRIBUTACAO_NAO_ATENDIDA, 'TRIBUTACAO_NAO_ATENDIDA');
}

export async function criarEmpresa(req: Request | undefined, entrada: DadosEmpresa, divisao: PedidoDivisao & ConfirmacaoAcesso = {}, tributacao?: OpcoesDaTributacao) {
  // 8.4 — e-mails de contato ficam numa tabela própria (gravados junto, na mesma transação)
  const { emailsContato, novoGrupo, ...semEmails } = entrada;
  let dados: Omit<DadosEmpresa, 'emailsContato' | 'novoGrupo'> = semEmails;
  const emails = emailsContato !== undefined ? exigirEmailsContatoValidos(emailsContato) : [];
  const cnpj = normalizarCnpj(dados.cnpj);
  if (!cnpjValido(cnpj)) throw erro.requisicao('CNPJ inválido.');
  exigirTributacaoAtendida(dados.regime);
  if (await prisma.empresa.findUnique({ where: { cnpj } })) throw erro.conflito('Já existe uma empresa com este CNPJ.');
  await exigirNumeroLivre(dados.numero, null);
  await validarReferencias(dados);
  await exigirGrupoNovoValido(entrada);
  if (dados.grupoId && !dados.responsavelFiscalId) {
    const g = await prisma.grupoEmpresarial.findUnique({ where: { id: dados.grupoId }, select: { responsavelFiscalId: true } });
    if (g?.responsavelFiscalId) dados = { ...dados, responsavelFiscalId: g.responsavelFiscalId };
  }
  const conflitos = await avaliarConflitos([
    { empresaId: null, razaoSocial: dados.razaoSocial, responsavelAtualId: null, grupoAtualId: null, novoResponsavelId: dados.responsavelFiscalId ?? null, novoGrupoId: dados.grupoId ?? null },
  ]);
  const decisao = await decidirConflito(req, conflitos, divisao);
  // 8.5 — Manter: a empresa nova segue o fiscal atual do grupo
  if (decisao.tipo === 'MANTER') dados = { ...dados, responsavelFiscalId: conflitos[0].responsavelGrupo.id };
  // D354 — quem administra o grupo do lado do cliente passará a ver a empresa: a equipe confirma antes
  const acessos = await exigirAcessoConfirmado(
    [{ empresaId: null, razaoSocial: dados.razaoSocial, grupoAtualId: null, ativaAntes: false, novoGrupoId: dados.grupoId ?? null, ativaDepois: dados.ativa ?? true }],
    divisao,
  );
  const motivoDivisao = motivoDaExcecao(decisao);
  const preferencia = normalizarPreferencia(dados.preferenciaEntregaTipo, dados.preferenciaEntregaValor);
  let rotinasCriadas: string[] = [];
  const empresa = await prisma.$transaction(async (tx) => {
    // 8.5 — Reorganizar: o grupo inteiro passa para o fiscal da empresa nova (antes de gravá-la)
    await reorganizarGrupos(tx, req, decisao, 'CADASTRO');
    if (novoGrupo) dados = { ...dados, grupoId: await criarGrupoDaEmpresa(tx, req, novoGrupo) };
    const e = await tx.empresa.create({
      data: {
        ...dados,
        ...preferencia,
        preferenciaAtualizadaEm: preferencia.preferenciaEntregaTipo ? new Date() : null,
        cnpj,
        uf: dados.uf.toUpperCase(),
        ativa: dados.ativa ?? true,
        busca: montarBusca({ ...dados, cnpj }),
      },
    });
    await registrarMudancaEmpresa(tx, req, { empresaId: e.id, anteriorId: null, origem: 'CADASTRO', motivoDivisao, ...marcaReorganizacao(decisao) });
    await registrarGrupoMantido(tx, req, decisao, 'CADASTRO', e.id);
    await auditarAcessos(req, acessos, tx, () => e.id);
    if (emails.length) await definirEmailsContato(req, e.id, emails, tx);
    if (tributacao) rotinasCriadas = (await aplicarRotinasDaTributacao(tx, e, tributacao)).criadas;
    return e;
  });
  await vincularSolicitacoesOrfas(empresa.id, cnpj);
  await auditar({ req, acao: 'empresa.criada', entidade: 'Empresa', entidadeId: empresa.id, empresaId: empresa.id, depois: { ...dados, ...(emails.length ? { emailsContato: emails } : {}), ...(rotinasCriadas.length ? { rotinasCriadas } : {}) } });
  return { ...empresa, rotinasCriadas };
}

export async function atualizarEmpresa(req: Request | undefined, id: string, entrada: Partial<DadosEmpresa>, divisao: PedidoDivisao & ConfirmacaoAcesso = {}) {
  // 8.4 — e-mails de contato: tabela própria, na mesma transação (auditoria própria: empresa.emails_contato)
  const { emailsContato, novoGrupo, ...semEmails } = entrada;
  let dados: Partial<Omit<DadosEmpresa, 'emailsContato' | 'novoGrupo'>> = semEmails;
  const emails = emailsContato !== undefined ? exigirEmailsContatoValidos(emailsContato) : undefined;
  const atual = await prisma.empresa.findUnique({ where: { id } });
  if (!atual) throw erro.naoEncontrado('Empresa não encontrada.');
  exigirTributacaoAtendida(dados.regime, atual.regime);
  if (dados.cnpj !== undefined) {
    const cnpj = normalizarCnpj(dados.cnpj);
    if (!cnpjValido(cnpj)) throw erro.requisicao('CNPJ inválido.');
    if (cnpj !== atual.cnpj && (await prisma.empresa.findUnique({ where: { cnpj } }))) {
      throw erro.conflito('Já existe uma empresa com este CNPJ.');
    }
    dados.cnpj = cnpj;
  }
  await exigirNumeroLivre(dados.numero, id);
  await validarReferencias(dados, atual.responsavelFiscalId);
  await exigirGrupoNovoValido(entrada);
  const conflitos = await avaliarConflitos([
    {
      empresaId: id,
      razaoSocial: dados.razaoSocial ?? atual.razaoSocial,
      responsavelAtualId: atual.responsavelFiscalId,
      grupoAtualId: atual.grupoId,
      novoResponsavelId: dados.responsavelFiscalId !== undefined ? dados.responsavelFiscalId : atual.responsavelFiscalId,
      novoGrupoId: novoGrupo ? null : dados.grupoId !== undefined ? dados.grupoId : atual.grupoId,
    },
  ]);
  const decisao = await decidirConflito(req, conflitos, divisao);
  if (decisao.tipo === 'MANTER') {
    // 8.5 — Manter: a troca (de responsável e/ou de grupo) é cancelada; as demais alterações seguem
    dados = { ...dados };
    delete dados.responsavelFiscalId;
    delete dados.grupoId;
  }
  // D354 — entrar num grupo (ou reativar uma empresa que está num) pode abrir os dados de um cliente a outro
  const acessos = await exigirAcessoConfirmado(
    [
      {
        empresaId: id,
        razaoSocial: dados.razaoSocial ?? atual.razaoSocial,
        grupoAtualId: atual.grupoId,
        ativaAntes: atual.ativa,
        novoGrupoId: novoGrupo ? null : dados.grupoId !== undefined ? dados.grupoId : atual.grupoId,
        ativaDepois: dados.ativa ?? atual.ativa,
      },
    ],
    divisao,
  );
  const motivoDivisao = motivoDaExcecao(decisao);
  const mesclado = { ...atual, ...dados };
  // Preferência de entrega (Bloco 6): tipo e valor validados em conjunto
  // (a tela envia o formulário inteiro: só conta o que mudou de fato)
  const mexeuPreferencia = CAMPOS_PREFERENCIA.some((k) => dados[k] !== undefined && (dados[k] ?? null) !== (atual[k] ?? null));
  const mudouLocal =
    (dados.uf !== undefined && dados.uf.toUpperCase() !== atual.uf) || (dados.municipio !== undefined && dados.municipio.trim() !== atual.municipio);
  const preferencia = mexeuPreferencia
    ? {
        ...normalizarPreferencia(mesclado.preferenciaEntregaTipo, mesclado.preferenciaEntregaValor),
        ...(dados.preferenciaEntregaObservacao !== undefined ? { preferenciaEntregaObservacao: dados.preferenciaEntregaObservacao } : {}),
        preferenciaAtualizadaEm: new Date(),
      }
    : {};
  const empresa = await prisma.$transaction(async (tx) => {
    await reorganizarGrupos(tx, req, decisao, 'FICHA', new Set([id]));
    if (novoGrupo) dados = { ...dados, grupoId: await criarGrupoDaEmpresa(tx, req, novoGrupo) };
    await tx.empresa.update({
      where: { id },
      data: {
        ...dados,
        ...preferencia,
        ...(dados.uf ? { uf: dados.uf.toUpperCase() } : {}),
        busca: montarBusca(mesclado),
      },
    });
    await registrarMudancaEmpresa(tx, req, { empresaId: id, anteriorId: atual.responsavelFiscalId, origem: 'FICHA', motivoDivisao, ...marcaReorganizacao(decisao) });
    await registrarGrupoMantido(tx, req, decisao, 'FICHA');
    await auditarAcessos(req, acessos, tx);
    if (emails !== undefined) await definirEmailsContato(req, id, emails, tx);
    return tx.empresa.findUniqueOrThrow({ where: { id } });
  });
  const antes: Record<string, unknown> = {};
  for (const k of Object.keys(dados)) antes[k] = (atual as Record<string, unknown>)[k];
  await auditar({ req, acao: 'empresa.atualizada', entidade: 'Empresa', entidadeId: id, empresaId: id, antes, depois: dados });
  // Preferência ou localidade (feriados) mudou → recalcula a data recomendada das rotinas ainda não disponibilizadas
  if (mexeuPreferencia || mudouLocal) await recalcularDatasRecomendadas({ empresaId: id });
  return empresa;
}

// ─────────── Grupos empresariais ───────────

export async function listarGrupos(f: { divididos?: boolean; somenteCarteiraDe?: string } = {}) {
  return resumoGrupos(f);
}

/** Cria/renomeia o grupo, define o número dele (D314) e, opcionalmente, as empresas que fazem parte. */
export async function salvarGrupo(req: Request, id: string | null, dados: { nome: string; numero?: number | null; empresaIds?: string[] }, divisao: PedidoDivisao & ConfirmacaoAcesso = {}) {
  const { nome, numero } = dados;
  let { empresaIds } = dados;
  await exigirNumeroDeGrupoLivre(numero, id);
  let decisao: DecisaoConflito = { tipo: 'NENHUM' };
  let anteriores: { id: string; responsavelFiscalId: string | null; grupoId: string | null }[] = [];
  let emConflito = new Set<string>();
  if (id && empresaIds) {
    let entrando = await prisma.empresa.findMany({
      where: { id: { in: empresaIds } },
      select: { id: true, razaoSocial: true, responsavelFiscalId: true, grupoId: true },
    });
    const conflitos = await avaliarConflitos(
      entrando.map((e) => ({ empresaId: e.id, razaoSocial: e.razaoSocial, responsavelAtualId: e.responsavelFiscalId, grupoAtualId: e.grupoId, novoResponsavelId: e.responsavelFiscalId, novoGrupoId: id })),
    );
    decisao = await decidirConflito(req, conflitos, divisao);
    emConflito = new Set(conflitos.map((c) => c.empresaId).filter((x): x is string => !!x));
    if (decisao.tipo === 'MANTER') {
      // 8.5 — Manter: as empresas em conflito não entram no grupo (cada uma segue como estava)
      empresaIds = empresaIds.filter((x) => !emConflito.has(x));
      entrando = entrando.filter((e) => !emConflito.has(e.id));
    }
    anteriores = entrando;
  }
  // D354 — as empresas que entram e as que saem contam: só fica na lista quem passa a ver algo que não via
  const atingidas = empresaIds
    ? await prisma.empresa.findMany({ where: { OR: [{ id: { in: empresaIds } }, ...(id ? [{ grupoId: id }] : [])] }, select: { id: true, razaoSocial: true, grupoId: true, ativa: true } })
    : [];
  const acessos = await exigirAcessoConfirmado(
    atingidas.map((e) => ({ empresaId: e.id, razaoSocial: e.razaoSocial, grupoAtualId: e.grupoId, ativaAntes: e.ativa, novoGrupoId: empresaIds!.includes(e.id) ? (id ?? 'grupo-novo') : null, ativaDepois: e.ativa })),
    divisao,
  );
  const motivoDivisao = motivoDaExcecao(decisao);
  const grupo = await prisma.$transaction(async (tx) => {
    const g = id ? await tx.grupoEmpresarial.update({ where: { id }, data: { nome, numero } }) : await tx.grupoEmpresarial.create({ data: { nome, numero } });
    if (empresaIds) {
      const saindo = await tx.empresa.findMany({ where: { grupoId: g.id, id: { notIn: empresaIds } }, select: { id: true, responsavelFiscalId: true } });
      await tx.empresa.updateMany({ where: { id: { in: saindo.map((e) => e.id) } }, data: { grupoId: null } });
      await tx.empresa.updateMany({ where: { id: { in: empresaIds } }, data: { grupoId: g.id } });
      // 8.5 — Reorganizar: com o grupo já montado (sem quem saiu, com quem entrou), todos passam para o
      // novo fiscal; as empresas em conflito já estão com ele e são registradas logo abaixo
      await reorganizarGrupos(tx, req, decisao, 'GRUPO', emConflito);
      for (const e of saindo) await registrarMudancaEmpresa(tx, req, { empresaId: e.id, anteriorId: e.responsavelFiscalId, origem: 'GRUPO' });
      for (const e of anteriores) {
        if (e.grupoId === g.id) continue;
        if (decisao.tipo === 'REORGANIZAR' && !emConflito.has(e.id)) continue; // já registrada pela reorganização
        await registrarMudancaEmpresa(tx, req, { empresaId: e.id, anteriorId: e.responsavelFiscalId, origem: 'GRUPO', motivoDivisao, ...(emConflito.has(e.id) ? marcaReorganizacao(decisao) : {}) });
      }
      await registrarGrupoMantido(tx, req, decisao, 'GRUPO');
      await auditarAcessos(req, acessos, tx);
    }
    return g;
  });
  await auditar({ req, acao: id ? 'grupo.atualizado' : 'grupo.criado', entidade: 'GrupoEmpresarial', entidadeId: grupo.id, depois: { nome, ...(numero !== undefined ? { numero } : {}), empresaIds, decisao: decisao.tipo, motivoDivisao } });
  return grupo;
}

/** Redistribui o responsável fiscal de várias empresas de uma vez (com detecção de conflito de grupo). */
export async function redistribuirCarteira(req: Request, empresaIds: string[], responsavelId: string | null, divisao: PedidoDivisao = {}) {
  if (responsavelId) await validarReferencias({ responsavelFiscalId: responsavelId });
  const empresas = await prisma.empresa.findMany({
    where: { id: { in: empresaIds } },
    select: { id: true, razaoSocial: true, responsavelFiscalId: true, grupoId: true },
  });
  const conflitos = await avaliarConflitos(
    empresas.map((e) => ({ empresaId: e.id, razaoSocial: e.razaoSocial, responsavelAtualId: e.responsavelFiscalId, grupoAtualId: e.grupoId, novoResponsavelId: responsavelId, novoGrupoId: e.grupoId })),
  );
  const decisao = await decidirConflito(req, conflitos, divisao);
  const motivoDivisao = motivoDaExcecao(decisao);
  const emConflito = new Set(conflitos.map((c) => c.empresaId));
  // 8.5 — Manter: as empresas em conflito ficam como estão; as demais são redistribuídas
  const aplicar = decisao.tipo === 'MANTER' ? empresas.filter((e) => !emConflito.has(e.id)) : empresas;
  // Reorganizar: as empresas selecionadas dos grupos reorganizados também levam a marca (inclusive a exceção desfeita)
  const gruposReorganizados = new Set(decisao.tipo === 'REORGANIZAR' ? decisao.grupos.map((g) => g.grupo.id) : []);
  await prisma.$transaction(
    async (tx) => {
      await reorganizarGrupos(tx, req, decisao, 'REDISTRIBUICAO', new Set(aplicar.map((e) => e.id)));
      await tx.empresa.updateMany({ where: { id: { in: aplicar.map((e) => e.id) } }, data: { responsavelFiscalId: responsavelId } });
      for (const e of aplicar) {
        const doGrupoReorganizado = emConflito.has(e.id) || (!!e.grupoId && gruposReorganizados.has(e.grupoId));
        await registrarMudancaEmpresa(tx, req, {
          empresaId: e.id,
          anteriorId: e.responsavelFiscalId,
          origem: 'REDISTRIBUICAO',
          motivoDivisao: emConflito.has(e.id) ? motivoDivisao : null,
          ...(doGrupoReorganizado ? marcaReorganizacao(decisao) : {}),
        });
      }
      await registrarGrupoMantido(tx, req, decisao, 'REDISTRIBUICAO');
    },
    { timeout: 60_000 },
  );
  const resumo = {
    atualizadas: aplicar.length,
    divisoesAutorizadas: decisao.tipo === 'EXCECAO' ? emConflito.size : 0,
    mantidas: decisao.tipo === 'MANTER' ? emConflito.size : 0,
    gruposReorganizados: decisao.tipo === 'REORGANIZAR' ? decisao.grupos.length : 0,
  };
  await auditar({ req, acao: 'carteira.redistribuida', entidade: 'Empresa', depois: { empresaIds, responsavelId, total: aplicar.length, decisao: decisao.tipo, divisoes: resumo.divisoesAutorizadas, mantidas: resumo.mantidas, motivoDivisao } });
  return resumo;
}
