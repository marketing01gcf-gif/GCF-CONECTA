import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { diasEntre, hoje } from '../../lib/datas';
import { chaveCompetencia, rotuloCompetencia } from '../../../../shared/dominio';
import { motivoAtraso } from '../rotinas/atraso';
import { filtroResponsavelRotina } from '../acesso/acesso.service';

/**
 * Indicadores da operação fiscal (por competência, com filtros por rotina e responsável).
 *
 * - % documentos recebidos pelo portal: recebidos com arquivo do cliente ÷ (recebidos pelo portal + aceitos "fora do portal").
 * - Tempo médio de envio pelo cliente: da solicitação até o primeiro envio (dias).
 * - Apurações atrasadas por documentação: documentação obrigatória completa depois do prazo de envio
 *   (ou ainda pendente com o prazo vencido), e o retrato atual de atrasadas (cliente × interno).
 * - Tempo entre documentação completa e publicação: do aceite da documentação (ou do início da apuração,
 *   quando não há documentos) até a disponibilização.
 * - Taxa de confirmação: confirmadas ÷ (disponíveis + confirmadas).
 * - Solicitações resolvidas: aceitas ÷ solicitadas.
 *
 * Bloco 7 — o processo real (evidência → disponibilização → visualização → pagamento):
 * - Taxa de evidência identificada: rotinas com o documento identificado no novo gestor ÷ rotinas da competência.
 * - Divergências por tipo: abertas e resolvidas das rotinas da competência.
 * - Tempo entre identificação e disponibilização: do registro da entrega no portal (documento identificado,
 *   "Em preparação") até a disponibilização ao cliente (dias, média).
 * - % de visualização: entregas disponibilizadas (não substituídas) que o cliente abriu ou baixou.
 * - % de pagamentos informados até o vencimento: guias com controle de pagamento já vencidas ou com pagamento
 *   informado; conta como "no prazo" quando o cliente informou até o dia do vencimento.
 * - Preferências não atendidas: rotinas disponibilizadas depois da data recomendada (separando as que vieram
 *   da preferência da empresa das que seguem a regra geral).
 */

export interface Filtros {
  competencia?: { ano: number; mes: number };
  tipoRotinaId?: string;
  responsavelId?: string;
}

const media = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const razao = (a: number, b: number) => (b > 0 ? a / b : null);

