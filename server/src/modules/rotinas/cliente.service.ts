import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { erro } from '../../lib/erros';
import { hoje, somarDias } from '../../lib/datas';
import { documentoNovo, rotuloCompetencia, chaveCompetencia } from '../../../../shared/dominio';
import type { CapacidadeExterna } from '../acesso/capacidades';
import { arquivoPublico } from '../arquivos/arquivos.service';
import { motivoAtraso } from './atraso';
import { documentosDaRotina, termosGuardados, type DocumentoDaApuracao } from './documentosPrevistos.service';
import { documentosEmAtraso, prazoDeEnvio, prazoDoPedido, SOLICITACAO_PENDENTE } from './prazoCliente';
import { solicitacoesParaCliente } from '../documentos/documentos.service';
import { andamentoDaEmpresa } from '../visaoGeral/checklistEmpresas.service';
import { ENTREGA_NOVA_AO_CLIENTE, ENTREGA_VISIVEL_AO_CLIENTE, guiaAberta, registrarVisualizacao } from '../entregas/entregas.service';
import { etapaParaCliente, etapaReal } from '../../../../shared/etapa';
import { ETAPAS_DO_CLIENTE, etapaDoCliente, type EtapaDoCliente } from '../../../../shared/etapaCliente';
import { esperaComprovante } from '../../../../shared/guias';
import { nomeTipoEntrega } from '../../../../shared/tiposEntrega';
import { bloqueioDownloadCliente, filtroNaoRecolhida, guiaRecolhida, guiaVencida, paraEtapa, situacaoDoComprovante } from '../pagamentos/pagamentos.regras';

/**
 * Visão do CLIENTE. Regras de privacidade:
 * - toda consulta filtra por empresaId (já validado pelo middleware de acesso);
 * - nunca expõe observações internas, justificativas internas nem responsáveis internos;
 * - entregas só para quem tem 'entrega.visualizar'; entregas canceladas não aparecem;
 * - nenhum texto de status interno ("Aguardando cliente", "Em andamento"...): o cliente lê a etapa do
 *   cliente (shared/etapaCliente.ts) — 4 passos, com o que fazer agora. Sem histórico de status.
 */

/** Pedido de documento criado pela equipe (não o da configuração da rotina, nem o envio avulso do cliente) */
export const FILTRO_PEDIDO_DA_EQUIPE = { avulsa: true, origem: 'ESCRITORIO' } as const;

/** Entrega visível ao cliente, com o necessário para a etapa real, o pagamento e o bloqueio de download. */
interface EntregaParaEtapaCliente {
  tipo: string;
  disponibilizadaEm: Date | null;
  visualizadaEm: Date | null;
  baixadaEm: Date | null;
  /** Primeira vez que o cliente abriu o arquivo (pré-visualizar ou baixar) */
  abertaEm?: Date | null;
  canceladaEm: Date | null;
  substituidaEm: Date | null;
  vencimento: Date | null;
  pagamentoStatus: string;
  controlePagamento: boolean;
}

/**
 * Etapa do cliente de uma rotina (função única em shared/etapaCliente.ts), a partir do que o servidor sabe:
 * entregas visíveis ao cliente, pedidos de documentos e o perfil (capabilities) de quem consulta.
 * Usada no painel, no detalhe, no calendário e na visão das empresas do cliente.
 */
export function etapaClienteDaRotina(
  r: { status: string; entregas: EntregaParaEtapaCliente[]; solicitacoes: { status: string; obrigatorio: boolean; titulo: string }[] },
  caps: ReadonlySet<CapacidadeExterna>,
  dataHoje: Date,
) {
  const validas = r.entregas.filter((e) => !e.canceladaEm && !e.substituidaEm && !!e.disponibilizadaEm);
  const guias = validas.filter((e) => e.tipo === 'GUIA');
  // D520 — a guia vencida sem pagamento já não está com o cliente: não há o que baixar nem confirmar nela
  const comOCliente = validas.filter((e) => !guiaRecolhida(e, dataHoje));
  // Ainda falta este perfil confirmar o recebimento (o passo do cliente continua "Baixe e confirme")...
  const confirmacaoPendente = r.status === 'DISPONIVEL' && caps.has('entrega.confirmar') && caps.has('entrega.visualizar') && comOCliente.length > 0;
  // ...mas o botão "Confirmar recebimento" só aparece depois que os documentos foram abertos (abrir/baixar não confirma sozinho)
  const podeConfirmar = confirmacaoPendente && comOCliente.every(guiaAberta);
  return {
    podeConfirmar,
    confirmacaoPendente,
    etapaCliente: etapaDoCliente({
      status: r.status,
      etapaReal: etapaParaCliente(etapaReal({ status: r.status, entregas: r.entregas.map(paraEtapa) })),
      documentosPendentes: r.solicitacoes.filter((s) => SOLICITACAO_PENDENTE.includes(s.status)),
      temGuia: validas.length > 0 ? guias.length > 0 : undefined,
      guiaVencida: guias.length > 0 && guias.every((g) => guiaRecolhida(g, dataHoje)),
      veDocumentos: caps.has('documento.visualizar'),
      podeEnviarDocumentos: caps.has('documento.enviar'),
      veEntregas: caps.has('entrega.visualizar'),
      podeConfirmar: confirmacaoPendente,
      podeInformarPagamento: caps.has('pagamento.informar') && guias.some((g) => g.controlePagamento && g.pagamentoStatus === 'NAO_INFORMADO'),
      faltaComprovante: guias.some(esperaComprovante),
      podeEnviarComprovante: caps.has('pagamento.informar'),
    }),
  };
}

