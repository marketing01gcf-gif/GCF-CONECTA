import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma';
import { AppError, erro } from '../../lib/erros';
import { formatarData, hoje } from '../../lib/datas';
import { ROTULO_STATUS_PAGAMENTO, rotuloCompetencia, type StatusPagamento } from '../../../../shared/dominio';
import { auditar } from '../auditoria/auditoria.service';
import { gravarArquivo } from '../arquivos/arquivos.service';
import type { ArquivoValidado } from '../arquivos/upload';
import { avisarEquipeDaRotina, notificar, usuariosClienteComCapacidade } from '../notificacoes/notificacoes.service';
import { avisarClienteEmDia } from '../notificacoes/clienteEmDia.service';
import { exigirOperacao, carregarRotinaInterna } from '../rotinas/execucao.service';
import { filtroCarteiraRotina } from '../rotinas/painel.service';
import { emitir } from '../../lib/eventos';
import { MENSAGEM_COMPROVANTE_OBRIGATORIO, MENSAGEM_GUIA_COM_PAGAMENTO, guiaComPagamento } from '../../../../shared/guias';

/**
 * Pagamento de guias (Bloco 5) — separado do status da rotina e do rastreio da entrega.
 *
 *   NAO_INFORMADO → INFORMADO → COMPROVANTE_ANEXADO → CONFERIDO → CONFIRMADO
 *
 * Cliente (capability 'pagamento.informar'): informa a data COM o comprovante (D348: obrigatório) e pode trocar o comprovante depois.
 * Equipe ('pagamento.conferir', Fiscal só na carteira): confere o comprovante, confirma (só com comprovante, D348) ou recusa (com motivo).
 * Guia vencida sem pagamento informado (D520): sai da página do cliente (422 GUIA_VENCIDA no arquivo) e volta para o fiscal
 * reenviar com juros e novo vencimento. O ciclo se repete até o pagamento.
 */

export { guiaVencida, bloqueioDownloadCliente, paraEtapa, type GuiaParaRegras } from './pagamentos.regras';
import { bloqueioDownloadCliente, filtroGuiaParaReenviar, guiaRecolhida } from './pagamentos.regras';

const nomeRotina = (r: { tipoRotina: { nome: string }; rotinaEmpresa: { descricao: string | null }; competencia: { ano: number; mes: number } }) =>
  `${r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome} ${rotuloCompetencia(r.competencia)}`;

const incluirGuia = {
  rotinaCompetencia: {
    select: { id: true, responsavelId: true, competencia: true, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } }, empresa: { select: { razaoSocial: true, responsavelFiscalId: true } } },
  },
} satisfies Prisma.EntregaInclude;

/** Guia visível ao cliente da empresa (empresaId SEMPRE no filtro: trocar IDs não alcança outra empresa). */
async function guiaDoCliente(empresaId: string, entregaId: string) {
  const e = await prisma.entrega.findFirst({ where: { id: entregaId, empresaId, tipo: 'GUIA', canceladaEm: null, disponibilizadaEm: { not: null } }, include: incluirGuia });
  if (!e) throw erro.naoEncontrado('Guia não encontrada.');
  return e;
}

async function registrarHistorico(tx: Tx, d: { entregaId: string; de: string | null; para: string; ator: 'CLIENTE' | 'INTERNO' | 'SISTEMA'; usuarioId: string | null; dataPagamento?: Date | null; motivo?: string | null; arquivoId?: string | null }) {
  await tx.historicoPagamento.create({ data: d });
}

const equipeDa = (r: { responsavelId: string | null; empresa: { responsavelFiscalId: string | null } }) => [...new Set([r.responsavelId, r.empresa.responsavelFiscalId].filter((x): x is string => !!x))];

// ─────────── Cliente ───────────

