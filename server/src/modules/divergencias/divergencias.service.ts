import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { formatarData, hoje, somarDias, somarMeses } from '../../lib/datas';
import { rotuloCompetencia, type Gravidade, type TipoDivergencia } from '../../../../shared/dominio';
import { obterConfig } from '../config/config.service';
import { notificar } from '../notificacoes/notificacoes.service';
import { emitir } from '../../lib/eventos';

/**
 * Motor de divergências (Bloco 3) — verificação INDEPENDENTE do que o gestor atual informa.
 *
 * Avalia cada rotina e mantém registros de divergência:
 *  - abre as divergências novas (sem duplicar as abertas — chave única `chaveAberta`);
 *  - atualiza gravidade/mensagem das abertas (ex.: Atenção → Crítica quando o prazo se aproxima);
 *  - fecha automaticamente as que deixaram de existir ("resolvida automaticamente");
 *  - não reabre o que o fiscal resolveu manualmente para a mesma rotina/tipo/referência
 *    (a decisão do fiscal prevalece);
 *  - notifica o fiscal responsável das críticas novas, agrupadas e sem repetir.
 *
 * O sistema NUNCA declara erro sozinho: a divergência é um alerta de conferência.
 */

export interface DivergenciaEsperada {
  tipo: TipoDivergencia;
  gravidade: Gravidade;
  mensagem: string;
  /** Quando o tipo admite mais de uma por rotina (ex.: id da entrega ou do item de conferência) */
  referencia?: string | null;
}

export interface RotinaParaAvaliacao {
  id: string;
  status: string;
  situacaoGestor: string;
  evidencia: string;
  dataRecomendada: Date | null;
  prazoInterno: Date | null;
  vencimentoFiscal: Date | null;
  entregas: {
    id: string;
    tipo: string;
    disponibilizadaEm: Date | null;
    canceladaEm: Date | null;
    vencimento: Date | null;
    titulo?: string;
    pagamentoStatus?: string;
    controlePagamento?: boolean;
    substituidaEm?: Date | null;
  }[];
}

/**
 * Meta de entrega ao cliente: a MAIS CEDO entre o prazo interno e a data recomendada (Bloco 6, D113).
 * Normalmente é o próprio prazo interno (que já nasce como o menor dos dois); se a equipe adiar o prazo
 * interno à mão, a data recomendada continua valendo como meta.
 */
export function dataMeta(r: Pick<RotinaParaAvaliacao, 'dataRecomendada' | 'prazoInterno'>): Date | null {
  const datas = [r.dataRecomendada, r.prazoInterno].filter((d): d is Date => !!d);
  return datas.length ? datas.reduce((a, b) => (b.getTime() < a.getTime() ? b : a)) : null;
}

/** Nome da meta para as mensagens ("data recomendada de entrega" ou "prazo interno"). */
function nomeMeta(r: Pick<RotinaParaAvaliacao, 'dataRecomendada' | 'prazoInterno'>, meta: Date): string {
  return r.dataRecomendada && r.dataRecomendada.getTime() === meta.getTime() ? 'data recomendada de entrega' : 'prazo interno de entrega';
}

export const MENSAGEM_CONCLUIDO_SEM_EVIDENCIA =
  'Divergência encontrada: o gestor anterior informa que a apuração foi concluída, porém não foi localizado o documento correspondente no novo gestor. Verificar antes do prazo de entrega.';

/** Regras (função pura — testável sem banco). */
export function avaliarRotina(r: RotinaParaAvaliacao, dataHoje: Date, diasAntecedencia: number): DivergenciaEsperada[] {
  const esperadas: DivergenciaEsperada[] = [];
  const meta = dataMeta(r);
  const disponibilizada = r.entregas.some((e) => !e.canceladaEm && !!e.disponibilizadaEm);

  // 1. Gestor informa concluído, mas não há evidência
  if (r.situacaoGestor === 'CONCLUIDO_INFORMADO' && r.evidencia !== 'IDENTIFICADA') {
    const proximaOuVencida = !!meta && meta.getTime() <= somarDias(dataHoje, diasAntecedencia).getTime();
    esperadas.push({
      tipo: 'CONCLUIDO_SEM_EVIDENCIA',
      gravidade: proximaOuVencida ? 'CRITICA' : 'ATENCAO',
      mensagem: meta ? `${MENSAGEM_CONCLUIDO_SEM_EVIDENCIA.slice(0, -1)} (${nomeMeta(r, meta)}: ${formatarData(meta)}).` : MENSAGEM_CONCLUIDO_SEM_EVIDENCIA,
    });
  }
  // 2. Há documento identificado, mas o gestor ainda está pendente
  if (r.evidencia === 'IDENTIFICADA' && r.situacaoGestor === 'PENDENTE') {
    esperadas.push({
      tipo: 'EVIDENCIA_SEM_CONCLUSAO',
      gravidade: 'INFORMATIVA',
      mensagem: 'O documento já foi identificado no novo gestor, mas o gestor atual ainda informa a demanda como pendente. Atualize a demanda no gestor atual.',
    });
  }
  // 4. Meta de entrega (prazo interno / data recomendada) vencida sem documento disponibilizado
  if (meta && meta.getTime() < dataHoje.getTime() && !disponibilizada) {
    esperadas.push({
      tipo: 'ENTREGA_ATRASADA',
      gravidade: 'CRITICA',
      mensagem: `A ${nomeMeta(r, meta)} ao cliente (${formatarData(meta)}) venceu sem documento disponibilizado.${r.status === 'AGUARDANDO_CLIENTE' ? ' A rotina ainda aguarda documentos do cliente.' : ''}`,
    });
  }
  // 5. Guia vencida sem pagamento informado (Bloco 5)
  for (const e of r.entregas) {
    const vencida = e.tipo === 'GUIA' && e.controlePagamento !== false && !!e.disponibilizadaEm && !e.canceladaEm && !e.substituidaEm && !!e.vencimento && e.vencimento.getTime() < dataHoje.getTime();
    if (vencida && (e.pagamentoStatus ?? 'NAO_INFORMADO') === 'NAO_INFORMADO') {
      esperadas.push({
        tipo: 'PAGAMENTO_NAO_INFORMADO',
        gravidade: 'ATENCAO',
        referencia: e.id,
        mensagem: `A guia "${e.titulo ?? 'guia'}" venceu em ${formatarData(e.vencimento)} sem pagamento informado pelo cliente.`,
      });
    }
  }
  return esperadas;
}