/** Quantas rotinas em cada passo do cliente. */
function contarPorEtapa(lista: { etapaCliente: { etapa: EtapaDoCliente } }[]): Record<EtapaDoCliente, number> {
  const porEtapa = Object.fromEntries(ETAPAS_DO_CLIENTE.map((e) => [e, 0])) as Record<EtapaDoCliente, number>;
  for (const r of lista) porEtapa[r.etapaCliente.etapa]++;
  return porEtapa;
}

export async function competenciasDaEmpresa(empresaId: string) {
  const comps = await prisma.competencia.findMany({
    where: { rotinas: { some: { empresaId } } },
    orderBy: [{ ano: 'desc' }, { mes: 'desc' }],
    take: 24,
  });
  return comps.map((c) => ({ chave: chaveCompetencia(c), rotulo: rotuloCompetencia(c) }));
}

const incluirEntregaCliente = {
  arquivos: { where: { removidoEm: null } },
  comprovantes: { where: { removidoEm: null }, include: { enviadoPor: { select: { nome: true } } } },
  confirmacoes: { select: { criadoEm: true, usuario: { select: { nome: true } } }, orderBy: { criadoEm: 'asc' as const } },
} satisfies Prisma.EntregaInclude;

type EntregaDoCliente = Prisma.EntregaGetPayload<{ include: typeof incluirEntregaCliente }>;

const incluirCliente = {
  tipoRotina: { select: { nome: true, descricao: true, codigo: true } },
  rotinaEmpresa: { select: { descricao: true, modalidade: true } },
  empresa: { select: { regime: true } },
  competencia: true,
  entregas: {
    where: ENTREGA_VISIVEL_AO_CLIENTE,
    include: incluirEntregaCliente,
    orderBy: { publicadoEm: 'desc' as const },
  },
  solicitacoes: { select: { status: true, obrigatorio: true, titulo: true, prazo: true }, orderBy: [{ obrigatorio: 'desc' as const }, { criadoEm: 'asc' as const }] },
} satisfies Prisma.RotinaCompetenciaInclude;

type RotinaCliente = Prisma.RotinaCompetenciaGetPayload<{ include: typeof incluirCliente }>;