async function calcular(competenciaId: string, f: Filtros) {
  const where: Prisma.RotinaCompetenciaWhereInput = {
    competenciaId,
    ...(f.tipoRotinaId ? { tipoRotinaId: f.tipoRotinaId } : {}),
    ...(f.responsavelId ? filtroResponsavelRotina(f.responsavelId) : {}),
  };
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where,
    select: {
      status: true,
      responsavelId: true,
      empresa: { select: { responsavelFiscalId: true } },
      tipoRotinaId: true,
      inicioPrevisto: true,
      prazoInterno: true,
      vencimentoFiscal: true,
      docsRecebidosEm: true,
      docsAceitosEm: true,
      emAndamentoEm: true,
      disponibilizadoEm: true,
      confirmadoEm: true,
      evidencia: true,
      dataRecomendada: true,
      dataRecomendadaOrigem: true,
      recomendadaNaoAtendidaEm: true,
      solicitacoes: {
        // Avulsas enviadas espontaneamente pelo cliente não entram nos indicadores de solicitação
        where: { origem: 'ESCRITORIO' },
        select: { status: true, obrigatorio: true, recebidoForaPortal: true, criadoEm: true, primeiroEnvioEm: true, _count: { select: { arquivos: { where: { origem: 'CLIENTE' } } } } },
      },
    },
  });
  const dataHoje = hoje();
  const [entregas, divergencias] = await Promise.all([
    prisma.entrega.findMany({
      where: { rotinaCompetencia: where, canceladaEm: null, disponibilizadaEm: { not: null } },
      select: { tipo: true, publicadoEm: true, disponibilizadaEm: true, visualizadaEm: true, substituidaEm: true, controlePagamento: true, vencimento: true, pagamentoStatus: true, pagamentoInformadoEm: true },
    }),
    prisma.divergencia.groupBy({ by: ['tipo', 'status'], where: { rotinaCompetencia: where }, _count: { _all: true } }),
  ]);

  const porStatus: Record<string, number> = {};
  let viaPortal = 0;
  let foraPortal = 0;
  let solicitadas = 0;
  let aceitas = 0;
  let complementos = 0;
  const temposEnvio: number[] = [];
  const temposPublicacao: number[] = [];
  const temposConfirmacao: number[] = [];
  let atrasoDocumentacao = 0;
  let comDocumentacao = 0;
  let atrasadasCliente = 0;
  let atrasadasInterno = 0;
  let publicadasAposVencimento = 0;

  for (const r of rotinas) {
    porStatus[r.status] = (porStatus[r.status] ?? 0) + 1;
    const m = motivoAtraso(r, dataHoje);
    if (m === 'CLIENTE') atrasadasCliente++;
    if (m === 'INTERNO') atrasadasInterno++;

    for (const s of r.solicitacoes) {
      solicitadas++;
      if (s.status === 'ACEITO') aceitas++;
      if (s.status === 'COMPLEMENTO_SOLICITADO') complementos++;
      const recebida = s.status === 'ACEITO' || s.status === 'EM_ANALISE';
      if (recebida && s._count.arquivos > 0) viaPortal++;
      else if (s.status === 'ACEITO' && s.recebidoForaPortal) foraPortal++;
      if (s.primeiroEnvioEm) temposEnvio.push(diasEntre(s.criadoEm, s.primeiroEnvioEm));
    }

    const obrigatorias = r.solicitacoes.filter((s) => s.obrigatorio);
    if (obrigatorias.length > 0 && r.inicioPrevisto) {
      comDocumentacao++;
      const limite = r.inicioPrevisto.getTime() + 24 * 3600e3; // tolerância: até o fim do dia do prazo
      const atrasou = r.docsRecebidosEm ? r.docsRecebidosEm.getTime() > limite : r.status === 'AGUARDANDO_CLIENTE' && dataHoje.getTime() > r.inicioPrevisto.getTime();
      if (atrasou) atrasoDocumentacao++;
    }

    if (r.disponibilizadoEm) {
      const inicio = r.docsAceitosEm ?? r.emAndamentoEm;
      if (inicio) temposPublicacao.push(Math.max(0, diasEntre(inicio, r.disponibilizadoEm)));
      if (r.vencimentoFiscal && r.disponibilizadoEm.getTime() > r.vencimentoFiscal.getTime() + 24 * 3600e3) publicadasAposVencimento++;
    }
    if (r.confirmadoEm && r.disponibilizadoEm) temposConfirmacao.push(Math.max(0, diasEntre(r.disponibilizadoEm, r.confirmadoEm)));
  }

  const disponiveis = porStatus.DISPONIVEL ?? 0;
  const confirmadas = porStatus.RECEBIMENTO_CONFIRMADO ?? 0;
  const processo = indicadoresDoProcesso(rotinas, entregas, divergencias, dataHoje);
  return {
    rotinas: rotinas.length,
    porStatus,
    concluidas: disponiveis + confirmadas,
    percentualViaPortal: razao(viaPortal, viaPortal + foraPortal),
    documentosViaPortal: viaPortal,
    documentosForaPortal: foraPortal,
    tempoMedioEnvioDias: media(temposEnvio),
    atrasoDocumentacao,
    rotinasComDocumentacao: comDocumentacao,
    percentualAtrasoDocumentacao: razao(atrasoDocumentacao, comDocumentacao),
    atrasadasCliente,
    atrasadasInterno,
    publicadasAposVencimento,
    tempoMedioDocumentacaoAtePublicacaoDias: media(temposPublicacao),
    taxaConfirmacao: razao(confirmadas, disponiveis + confirmadas),
    tempoMedioConfirmacaoDias: media(temposConfirmacao),
    solicitacoes: solicitadas,
    solicitacoesResolvidas: aceitas,
    percentualResolvidas: razao(aceitas, solicitadas),
    complementosPendentes: complementos,
    ...processo,
    _linhas: rotinas,
  };
}

