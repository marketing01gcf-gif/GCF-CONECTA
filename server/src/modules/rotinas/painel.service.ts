import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { hoje } from '../../lib/datas';
import { erro } from '../../lib/erros';
import { rotuloCompetencia, type FiltroReconciliacao, type MotivoAtraso, type StatusRotina } from '../../../../shared/dominio';
import { filtroBuscaEmpresa } from '../empresas/empresas.service';
import { filtroCarteiraRotina, filtroResponsavelRotina } from '../acesso/acesso.service';
import { TODAS_COMPETENCIAS } from '../../../../shared/competencia';
import { compararUrgencia } from '../../../../shared/urgencia';
import { filtroAtrasadas, filtroDaFaixa, filtroPrazoProximo, motivoAtraso, type FiltroFaixa } from './atraso';
import { compararLinhas, compararRotinas, urgenciaPorEmpresa } from './urgencia';
import { competenciaMaisRecente } from './competencias.service';
import { etapaReal } from '../../../../shared/etapa';
import { filtroComprovanteAtrasado, paraEtapa } from '../pagamentos/pagamentos.regras';
import { comprovanteAtrasado } from '../../../../shared/guias';
import { obterConfig } from '../config/config.service';
import { calendariosPara, filtroProximasDaRecomendada } from '../preventivo/preventivo.service';
import type { CalendarioUtil, LocalEmpresa } from '../preventivo/regras';
import { filtroReconciliacao } from '../visaoGeral/reconciliacao.service';
import { empresasComAlerta, mesesParaAlerta } from '../movimento/semMovimento.service';
import { rotinasComAvisoNaoLido } from '../notificacoes/notificacoes.service';
import { ENTREGA_NAO_CONFIRMADA } from '../entregas/entregas.service';
import type { FiltroEtapaApuracao } from '../../../../shared/apuracao';
import { contarPorEtapaApuracao, filtroEtapaApuracao } from './apuracao.service';

export { filtroCarteiraRotina };

/** 'urgencia' (D328): atrasadas primeiro, depois o vencimento mais próximo e, no fim, o que já foi concluído. */
export type OrdemPainel = 'urgencia' | 'empresa' | 'prazo' | 'vencimento';

export interface FiltrosPainel {
  /** Uma competência, "todas" (D355) ou, sem escolha, a mais recente */
  competencia?: { ano: number; mes: number } | typeof TODAS_COMPETENCIAS;
  /** D355 — as faixas da Gestão ("Vencem hoje", "Próximos 3 dias"...), com a mesma regra dos contadores */
  faixa?: FiltroFaixa;
  tipoRotinaId?: string;
  status?: StatusRotina;
  responsavelId?: string;
  regime?: string;
  minhaCarteira?: boolean;
  novosArquivos?: boolean;
  prazoDias?: number;
  atrasadas?: 'TODAS' | MotivoAtraso;
  aguardandoCliente?: boolean;
  /** Rotinas com entrega identificada e ainda não visível ao cliente */
  prontoParaEnvio?: boolean;
  /** Evidência não localizada (nenhum documento identificado) */
  documentoNaoLocalizado?: boolean;
  /** Com divergência aberta */
  comDivergencia?: boolean;
  /** Ainda não disponibilizadas, com a data recomendada próxima (até "alertas.diasAntecedencia" dias) ou já passada */
  proximasDaRecomendada?: boolean;
  /** Bloco 8.3 — número da reconciliação da competência (mesma regra da Visão geral) */
  reconciliacao?: FiltroReconciliacao;
  /** 8.11 — empresas sem movimento há N+ competências seguidas */
  semMovimento?: boolean;
  /** D331 — com aviso ou documento publicado que o cliente ainda não abriu ou não confirmou */
  naoLidasCliente?: boolean;
  /** D339 — com divergência CRÍTICA aberta (o cartão "Divergências críticas" da Gestora abre o Painel com este filtro) */
  divergenciaCritica?: boolean;
  /** D339 — com guia importada ou documento aguardando conferência (o cartão "Para conferir" da Gestora) */
  paraConferir?: boolean;
  /** D356 — com guia sem comprovante depois do prazo (vencimento + 5 dias) */
  comprovanteAtrasado?: boolean;
  /** D504 — a etapa da apuração em que a rotina está (ou as cinco concluídas, ou em andamento) */
  etapaApuracao?: FiltroEtapaApuracao;
  busca?: string;
  ordenar?: OrdemPainel;
  /** Ajustes do supervisor (item 2): uma linha por empresa; a paginação passa a ser por EMPRESA (porPagina = empresas) */
  agrupar?: boolean;
  pagina: number;
  porPagina: number;
}