function rotinaParaCliente(r: RotinaCliente, caps: Set<CapacidadeExterna>, dataHoje: Date) {
  // Perfis sem 'entrega.visualizar' (ex.: Administrativo) não recebem entregas nem arquivos.
  const podeVerEntregas = caps.has('entrega.visualizar');
  // Guias substituídas ficam no histórico, depois das válidas
  const comOCliente = r.entregas.filter((e) => !guiaRecolhida(e, dataHoje));
  const entregas = podeVerEntregas ? comOCliente.sort((a, b) => Number(!!a.substituidaEm) - Number(!!b.substituidaEm)) : [];
  const { etapaCliente, podeConfirmar } = etapaClienteDaRotina(r, caps, dataHoje);
  return {
    id: r.id,
    nome: r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome,
    descricaoRotina: r.tipoRotina.descricao,
    competencia: rotuloCompetencia(r.competencia),
    /** Código do status (lógica das telas); o cliente nunca lê o rótulo interno — lê `etapaCliente` */
    status: r.status,
    /** Situação em uma frase, na linguagem do cliente (= etapaCliente.situacao) */
    etapa: etapaCliente.situacao,
    /** Os 4 passos do cliente: Enviar documentos → Escritório trabalhando → Guia disponível → Concluído */
    etapaCliente,
    /** Etapa real na visão do cliente (Bloco 2.5) — a preparação interna aparece como "Em preparação" */
    etapaReal: etapaParaCliente(etapaReal({ status: r.status, entregas: r.entregas.map(paraEtapa) })),
    /** D351 — até quando enviar os documentos: o prazo do pedido ou, sem ele, a data da rotina (prazoCliente.ts) */
    prazoEnvio: prazoDeEnvio(r),
    prazoInterno: null, // prazo interno é informação da equipe
    vencimentoFiscal: r.vencimentoFiscal,
    disponibilizadoEm: r.disponibilizadoEm,
    confirmadoEm: r.confirmadoEm,
    observacoesCliente: r.observacoesCliente,
    atraso: motivoAtraso(r, dataHoje),
    documentosEmAtraso: documentosEmAtraso(r, dataHoje),
    dependeDoCliente: etapaCliente.dependeDeVoce,
    podeConfirmar,
    documentosPendentes: r.solicitacoes.filter((s) => SOLICITACAO_PENDENTE.includes(s.status)).length,
    /** Bloco 8.6 — documentos da rotina que o cliente ainda não abriu */
    documentosNovos: entregas.filter(documentoNovo).length,
    entregas: entregas.map((e) => entregaParaCliente(e, caps, dataHoje)),
    guiasVencidas: podeVerEntregas ? guiasEsperandoReenvio(r.entregas, caps, dataHoje, () => rotinaRef(r)) : [],
  };
}

/**
 * D520 — as guias que venceram sem pagamento e esperam a nova: só o nome e a data, sem arquivo nem valor, para ninguém pagar a
 * guia velha. Quem já pagou envia o comprovante por aqui. A que já foi trocada por outra não aparece mais em lugar nenhum.
 */
function guiasEsperandoReenvio<T extends EntregaDoCliente>(entregas: T[], caps: ReadonlySet<CapacidadeExterna>, dataHoje: Date, rotina: (e: T) => { id: string; nome: string; competencia: string }) {
  return entregas
    .filter((e) => !e.substituidaEm && guiaRecolhida(e, dataHoje))
    .map((e) => ({ id: e.id, rotina: rotina(e), titulo: e.titulo, vencimento: e.vencimento, recusaMotivo: e.pagamentoRecusaMotivo, podeInformar: caps.has('pagamento.informar') }));
}

/** D408 — a linha da lista "Documentos desta apuração": só o nome, a situação e onde abrir. */
function documentoParaCliente(d: DocumentoDaApuracao) {
  return { tipo: d.tipo, nome: d.nome, situacao: d.situacao, rotinaId: d.rotinaId };
}

function entregaParaCliente(e: EntregaDoCliente, caps: Set<CapacidadeExterna>, dataHoje: Date) {
  const bloqueio = bloqueioDownloadCliente(e, dataHoje);
  return {
    id: e.id,
    tipo: e.tipo,
    /** D508 — o nome do tipo, do jeito que o cliente lê ("Guia DAS"); nas entregas antigas, o tipo antigo ("Guia") */
    tipoNome: nomeTipoEntrega(e),
    titulo: e.titulo,
    valorCentavos: e.valorCentavos,
    vencimento: e.vencimento,
    observacao: e.observacao,
    // Para o cliente, "publicado" = quando ficou disponível (a preparação interna não é exposta)
    publicadoEm: e.disponibilizadaEm ?? e.publicadoEm,
    confirmadaEm: e.confirmacoes[0]?.criadoEm ?? null,
    /** Quem da empresa confirmou o recebimento (primeira confirmação) */
    confirmadaPor: e.confirmacoes[0]?.usuario.nome ?? null,
    /** O documento já foi aberto (pré-visualizado ou baixado) — abrir não confirma */
    aberta: guiaAberta(e),
    /** Botão "Confirmar recebimento" desta guia: depois de aberta, ainda sem confirmação, documento válido */
    podeConfirmar: caps.has('entrega.confirmar') && guiaAberta(e) && e.confirmacoes.length === 0 && !e.substituidaEm && !e.canceladaEm,
    /** Bloco 8.6 — selo "Novo": ainda não visualizado nem baixado pelo cliente (no detalhe da rotina, o estado de ANTES desta visita) */
    novo: documentoNovo(e),
    arquivos: e.arquivos.map(arquivoPublico),
    // ── Pagamento (Bloco 5; somente guias) ──
    substituida: !!e.substituidaEm,
    vencida: guiaVencida(e, dataHoje),
    /** Download bloqueado para o cliente (também bloqueado no servidor) */
    bloqueio,
    pagamento:
      e.tipo === 'GUIA'
        ? {
            status: e.pagamentoStatus,
            controle: e.controlePagamento,
            data: e.pagamentoData,
            informadoEm: e.pagamentoInformadoEm,
            recusaMotivo: e.pagamentoStatus === 'NAO_INFORMADO' ? e.pagamentoRecusaMotivo : null,
            podeInformar: caps.has('pagamento.informar') && e.pagamentoStatus === 'NAO_INFORMADO' && !e.substituidaEm,
            podeAnexar: caps.has('pagamento.informar') && (e.pagamentoStatus === 'INFORMADO' || e.pagamentoStatus === 'COMPROVANTE_ANEXADO'),
            comprovantes: e.comprovantes.map(arquivoPublico),
            // D356 — até quando enviar o comprovante e se o prazo já passou
            ...situacaoDoComprovante(e, dataHoje),
          }
        : null,
  };
}

