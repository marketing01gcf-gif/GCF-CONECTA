import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { diasEntre, hoje } from '../../lib/datas';
import { chaveCompetencia, rotuloCompetencia } from '../../../../shared/dominio';
import { motivoAtraso } from '../rotinas/atraso';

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
    ...(f.responsavelId ? { responsavelId: f.responsavelId } : {}),
  };
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where,
    select: {
      status: true,
      responsavelId: true,
      tipoRotinaId: true,
      inicioPrevisto: true,
      prazoInterno: true,
      vencimentoFiscal: true,
      docsRecebidosEm: true,
      docsAceitosEm: true,
      emAndamentoEm: true,
      disponibilizadoEm: true,
      confirmadoEm: true,
      solicitacoes: {
        // Avulsas enviadas espontaneamente pelo cliente não entram nos indicadores de solicitação
        where: { origem: 'ESCRITORIO' },
        select: { status: true, obrigatorio: true, recebidoForaPortal: true, criadoEm: true, primeiroEnvioEm: true, _count: { select: { arquivos: { where: { origem: 'CLIENTE' } } } } },
      },
    },
  });
  const dataHoje = hoje();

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
    _linhas: rotinas,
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
    const { _linhas, porStatus: _ps, ...resumo } = r;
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
  const porResp = agrupar((l) => l.responsavelId);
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