const compararNomes = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true }).compare;

/**
 * Página de rotinas agrupada por empresa: a empresa nunca fica dividida entre duas páginas.
 * Empresas por razão social (ou pela urgência, pelo prazo interno ou pelo vencimento mais próximo, se `ordenar` pedir);
 * dentro da empresa, na ordem do catálogo de rotinas (por urgência: as em aberto pela data e as concluídas no fim).
 */
export async function paginarPorEmpresa(
  where: Prisma.RotinaCompetenciaWhereInput,
  pagina: number,
  porPagina: number,
  ordenar: OrdemPainel = 'empresa',
) {
  const leves = await prisma.rotinaCompetencia.findMany({ where, select: { empresaId: true, status: true, prazoInterno: true, vencimentoFiscal: true, empresa: { select: { razaoSocial: true } } } });
  const empresas = new Map<string, { razao: string; prazo: number; vencimento: number }>();
  const tempo = (d: Date | null) => (d ? d.getTime() : Number.MAX_SAFE_INTEGER);
  for (const r of leves) {
    const e = empresas.get(r.empresaId) ?? { razao: r.empresa.razaoSocial, prazo: Number.MAX_SAFE_INTEGER, vencimento: Number.MAX_SAFE_INTEGER };
    e.prazo = Math.min(e.prazo, tempo(r.prazoInterno));
    e.vencimento = Math.min(e.vencimento, tempo(r.vencimentoFiscal));
    empresas.set(r.empresaId, e);
  }
  const urgencia = ordenar === 'urgencia' ? urgenciaPorEmpresa(leves) : null;
  const chave = ordenar === 'prazo' || ordenar === 'vencimento' ? ordenar : null;
  const ordem = [...empresas.entries()].sort(
    ([idA, a], [idB, b]) => (urgencia ? compararUrgencia(urgencia.get(idA)!, urgencia.get(idB)!) : chave ? a[chave] - b[chave] : 0) || compararNomes(a.razao, b.razao),
  );
  const ids = ordem.slice((pagina - 1) * porPagina, pagina * porPagina).map(([id]) => id);
  const posicao = new Map(ids.map((id, i) => [id, i]));
  const itens = ids.length
    ? await prisma.rotinaCompetencia.findMany({
        where: { AND: [where, { empresaId: { in: ids } }] },
        include: incluirLinhaPainel,
        orderBy: [{ tipoRotina: { ordem: 'asc' } }, { prazoInterno: 'asc' }],
      })
    : [];
  // Ordem estável: empresas na ordem da página; dentro da empresa, a ordem que veio do banco
  itens.sort((a, b) => posicao.get(a.empresaId)! - posicao.get(b.empresaId)! || (urgencia ? compararRotinas(a, b) : 0));
  return { itens, totalEmpresas: empresas.size, totalRotinas: leves.length };
}

/**
 * D328 — lista sem agrupar, por urgência ou pelo nome da empresa: a ordem sai de uma consulta leve e só a página pedida é
 * carregada. O nome é comparado aqui, e não no banco: o SQLite poria "Ótica" depois de "Transportes".
 */