export async function dashboard(empresaId: string, caps: Set<CapacidadeExterna>, competencia?: { ano: number; mes: number }) {
  const comp = competencia
    ? await prisma.competencia.findUnique({ where: { ano_mes: competencia } })
    : (
        await prisma.rotinaCompetencia.findFirst({
          where: { empresaId },
          orderBy: [{ competencia: { ano: 'desc' } }, { competencia: { mes: 'desc' } }],
          select: { competencia: true },
        })
      )?.competencia;
  const competencias = await competenciasDaEmpresa(empresaId);
  const pagamentos = await pagamentosDaEmpresa(empresaId, caps, hoje());
  const painel = await painelCliente(empresaId, caps, hoje());
  // Bloco 8.6 — contador do cabeçalho: documentos novos de TODAS as competências (só para quem vê entregas)
  const documentosNovos = caps.has('entrega.visualizar') ? await prisma.entrega.count({ where: { empresaId, ...ENTREGA_NOVA_AO_CLIENTE, ...filtroNaoRecolhida() } }) : 0;
  if (!comp) return { competencia: null, andamento: null, competencias, resumo: { concluidas: 0, emAndamento: 0, aguardandoCliente: 0, atrasadas: 0, total: 0, porEtapa: contarPorEtapa([]), documentosNovos, ...pagamentos.resumo }, rotinas: [], pagamentos: pagamentos.lista, guiasVencidas: pagamentos.vencidas, painel };

  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: { empresaId, competenciaId: comp.id },
    include: incluirCliente,
    orderBy: [{ tipoRotina: { ordem: 'asc' } }, { criadoEm: 'asc' }],
  });
  const dataHoje = hoje();
  const lista = rotinas.map((r) => rotinaParaCliente(r, caps, dataHoje));
  const resumo = {
    concluidas: lista.filter((r) => r.status === 'DISPONIVEL' || r.status === 'RECEBIMENTO_CONFIRMADO').length,
    emAndamento: lista.filter((r) => ['PROGRAMADO', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'].includes(r.status)).length,
    aguardandoCliente: lista.filter((r) => r.status === 'AGUARDANDO_CLIENTE').length,
    atrasadas: lista.filter((r) => r.atraso).length,
    paraConfirmar: lista.filter((r) => r.podeConfirmar).length,
    total: lista.length,
    /** Cartões do painel do cliente: quantas rotinas em cada um dos 4 passos */
    porEtapa: contarPorEtapa(lista),
    documentosNovos,
    // Bloco 5.6 — pagamentos (todas as competências: uma guia vencida de outro mês continua pendente)
    ...pagamentos.resumo,
  };
  return { competencia: { chave: chaveCompetencia(comp), rotulo: rotuloCompetencia(comp) }, andamento: await andamentoDaEmpresa(empresaId, comp.id), competencias, resumo, rotinas: lista, pagamentos: pagamentos.lista, guiasVencidas: pagamentos.vencidas, painel };
}

const DIAS_PRAZOS = 30;
/** D400 — a lista inteira fica no Calendário, e o cartão do Início conta os itens dela: o corte só protege de um caso fora do comum */
const MAXIMO_PRAZOS = 100;
const rotinaRef = (r: Prisma.RotinaCompetenciaGetPayload<{ select: { id: true; competencia: true; tipoRotina: { select: { nome: true } }; rotinaEmpresa: { select: { descricao: true } } } }>) => ({ id: r.id, nome: nomeDaRotina(r), competencia: rotuloCompetencia(r.competencia) });
const nomeDaRotina = (r: { tipoRotina: { nome: string }; rotinaEmpresa: { descricao: string | null } }) =>
  r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome;
const selecaoRotina = { id: true, status: true, inicioPrevisto: true, competencia: true, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } } } as const;

