import { prisma } from '../lib/prisma';
import { formatarData, hoje, somarDias } from '../lib/datas';
import { rotuloCompetencia, STATUS_CONCLUIDOS, type CompetenciaRef } from '../../../shared/dominio';
import { TODAS_COMPETENCIAS } from '../../../shared/competencia';
import { obterConfig } from '../modules/config/config.service';
import { notificar, usuariosClienteComCapacidade, usuariosInternosComCapacidade } from '../modules/notificacoes/notificacoes.service';
import type { TipoNotificacao } from '../modules/notificacoes/templates';
import type { CapacidadeExterna } from '../modules/acesso/capacidades';
import { linkPedidosDoCliente } from '../modules/documentos/linkDocumentos';
import { filtroAtrasadas } from '../modules/rotinas/atraso';
import { prazoDoPedido, SOLICITACAO_PENDENTE } from '../modules/rotinas/prazoCliente';
import { alertarGuiasVencidas } from '../modules/pagamentos/pagamentos.service';
import { lembrarComprovantes } from '../modules/pagamentos/comprovantes.service';
import { alertarDatasRecomendadas } from '../modules/preventivo/preventivo.service';
import { avaliarAlertasSemMovimento } from '../modules/movimento/semMovimento.service';

/**
 * Alertas diários (dias de antecedência configuráveis em "alertas.diasAntecedencia").
 * Cada evento é registrado em AlertaEnviado e NUNCA é notificado duas vezes.
 * Para não inundar a caixa de notificações, os itens são agrupados num resumo por destinatário —
 * e, nos avisos ao CLIENTE, por destinatário E empresa: um aviso por empresa, com o nome dela
 * (isolamento entre empresas: um resumo nunca mistura empresas).
 *
 * Cliente: vencimento próximo de guias não confirmadas; prazo de envio de documentos; fim do prazo do comprovante (D356).
 * Equipe:  prazo interno próximo; rotinas atrasadas (novas no dia).
 */
async function marcarSeNovo(chave: string): Promise<boolean> {
  try {
    await prisma.alertaEnviado.create({ data: { chave } });
    return true;
  } catch {
    return false; // já enviado (chave única)
  }
}

type Grupo = { usuarioId: string; empresaId?: string; linhas: string[]; primeiro?: PrazoDoPedido };
type Agrupado = Map<string, Grupo>;
/** Prazo e competência de um pedido: o aviso com vários leva à competência do que vence primeiro (D403) */
type PrazoDoPedido = { dia: number; competencia: CompetenciaRef };
/** Com empresa (avisos ao cliente): um grupo por destinatário + empresa. Sem empresa (equipe): um por destinatário. */
function agrupar(mapa: Agrupado, destinatarios: string[], linha: string, empresaId?: string, prazo?: PrazoDoPedido) {
  for (const id of destinatarios) {
    const chave = empresaId ? `${id}|${empresaId}` : id;
    const atual: Grupo = mapa.get(chave) ?? { usuarioId: id, empresaId, linhas: [] };
    atual.linhas.push(linha);
    if (prazo && (!atual.primeiro || prazo.dia < atual.primeiro.dia)) atual.primeiro = prazo;
    mapa.set(chave, atual);
  }
}

async function enviarAgrupado(
  mapa: Agrupado,
  tipo: TipoNotificacao,
  titulo: (n: number) => string,
  link: (empresaId?: string, primeiro?: PrazoDoPedido) => string,
  capacidade?: CapacidadeExterna,
) {
  for (const { usuarioId, empresaId, linhas, primeiro } of mapa.values()) {
    await notificar([usuarioId], {
      tipo,
      titulo: titulo(linhas.length),
      mensagem: linhas.slice(0, 20).join('\n') + (linhas.length > 20 ? `\n… e mais ${linhas.length - 20}.` : ''),
      link: link(empresaId, primeiro),
      empresaId: empresaId ?? null,
      capacidade,
    });
  }
}

/**
 * D610 — os alertas rodam de segunda a sexta. Para ninguém ser avisado mais tarde do que a antecedência configurada, a
 * rodada de sexta já traz o que seria avisado no sábado e no domingo (2 dias a mais). No sábado, se o Administrador
 * executar à mão, 1 dia a mais. O agendador passa este número em `diasAMais`.
 */