async function paginarLinhas(where: Prisma.RotinaCompetenciaWhereInput, pagina: number, porPagina: number, porUrgencia: ReturnType<typeof compararLinhas> | null) {
  const leves = await prisma.rotinaCompetencia.findMany({
    where,
    select: { id: true, status: true, prazoInterno: true, vencimentoFiscal: true, empresa: { select: { razaoSocial: true } }, tipoRotina: { select: { ordem: true } } },
  });
  const ids = leves
    .sort((a, b) => (porUrgencia?.(a, b) ?? 0) || compararNomes(a.empresa.razaoSocial, b.empresa.razaoSocial) || a.tipoRotina.ordem - b.tipoRotina.ordem)
    .slice((pagina - 1) * porPagina, pagina * porPagina)
    .map((r) => r.id);
  const linhas = await prisma.rotinaCompetencia.findMany({ where: { id: { in: ids } }, include: incluirLinhaPainel });
  return linhas.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

export async function painel(usuarioId: string, visualizaTudo: boolean, f: FiltrosPainel) {
  const todas = f.competencia === TODAS_COMPETENCIAS;
  if (todas && f.reconciliacao) throw erro.requisicao('A reconciliação é de uma competência por vez. Escolha a competência.');
  // Com "todas", a mais recente só diz se já existe alguma competência aberta
  const competencia =
    typeof f.competencia === 'object'
      ? await prisma.competencia.findUnique({ where: { ano_mes: { ano: f.competencia.ano, mes: f.competencia.mes } } })
      : await competenciaMaisRecente();
  if (!competencia) return { competencia: null, resumo: null, itens: [], total: 0, pagina: f.pagina, porPagina: f.porPagina };

  const dataHoje = hoje();
  const proximas = filtroProximasDaRecomendada(dataHoje, await obterConfig('alertas.diasAntecedencia'));
  // 8.11 — empresas em alerta de "sem movimento" (cálculo leve: uma linha por empresa × competência marcada)
  const semMovimento = await empresasComAlerta();
  const filtroSemMovimento: Prisma.RotinaCompetenciaWhereInput = { empresaId: { in: [...semMovimento.keys()] } };
  const naoLidas = await filtroNaoLidasCliente(todas ? await primeiraAbertura() : competencia.abertaEm);
  // Filtro "base": competência + carteira + busca + filtros que não são de status (os cartões usam esta base)
  const base: Prisma.RotinaCompetenciaWhereInput = {
    AND: [
      todas ? {} : { competenciaId: competencia.id },
      !visualizaTudo || f.minhaCarteira ? filtroCarteiraRotina(usuarioId) : {},
      f.busca ? { empresa: filtroBuscaEmpresa(f.busca) } : {},
      f.regime ? { empresa: { regime: f.regime } } : {},
      f.tipoRotinaId ? { tipoRotinaId: f.tipoRotinaId } : {},
      f.responsavelId ? filtroResponsavelRotina(f.responsavelId) : {},
    ],
  };
  const where: Prisma.RotinaCompetenciaWhereInput = {
    AND: [
      base,
      f.status ? { status: f.status } : {},
      f.aguardandoCliente ? { status: 'AGUARDANDO_CLIENTE' } : {},
      f.atrasadas ? filtroAtrasadas(f.atrasadas === 'TODAS' ? undefined : f.atrasadas, dataHoje) : {},
      f.faixa ? filtroDaFaixa(f.faixa, dataHoje) : {},
      f.prazoDias !== undefined ? filtroPrazoProximo(f.prazoDias, dataHoje) : {},
      f.novosArquivos ? filtroNovosArquivos() : {},
      f.prontoParaEnvio ? filtroProntoParaEnvio() : {},
      f.documentoNaoLocalizado ? { evidencia: 'NAO_LOCALIZADA' } : {},
      f.comDivergencia ? { divergencias: { some: { status: 'ABERTA' } } } : {},
      f.proximasDaRecomendada ? proximas : {},
      f.reconciliacao ? await filtroReconciliacao(competencia.id, f.tipoRotinaId, f.reconciliacao, f.responsavelId) : {},
      f.semMovimento ? filtroSemMovimento : {},
      f.naoLidasCliente ? naoLidas : {},
      f.divergenciaCritica ? filtroDivergenciaCritica() : {},
      f.paraConferir ? filtroParaConferir() : {},
      f.comprovanteAtrasado ? filtroRotinaComComprovanteAtrasado(dataHoje) : {},
      f.etapaApuracao ? filtroEtapaApuracao(f.etapaApuracao) : {},
    ],
  };

  const porData = f.ordenar === 'prazo' || f.ordenar === 'vencimento';

  const agrupado = f.agrupar ? await paginarPorEmpresa(where, f.pagina, f.porPagina, f.ordenar) : null;
  const [itens, total, porStatus, empresasDistintas, atrasadasCliente, atrasadasInterno, novos, prontos, naoLocalizados, comDivergencia, proximasDaRecomendada, naoLidasCliente, comprovantesAtrasados, porEtapaApuracao] = await Promise.all([
    agrupado
      ? agrupado.itens
      : porData
        ? prisma.rotinaCompetencia.findMany({
            where,
            include: incluirLinhaPainel,
            orderBy: [f.ordenar === 'prazo' ? { prazoInterno: 'asc' } : { vencimentoFiscal: 'asc' }, { empresa: { razaoSocial: 'asc' } }],
            skip: (f.pagina - 1) * f.porPagina,
            take: f.porPagina,
          })
        : paginarLinhas(where, f.pagina, f.porPagina, f.ordenar === 'urgencia' ? compararLinhas(dataHoje) : null),
    agrupado ? agrupado.totalRotinas : prisma.rotinaCompetencia.count({ where }),
    prisma.rotinaCompetencia.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    prisma.rotinaCompetencia.groupBy({ by: ['empresaId'], where: base }),
    prisma.rotinaCompetencia.count({ where: { AND: [base, filtroAtrasadas('CLIENTE', dataHoje)] } }),
    prisma.rotinaCompetencia.count({ where: { AND: [base, filtroAtrasadas('INTERNO', dataHoje)] } }),
    prisma.rotinaCompetencia.count({ where: { AND: [base, filtroNovosArquivos()] } }),
    prisma.rotinaCompetencia.count({ where: { AND: [base, filtroProntoParaEnvio()] } }),
    prisma.rotinaCompetencia.count({ where: { AND: [base, { evidencia: 'NAO_LOCALIZADA' }] } }),
    prisma.rotinaCompetencia.count({ where: { AND: [base, { divergencias: { some: { status: 'ABERTA' } } }] } }),
    prisma.rotinaCompetencia.count({ where: { AND: [base, proximas] } }),
    prisma.rotinaCompetencia.count({ where: { AND: [base, naoLidas] } }),
    prisma.rotinaCompetencia.count({ where: { AND: [base, filtroRotinaComComprovanteAtrasado(dataHoje)] } }),
    contarPorEtapaApuracao(base),
  ]);
  const calendario = await calendariosPara(itens.map((r) => r.vencimentoFiscal));

  const contagem: Record<string, number> = {};
  for (const g of porStatus) contagem[g.status] = g._count._all;

  return {
    competencia: todas ? null : { ...competencia, rotulo: rotuloCompetencia(competencia) },
    ...(todas ? { todasCompetencias: true } : {}),
    resumo: {
      empresas: empresasDistintas.length,
      rotinas: Object.values(contagem).reduce((a, b) => a + b, 0),
      porStatus: contagem,
      atrasadasCliente,
      atrasadasInterno,
      novosArquivos: novos,
      prontosParaEnvio: prontos,
      documentoNaoLocalizado: naoLocalizados,
      comDivergencia,
      proximasDaRecomendada,
      naoLidasCliente,
      /** D356 — rotinas com guia sem comprovante depois do prazo */
      comprovantesAtrasados,
      /** D504 — rotinas em cada etapa da apuração (as opções do filtro) */
      porEtapaApuracao,
      /** 8.11 — empresas (no recorte atual) sem movimento há N+ meses */
      semMovimento: empresasDistintas.filter((e) => semMovimento.has(e.empresaId)).length,
      mesesSemMovimento: await mesesParaAlerta(),
    },
    itens: itens.map((r) => {
      const s = semMovimento.get(r.empresaId);
      return { ...linhaPainel(r, dataHoje, calendario), semMovimento: s ? { meses: s.meses, desde: s.desde, ate: s.ate } : null };
    }),
    total,
    /** Só no painel agrupado: empresas no filtro (a paginação conta empresas) */
    ...(agrupado ? { totalEmpresas: agrupado.totalEmpresas } : {}),
    pagina: f.pagina,
    porPagina: f.porPagina,
  };
}

/** Rotinas com entrega "pronta para envio" (identificada, ainda não visível ao cliente). Importadas aguardando conferência ficam de fora (8.8). */
export function filtroProntoParaEnvio(): Prisma.RotinaCompetenciaWhereInput {
  return { entregas: { some: { canceladaEm: null, disponibilizadaEm: null, aguardandoConferencia: false } } };
}

/** 8.8 — rotinas com guia importada aguardando o "Conferir e publicar". */
export function filtroAguardandoConferencia(): Prisma.RotinaCompetenciaWhereInput {
  return { entregas: { some: { canceladaEm: null, disponibilizadaEm: null, aguardandoConferencia: true } } };
}

/** D339 — rotinas com divergência crítica aberta (a mesma regra conta o cartão da Gestora e filtra o Painel). */
export function filtroDivergenciaCritica(): Prisma.RotinaCompetenciaWhereInput {
  return { divergencias: { some: { status: 'ABERTA', gravidade: 'CRITICA' } } };
}

/** D339 — rotinas com guia importada aguardando o "Conferir e publicar" ou com documento pendente na Conferência. */
export function filtroParaConferir(): Prisma.RotinaCompetenciaWhereInput {
  return { OR: [filtroAguardandoConferencia(), { itensConferencia: { some: { status: 'PENDENTE' } } }] };
}

/** D356 — rotinas com guia sem comprovante depois do prazo (conta a gaveta do Fiscal, a seção da Gestão e filtra o Painel). */
export function filtroRotinaComComprovanteAtrasado(dataHoje: Date): Prisma.RotinaCompetenciaWhereInput {
  return { entregas: { some: filtroComprovanteAtrasado(dataHoje) } };
}

/** Rotinas com arquivo novo do cliente aguardando validação da equipe. */
export function filtroNovosArquivos(): Prisma.RotinaCompetenciaWhereInput {
  return { solicitacoes: { some: { status: 'EM_ANALISE' } } };
}

/** D355 — abertura da primeira competência: com "todas", nenhum aviso de rotina é anterior a ela. */
async function primeiraAbertura(): Promise<Date> {
  return (await prisma.competencia.aggregate({ _min: { abertaEm: true } }))._min.abertaEm ?? new Date(0);
}

/** D331 — "Não lidas pelo cliente": aviso sem "Li e estou ciente" ou documento publicado sem confirmação de recebimento. */
async function filtroNaoLidasCliente(abertaEm: Date): Promise<Prisma.RotinaCompetenciaWhereInput> {
  return { OR: [{ id: { in: await rotinasComAvisoNaoLido(abertaEm) } }, { entregas: { some: ENTREGA_NAO_CONFIRMADA } }] };
}

export const incluirLinhaPainel = {
  empresa: { select: { id: true, numero: true, razaoSocial: true, nomeFantasia: true, cnpj: true, regime: true, uf: true, municipio: true, grupo: { select: { id: true, nome: true, numero: true } }, responsavelFiscal: { select: { id: true, nome: true } } } },
  tipoRotina: { select: { id: true, nome: true, codigo: true } },
  rotinaEmpresa: { select: { descricao: true } },
  responsavel: { select: { id: true, nome: true } },
  competencia: true,
  solicitacoes: { select: { status: true } },
  entregas: { where: { canceladaEm: null }, select: { tipo: true, aguardandoConferencia: true, disponibilizadaEm: true, visualizadaEm: true, baixadaEm: true, canceladaEm: true, substituidaEm: true, vencimento: true, pagamentoStatus: true, controlePagamento: true } },
  divergencias: { where: { status: 'ABERTA' }, select: { gravidade: true } },
} satisfies Prisma.RotinaCompetenciaInclude;

type LinhaBruta = Prisma.RotinaCompetenciaGetPayload<{ include: typeof incluirLinhaPainel }>;

export function linhaPainel(r: LinhaBruta, dataHoje: Date, calendario?: (local: LocalEmpresa | null) => CalendarioUtil) {
  const { uf: _uf, municipio: _municipio, ...empresa } = r.empresa;
  return {
    id: r.id,
    status: r.status,
    empresa,
    rotina: { id: r.tipoRotina.id, nome: r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome, codigo: r.tipoRotina.codigo },
    competencia: rotuloCompetencia(r.competencia),
    responsavel: r.responsavel,
    inicioPrevisto: r.inicioPrevisto,
    prazoInterno: r.prazoInterno,
    vencimentoFiscal: r.vencimentoFiscal,
    /** Meta interna (calendário preventivo); nunca exibida ao cliente */
    dataRecomendada: r.dataRecomendada,
    dataRecomendadaOrigem: r.dataRecomendadaOrigem,
    recomendadaNaoAtendida: !!r.recomendadaNaoAtendidaEm,
    alertaVencimento: calendario ? calendario(r.empresa).alertaVencimento(r.vencimentoFiscal) : null,
    disponibilizadoEm: r.disponibilizadoEm,
    confirmadoEm: r.confirmadoEm,
    atraso: motivoAtraso(r, dataHoje),
    entregas: r.entregas.length,
    prontasParaEnvio: r.entregas.filter((e) => !e.disponibilizadaEm && !e.aguardandoConferencia).length,
    /** 8.8 — guias importadas que ainda esperam o "Conferir e publicar" */
    aguardandoConferencia: r.entregas.filter((e) => !e.disponibilizadaEm && e.aguardandoConferencia).length,
    /** D356 — guias sem comprovante depois do prazo */
    comprovantesAtrasados: r.entregas.filter((e) => comprovanteAtrasado(e, dataHoje)).length,
    etapa: etapaReal({ status: r.status, entregas: r.entregas.map(paraEtapa) }),
    /** D504 — etapas da apuração já marcadas (0 a 5) */
    etapasApuracao: r.etapasApuracao,
    evidencia: r.evidencia,
    situacaoGestor: r.situacaoGestor,
    divergenciasAbertas: r.divergencias.length,
    divergenciaMaisGrave: (['CRITICA', 'ATENCAO', 'INFORMATIVA'] as const).find((g) => r.divergencias.some((d) => d.gravidade === g)) ?? null,
    documentosPendentes: r.solicitacoes.filter((s) => s.status === 'PENDENTE' || s.status === 'COMPLEMENTO_SOLICITADO').length,
    documentosEmAnalise: r.solicitacoes.filter((s) => s.status === 'EM_ANALISE').length,
  };
}