/**
 * Bloco 7 — painel do cliente (todas as competências), sempre respeitando o perfil:
 * documentos recentes e pedidos de nova guia (quem vê entregas), próximos prazos, pendências de documentos e envios avulsos.
 * "Próximos prazos" mostra SOMENTE o que a equipe adicionou ou publicou para o cliente (ajustes do supervisor, item 5):
 * pedidos de documento criados pela equipe, com o prazo que ela definiu ou, sem ele, a data da rotina (D351; quem vê
 * documentos; os já vencidos e ainda pendentes continuam aparecendo), e guias publicadas com o vencimento delas (quem vê entregas). Os prazos gerados
 * automaticamente pelas rotinas (vencimento fiscal, "enviar documentos" da configuração) ficam só para a equipe.
 * Nada interno (prazo interno, data recomendada, preferência) entra aqui.
 */
async function painelCliente(empresaId: string, caps: Set<CapacidadeExterna>, dataHoje: Date) {
  const veEntregas = caps.has('entrega.visualizar');
  const veDocumentos = caps.has('documento.visualizar');
  const limite = somarDias(dataHoje, DIAS_PRAZOS);
  const rotulo = (r: { competencia: { ano: number; mes: number }; tipoRotina: { nome: string }; rotinaEmpresa: { descricao: string | null }; id: string }) => ({
    id: r.id,
    nome: nomeDaRotina(r),
    competencia: rotuloCompetencia(r.competencia),
  });

  const [recentes, pedidosDaEquipe, guias, pedidos, avulsos, pendentes, pendenteMaisRecente] = await Promise.all([
    veEntregas
      ? prisma.entrega.findMany({
          where: { empresaId, ...ENTREGA_VISIVEL_AO_CLIENTE, ...filtroNaoRecolhida(dataHoje) },
          select: { id: true, titulo: true, tipo: true, tipoNome: true, disponibilizadaEm: true, vencimento: true, valorCentavos: true, visualizadaEm: true, baixadaEm: true, substituidaEm: true, rotinaCompetencia: { select: selecaoRotina } },
          orderBy: { disponibilizadaEm: 'desc' },
          take: 6,
        })
      : Promise.resolve([]),
    veDocumentos
      ? prisma.solicitacaoDocumento.findMany({
          // D351 — sem prazo no pedido, vale a data da rotina
          where: { ...FILTRO_PEDIDO_DA_EQUIPE, empresaId, status: { in: SOLICITACAO_PENDENTE }, OR: [{ prazo: { lte: limite } }, { prazo: null, rotinaCompetencia: { inicioPrevisto: { lte: limite } } }] },
          select: { id: true, titulo: true, status: true, obrigatorio: true, prazo: true, rotinaCompetencia: { select: selecaoRotina } },
          orderBy: { criadoEm: 'desc' },
          take: 200,
        })
      : Promise.resolve([]),
    veEntregas
      ? prisma.entrega.findMany({
          where: { empresaId, tipo: 'GUIA', substituidaEm: null, pagamentoStatus: 'NAO_INFORMADO', vencimento: { gte: dataHoje, lte: limite }, ...ENTREGA_VISIVEL_AO_CLIENTE },
          select: { id: true, titulo: true, vencimento: true, valorCentavos: true, rotinaCompetencia: { select: selecaoRotina } },
          orderBy: { vencimento: 'asc' },
          take: MAXIMO_PRAZOS,
        })
      : Promise.resolve([]),
    veEntregas
      ? prisma.pedidoCliente.findMany({
          where: { empresaId, OR: [{ status: 'ABERTO' }, { criadoEm: { gte: somarDias(dataHoje, -60) } }] },
          select: { id: true, tipo: true, status: true, criadoEm: true, atendidoEm: true, resposta: true, rotinaCompetenciaId: true, entrega: { select: { titulo: true } } },
          orderBy: { criadoEm: 'desc' },
          take: 6,
        })
      : Promise.resolve([]),
    veDocumentos
      ? prisma.solicitacaoDocumento.findMany({
          where: { empresaId, avulsa: true },
          select: { id: true, titulo: true, status: true, criadoEm: true, rotinaCompetencia: { select: selecaoRotina } },
          orderBy: { criadoEm: 'desc' },
          take: 6,
        })
      : Promise.resolve([]),
    veDocumentos
      ? prisma.solicitacaoDocumento.groupBy({ by: ['status'], where: { empresaId, status: { in: ['PENDENTE', 'COMPLEMENTO_SOLICITADO'] } }, _count: { _all: true } })
      : Promise.resolve([] as { status: string; _count: { _all: number } }[]),
    // D295 — a competência em que o "Enviar" de Pendências abre: a mais recente com pedido pendente
    veDocumentos
      ? prisma.solicitacaoDocumento.findFirst({
          where: { empresaId, status: { in: SOLICITACAO_PENDENTE } },
          select: { rotinaCompetencia: { select: { competencia: true } } },
          orderBy: [{ rotinaCompetencia: { competencia: { ano: 'desc' } } }, { rotinaCompetencia: { competencia: { mes: 'desc' } } }],
        })
      : Promise.resolve(null),
  ]);

  const rotinasPedidos = pedidos.length
    ? await prisma.rotinaCompetencia.findMany({ where: { empresaId, id: { in: pedidos.map((p) => p.rotinaCompetenciaId) } }, select: selecaoRotina })
    : [];
  const rotinaDoPedido = new Map(rotinasPedidos.map((r) => [r.id, rotulo(r)]));

  const prazos = [
    ...pedidosDaEquipe.flatMap((s) => {
      const data = prazoDoPedido(s, s.rotinaCompetencia);
      if (!data) return [];
      return [
        {
          data,
          tipo: 'PRAZO_DOCUMENTOS' as const,
          titulo: `Enviar ${s.titulo} — ${nomeDaRotina(s.rotinaCompetencia)} ${rotuloCompetencia(s.rotinaCompetencia.competencia)}`,
          rotinaId: s.rotinaCompetencia.id,
          concluido: false,
          atrasado: data < dataHoje,
          valorCentavos: null as number | null,
        },
      ];
    }),
    ...guias.map((g) => ({ data: g.vencimento!, tipo: 'GUIA_VENCE' as const, titulo: `Guia vence — ${g.titulo}`, rotinaId: g.rotinaCompetencia.id, concluido: false, atrasado: false, valorCentavos: g.valorCentavos })),
  ]
    .sort((a, b) => a.data.getTime() - b.data.getTime())
    .slice(0, MAXIMO_PRAZOS);

  return {
    documentosRecentes: recentes.map((e) => ({
      id: e.id,
      titulo: e.titulo,
      tipo: e.tipo,
      tipoNome: nomeTipoEntrega(e),
      disponibilizadaEm: e.disponibilizadaEm,
      vencimento: e.vencimento,
      valorCentavos: e.valorCentavos,
      visualizada: !!e.visualizadaEm,
      novo: documentoNovo(e),
      substituida: !!e.substituidaEm,
      rotina: rotulo(e.rotinaCompetencia),
    })),
    prazos,
    pendencias: veDocumentos
      ? {
          documentosPendentes: pendentes.find((p) => p.status === 'PENDENTE')?._count._all ?? 0,
          complementosSolicitados: pendentes.find((p) => p.status === 'COMPLEMENTO_SOLICITADO')?._count._all ?? 0,
          competencia: pendenteMaisRecente ? chaveCompetencia(pendenteMaisRecente.rotinaCompetencia.competencia) : null,
        }
      : null,
    solicitacoes: {
      pedidos: pedidos.map((p) => ({ id: p.id, tipo: p.tipo, status: p.status, criadoEm: p.criadoEm, atendidoEm: p.atendidoEm, resposta: p.resposta, guia: p.entrega?.titulo ?? null, rotina: rotinaDoPedido.get(p.rotinaCompetenciaId) ?? null })),
      enviosAvulsos: avulsos.map((s) => ({ id: s.id, titulo: s.titulo, status: s.status, criadoEm: s.criadoEm, rotina: rotulo(s.rotinaCompetencia) })),
    },
  };
}

