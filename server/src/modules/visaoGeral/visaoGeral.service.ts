import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { hoje } from '../../lib/datas';
import { chaveCompetencia, rotuloCompetencia, STATUS_CONCLUIDOS } from '../../../../shared/dominio';
import { etapaReal } from '../../../../shared/etapa';
import { filtroCarteira, filtroResponsavelRotina } from '../acesso/acesso.service';
import { obterConfig } from '../config/config.service';
import { filtroCarteiraRotina, filtroDivergenciaCritica, filtroParaConferir, filtroProntoParaEnvio } from '../rotinas/painel.service';
import { competenciaMaisRecente } from '../rotinas/competencias.service';
import { filtroAtrasadas, motivoAtraso } from '../rotinas/atraso';
import { filtroProximasDaRecomendada } from '../preventivo/preventivo.service';
import { resumoGrupos } from '../empresas/responsabilidade.service';
import { paraEtapa } from '../pagamentos/pagamentos.regras';
import { comprovantesAtrasados } from '../pagamentos/comprovantes.service';
import { empresasComAlerta, mesesParaAlerta } from '../movimento/semMovimento.service';
import { filtroItensDaCarteira, filtroItensDoResponsavel } from '../conferencia/conferencia.service';

/**
 * Bloco 7 — visão geral (painéis que refletem o processo real: evidência, entrega, pagamento e divergência).
 *
 * - `operacao`: o dia a dia do Fiscal (na carteira dele) — também visto pelo Administrador/Gestor
 *   (do escritório todo, ou da própria carteira com `minhaCarteira`).
 *   Os cartões ligados à rotina seguem a COMPETÊNCIA selecionada (iguais aos do painel, para os números baterem);
 *   divergências, pagamentos, pedidos, envios avulsos e conferência valem para todas as competências.
 * - `gestao`: somente para quem tem `indicadores.visualizar` (Administrador e Gestor) — sempre o escritório todo.
 */

const PENDENTES = ['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'];
const GRAVIDADES = ['CRITICA', 'ATENCAO', 'INFORMATIVA'] as const;

const nomeRotina = (r: { tipoRotina: { nome: string }; rotinaEmpresa: { descricao: string | null } }) =>
  r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome;

/** Guia válida sob controle de pagamento, visível ao cliente. */
const GUIA_VALIDA: Prisma.EntregaWhereInput = { tipo: 'GUIA', controlePagamento: true, canceladaEm: null, substituidaEm: null, disponibilizadaEm: { not: null } };

export interface FiltrosVisaoGeral {
  competencia?: { ano: number; mes: number };
  minhaCarteira?: boolean;
  /** D317 — só o que é deste responsável (Gestor e Administrador) */
  responsavelId?: string;
}