/**
 * PONTO DE EXTENSÃO — fontes adicionais de divergência (ex.: documento incompatível no lote,
 * pagamento não informado). Recebem os ids das rotinas avaliadas e devolvem as esperadas por rotina.
 */
type FonteDivergencias = (rotinaIds: string[], dataHoje: Date) => Promise<Map<string, DivergenciaEsperada[]>>;
const fontesAdicionais: FonteDivergencias[] = [];
export function registrarFonteDivergencias(f: FonteDivergencias) {
  fontesAdicionais.push(f);
}

const chaveDe = (rotinaId: string, tipo: string, referencia?: string | null) => `${rotinaId}:${tipo}:${referencia ?? '-'}`;

export interface ResultadoSincronizacao {
  avaliadas: number;
  abertas: number;
  atualizadas: number;
  resolvidas: number;
  criticasNotificadas: number;
}

/**
 * Reavalia as rotinas e sincroniza os registros de divergência.
 * - `rotinaIds`: rotinas afetadas por uma ação (importação, publicação, identificação...);
 * - sem `rotinaIds` (job diário): competências dos últimos 6 meses + rotinas com divergência aberta.
 */
export async function sincronizarDivergencias(alvo: { rotinaIds?: string[] } = {}, opcoes: { notificar?: boolean } = {}): Promise<ResultadoSincronizacao> {
  const dataHoje = hoje();
  const dias = await obterConfig('alertas.diasAntecedencia');
  const resultado: ResultadoSincronizacao = { avaliadas: 0, abertas: 0, atualizadas: 0, resolvidas: 0, criticasNotificadas: 0 };

  let where: Prisma.RotinaCompetenciaWhereInput;
  if (alvo.rotinaIds) {
    if (alvo.rotinaIds.length === 0) return resultado;
    where = { id: { in: [...new Set(alvo.rotinaIds)] } };
  } else {
    const inicio = somarMeses(dataHoje.getUTCFullYear(), dataHoje.getUTCMonth() + 1, -6);
    where = {
      OR: [
        { competencia: { OR: [{ ano: { gt: inicio.ano } }, { ano: inicio.ano, mes: { gte: inicio.mes } }] } },
        { divergencias: { some: { status: 'ABERTA' } } },
      ],
    };
  }

  const rotinas = await prisma.rotinaCompetencia.findMany({
    where,
    select: {
      id: true,
      empresaId: true,
      competenciaId: true,
      status: true,
      situacaoGestor: true,
      evidencia: true,
      dataRecomendada: true,
      prazoInterno: true,
      vencimentoFiscal: true,
      responsavelId: true,
      competencia: { select: { ano: true, mes: true } },
      tipoRotina: { select: { nome: true } },
      rotinaEmpresa: { select: { descricao: true } },
      empresa: { select: { razaoSocial: true, responsavelFiscalId: true } },
      entregas: { select: { id: true, tipo: true, titulo: true, disponibilizadaEm: true, canceladaEm: true, vencimento: true, pagamentoStatus: true, controlePagamento: true, substituidaEm: true } },
      divergencias: {
        where: { OR: [{ status: 'ABERTA' }, { status: 'RESOLVIDA', resolucao: 'MANUAL' }] },
        select: { id: true, tipo: true, referencia: true, status: true, gravidade: true, mensagem: true },
      },
    },
  });
  resultado.avaliadas = rotinas.length;

  const adicionais = new Map<string, DivergenciaEsperada[]>();
  for (const fonte of fontesAdicionais) {
    const m = await fonte(rotinas.map((r) => r.id), dataHoje);
    for (const [id, lista] of m) adicionais.set(id, [...(adicionais.get(id) ?? []), ...lista]);
  }

  const criticas: { id: string; responsavelId: string | null; linha: string }[] = [];
  for (const r of rotinas) {
    const esperadas = [...avaliarRotina(r, dataHoje, dias), ...(adicionais.get(r.id) ?? [])];
    const abertas = new Map(r.divergencias.filter((d) => d.status === 'ABERTA').map((d) => [chaveDe(r.id, d.tipo, d.referencia), d]));
    const suprimidas = new Set(r.divergencias.filter((d) => d.status === 'RESOLVIDA').map((d) => chaveDe(r.id, d.tipo, d.referencia)));
    const nomeRotina = `${r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome} ${rotuloCompetencia(r.competencia)}`;
    const responsavelId = r.responsavelId ?? r.empresa.responsavelFiscalId;
    const vistas = new Set<string>();

    for (const e of esperadas) {
      const chave = chaveDe(r.id, e.tipo, e.referencia);
      vistas.add(chave);
      const atual = abertas.get(chave);
      if (atual) {
        if (atual.gravidade !== e.gravidade || atual.mensagem !== e.mensagem) {
          await prisma.divergencia.update({ where: { id: atual.id }, data: { gravidade: e.gravidade, mensagem: e.mensagem } });
          resultado.atualizadas++;
          if (e.gravidade === 'CRITICA' && atual.gravidade !== 'CRITICA') criticas.push({ id: atual.id, responsavelId, linha: `• ${r.empresa.razaoSocial} — ${nomeRotina}: ${e.mensagem}` });
        }
        continue;
      }
      if (suprimidas.has(chave)) continue; // resolvida manualmente: a decisão do fiscal prevalece
      try {
        const nova = await prisma.divergencia.create({
          data: {
            rotinaCompetenciaId: r.id,
            empresaId: r.empresaId,
            competenciaId: r.competenciaId,
            tipo: e.tipo,
            referencia: e.referencia ?? null,
            gravidade: e.gravidade,
            mensagem: e.mensagem,
            chaveAberta: chave,
          },
        });
        resultado.abertas++;
        emitir('divergencia.aberta', { divergenciaId: nova.id, rotinaId: r.id, empresaId: r.empresaId, tipo: e.tipo, gravidade: e.gravidade });
        if (e.gravidade === 'CRITICA') criticas.push({ id: nova.id, responsavelId, linha: `• ${r.empresa.razaoSocial} — ${nomeRotina}: ${e.mensagem}` });
      } catch (err) {
        // Avaliação simultânea: outra execução acabou de abrir a mesma divergência
        if ((err as { code?: string }).code !== 'P2002') throw err;
      }
    }

    // Causa deixou de existir → resolvida automaticamente
    for (const [chave, d] of abertas) {
      if (vistas.has(chave)) continue;
      const r2 = await prisma.divergencia.updateMany({
        where: { id: d.id, status: 'ABERTA' },
        data: { status: 'RESOLVIDA', resolucao: 'AUTOMATICA', conclusao: 'Resolvida automaticamente: a causa deixou de existir.', resolvidaEm: new Date(), chaveAberta: null },
      });
      if (r2.count) {
        resultado.resolvidas++;
        emitir('divergencia.resolvida', { divergenciaId: d.id, rotinaId: r.id, empresaId: r.empresaId, tipo: d.tipo, resolucao: 'AUTOMATICA' });
      }
    }
  }

  if (opcoes.notificar !== false) resultado.criticasNotificadas = await notificarCriticas(criticas);
  return resultado;
}