/**
 * Guias válidas da empresa sem pagamento informado, de QUALQUER competência: `lista` são as que ainda estão no prazo;
 * `vencidas`, as que saíram da página do cliente e esperam a nova (D520).
 */
async function pagamentosDaEmpresa(empresaId: string, caps: Set<CapacidadeExterna>, dataHoje: Date) {
  if (!caps.has('entrega.visualizar')) return { resumo: { pagamentosPendentes: 0, guiasVencidas: 0 }, lista: [], vencidas: [] };
  const guias = await prisma.entrega.findMany({
    where: { empresaId, tipo: 'GUIA', controlePagamento: true, pagamentoStatus: 'NAO_INFORMADO', substituidaEm: null, ...ENTREGA_VISIVEL_AO_CLIENTE },
    include: {
      ...incluirEntregaCliente,
      rotinaCompetencia: { select: { id: true, competencia: true, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } } } },
    },
    orderBy: [{ vencimento: 'asc' }, { publicadoEm: 'asc' }],
  });
  const vencidas = guiasEsperandoReenvio(guias, caps, dataHoje, (g) => rotinaRef(g.rotinaCompetencia));
  const lista = guias.filter((g) => !guiaRecolhida(g, dataHoje)).map((g) => ({ ...entregaParaCliente(g, caps, dataHoje), rotina: rotinaRef(g.rotinaCompetencia) }));
  return { resumo: { pagamentosPendentes: lista.length, guiasVencidas: vencidas.length }, lista: lista.slice(0, 50), vencidas };
}