export async function informarPagamento(req: Request, empresaId: string, entregaId: string, dataPagamento: Date, comprovante?: ArquivoValidado | null) {
  const e = await guiaDoCliente(empresaId, entregaId);
  if (e.pagamentoStatus !== 'NAO_INFORMADO') throw erro.regra('O pagamento desta guia já foi informado.', 'PAGAMENTO_JA_INFORMADO');
  // D345 — guia substituída fica só no histórico: o pagamento é informado na guia nova
  if (e.substituidaEm) throw erro.regra('Esta guia foi substituída por uma guia atualizada. Informe o pagamento na guia nova.', 'GUIA_SUBSTITUIDA');
  if (dataPagamento.getTime() > hoje().getTime()) throw erro.requisicao('A data do pagamento não pode ser futura.');
  // D348 — o comprovante é obrigatório: sem ele o pagamento não é informado (a tela também não conclui)
  if (!comprovante) throw new AppError(400, MENSAGEM_COMPROVANTE_OBRIGATORIO, 'COMPROVANTE_OBRIGATORIO');
  const usuario = req.auth!.usuario;
  const para: StatusPagamento = 'COMPROVANTE_ANEXADO';
  await prisma.$transaction(async (tx) => {
    // D345/D346 — só grava se a guia continua válida (não foi cancelada nem substituída nesse meio-tempo)
    const r = await tx.entrega.updateMany({
      where: { id: e.id, pagamentoStatus: 'NAO_INFORMADO', canceladaEm: null, substituidaEm: null },
      data: { pagamentoStatus: para, pagamentoData: dataPagamento, pagamentoInformadoEm: new Date(), pagamentoInformadoPorId: usuario.id, pagamentoRecusadoEm: null, pagamentoRecusaMotivo: null },
    });
    if (r.count === 0) throw erro.conflito('Esta guia mudou enquanto você informava o pagamento (pagamento já informado, ou guia cancelada ou substituída). Atualize a página.');
    const arquivo = comprovante
      ? await gravarArquivo(comprovante, { empresaId, competenciaId: e.competenciaId, rotinaCompetenciaId: e.rotinaCompetenciaId, comprovanteEntregaId: e.id, origem: 'CLIENTE', enviadoPorId: usuario.id }, tx)
      : null;
    await registrarHistorico(tx, { entregaId: e.id, de: 'NAO_INFORMADO', para, ator: 'CLIENTE', usuarioId: usuario.id, dataPagamento, arquivoId: arquivo?.id ?? null });
    await auditar({ req, acao: 'pagamento.informado', entidade: 'Entrega', entidadeId: e.id, empresaId, depois: { dataPagamento, comprovante: comprovante?.nomeOriginal ?? null } }, tx);
  });
  emitir('pagamento.informado', { entregaId: e.id, rotinaId: e.rotinaCompetenciaId, empresaId, comprovante: !!comprovante });
  if (comprovante) await avisarComprovante(e, usuario.nome);
  return { status: para };
}

export async function anexarComprovante(req: Request, empresaId: string, entregaId: string, comprovante: ArquivoValidado) {
  const e = await guiaDoCliente(empresaId, entregaId);
  if (e.pagamentoStatus === 'NAO_INFORMADO') throw erro.regra('Informe primeiro a data do pagamento.', 'PAGAMENTO_NAO_INFORMADO');
  if (e.pagamentoStatus === 'CONFERIDO' || e.pagamentoStatus === 'CONFIRMADO') throw erro.regra('O pagamento desta guia já foi conferido pelo escritório.', 'PAGAMENTO_JA_CONFERIDO');
  const usuario = req.auth!.usuario;
  await prisma.$transaction(async (tx) => {
    const arquivo = await gravarArquivo(comprovante, { empresaId, competenciaId: e.competenciaId, rotinaCompetenciaId: e.rotinaCompetenciaId, comprovanteEntregaId: e.id, origem: 'CLIENTE', enviadoPorId: usuario.id }, tx);
    await tx.entrega.update({ where: { id: e.id }, data: { pagamentoStatus: 'COMPROVANTE_ANEXADO' } });
    await registrarHistorico(tx, { entregaId: e.id, de: e.pagamentoStatus, para: 'COMPROVANTE_ANEXADO', ator: 'CLIENTE', usuarioId: usuario.id, arquivoId: arquivo.id });
    await auditar({ req, acao: 'pagamento.comprovante_anexado', entidade: 'Entrega', entidadeId: e.id, empresaId, depois: { arquivo: comprovante.nomeOriginal, sha256: comprovante.sha256 } }, tx);
  });
  await avisarComprovante(e, usuario.nome);
  return { status: 'COMPROVANTE_ANEXADO' as const };
}