/** Uma notificação por fiscal com as críticas novas; cada divergência é avisada uma única vez. */
async function notificarCriticas(criticas: { id: string; responsavelId: string | null; linha: string }[]) {
  const porFiscal = new Map<string, string[]>();
  let total = 0;
  for (const c of criticas) {
    if (!c.responsavelId) continue;
    try {
      await prisma.alertaEnviado.create({ data: { chave: `divergencia-critica:${c.id}` } });
    } catch {
      continue; // já avisada
    }
    porFiscal.set(c.responsavelId, [...(porFiscal.get(c.responsavelId) ?? []), c.linha]);
    total++;
  }
  for (const [usuarioId, linhas] of porFiscal) {
    await notificar([usuarioId], {
      tipo: 'DIVERGENCIA_CRITICA',
      titulo: linhas.length === 1 ? 'Divergência crítica nova' : `${linhas.length} divergências críticas novas`,
      mensagem: linhas.slice(0, 20).join('\n') + (linhas.length > 20 ? `\n… e mais ${linhas.length - 20}.` : ''),
      link: '/interno/divergencias?gravidade=CRITICA',
    });
  }
  return total;
}

/** Atalho para as ações do dia a dia (publicação, disponibilização, importação...): nunca derruba a operação. */
export async function reavaliarRotinas(rotinaIds: string[]) {
  try {
    return await sincronizarDivergencias({ rotinaIds });
  } catch (err) {
    console.error('[divergencias] falha ao reavaliar', err);
    return null;
  }
}
