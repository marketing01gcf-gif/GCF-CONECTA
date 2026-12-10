import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { normalizarBusca } from '../../lib/texto';
import { cnpjValido, normalizarCnpj } from '../../../../shared/cnpj';
import type { Regime } from '../../../../shared/dominio';
import { auditar } from '../auditoria/auditoria.service';
import { filtroCarteira } from '../acesso/acesso.service';
import { vincularSolicitacoesOrfas } from '../vinculos/vinculos.service';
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
import type { PreferenciaEntrega } from '../../../../shared/dominio';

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
  ativa?: boolean;
  responsavelFiscalId?: string | null;
  grupoId?: string | null;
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

/** Filtro de busca por razão social, nome fantasia ou CNPJ (com ou sem máscara). */
export function filtroBuscaEmpresa(busca?: string): Prisma.EmpresaWhereInput {
  if (!busca) return {};
  const t = normalizarBusca(busca);
  const semMascara = normalizarCnpj(busca);
  return {
    OR: [
      { busca: { contains: t } },
      ...(semMascara.length >= 3 && semMascara !== t.toUpperCase() ? [{ cnpj: { contains: semMascara } }] : []),
    ],
  };
}

export async function validarReferencias(dados: Partial<DadosEmpresa>) {
  if (dados.responsavelFiscalId) {
    const r = await prisma.usuario.findFirst({ where: { id: dados.responsavelFiscalId, tipo: 'INTERNO', status: 'ATIVO' } });
    if (!r) throw erro.requisicao('Responsável fiscal inválido.');
  }
  if (dados.grupoId) {
    const g = await prisma.grupoEmpresarial.findUnique({ where: { id: dados.grupoId } });
    if (!g) throw erro.requisicao('Grupo empresarial inválido.');
  }
}

export async function listarEmpresas(
  f: { busca?: string; regime?: string; ativa?: boolean; grupoId?: string; semGrupo?: boolean; responsavelId?: string; minhaCarteira?: boolean; agrupar?: boolean; pagina: number; porPagina: number },
  usuario: { id: string },
  visualizaTudo: boolean,
) {
  const where: Prisma.EmpresaWhereInput = {
    AND: [
      filtroCarteira(usuario.id, visualizaTudo && !f.minhaCarteira),
      filtroBuscaEmpresa(f.busca),
      f.regime ? { regime: f.regime } : {},
      f.ativa !== undefined ? { ativa: f.ativa } : {},
      // D261 — filtro "Grupo": um grupo ou "Sem grupo"
      f.semGrupo ? { grupoId: null } : f.grupoId ? { grupoId: f.grupoId } : {},
      f.responsavelId ? { responsavelFiscalId: f.responsavelId } : {},
    ],
  };
  const include = {
    grupo: { select: { id: true, nome: true } },
    responsavelFiscal: { select: { id: true, nome: true } },
    _count: { select: { vinculos: { where: { status: 'APROVADO' } } } },
  } satisfies Prisma.EmpresaInclude;
  if (f.agrupar) return listarAgrupadas(where, include, f.pagina, f.porPagina);
  const [itens, total] = await Promise.all([
    prisma.empresa.findMany({ where, include, orderBy: { razaoSocial: 'asc' }, skip: (f.pagina - 1) * f.porPagina, take: f.porPagina }),
    prisma.empresa.count({ where }),
  ]);
  // D260 — buscando pelo número, a empresa com esse número exato vem primeiro (o resto segue a razão social)
  const numeroBuscado = f.busca ? f.busca.trim().toUpperCase() : '';
  if (numeroBuscado) itens.sort((a, b) => Number(b.numero === numeroBuscado) - Number(a.numero === numeroBuscado));
  return { itens, total, pagina: f.pagina, porPagina: f.porPagina };
}

/**
 * Lista agrupada por grupo empresarial: grupos em ordem alfabética, "Sem grupo" por último e, dentro de cada um,
 * razão social. A ordem é montada com uma consulta leve (id, nome e grupo de todas as empresas do filtro) e só a
 * página pedida é carregada inteira. `grupos` traz, para cada grupo que aparece na página, o total de empresas do
 * filtro nesse grupo (o cabeçalho mostra o total, mesmo quando o grupo continua na página seguinte).
 */
async function listarAgrupadas(where: Prisma.EmpresaWhereInput, include: Prisma.EmpresaInclude, pagina: number, porPagina: number) {
  const leves = await prisma.empresa.findMany({ where, select: { id: true, razaoSocial: true, grupoId: true, grupo: { select: { nome: true } } } });
  const comparar = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true }).compare;
  leves.sort((a, b) => {
    if (!a.grupo !== !b.grupo) return a.grupo ? -1 : 1;
    const g = a.grupo && b.grupo ? comparar(a.grupo.nome, b.grupo.nome) || (a.grupoId! < b.grupoId! ? -1 : a.grupoId! > b.grupoId! ? 1 : 0) : 0;
    return g || comparar(a.razaoSocial, b.razaoSocial);
  });
  const totais = new Map<string | null, number>();
  for (const e of leves) totais.set(e.grupoId, (totais.get(e.grupoId) ?? 0) + 1);
  const ids = leves.slice((pagina - 1) * porPagina, pagina * porPagina).map((e) => e.id);
  const linhas = await prisma.empresa.findMany({ where: { id: { in: ids } }, include });
  const porId = new Map(linhas.map((e) => [e.id, e]));
  const itens = ids.map((id) => porId.get(id)!).filter(Boolean);
  const grupos: { id: string | null; nome: string; total: number }[] = [];
  for (const e of leves.slice((pagina - 1) * porPagina, pagina * porPagina)) {
    if (grupos.some((g) => g.id === e.grupoId)) continue;
    grupos.push({ id: e.grupoId, nome: e.grupo?.nome ?? 'Sem grupo', total: totais.get(e.grupoId) ?? 0 });
  }
  return { itens, total: leves.length, pagina, porPagina, grupos };
}