type RotinaProcesso = { evidencia: string; disponibilizadoEm: Date | null; dataRecomendada: Date | null; dataRecomendadaOrigem: string | null; recomendadaNaoAtendidaEm: Date | null };
type EntregaProcesso = {
  tipo: string;
  publicadoEm: Date;
  disponibilizadaEm: Date | null;
  visualizadaEm: Date | null;
  substituidaEm: Date | null;
  controlePagamento: boolean;
  vencimento: Date | null;
  pagamentoStatus: string;
  pagamentoInformadoEm: Date | null;
};

/** Bloco 7 — indicadores do processo real (ver o cabeçalho do arquivo). */
export function indicadoresDoProcesso(
  rotinas: RotinaProcesso[],
  entregas: EntregaProcesso[],
  divergencias: { tipo: string; status: string; _count: { _all: number } }[],
  dataHoje: Date,
) {
  const evidencias: Record<string, number> = {};
  let comRecomendada = 0;
  let recomendadasNaoAtendidas = 0;
  let comPreferencia = 0;
  let preferenciasNaoAtendidas = 0;
  for (const r of rotinas) {
    evidencias[r.evidencia] = (evidencias[r.evidencia] ?? 0) + 1;
    if (!r.disponibilizadoEm || !r.dataRecomendada) continue;
    comRecomendada++;
    const preferencia = r.dataRecomendadaOrigem === 'PREFERENCIA';
    if (preferencia) comPreferencia++;
    if (r.recomendadaNaoAtendidaEm) {
      recomendadasNaoAtendidas++;
      if (preferencia) preferenciasNaoAtendidas++;
    }
  }

  const tempos: number[] = [];
  let disponibilizadas = 0;
  let visualizadas = 0;
  let guiasDevidas = 0;
  let pagamentosNoPrazo = 0;
  let pagamentosAposVencimento = 0;
  let guiasVencidasSemPagamento = 0;
  for (const e of entregas) {
    if (!e.disponibilizadaEm) continue;
    tempos.push(Math.max(0, diasEntre(e.publicadoEm, e.disponibilizadaEm)));
    if (e.substituidaEm) continue; // a guia/documento substituto é que conta daqui em diante
    disponibilizadas++;
    if (e.visualizadaEm) visualizadas++;
    if (e.tipo !== 'GUIA' || !e.controlePagamento || !e.vencimento) continue;
    const informadoEm = e.pagamentoStatus !== 'NAO_INFORMADO' ? e.pagamentoInformadoEm : null;
    if (!informadoEm && e.vencimento.getTime() >= dataHoje.getTime()) continue; // ainda no prazo
    guiasDevidas++;
    if (!informadoEm) guiasVencidasSemPagamento++;
    else if (hoje(informadoEm).getTime() <= e.vencimento.getTime()) pagamentosNoPrazo++;
    else pagamentosAposVencimento++;
  }

  const divergenciasPorTipo: Record<string, { abertas: number; resolvidas: number }> = {};
  for (const d of divergencias) {
    const t = (divergenciasPorTipo[d.tipo] ??= { abertas: 0, resolvidas: 0 });
    if (d.status === 'ABERTA') t.abertas += d._count._all;
    else t.resolvidas += d._count._all;
  }
  const identificadas = evidencias.IDENTIFICADA ?? 0;
  return {
    evidencias,
    evidenciasIdentificadas: identificadas,
    taxaEvidenciaIdentificada: razao(identificadas, rotinas.length),
    divergenciasTotal: divergencias.reduce((s, d) => s + d._count._all, 0),
    divergenciasPorTipo,
    entregasDisponibilizadas: disponibilizadas,
    tempoMedioIdentificacaoDisponibilizacaoDias: media(tempos),
    entregasVisualizadas: visualizadas,
    percentualVisualizacao: razao(visualizadas, disponibilizadas),
    guiasComPagamentoDevido: guiasDevidas,
    pagamentosNoPrazo,
    pagamentosAposVencimento,
    guiasVencidasSemPagamento,
    percentualPagamentosNoPrazo: razao(pagamentosNoPrazo, guiasDevidas),
    rotinasComDataRecomendada: comRecomendada,
    recomendadasNaoAtendidas,
    percentualRecomendadaAtendida: razao(comRecomendada - recomendadasNaoAtendidas, comRecomendada),
    rotinasComPreferencia: comPreferencia,
    preferenciasNaoAtendidas,
  };
}