export function diasSemAlertaDepois(dataHoje: Date): number {
  const diaDaSemana = dataHoje.getUTCDay(); // 0 = domingo … 5 = sexta, 6 = sábado
  if (diaDaSemana === 5) return 2;
  return diaDaSemana === 6 ? 1 : 0;
}

export async function executarAlertasDiarios(dataHoje: Date = hoje(), opcoes: { diasAMais?: number } = {}) {
  const diasAMais = opcoes.diasAMais ?? 0;
  const dias = (await obterConfig('alertas.diasAntecedencia')) + diasAMais;
  const limite = somarDias(dataHoje, dias);
  const resultado = { vencimentos: 0, prazosDocumentos: 0, prazosInternos: 0, atrasadas: 0 };
  const nome = (r: { tipoRotina: { nome: string }; rotinaEmpresa: { descricao: string | null } }) => (r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome);
  const incluir = { tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } }, competencia: true, empresa: { select: { razaoSocial: true, responsavelFiscalId: true } } } as const;

  // ── Cliente: guias recebidas e NÃO pagas com vencimento próximo ──
  // D350 (E-21) — o mesmo critério de "Próximos prazos" do Início: guia publicada ao cliente, válida (não cancelada nem
  // substituída) e sem pagamento informado, confirmada ou não. Guia paga nunca entra. A guia anterior ao controle de
  // pagamento (sem a informação) segue a regra antiga: só enquanto a rotina não teve o recebimento confirmado.
  const entregas = await prisma.entrega.findMany({
    where: {
      tipo: 'GUIA',
      canceladaEm: null,
      substituidaEm: null,
      disponibilizadaEm: { not: null },
      vencimento: { gte: dataHoje, lte: limite },
      OR: [{ controlePagamento: true, pagamentoStatus: 'NAO_INFORMADO' }, { controlePagamento: false, rotinaCompetencia: { status: 'DISPONIVEL' } }],
    },
    include: { rotinaCompetencia: { include: incluir } },
  });
  const venc: Agrupado = new Map();
  for (const e of entregas) {
    if (!(await marcarSeNovo(`vencimento:${e.id}`))) continue;
    resultado.vencimentos++;
    const dest = await usuariosClienteComCapacidade(e.empresaId, 'entrega.visualizar');
    agrupar(venc, dest, `• ${e.titulo} — ${e.rotinaCompetencia.empresa.razaoSocial} — vence em ${formatarData(e.vencimento)}`, e.empresaId);
  }
  await enviarAgrupado(venc, 'VENCIMENTO_PROXIMO', (n) => (n === 1 ? 'Vencimento próximo' : `${n} vencimentos próximos`), (id) => (id ? `/empresas/${id}` : '/'), 'entrega.visualizar');

  // ── Cliente: prazo para envio de documentos ──
  // D351 — a data é a que o cliente vê: o prazo do pedido ou, sem ele, a data da rotina. Uma rotina com pedidos de prazos
  // diferentes é lembrada uma vez por prazo; a chave sem data é a da data da rotina (não repete os avisos já enviados).
  const naJanela = { gte: dataHoje, lte: limite };
  const aguardando = await prisma.rotinaCompetencia.findMany({
    where: {
      OR: [
        { inicioPrevisto: naJanela, status: { notIn: [...STATUS_CONCLUIDOS] }, OR: [{ status: 'AGUARDANDO_CLIENTE' }, { solicitacoes: { some: { status: { in: SOLICITACAO_PENDENTE }, obrigatorio: true, prazo: null } } }] },
        { solicitacoes: { some: { status: { in: SOLICITACAO_PENDENTE }, prazo: naJanela } } },
      ],
    },
    include: { ...incluir, solicitacoes: { where: { status: { in: SOLICITACAO_PENDENTE } }, select: { status: true, obrigatorio: true, prazo: true } } },
  });
  const docs: Agrupado = new Map();
  for (const r of aguardando) {
    const datas = r.solicitacoes.length > 0 ? r.solicitacoes.map((s) => prazoDoPedido(s, r)) : [r.inicioPrevisto];
    const diasDeEnvio = [...new Set(datas.filter((d): d is Date => !!d && d >= dataHoje && d <= limite).map((d) => d.getTime()))].sort((a, b) => a - b);
    for (const dia of diasDeEnvio) {
      const daRotina = r.inicioPrevisto?.getTime() === dia;
      if (!(await marcarSeNovo(`prazo-docs:${r.id}${daRotina ? '' : `:${new Date(dia).toISOString().slice(0, 10)}`}`))) continue;
      resultado.prazosDocumentos++;
      const dest = await usuariosClienteComCapacidade(r.empresaId, 'documento.enviar');
      agrupar(docs, dest, `• ${nome(r)} ${rotuloCompetencia(r.competencia)} — ${r.empresa.razaoSocial} — enviar até ${formatarData(new Date(dia))}`, r.empresaId, { dia, competencia: r.competencia });
    }
  }
  await enviarAgrupado(docs, 'PRAZO_DOCUMENTOS_PROXIMO', (n) => (n === 1 ? 'Prazo para envio de documentos' : `${n} prazos para envio de documentos`), (id, primeiro) => (id && primeiro ? linkPedidosDoCliente(id, primeiro.competencia) : '/'), 'documento.enviar');

  // ── Equipe: prazo interno próximo ──
  const proximas = await prisma.rotinaCompetencia.findMany({
    where: { status: { notIn: ['DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'] }, prazoInterno: { gte: dataHoje, lte: limite } },
    include: incluir,
  });
  const prazos: Agrupado = new Map();
  for (const r of proximas) {
    if (!(await marcarSeNovo(`prazo-interno:${r.id}`))) continue;
    resultado.prazosInternos++;
    const dest = [r.responsavelId ?? r.empresa.responsavelFiscalId].filter((x): x is string => !!x);
    agrupar(prazos, dest, `• ${r.empresa.razaoSocial} — ${nome(r)} ${rotuloCompetencia(r.competencia)} — prazo ${formatarData(r.prazoInterno)}`);
  }
  await enviarAgrupado(prazos, 'PRAZO_INTERNO_PROXIMO', (n) => `${n} rotina(s) com prazo interno próximo`, () => `/interno/painel?competencia=${TODAS_COMPETENCIAS}&prazoDias=${dias}&minhaCarteira=true`);

  // ── Equipe: rotinas atrasadas (avisa uma vez por rotina; gestores recebem o consolidado) ──
  const atrasadas = await prisma.rotinaCompetencia.findMany({ where: filtroAtrasadas(undefined, dataHoje), include: incluir });
  const atr: Agrupado = new Map();
  const gestores = await usuariosInternosComCapacidade('aviso.escritorio');
  for (const r of atrasadas) {
    if (!(await marcarSeNovo(`atrasada:${r.id}`))) continue;
    resultado.atrasadas++;
    const motivo = r.status === 'AGUARDANDO_CLIENTE' ? 'aguardando documentos do cliente' : 'atraso interno';
    const dest = [r.responsavelId ?? r.empresa.responsavelFiscalId, ...gestores].filter((x): x is string => !!x);
    agrupar(atr, [...new Set(dest)], `• ${r.empresa.razaoSocial} — ${nome(r)} ${rotuloCompetencia(r.competencia)} (${motivo})`);
  }
  await enviarAgrupado(atr, 'ROTINA_ATRASADA', (n) => `${n} rotina(s) atrasada(s)`, () => `/interno/painel?competencia=${TODAS_COMPETENCIAS}&atrasadas=TODAS`);

  // ── Cliente e equipe: guias vencidas sem pagamento informado (uma vez por guia) ──
  const guiasVencidas = await alertarGuiasVencidas(dataHoje);

  // ── Cliente: fim do prazo do comprovante (D356, uma vez por guia) ──
  const comprovantes = await lembrarComprovantes(dataHoje, diasAMais);

  // ── Equipe: entregas perto da data recomendada (calendário preventivo, uma vez por rotina/data) ──
  const datasRecomendadas = await alertarDatasRecomendadas(dataHoje, diasAMais);

  // ── Equipe: empresa sem movimento há N+ competências (8.11; uma vez por sequência) ──
  const semMovimento = await avaliarAlertasSemMovimento();

  return { ...resultado, guiasVencidas, comprovantes, datasRecomendadas, semMovimento };
}