export async function obterEmpresa(id: string) {
  const e = await prisma.empresa.findUnique({
    where: { id },
    include: {
      grupo: { select: { id: true, nome: true, responsavelFiscal: { select: { id: true, nome: true } } } },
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
 */
export async function criarEmpresa(req: Request | undefined, entrada: DadosEmpresa, divisao: PedidoDivisao = {}) {
  // 8.4 — e-mails de contato ficam numa tabela própria (gravados junto, na mesma transação)
  const { emailsContato, ...semEmails } = entrada;
  let dados: Omit<DadosEmpresa, 'emailsContato'> = semEmails;
  const emails = emailsContato !== undefined ? exigirEmailsContatoValidos(emailsContato) : [];
  const cnpj = normalizarCnpj(dados.cnpj);
  if (!cnpjValido(cnpj)) throw erro.requisicao('CNPJ inválido.');
  if (await prisma.empresa.findUnique({ where: { cnpj } })) throw erro.conflito('Já existe uma empresa com este CNPJ.');
  await exigirNumeroLivre(dados.numero, null);
  await validarReferencias(dados);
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
  const motivoDivisao = motivoDaExcecao(decisao);
  const preferencia = normalizarPreferencia(dados.preferenciaEntregaTipo, dados.preferenciaEntregaValor);
  const empresa = await prisma.$transaction(async (tx) => {
    // 8.5 — Reorganizar: o grupo inteiro passa para o fiscal da empresa nova (antes de gravá-la)
    await reorganizarGrupos(tx, req, decisao, 'CADASTRO');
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
    if (emails.length) await definirEmailsContato(req, e.id, emails, tx);
    return e;
  });
  await vincularSolicitacoesOrfas(empresa.id, cnpj);
  await auditar({ req, acao: 'empresa.criada', entidade: 'Empresa', entidadeId: empresa.id, empresaId: empresa.id, depois: { ...dados, ...(emails.length ? { emailsContato: emails } : {}) } });
  return empresa;
}

export async function atualizarEmpresa(req: Request | undefined, id: string, entrada: Partial<DadosEmpresa>, divisao: PedidoDivisao = {}) {
  // 8.4 — e-mails de contato: tabela própria, na mesma transação (auditoria própria: empresa.emails_contato)
  const { emailsContato, ...semEmails } = entrada;
  let dados: Partial<Omit<DadosEmpresa, 'emailsContato'>> = semEmails;
  const emails = emailsContato !== undefined ? exigirEmailsContatoValidos(emailsContato) : undefined;
  const atual = await prisma.empresa.findUnique({ where: { id } });
  if (!atual) throw erro.naoEncontrado('Empresa não encontrada.');
  if (dados.cnpj !== undefined) {
    const cnpj = normalizarCnpj(dados.cnpj);
    if (!cnpjValido(cnpj)) throw erro.requisicao('CNPJ inválido.');
    if (cnpj !== atual.cnpj && (await prisma.empresa.findUnique({ where: { cnpj } }))) {
      throw erro.conflito('Já existe uma empresa com este CNPJ.');
    }
    dados.cnpj = cnpj;
  }
  await exigirNumeroLivre(dados.numero, id);
  await validarReferencias(dados);
  const conflitos = await avaliarConflitos([
    {
      empresaId: id,
      razaoSocial: dados.razaoSocial ?? atual.razaoSocial,
      responsavelAtualId: atual.responsavelFiscalId,
      grupoAtualId: atual.grupoId,
      novoResponsavelId: dados.responsavelFiscalId !== undefined ? dados.responsavelFiscalId : atual.responsavelFiscalId,
      novoGrupoId: dados.grupoId !== undefined ? dados.grupoId : atual.grupoId,
    },
  ]);
  const decisao = await decidirConflito(req, conflitos, divisao);
  if (decisao.tipo === 'MANTER') {
    // 8.5 — Manter: a troca (de responsável e/ou de grupo) é cancelada; as demais alterações seguem
    dados = { ...dados };
    delete dados.responsavelFiscalId;
    delete dados.grupoId;
  }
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

/** Cria/renomeia o grupo e (opcionalmente) define as empresas que fazem parte dele. */
export async function salvarGrupo(req: Request, id: string | null, nome: string, empresaIds?: string[], divisao: PedidoDivisao = {}) {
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
  const motivoDivisao = motivoDaExcecao(decisao);
  const grupo = await prisma.$transaction(async (tx) => {
    const g = id ? await tx.grupoEmpresarial.update({ where: { id }, data: { nome } }) : await tx.grupoEmpresarial.create({ data: { nome } });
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
    }
    return g;
  });
  await auditar({ req, acao: id ? 'grupo.atualizado' : 'grupo.criado', entidade: 'GrupoEmpresarial', entidadeId: grupo.id, depois: { nome, empresaIds, decisao: decisao.tipo, motivoDivisao } });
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