export async function detalheCliente(empresaId: string, rotinaId: string, caps: Set<CapacidadeExterna>, usuarioId?: string) {
  // empresaId SEMPRE no filtro: trocar o ID da rotina na URL não dá acesso a outra empresa.
  const r = await prisma.rotinaCompetencia.findFirst({
    where: { id: rotinaId, empresaId },
    include: incluirCliente,
  });
  if (!r) throw erro.naoEncontrado('Rotina não encontrada.');
  // Rastreio (Bloco 2.4): abrir o detalhe = entrega visualizada (somente quem pode ver entregas)
  if (caps.has('entrega.visualizar') && usuarioId) await registrarVisualizacao(usuarioId, r.entregas.filter((e) => !guiaRecolhida(e)).map((e) => e.id));
  // Sem a antiga "linha do tempo" de status internos: o cliente vê a etapa atual (etapaCliente) e o próximo passo.
  // Quem não vê guias (Administrativo) também não vê a lista do que vai chegar
  const documentosPrevistos = caps.has('entrega.visualizar') ? documentosDaRotina(r, await termosGuardados(empresaId, [r.rotinaEmpresaId], { soPublicados: true })).map(documentoParaCliente) : [];
  return {
    ...rotinaParaCliente(r, caps, hoje()),
    documentosPrevistos,
    solicitacoes: await solicitacoesParaCliente(empresaId, rotinaId, caps),
  };
}

/**
 * Bloco 8.6 — Central de documentos → "Disponibilizados pelo escritório": entregas visíveis ao cliente na
 * competência (mais recentes primeiro; substituídas no fim), com o selo "Novo" e o aviso de documentos novos
 * em outras competências. Listar NÃO registra visualização: o selo some quando o cliente abre a rotina,
 * pré-visualiza ou baixa o arquivo (rastreio do Bloco 2.4).
 */
export async function documentosDisponibilizados(empresaId: string, caps: Set<CapacidadeExterna>, competencia?: { ano: number; mes: number }) {
  const comp = competencia
    ? await prisma.competencia.findUnique({ where: { ano_mes: competencia } })
    : await prisma.competencia.findFirst({ where: { rotinas: { some: { empresaId } } }, orderBy: [{ ano: 'desc' }, { mes: 'desc' }] });
  const dataHoje = hoje();
  const [competencias, todas, novas, aReceber] = await Promise.all([
    // Seletor de competência da Central para quem só vê esta seção (Financeiro: sem documento.visualizar)
    competenciasDaEmpresa(empresaId),
    comp
      ? prisma.entrega.findMany({
          where: { empresaId, competenciaId: comp.id, ...ENTREGA_VISIVEL_AO_CLIENTE },
          include: { ...incluirEntregaCliente, rotinaCompetencia: { select: selecaoRotina } },
          orderBy: [{ disponibilizadaEm: 'desc' }, { publicadoEm: 'desc' }],
        })
      : Promise.resolve([]),
    prisma.entrega.groupBy({ by: ['competenciaId'], where: { empresaId, ...ENTREGA_NOVA_AO_CLIENTE, ...filtroNaoRecolhida(dataHoje) }, _count: { _all: true } }),
    comp ? documentosQueFaltam(empresaId, comp.id) : Promise.resolve([]),
  ]);
  const outras = novas.filter((n) => n.competenciaId !== comp?.id);
  const competenciasOutras = outras.length ? await prisma.competencia.findMany({ where: { id: { in: outras.map((o) => o.competenciaId) } }, orderBy: [{ ano: 'desc' }, { mes: 'desc' }] }) : [];
  const entregas = todas.filter((e) => !guiaRecolhida(e, dataHoje));
  return {
    competencia: comp ? { chave: chaveCompetencia(comp), rotulo: rotuloCompetencia(comp) } : null,
    competencias,
    novos: entregas.filter(documentoNovo).length,
    entregas: [...entregas]
      .sort((a, b) => Number(!!a.substituidaEm) - Number(!!b.substituidaEm))
      .map((e) => ({
        ...entregaParaCliente(e, caps, dataHoje),
        disponibilizadaEm: e.disponibilizadaEm,
        rotina: { id: e.rotinaCompetencia.id, nome: nomeDaRotina(e.rotinaCompetencia), competencia: rotuloCompetencia(e.rotinaCompetencia.competencia) },
      })),
    guiasVencidas: guiasEsperandoReenvio(todas, caps, dataHoje, (e) => rotinaRef(e.rotinaCompetencia)),
    aReceber,
    novosEmOutrasCompetencias: competenciasOutras.map((c) => ({ chave: chaveCompetencia(c), rotulo: rotuloCompetencia(c), novos: outras.find((o) => o.competenciaId === c.id)?._count._all ?? 0 })),
  };
}