export async function visaoGeral(usuarioId: string, caps: { visualizaTudo: boolean; gestao: boolean }, f: FiltrosVisaoGeral) {
  const dataHoje = hoje();
  const carteira = !caps.visualizaTudo || !!f.minhaCarteira;
  const escopoRotina: Prisma.RotinaCompetenciaWhereInput = carteira ? filtroCarteiraRotina(usuarioId) : f.responsavelId ? filtroResponsavelRotina(f.responsavelId) : {};
  const competencia = f.competencia
    ? await prisma.competencia.findUnique({ where: { ano_mes: { ano: f.competencia.ano, mes: f.competencia.mes } } })
    : await competenciaMaisRecente(escopoRotina);
  const daCompetencia: Prisma.RotinaCompetenciaWhereInput = { AND: [escopoRotina, competencia ? { competenciaId: competencia.id } : { id: '__nenhuma__' }] };
  const diasAntecedencia = await obterConfig('alertas.diasAntecedencia');
  const proximas = filtroProximasDaRecomendada(dataHoje, diasAntecedencia);

  const [
    empresas,
    apuracoesPendentes,
    documentoNaoLocalizado,
    prontosParaEnvio,
    divergenciasPorGravidade,
    proximasDaRecomendada,
    listaProximas,
    pedidosAbertos,
    enviosAvulsos,
    aConferir,
    vencidasSemPagamento,
    pendentesNoPrazo,
    conferencia,
    guiasParaConferir,
    anteriores,
    guiasAConferir,
    comprovantes,
  ] = await Promise.all([
    prisma.empresa.count({ where: { ativa: true, ...filtroCarteira(usuarioId, !carteira), ...(f.responsavelId ? { responsavelFiscalId: f.responsavelId } : {}) } }),
    prisma.rotinaCompetencia.count({ where: { AND: [daCompetencia, { status: { in: PENDENTES } }] } }),
    prisma.rotinaCompetencia.count({ where: { AND: [daCompetencia, { evidencia: 'NAO_LOCALIZADA' }] } }),
    prisma.rotinaCompetencia.count({ where: { AND: [daCompetencia, filtroProntoParaEnvio()] } }),
    prisma.divergencia.groupBy({ by: ['gravidade'], where: { status: 'ABERTA', rotinaCompetencia: escopoRotina }, _count: { _all: true } }),
    prisma.rotinaCompetencia.count({ where: { AND: [escopoRotina, proximas] } }),
    prisma.rotinaCompetencia.findMany({
      where: { AND: [escopoRotina, proximas] },
      select: {
        id: true,
        dataRecomendada: true,
        dataRecomendadaOrigem: true,
        evidencia: true,
        competencia: true,
        empresa: { select: { id: true, razaoSocial: true } },
        tipoRotina: { select: { nome: true } },
        rotinaEmpresa: { select: { descricao: true } },
      },
      orderBy: [{ dataRecomendada: 'asc' }, { empresa: { razaoSocial: 'asc' } }],
      take: 8,
    }),
    prisma.pedidoCliente.findMany({
      where: { status: 'ABERTO' },
      select: { id: true, tipo: true, mensagem: true, criadoEm: true, rotinaCompetenciaId: true, empresaId: true, entrega: { select: { titulo: true } }, solicitadoPor: { select: { nome: true } } },
      orderBy: { criadoEm: 'asc' },
    }),
    prisma.solicitacaoDocumento.count({ where: { avulsa: true, status: 'EM_ANALISE', rotinaCompetencia: escopoRotina } }),
    prisma.entrega.count({ where: { ...GUIA_VALIDA, pagamentoStatus: { in: ['INFORMADO', 'COMPROVANTE_ANEXADO', 'CONFERIDO'] }, rotinaCompetencia: escopoRotina } }),
    prisma.entrega.count({ where: { ...GUIA_VALIDA, pagamentoStatus: 'NAO_INFORMADO', vencimento: { lt: dataHoje }, rotinaCompetencia: escopoRotina } }),
    prisma.entrega.count({ where: { ...GUIA_VALIDA, pagamentoStatus: 'NAO_INFORMADO', OR: [{ vencimento: null }, { vencimento: { gte: dataHoje } }], rotinaCompetencia: escopoRotina } }),
    contarConferencia(usuarioId, carteira, caps.visualizaTudo, f.responsavelId),
    // D322 — guias importadas aguardando conferência: contadas aqui porque o Gestor não abre a Conferência (só vê o número)
    prisma.entrega.count({ where: { aguardandoConferencia: true, canceladaEm: null, disponibilizadaEm: null, rotinaCompetencia: escopoRotina } }),
    competencia
      ? prisma.rotinaCompetencia.groupBy({
          by: ['competenciaId'],
          where: { AND: [escopoRotina, { status: { in: PENDENTES } }, { competencia: { OR: [{ ano: { lt: competencia.ano } }, { ano: competencia.ano, mes: { lt: competencia.mes } }] } }] },
          _count: { _all: true },
        })
      : Promise.resolve([] as { competenciaId: string; _count: { _all: number } }[]),
    prisma.entrega.findMany({
      where: { ...GUIA_VALIDA, pagamentoStatus: { in: ['INFORMADO', 'COMPROVANTE_ANEXADO', 'CONFERIDO'] }, rotinaCompetencia: escopoRotina },
      select: {
        id: true,
        titulo: true,
        valorCentavos: true,
        vencimento: true,
        pagamentoStatus: true,
        pagamentoInformadoEm: true,
        empresa: { select: { id: true, razaoSocial: true } },
        rotinaCompetencia: { select: { id: true, competencia: true, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } } } },
      },
      orderBy: { pagamentoInformadoEm: 'asc' },
      take: 8,
    }),
    comprovantesAtrasados(escopoRotina, dataHoje, 8),
  ]);

  const rotinasNoPainel = caps.gestao && !carteira ? await contarRotinasNoPainel(escopoRotina, f.responsavelId) : null;

  // Pedidos do cliente: filtrados pela carteira (poucos registros abertos; a rotina diz de quem é)
  const rotinasDosPedidos = await prisma.rotinaCompetencia.findMany({
    where: { AND: [{ id: { in: pedidosAbertos.map((p) => p.rotinaCompetenciaId) } }, escopoRotina] },
    select: { id: true, competencia: true, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } }, empresa: { select: { id: true, razaoSocial: true } } },
  });
  const rotinaPorId = new Map(rotinasDosPedidos.map((r) => [r.id, r]));
  const pedidos = pedidosAbertos
    .filter((p) => rotinaPorId.has(p.rotinaCompetenciaId))
    .map((p) => {
      const r = rotinaPorId.get(p.rotinaCompetenciaId)!;
      return { id: p.id, tipo: p.tipo, mensagem: p.mensagem, criadoEm: p.criadoEm, guia: p.entrega?.titulo ?? null, solicitadoPor: p.solicitadoPor?.nome ?? null, empresa: r.empresa, rotina: { id: r.id, nome: nomeRotina(r), competencia: rotuloCompetencia(r.competencia) } };
    });

  const competenciasAnteriores = anteriores.length
    ? await prisma.competencia.findMany({ where: { id: { in: anteriores.map((a) => a.competenciaId) } }, orderBy: [{ ano: 'desc' }, { mes: 'desc' }] })
    : [];
  const pendentesPorCompetencia = new Map(anteriores.map((a) => [a.competenciaId, a._count._all]));

  const operacao = {
    escopo: carteira ? ('CARTEIRA' as const) : ('ESCRITORIO' as const),
    competencia: competencia ? { chave: chaveCompetencia(competencia), rotulo: rotuloCompetencia(competencia) } : null,
    cartoes: {
      empresas,
      apuracoesPendentes,
      documentoNaoLocalizado,
      prontosParaEnvio,
      divergencias: Object.fromEntries(GRAVIDADES.map((g) => [g, divergenciasPorGravidade.find((d) => d.gravidade === g)?._count._all ?? 0])) as Record<(typeof GRAVIDADES)[number], number>,
      proximasDaRecomendada,
      solicitacoesClientes: { novasGuias: pedidos.length, enviosAvulsos },
      pagamentos: { aConferir, vencidosSemPagamento: vencidasSemPagamento, pendentesNoPrazo },
      conferencia,
      guiasParaConferir,
      /** D356 — em rotinas de todas as competências, como o Painel lista com `?competencia=todas&comprovanteAtrasado=true` */
      comprovantesAtrasados: comprovantes.total,
      /**
       * D339 / D355 — os mesmos dois cartões contados em ROTINAS de todas as competências, como o Painel lista com
       * `?competencia=todas&divergenciaCritica=true`
       * e `?paraConferir=true` (o cartão da Gestora abre essa lista; o número bate com o total). O que a lista não mostra
       * vai à parte: rotinas de outras competências e documentos da Conferência ainda sem rotina. Só na visão do escritório.
       */
      rotinasNoPainel,
    },
    /** Apurações ainda pendentes em competências ANTERIORES à selecionada */
    anteriores: competenciasAnteriores.map((c) => ({ chave: chaveCompetencia(c), rotulo: rotuloCompetencia(c), pendentes: pendentesPorCompetencia.get(c.id) ?? 0 })),
    proximas: listaProximas.map((r) => ({
      id: r.id,
      empresa: r.empresa,
      rotina: `${nomeRotina(r)} ${rotuloCompetencia(r.competencia)}`,
      dataRecomendada: r.dataRecomendada,
      origem: r.dataRecomendadaOrigem,
      evidencia: r.evidencia,
    })),
    pedidos: pedidos.slice(0, 8),
    comprovantesAtrasados: comprovantes.itens,
    pagamentosAConferir: guiasAConferir.map((g) => ({
      id: g.id,
      titulo: g.titulo,
      valorCentavos: g.valorCentavos,
      vencimento: g.vencimento,
      pagamentoStatus: g.pagamentoStatus,
      informadoEm: g.pagamentoInformadoEm,
      empresa: g.empresa,
      rotina: { id: g.rotinaCompetencia.id, nome: nomeRotina(g.rotinaCompetencia), competencia: rotuloCompetencia(g.rotinaCompetencia.competencia) },
    })),
  };

  return { operacao, gestao: caps.gestao ? await painelGestao(dataHoje, competencia, f.responsavelId) : null };
}