export async function indicadores(f: Filtros) {
  const todas = await prisma.competencia.findMany({ orderBy: [{ ano: 'desc' }, { mes: 'desc' }], take: 36 });
  if (todas.length === 0) return { competencia: null, competencias: [], atual: null, serie: [], porResponsavel: [], porRotina: [] };
  const selecionada = f.competencia ? (todas.find((c) => c.ano === f.competencia!.ano && c.mes === f.competencia!.mes) ?? todas[0]) : todas[0];
  const idx = todas.findIndex((c) => c.id === selecionada.id);
  const janela = todas.slice(idx, idx + 6).reverse();

  const serie = [];
  let atual: Awaited<ReturnType<typeof calcular>> | null = null;
  for (const c of janela) {
    const r = await calcular(c.id, f);
    if (c.id === selecionada.id) atual = r;
    const { _linhas, porStatus: _ps, evidencias: _ev, divergenciasPorTipo: _dt, ...resumo } = r;
    serie.push({ competencia: rotuloCompetencia(c), chave: chaveCompetencia(c), ...resumo });
  }

  // Quebras da competência selecionada
  const linhas = atual!._linhas;
  const dataHoje = hoje();
  const agrupar = (chave: (l: (typeof linhas)[number]) => string | null) => {
    const m = new Map<string, { total: number; concluidas: number; atrasadas: number; aguardandoCliente: number }>();
    for (const l of linhas) {
      const k = chave(l) ?? '—';
      const a = m.get(k) ?? { total: 0, concluidas: 0, atrasadas: 0, aguardandoCliente: 0 };
      a.total++;
      if (l.status === 'DISPONIVEL' || l.status === 'RECEBIMENTO_CONFIRMADO') a.concluidas++;
      if (motivoAtraso(l, dataHoje)) a.atrasadas++;
      if (l.status === 'AGUARDANDO_CLIENTE') a.aguardandoCliente++;
      m.set(k, a);
    }
    return m;
  };
  // D317 — a mesma regra do filtro: o responsável da rotina ou, sem ele, o da empresa
  const porResp = agrupar((l) => l.responsavelId ?? l.empresa.responsavelFiscalId);
  const porTipo = agrupar((l) => l.tipoRotinaId);
  const [usuarios, tipos] = await Promise.all([
    prisma.usuario.findMany({ where: { id: { in: [...porResp.keys()].filter((k) => k !== '—') } }, select: { id: true, nome: true } }),
    prisma.tipoRotina.findMany({ where: { id: { in: [...porTipo.keys()] } }, select: { id: true, nome: true } }),
  ]);
  const nomeUsuario = new Map(usuarios.map((u) => [u.id, u.nome]));
  const nomeTipo = new Map(tipos.map((t) => [t.id, t.nome]));
  const { _linhas, ...atualPublico } = atual!;

  return {
    competencia: { chave: chaveCompetencia(selecionada), rotulo: rotuloCompetencia(selecionada) },
    competencias: todas.map((c) => ({ chave: chaveCompetencia(c), rotulo: rotuloCompetencia(c) })),
    atual: atualPublico,
    serie,
    porResponsavel: [...porResp.entries()].map(([id, v]) => ({ id, nome: nomeUsuario.get(id) ?? 'Sem responsável', ...v })).sort((a, b) => b.total - a.total),
    porRotina: [...porTipo.entries()].map(([id, v]) => ({ id, nome: nomeTipo.get(id) ?? id, ...v })).sort((a, b) => b.total - a.total),
  };
}