async function avisarComprovante(e: Awaited<ReturnType<typeof guiaDoCliente>>, nome: string) {
  await avisarEquipeDaRotina(e.rotinaCompetencia, {
    tipo: 'COMPROVANTE_ANEXADO',
    titulo: `Comprovante de pagamento — ${e.rotinaCompetencia.empresa.razaoSocial}`,
    mensagem: `${nome} anexou o comprovante de pagamento de "${e.titulo}" (${nomeRotina(e.rotinaCompetencia)}). Confira e confirme o pagamento.`,
    link: `/interno/rotinas/${e.rotinaCompetenciaId}?aba=documentos`,
    empresaId: e.empresaId,
  });
}

/** "Solicitar nova guia": só para guia vencida sem pagamento informado. Um pedido aberto por guia. */
export async function solicitarNovaGuia(req: Request, empresaId: string, entregaId: string, mensagem?: string | null) {
  const e = await guiaDoCliente(empresaId, entregaId);
  if (bloqueioDownloadCliente(e)?.codigo !== 'GUIA_VENCIDA') throw erro.regra('Esta guia ainda pode ser usada: não é preciso pedir uma nova.', 'GUIA_VALIDA');
  const usuario = req.auth!.usuario;
  let pedido;
  try {
    pedido = await prisma.pedidoCliente.create({
      data: { tipo: 'NOVA_GUIA', empresaId, rotinaCompetenciaId: e.rotinaCompetenciaId, entregaId: e.id, solicitadoPorId: usuario.id, mensagem: mensagem?.trim() || null, chaveAberta: `NOVA_GUIA:${e.id}` },
    });
  } catch (err) {
    if ((err as { code?: string }).code !== 'P2002') throw err;
    return { pedido: await prisma.pedidoCliente.findUniqueOrThrow({ where: { chaveAberta: `NOVA_GUIA:${e.id}` } }), jaExistia: true };
  }
  await auditar({ req, acao: 'pedido.nova_guia', entidade: 'PedidoCliente', entidadeId: pedido.id, empresaId, depois: { entregaId: e.id, titulo: e.titulo, mensagem: pedido.mensagem } });
  await avisarEquipeDaRotina(e.rotinaCompetencia, {
    tipo: 'PEDIDO_NOVA_GUIA',
    titulo: `Pedido de nova guia — ${e.rotinaCompetencia.empresa.razaoSocial}`,
    mensagem: `${usuario.nome} pediu uma nova guia para "${e.titulo}" (${nomeRotina(e.rotinaCompetencia)}), vencida em ${formatarData(e.vencimento)} sem pagamento.${pedido.mensagem ? `\nMensagem: ${pedido.mensagem}` : ''}`,
    link: `/interno/rotinas/${e.rotinaCompetenciaId}?aba=documentos`,
    empresaId,
  });
  emitir('pedido.novaGuia', { pedidoId: pedido.id, entregaId: e.id, rotinaId: e.rotinaCompetenciaId, empresaId });
  return { pedido, jaExistia: false };
}

// ─────────── Equipe ───────────

type AcaoEquipe = 'CONFERIR' | 'CONFIRMAR' | 'RECUSAR';
const REGRAS: Record<AcaoEquipe, { de: StatusPagamento[]; para: StatusPagamento }> = {
  CONFERIR: { de: ['COMPROVANTE_ANEXADO'], para: 'CONFERIDO' },
  // D348 — a baixa só acontece com o comprovante na mão: pagamento informado sem comprovante (dado antigo) não se confirma
  CONFIRMAR: { de: ['COMPROVANTE_ANEXADO', 'CONFERIDO'], para: 'CONFIRMADO' },
  RECUSAR: { de: ['INFORMADO', 'COMPROVANTE_ANEXADO', 'CONFERIDO'], para: 'NAO_INFORMADO' },
};