/** D412 — o que o escritório ainda vai enviar na competência, por rotina (o que já está disponível fica na lista de cima). */
async function documentosQueFaltam(empresaId: string, competenciaId: string) {
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: { empresaId, competenciaId },
    include: {
      competencia: true,
      empresa: { select: { regime: true } },
      tipoRotina: { select: { nome: true, codigo: true } },
      rotinaEmpresa: { select: { descricao: true, modalidade: true } },
      entregas: { where: ENTREGA_VISIVEL_AO_CLIENTE },
    },
    orderBy: { tipoRotina: { ordem: 'asc' } },
  });
  const termos = await termosGuardados(empresaId, rotinas.map((r) => r.rotinaEmpresaId), { soPublicados: true });
  return rotinas
    .map((r) => ({
      rotina: { id: r.id, nome: nomeDaRotina(r) },
      vencimento: r.vencimentoFiscal,
      documentos: documentosDaRotina(r, termos)
        .filter((d) => d.situacao !== 'DISPONIVEL' && d.situacao !== 'NAO_HA')
        .map(documentoParaCliente),
    }))
    .filter((r) => r.documentos.length > 0);
}

/** Resumo por empresa para a visão do grupo (competência mais recente de cada empresa). */
export async function resumoEmpresas(empresaIds: string[]) {
  if (empresaIds.length === 0) return { competencia: null as string | null, porEmpresa: new Map<string, ResumoEmpresa>() };
  const ultima = await prisma.rotinaCompetencia.findFirst({
    where: { empresaId: { in: empresaIds } },
    orderBy: [{ competencia: { ano: 'desc' } }, { competencia: { mes: 'desc' } }],
    select: { competencia: true },
  });
  const porEmpresa = new Map<string, ResumoEmpresa>();
  if (!ultima) return { competencia: null, porEmpresa };
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: { empresaId: { in: empresaIds }, competenciaId: ultima.competencia.id },
    select: {
      empresaId: true,
      status: true,
      prazoInterno: true,
      vencimentoFiscal: true,
      entregas: { where: ENTREGA_VISIVEL_AO_CLIENTE, select: { tipo: true, disponibilizadaEm: true, visualizadaEm: true, baixadaEm: true, abertaEm: true, canceladaEm: true, substituidaEm: true, vencimento: true, pagamentoStatus: true, controlePagamento: true } },
      solicitacoes: { select: { status: true, obrigatorio: true, titulo: true } },
    },
  });
  const dataHoje = hoje();
  for (const r of rotinas) {
    const atual = porEmpresa.get(r.empresaId) ?? { pendenciasCliente: 0, disponiveis: 0, emAndamento: 0, atrasadas: 0, total: 0 };
    atual.total++;
    // Mesmos 4 passos do painel do cliente (o passo não depende do perfil)
    const { etapa } = etapaClienteDaRotina(r, new Set(), dataHoje).etapaCliente;
    if (etapa === 'ENVIAR_DOCUMENTOS') atual.pendenciasCliente++;
    if (etapa === 'GUIA_DISPONIVEL') atual.disponiveis++;
    if (etapa === 'ESCRITORIO_TRABALHANDO') atual.emAndamento++;
    if (motivoAtraso(r, dataHoje)) atual.atrasadas++;
    porEmpresa.set(r.empresaId, atual);
  }
  return { competencia: rotuloCompetencia(ultima.competencia), porEmpresa };
}

/** Resumo de uma empresa na visão do grupo, pelos passos do cliente (shared/etapaCliente.ts). */
export interface ResumoEmpresa {
  /** Passo "Enviar documentos" */
  pendenciasCliente: number;
  /** Passo "Guia disponível" */
  disponiveis: number;
  /** Passo "Escritório trabalhando" */
  emAndamento: number;
  atrasadas: number;
  total: number;
}