/** D339 / D355 — rotinas com divergência crítica e para conferir, em todas as competências: o total da lista do Painel. */
async function contarRotinasNoPainel(escopoRotina: Prisma.RotinaCompetenciaWhereInput, responsavelId?: string) {
  const contar = (filtro: Prisma.RotinaCompetenciaWhereInput) => prisma.rotinaCompetencia.count({ where: { AND: [escopoRotina, filtro] } });
  // Documento da Conferência sem rotina: com um responsável, conta o das empresas dele (a regra da tela, D317)
  const empresas = responsavelId ? (await prisma.empresa.findMany({ where: { responsavelFiscalId: responsavelId }, select: { id: true } })).map((e) => e.id) : null;
  const [divergenciaCritica, paraConferir, documentosSemRotina] = await Promise.all([
    contar(filtroDivergenciaCritica()),
    contar(filtroParaConferir()),
    prisma.itemConferencia.count({ where: { status: 'PENDENTE', rotinaCompetenciaId: null, ...(empresas ? { empresaId: { in: empresas } } : {}) } }),
  ]);
  return { divergenciaCritica, paraConferir, documentosSemRotina };
}

async function contarConferencia(usuarioId: string, carteira: boolean, visualizaTudo: boolean, responsavelId?: string) {
  if (!carteira && responsavelId) return prisma.itemConferencia.count({ where: { AND: [{ status: 'PENDENTE' }, await filtroItensDoResponsavel(responsavelId)] } });
  if (!carteira) return prisma.itemConferencia.count({ where: { status: 'PENDENTE' } });
  // Mesma regra da tela de conferência (D97 + D252): o item segue a rotina ou a empresa; sem empresa, o Fiscal só conta os lotes dele
  return prisma.itemConferencia.count({ where: { AND: [{ status: 'PENDENTE' }, await filtroItensDaCarteira(usuarioId, visualizaTudo)] } });
}