export async function acaoEquipe(req: Request, entregaId: string, acao: AcaoEquipe, motivo?: string | null) {
  const e = await prisma.entrega.findUnique({ where: { id: entregaId }, include: incluirGuia });
  if (!e || e.tipo !== 'GUIA') throw erro.naoEncontrado('Guia não encontrada.');
  await exigirOperacao(req, e.rotinaCompetenciaId);
  const regra = REGRAS[acao];
  if (!regra.de.includes(e.pagamentoStatus as StatusPagamento)) {
    throw erro.regra(`Não é possível ${acao === 'CONFERIR' ? 'conferir' : acao === 'CONFIRMAR' ? 'confirmar' : 'recusar'} um pagamento com a situação "${ROTULO_STATUS_PAGAMENTO[e.pagamentoStatus as StatusPagamento] ?? e.pagamentoStatus}".`, 'TRANSICAO_PAGAMENTO_INVALIDA');
  }
  const texto = motivo?.trim() ?? '';
  if (acao === 'RECUSAR' && texto.length < 5) throw erro.requisicao('Informe o motivo da recusa (mínimo de 5 caracteres).');
  const usuarioId = req.auth!.usuario.id;
  const agora = new Date();
  const dados: Prisma.EntregaUncheckedUpdateManyInput =
    acao === 'CONFERIR'
      ? { pagamentoStatus: 'CONFERIDO', pagamentoConferidoEm: agora, pagamentoConferidoPorId: usuarioId }
      : acao === 'CONFIRMAR'
        ? { pagamentoStatus: 'CONFIRMADO', pagamentoConfirmadoEm: agora, pagamentoConfirmadoPorId: usuarioId }
        : { pagamentoStatus: 'NAO_INFORMADO', pagamentoRecusadoEm: agora, pagamentoRecusaMotivo: texto, pagamentoData: null, pagamentoConferidoEm: null, pagamentoConferidoPorId: null };
  await prisma.$transaction(async (tx) => {
    const r = await tx.entrega.updateMany({ where: { id: e.id, pagamentoStatus: e.pagamentoStatus }, data: dados });
    if (r.count === 0) throw erro.conflito('O pagamento foi alterado por outra pessoa. Atualize a página.');
    await registrarHistorico(tx, { entregaId: e.id, de: e.pagamentoStatus, para: regra.para, ator: 'INTERNO', usuarioId, motivo: acao === 'RECUSAR' ? texto : null });
    await auditar({ req, acao: `pagamento.${acao.toLowerCase()}`, entidade: 'Entrega', entidadeId: e.id, empresaId: e.empresaId, antes: { pagamentoStatus: e.pagamentoStatus }, depois: { pagamentoStatus: regra.para, motivo: texto || null } }, tx);
  });
  emitir('pagamento.atualizado', { entregaId: e.id, rotinaId: e.rotinaCompetenciaId, empresaId: e.empresaId, de: e.pagamentoStatus, para: regra.para });
  // D615 — a baixa pode ter fechado o mês da empresa sem pendência: o cliente recebe a mensagem (uma vez por empresa e por mês)
  if (acao === 'CONFIRMAR') await avisarClienteEmDia(e.rotinaCompetenciaId);
  if (acao === 'RECUSAR') {
    await notificar(await usuariosClienteComCapacidade(e.empresaId, 'pagamento.informar'), {
      tipo: 'PAGAMENTO_RECUSADO',
      titulo: `Informação de pagamento não aceita — ${e.titulo}`,
      mensagem: `O escritório não pôde confirmar o pagamento de "${e.titulo}" (${nomeRotina(e.rotinaCompetencia)}). Motivo: ${texto}. Confira e informe o pagamento novamente.`,
      link: `/empresas/${e.empresaId}/rotinas/${e.rotinaCompetenciaId}`,
      empresaId: e.empresaId,
      capacidade: 'pagamento.informar',
      rotinaIds: [e.rotinaCompetenciaId],
      itensIds: [e.id],
    });
  }
  return { status: regra.para };
}

// ─────────── Substituição de guia ───────────

/** D345 — 409 para quem tenta substituir uma guia paga: a guia nova entra ao lado (complementar), sem substituir. */
export const erroGuiaPagaNaoSubstitui = (titulo: string) =>
  erro.conflito(
    `${MENSAGEM_GUIA_COM_PAGAMENTO} ("${titulo}"): ela fica guardada e não pode ser substituída. Para cobrar um valor a mais, publique a nova guia sem substituir, como guia complementar.`,
    'GUIA_COM_PAGAMENTO',
  );

/** Guia válida (visível, não cancelada, não substituída) de uma rotina que pode ser substituída: nunca uma guia paga (D345). */
export async function validarGuiaSubstituivel(tx: Tx, rotinaId: string, entregaId: string) {
  const antiga = await tx.entrega.findFirst({ where: { id: entregaId, rotinaCompetenciaId: rotinaId, tipo: 'GUIA', canceladaEm: null, substituidaEm: null, disponibilizadaEm: { not: null } } });
  if (!antiga) throw erro.requisicao('A guia a substituir não é uma guia válida desta rotina.');
  if (guiaComPagamento(antiga)) throw erroGuiaPagaNaoSubstitui(antiga.titulo);
  return antiga;
}

/**
 * A guia antiga deixa de ser a válida (fica no histórico, nunca é apagada); pedidos de nova guia são atendidos.
 * D345 — gravação condicional: se o cliente informou o pagamento da antiga nesse meio-tempo, nada muda e a publicação
 * da nova é recusada (409), com o motivo.
 * D520 — no lugar de uma guia vencida, a nova precisa de um vencimento que ainda não passou: sem ele, sumiria na hora.
 */
export async function substituirGuia(tx: Tx, antigaId: string, novaId: string, usuarioId: string | null, req?: Request) {
  const [vencida, nova] = await Promise.all([antigaId, novaId].map((id) => tx.entrega.findUniqueOrThrow({ where: { id }, select: { tipo: true, vencimento: true, pagamentoStatus: true, controlePagamento: true } })));
  if (guiaRecolhida(vencida) && (!nova.vencimento || nova.vencimento.getTime() < hoje().getTime()))
    throw erro.regra(`A guia anterior venceu em ${formatarData(vencida.vencimento)}. Informe o novo vencimento da guia, de hoje em diante.`, 'NOVO_VENCIMENTO');
  const r = await tx.entrega.updateMany({ where: { id: antigaId, substituidaEm: null, canceladaEm: null, pagamentoStatus: 'NAO_INFORMADO' }, data: { substituidaEm: new Date(), substituidaPorId: novaId } });
  if (r.count === 0) {
    const atual = await tx.entrega.findUnique({ where: { id: antigaId }, select: { tipo: true, titulo: true, pagamentoStatus: true, substituidaEm: true, canceladaEm: true } });
    if (atual && !atual.substituidaEm && !atual.canceladaEm && guiaComPagamento(atual)) throw erroGuiaPagaNaoSubstitui(atual.titulo);
    return;
  }
  const antiga = await tx.entrega.findUniqueOrThrow({ where: { id: antigaId }, select: { empresaId: true, titulo: true } });
  await tx.pedidoCliente.updateMany({ where: { entregaId: antigaId, status: 'ABERTO' }, data: { status: 'ATENDIDO', chaveAberta: null, atendidoEm: new Date(), atendidoPorId: usuarioId, resposta: 'Nova guia disponibilizada.' } });
  await auditar({ req, usuarioId, acao: 'entrega.substituida', entidade: 'Entrega', entidadeId: antigaId, empresaId: antiga.empresaId, depois: { substituidaPor: novaId, titulo: antiga.titulo } }, tx);
}

/** Guia válida única da rotina (para sugerir a substituição na importação em lote). D345: guia paga nunca é sugerida. */
export async function guiaValidaUnica(rotinaId: string) {
  const guias = await prisma.entrega.findMany({ where: { rotinaCompetenciaId: rotinaId, tipo: 'GUIA', canceladaEm: null, substituidaEm: null, disponibilizadaEm: { not: null }, pagamentoStatus: 'NAO_INFORMADO' }, select: { id: true } });
  return guias.length === 1 ? guias[0].id : null;
}

// ─────────── Pedidos dos clientes (equipe) ───────────

export async function listarPedidos(req: Request, f: { status: 'ABERTO' | 'TODOS'; minhaCarteira?: boolean }) {
  const visualizaTudo = req.auth!.capacidades.has('carteira.visualizarTudo');
  const restringir = !visualizaTudo || f.minhaCarteira;
  const pedidos = await prisma.pedidoCliente.findMany({
    where: { ...(f.status === 'ABERTO' ? { status: 'ABERTO' } : {}) },
    include: { entrega: { select: { id: true, titulo: true, vencimento: true } }, solicitadoPor: { select: { nome: true } } },
    orderBy: { criadoEm: 'desc' },
    take: 200,
  });
  const rotinas = await prisma.rotinaCompetencia.findMany({
    where: { id: { in: pedidos.map((p) => p.rotinaCompetenciaId) }, ...(restringir ? filtroCarteiraRotina(req.auth!.usuario.id) : {}) },
    select: { id: true, competencia: true, tipoRotina: { select: { nome: true } }, rotinaEmpresa: { select: { descricao: true } }, empresa: { select: { id: true, razaoSocial: true } } },
  });
  const porId = new Map(rotinas.map((r) => [r.id, r]));
  return pedidos
    .filter((p) => porId.has(p.rotinaCompetenciaId))
    .map((p) => {
      const r = porId.get(p.rotinaCompetenciaId)!;
      return { id: p.id, tipo: p.tipo, status: p.status, mensagem: p.mensagem, criadoEm: p.criadoEm, atendidoEm: p.atendidoEm, resposta: p.resposta, solicitadoPor: p.solicitadoPor?.nome ?? null, entrega: p.entrega, rotina: { id: r.id, nome: nomeRotina(r) }, empresa: r.empresa };
    });
}