// ─────────── Administrador / Gestor ───────────

const SITUACOES_EMPRESA = ['ATRASADA', 'DIVERGENCIA_CRITICA', 'AGUARDANDO_CLIENTE', 'EM_ANDAMENTO', 'CONCLUIDA'] as const;
type SituacaoEmpresa = (typeof SITUACOES_EMPRESA)[number];

async function painelGestao(dataHoje: Date, competencia: { id: string; ano: number; mes: number } | null, responsavelId?: string) {
  // D317 — com um responsável escolhido, todos os quadros mostram só o que é dele
  const doEscopo: Prisma.RotinaCompetenciaWhereInput = responsavelId ? filtroResponsavelRotina(responsavelId) : {};
  const daEmpresa: Prisma.EmpresaWhereInput = responsavelId ? { responsavelFiscalId: responsavelId } : {};
  const rotinasComp = competencia
    ? await prisma.rotinaCompetencia.findMany({
        where: { AND: [{ competenciaId: competencia.id, empresa: { ativa: true } }, doEscopo] },
        select: {
          id: true,
          empresaId: true,
          status: true,
          prazoInterno: true,
          vencimentoFiscal: true,
          responsavelId: true,
          empresa: { select: { responsavelFiscalId: true } },
          entregas: { where: { canceladaEm: null }, select: { tipo: true, disponibilizadaEm: true, visualizadaEm: true, baixadaEm: true, canceladaEm: true, substituidaEm: true, pagamentoStatus: true, controlePagamento: true } },
        },
      })
    : [];

  const [empresasAtivas, criticasPorEmpresa, divPorGravidade, divPorTipo, atrasadas, atrasadasTotal, atrasadasCliente, guiasVencidas, usuarios, empresasPorFiscal, divergenciasPorRotina, grupos] = await Promise.all([
    prisma.empresa.count({ where: { ativa: true, ...daEmpresa } }),
    prisma.divergencia.groupBy({ by: ['empresaId'], where: { status: 'ABERTA', gravidade: 'CRITICA', rotinaCompetencia: doEscopo } }),
    prisma.divergencia.groupBy({ by: ['gravidade'], where: { status: 'ABERTA', rotinaCompetencia: doEscopo }, _count: { _all: true } }),
    prisma.divergencia.groupBy({ by: ['tipo'], where: { status: 'ABERTA', rotinaCompetencia: doEscopo }, _count: { _all: true } }),
    prisma.rotinaCompetencia.findMany({
      where: { AND: [doEscopo, filtroAtrasadas(undefined, dataHoje)] },
      select: {
        id: true,
        status: true,
        prazoInterno: true,
        vencimentoFiscal: true,
        competencia: true,
        empresa: { select: { id: true, razaoSocial: true } },
        tipoRotina: { select: { nome: true } },
        rotinaEmpresa: { select: { descricao: true } },
        responsavel: { select: { nome: true } },
      },
      orderBy: [{ prazoInterno: 'asc' }],
      take: 10,
    }),
    prisma.rotinaCompetencia.count({ where: { AND: [doEscopo, filtroAtrasadas(undefined, dataHoje)] } }),
    prisma.rotinaCompetencia.count({ where: { AND: [doEscopo, filtroAtrasadas('CLIENTE', dataHoje)] } }),
    prisma.entrega.findMany({
      where: { ...GUIA_VALIDA, pagamentoStatus: 'NAO_INFORMADO', vencimento: { lt: dataHoje }, rotinaCompetencia: doEscopo },
      select: { empresaId: true, valorCentavos: true, vencimento: true, empresa: { select: { razaoSocial: true } } },
    }),
    prisma.usuario.findMany({ where: { tipo: 'INTERNO', status: 'ATIVO' }, select: { id: true, nome: true, perfilInterno: true }, orderBy: { nome: 'asc' } }),
    prisma.empresa.groupBy({ by: ['responsavelFiscalId'], where: { ativa: true, ...daEmpresa }, _count: { _all: true } }),
    prisma.divergencia.findMany({ where: { status: 'ABERTA', rotinaCompetencia: doEscopo }, select: { rotinaCompetencia: { select: { responsavelId: true, empresa: { select: { responsavelFiscalId: true } } } } } }),
    resumoGrupos({ divididos: true }),
  ]);

  // Situação de cada empresa na competência (a mais grave vale)
  const criticas = new Set(criticasPorEmpresa.map((c) => c.empresaId));
  const porEmpresa = new Map<string, SituacaoEmpresa>();
  const ordem = (s: SituacaoEmpresa) => SITUACOES_EMPRESA.indexOf(s);
  for (const r of rotinasComp) {
    let s: SituacaoEmpresa = (STATUS_CONCLUIDOS as readonly string[]).includes(r.status) ? 'CONCLUIDA' : r.status === 'AGUARDANDO_CLIENTE' ? 'AGUARDANDO_CLIENTE' : 'EM_ANDAMENTO';
    if (motivoAtraso(r, dataHoje)) s = 'ATRASADA';
    else if (criticas.has(r.empresaId) && ordem(s) > ordem('DIVERGENCIA_CRITICA')) s = 'DIVERGENCIA_CRITICA';
    const atual = porEmpresa.get(r.empresaId);
    if (!atual || ordem(s) < ordem(atual)) porEmpresa.set(r.empresaId, s);
  }
  const empresasPorSituacao = Object.fromEntries(SITUACOES_EMPRESA.map((s) => [s, 0])) as Record<SituacaoEmpresa, number>;
  for (const s of porEmpresa.values()) empresasPorSituacao[s]++;

  // Inadimplência: guias vencidas sem pagamento informado (todas as competências)
  const porEmpresaInad = new Map<string, { empresaId: string; razaoSocial: string; guias: number; valorCentavos: number; maisAntiga: Date | null }>();
  for (const g of guiasVencidas) {
    const a = porEmpresaInad.get(g.empresaId) ?? { empresaId: g.empresaId, razaoSocial: g.empresa.razaoSocial, guias: 0, valorCentavos: 0, maisAntiga: null };
    a.guias++;
    a.valorCentavos += g.valorCentavos ?? 0;
    if (g.vencimento && (!a.maisAntiga || g.vencimento < a.maisAntiga)) a.maisAntiga = g.vencimento;
    porEmpresaInad.set(g.empresaId, a);
  }

  // Carga por fiscal: responsável efetivo da rotina = responsável da rotina ou, sem ele, o da empresa
  type Carga = { empresas: number; rotinas: number; pendentes: number; atrasadas: number; etapaDocumentoPronto: number; divergenciasAbertas: number };
  const vazia = (): Carga => ({ empresas: 0, rotinas: 0, pendentes: 0, atrasadas: 0, etapaDocumentoPronto: 0, divergenciasAbertas: 0 });
  const carga = new Map<string, Carga>();
  const de = (id: string | null) => {
    const k = id ?? '__sem__';
    if (!carga.has(k)) carga.set(k, vazia());
    return carga.get(k)!;
  };
  for (const e of empresasPorFiscal) de(e.responsavelFiscalId).empresas += e._count._all;
  for (const r of rotinasComp) {
    const c = de(r.responsavelId ?? r.empresa.responsavelFiscalId);
    c.rotinas++;
    if (PENDENTES.includes(r.status)) c.pendentes++;
    if (motivoAtraso(r, dataHoje)) c.atrasadas++;
    if (etapaReal({ status: r.status, entregas: r.entregas.map(paraEtapa) }) === 'DOCUMENTO_PRONTO') c.etapaDocumentoPronto++;
  }
  for (const d of divergenciasPorRotina) de(d.rotinaCompetencia.responsavelId ?? d.rotinaCompetencia.empresa.responsavelFiscalId).divergenciasAbertas++;
  const nomes = new Map(usuarios.map((u) => [u.id, u]));
  const cargaPorFiscal = [...carga.entries()]
    .map(([id, c]) => ({ usuario: id === '__sem__' ? null : { id, nome: nomes.get(id)?.nome ?? 'Usuário inativo', perfil: nomes.get(id)?.perfilInterno ?? null }, ...c }))
    .filter((l) => l.empresas + l.rotinas + l.divergenciasAbertas > 0)
    .sort((a, b) => (a.usuario ? 0 : 1) - (b.usuario ? 0 : 1) || b.pendentes - a.pendentes || b.empresas - a.empresas);

  const concluidas = rotinasComp.filter((r) => (STATUS_CONCLUIDOS as readonly string[]).includes(r.status)).length;
  return {
    visaoGeral: {
      empresasAtivas,
      rotinas: rotinasComp.length,
      concluidas,
      // D357 — quantas delas o cliente já confirmou: no Painel, são o cartão "Recebimento confirmado"
      confirmadas: rotinasComp.filter((r) => r.status === 'RECEBIMENTO_CONFIRMADO').length,
      percentualConcluidas: rotinasComp.length ? concluidas / rotinasComp.length : null,
      aguardandoCliente: rotinasComp.filter((r) => r.status === 'AGUARDANDO_CLIENTE').length,
    },
    empresasPorSituacao,
    divergencias: {
      porGravidade: Object.fromEntries(GRAVIDADES.map((g) => [g, divPorGravidade.find((d) => d.gravidade === g)?._count._all ?? 0])),
      porTipo: Object.fromEntries(divPorTipo.map((d) => [d.tipo, d._count._all])),
    },
    entregasAtrasadas: {
      total: atrasadasTotal,
      cliente: atrasadasCliente,
      interno: atrasadasTotal - atrasadasCliente,
      lista: atrasadas.map((r) => ({
        id: r.id,
        empresa: r.empresa,
        rotina: `${nomeRotina(r)} ${rotuloCompetencia(r.competencia)}`,
        motivo: motivoAtraso(r, dataHoje),
        prazoInterno: r.prazoInterno,
        vencimentoFiscal: r.vencimentoFiscal,
        responsavel: r.responsavel?.nome ?? null,
      })),
    },
    inadimplencia: {
      guias: guiasVencidas.length,
      empresas: porEmpresaInad.size,
      valorCentavos: guiasVencidas.reduce((s, g) => s + (g.valorCentavos ?? 0), 0),
      porEmpresa: [...porEmpresaInad.values()].sort((a, b) => b.valorCentavos - a.valorCentavos || b.guias - a.guias).slice(0, 10),
    },
    cargaPorFiscal,
    semMovimento: await resumoSemMovimento(daEmpresa),
    gruposDivididos: grupos.filter((g) => !responsavelId || g.responsaveis.some((r) => r.id === responsavelId)).map((g) => ({ id: g.id, nome: g.nome, numero: g.numero, empresas: g.empresas, responsaveis: g.responsaveis, excecoes: g.excecoes })),
  };
}

/** 8.11 — empresas ativas sem movimento há N+ competências seguidas (só equipe). */
async function resumoSemMovimento(daEmpresa: Prisma.EmpresaWhereInput) {
  const [meses, alertas] = await Promise.all([mesesParaAlerta(), empresasComAlerta()]);
  const empresas = await prisma.empresa.findMany({
    where: { id: { in: [...alertas.keys()] }, ...daEmpresa },
    select: { id: true, razaoSocial: true, responsavelFiscal: { select: { nome: true } } },
  });
  return {
    meses,
    total: empresas.length,
    empresas: empresas
      .map((e) => ({ id: e.id, razaoSocial: e.razaoSocial, responsavel: e.responsavelFiscal?.nome ?? null, ...alertas.get(e.id)!, competencias: undefined }))
      .sort((a, b) => b.meses - a.meses || a.razaoSocial.localeCompare(b.razaoSocial))
      .slice(0, 20),
  };
}