export async function encerrarPedido(req: Request, id: string, resposta: string) {
  const p = await prisma.pedidoCliente.findUnique({ where: { id } });
  if (!p) throw erro.naoEncontrado('Pedido não encontrado.');
  const acesso = await carregarRotinaInterna(req, p.rotinaCompetenciaId);
  if (!acesso.podeOperar) throw erro.proibido('Este pedido é de uma rotina fora da sua carteira.');
  if (p.status !== 'ABERTO') throw erro.regra('Este pedido já foi encerrado.');
  await prisma.pedidoCliente.update({ where: { id }, data: { status: 'ENCERRADO', chaveAberta: null, atendidoEm: new Date(), atendidoPorId: req.auth!.usuario.id, resposta: resposta.trim() } });
  await auditar({ req, acao: 'pedido.encerrado', entidade: 'PedidoCliente', entidadeId: id, empresaId: p.empresaId, depois: { resposta } });
}

// ─────────── Alerta diário: guia vencida sem pagamento ───────────

/**
 * Uma única vez por guia: aviso ao cliente (quem vê guias) e à equipe responsável.
 * Cliente: um aviso por EMPRESA (destinatário + empresa), com o nome dela — nunca um resumo
 * misturando empresas. Equipe: um resumo por destinatário (a equipe vê todas).
 */
export async function alertarGuiasVencidas(dataHoje: Date = hoje()) {
  const guias = await prisma.entrega.findMany({
    where: filtroGuiaParaReenviar(dataHoje),
    include: incluirGuia,
  });
  const porUsuario = new Map<string, { usuarioId: string; linhas: string[]; cliente: boolean; empresaId?: string }>();
  let avisadas = 0;
  for (const g of guias) {
    try {
      await prisma.alertaEnviado.create({ data: { chave: `guia-vencida:${g.id}` } });
    } catch {
      continue;
    }
    avisadas++;
    const linha = `• ${g.titulo} — ${g.rotinaCompetencia.empresa.razaoSocial} — venceu em ${formatarData(g.vencimento)}`;
    for (const u of await usuariosClienteComCapacidade(g.empresaId, 'entrega.visualizar')) {
      const chave = `${u}|${g.empresaId}`;
      const atual = porUsuario.get(chave) ?? { usuarioId: u, linhas: [], cliente: true, empresaId: g.empresaId };
      atual.linhas.push(linha);
      porUsuario.set(chave, atual);
    }
    for (const u of equipeDa(g.rotinaCompetencia)) {
      const atual = porUsuario.get(u) ?? { usuarioId: u, linhas: [], cliente: false };
      atual.linhas.push(linha);
      porUsuario.set(u, atual);
    }
  }
  for (const { usuarioId, linhas, cliente, empresaId } of porUsuario.values()) {
    await notificar([usuarioId], {
      tipo: 'GUIA_VENCIDA',
      titulo: linhas.length === 1 ? 'Guia vencida sem pagamento informado' : `${linhas.length} guias vencidas sem pagamento informado`,
      mensagem:
        linhas.slice(0, 20).join('\n') +
        (linhas.length > 20 ? `\n… e mais ${linhas.length - 20}.` : '') +
        (cliente ? '\nO escritório vai enviar outra guia, com juros e novo vencimento. Se já pagou, envie o comprovante no portal.' : '\nO cliente não informou o pagamento. Reenvie a guia com juros e o novo vencimento.'),
      link: cliente ? `/empresas/${empresaId}` : '/interno/minha-carteira',
      empresaId: cliente ? (empresaId ?? null) : null,
      ...(cliente ? { capacidade: 'entrega.visualizar' as const } : {}),
    });
  }
  return avisadas;
}
