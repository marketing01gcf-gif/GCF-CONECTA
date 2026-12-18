import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { hoje } from '../../lib/datas';
import { rotuloCompetencia } from '../../../../shared/dominio';
import { obterConfig } from '../config/config.service';
import { filtroCarteiraRotina } from '../rotinas/painel.service';
import { filtroCarteira } from '../acesso/acesso.service';
import { comprovantesAtrasados } from '../pagamentos/comprovantes.service';
import { filtroEtapaApuracao } from '../rotinas/apuracao.service';

/**
 * "Minha carteira — o que fazer hoje" (tela inicial do Fiscal).
 *
 * Só a carteira de quem pede (empresas e rotinas pelas quais responde). `todas` junta todas as carteiras: é do Supervisor,
 * que trabalha em todas (D602); quem libera é a rota. Cada lista traz poucos
 * itens (os mais urgentes primeiro) e o total, para a tela oferecer "ver todos" na tela principal de cada assunto.
 */

const PENDENTES = ['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'];
const LIMITE = 8;
const ORDEM_GRAVIDADE: Record<string, number> = { CRITICA: 0, ATENCAO: 1, INFORMATIVA: 2 };

const ROTINA_SELECT = {
  id: true,
  status: true,
  prazoInterno: true,
  vencimentoFiscal: true,
  etapasApuracao: true,
  competencia: true,
  empresa: { select: { id: true, razaoSocial: true } },
  tipoRotina: { select: { nome: true } },
  rotinaEmpresa: { select: { descricao: true } },
} satisfies Prisma.RotinaCompetenciaSelect;

type RotinaBase = Prisma.RotinaCompetenciaGetPayload<{ select: typeof ROTINA_SELECT }>;

const nomeRotina = (r: { tipoRotina: { nome: string }; rotinaEmpresa: { descricao: string | null }; competencia: { ano: number; mes: number } }) =>
  `${r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome} ${rotuloCompetencia(r.competencia)}`;

const rotinaRef = (r: Pick<RotinaBase, 'id' | 'tipoRotina' | 'rotinaEmpresa' | 'competencia'>) => ({ id: r.id, nome: nomeRotina(r) });

export async function minhaCarteira(usuarioId: string, todas = false) {
  const dataHoje = hoje();
  const dias = await obterConfig('alertas.diasAntecedencia');
  const limitePrazo = new Date(dataHoje.getTime() + Number(dias) * 86_400_000);
  const daCarteira: Prisma.RotinaCompetenciaWhereInput = todas ? {} : filtroCarteiraRotina(usuarioId);
  const guiaAguardando: Prisma.EntregaWhereInput = { aguardandoConferencia: true, canceladaEm: null, substituidaEm: null, rotinaCompetencia: daCarteira };
  const documentoEmAnalise: Prisma.SolicitacaoDocumentoWhereInput = { status: 'EM_ANALISE', rotinaCompetencia: daCarteira };
  const divergenciaAberta: Prisma.DivergenciaWhereInput = { status: 'ABERTA', rotinaCompetencia: daCarteira };
  const prazoProximo: Prisma.RotinaCompetenciaWhereInput = { AND: [daCarteira, { status: { in: PENDENTES } }, { prazoInterno: { not: null, lte: limitePrazo } }] };
  const aguardandoCliente: Prisma.RotinaCompetenciaWhereInput = { AND: [daCarteira, { status: 'AGUARDANDO_CLIENTE' }] };
  // D504 — a mesma regra do filtro "Apurações em andamento" do Painel
  const emApuracao: Prisma.RotinaCompetenciaWhereInput = { AND: [daCarteira, filtroEtapaApuracao('EM_CURSO')] };
  const pagamentoInformado: Prisma.EntregaWhereInput = {
    tipo: 'GUIA',
    controlePagamento: true,
    canceladaEm: null,
    substituidaEm: null,
    disponibilizadaEm: { not: null },
    pagamentoStatus: { in: ['INFORMADO', 'COMPROVANTE_ANEXADO', 'CONFERIDO'] },
    rotinaCompetencia: daCarteira,
  };

  const [
    empresas,
    guias,
    totalGuias,
    documentos,
    totalDocumentos,
    divergencias,
    totalDivergencias,
    prazos,
    totalPrazos,
    aguardando,
    totalAguardando,
    pagamentos,
    totalPagamentos,
    pedidosAbertos,
    comprovantes,
    apuracoes,
    totalApuracoes,
  ] = await Promise.all([
    prisma.empresa.count({ where: { ativa: true, ...filtroCarteira(usuarioId, todas) } }),
    prisma.entrega.findMany({
      where: guiaAguardando,
      select: { id: true, titulo: true, vencimento: true, valorCentavos: true, rotinaCompetencia: { select: ROTINA_SELECT } },
      orderBy: [{ vencimento: 'asc' }, { id: 'asc' }],
      take: LIMITE,
    }),
    prisma.entrega.count({ where: guiaAguardando }),
    prisma.solicitacaoDocumento.findMany({
      where: documentoEmAnalise,
      select: { id: true, ultimoEnvioEm: true, tipoDocumento: { select: { nome: true } }, rotinaCompetencia: { select: ROTINA_SELECT } },
      orderBy: { ultimoEnvioEm: 'asc' },
      take: LIMITE,
    }),
    prisma.solicitacaoDocumento.count({ where: documentoEmAnalise }),
    prisma.divergencia.findMany({
      where: divergenciaAberta,
      select: { id: true, tipo: true, gravidade: true, mensagem: true, abertaEm: true, rotinaCompetencia: { select: ROTINA_SELECT } },
      orderBy: { abertaEm: 'asc' },
    }),
    prisma.divergencia.count({ where: divergenciaAberta }),
    prisma.rotinaCompetencia.findMany({ where: prazoProximo, select: ROTINA_SELECT, orderBy: [{ prazoInterno: 'asc' }, { empresa: { razaoSocial: 'asc' } }], take: LIMITE }),
    prisma.rotinaCompetencia.count({ where: prazoProximo }),
    prisma.rotinaCompetencia.findMany({
      where: aguardandoCliente,
      select: { ...ROTINA_SELECT, solicitacoes: { where: { status: { in: ['PENDENTE', 'COMPLEMENTO_SOLICITADO'] } }, select: { tipoDocumento: { select: { nome: true } } } } },
      orderBy: [{ prazoInterno: 'asc' }, { empresa: { razaoSocial: 'asc' } }],
      take: LIMITE,
    }),
    prisma.rotinaCompetencia.count({ where: aguardandoCliente }),
    prisma.entrega.findMany({
      where: pagamentoInformado,
      select: { id: true, titulo: true, valorCentavos: true, vencimento: true, pagamentoStatus: true, pagamentoInformadoEm: true, rotinaCompetencia: { select: ROTINA_SELECT } },
      orderBy: { pagamentoInformadoEm: 'asc' },
      take: LIMITE,
    }),
    prisma.entrega.count({ where: pagamentoInformado }),
    prisma.pedidoCliente.findMany({
      where: { status: 'ABERTO' },
      select: { id: true, mensagem: true, criadoEm: true, rotinaCompetenciaId: true, entrega: { select: { titulo: true } }, solicitadoPor: { select: { nome: true } } },
      orderBy: { criadoEm: 'asc' },
    }),
    comprovantesAtrasados(daCarteira, dataHoje, LIMITE),
    prisma.rotinaCompetencia.findMany({ where: emApuracao, select: ROTINA_SELECT, orderBy: [{ prazoInterno: 'asc' }, { empresa: { razaoSocial: 'asc' } }], take: LIMITE }),
    prisma.rotinaCompetencia.count({ where: emApuracao }),
  ]);

  // Pedidos de nova guia: o pedido não tem relação direta com a rotina; filtra pelas rotinas da carteira (poucos abertos)
  const rotinasDosPedidos = await prisma.rotinaCompetencia.findMany({ where: { AND: [{ id: { in: pedidosAbertos.map((p) => p.rotinaCompetenciaId) } }, daCarteira] }, select: ROTINA_SELECT });
  const rotinaDoPedido = new Map(rotinasDosPedidos.map((r) => [r.id, r]));
  const pedidos = pedidosAbertos.filter((p) => rotinaDoPedido.has(p.rotinaCompetenciaId)).map((p) => ({ ...p, rotinaCompetencia: rotinaDoPedido.get(p.rotinaCompetenciaId)! }));

  const divergenciasOrdenadas = [...divergencias].sort((a, b) => (ORDEM_GRAVIDADE[a.gravidade] ?? 9) - (ORDEM_GRAVIDADE[b.gravidade] ?? 9) || a.abertaEm.getTime() - b.abertaEm.getTime());

  return {
    empresas,
    diasAntecedencia: Number(dias),
    guiasParaConferir: {
      total: totalGuias,
      itens: guias.map((g) => ({ id: g.id, titulo: g.titulo, vencimento: g.vencimento, valorCentavos: g.valorCentavos, empresa: g.rotinaCompetencia.empresa, rotina: rotinaRef(g.rotinaCompetencia) })),
    },
    documentosParaAnalisar: {
      total: totalDocumentos,
      itens: documentos.map((d) => ({ id: d.id, documento: d.tipoDocumento.nome, enviadoEm: d.ultimoEnvioEm, empresa: d.rotinaCompetencia.empresa, rotina: rotinaRef(d.rotinaCompetencia) })),
    },
    divergencias: {
      total: totalDivergencias,
      porGravidade: { CRITICA: divergencias.filter((d) => d.gravidade === 'CRITICA').length, ATENCAO: divergencias.filter((d) => d.gravidade === 'ATENCAO').length, INFORMATIVA: divergencias.filter((d) => d.gravidade === 'INFORMATIVA').length },
      itens: divergenciasOrdenadas.slice(0, LIMITE).map((d) => ({ id: d.id, tipo: d.tipo, gravidade: d.gravidade, mensagem: d.mensagem, empresa: d.rotinaCompetencia.empresa, rotina: rotinaRef(d.rotinaCompetencia) })),
    },
    prazosProximos: {
      total: totalPrazos,
      itens: prazos.map((r) => ({ id: r.id, empresa: r.empresa, rotina: nomeRotina(r), status: r.status, prazoInterno: r.prazoInterno, vencimentoFiscal: r.vencimentoFiscal, atrasada: !!r.prazoInterno && r.prazoInterno < dataHoje })),
    },
    aguardandoCliente: {
      total: totalAguardando,
      itens: aguardando.map((r) => ({ id: r.id, empresa: r.empresa, rotina: nomeRotina(r), status: r.status, etapasApuracao: r.etapasApuracao, prazoInterno: r.prazoInterno, faltam: r.solicitacoes.map((s) => s.tipoDocumento.nome) })),
    },
    /** D504 — apurações começadas e com etapa por marcar, com o progresso */
    apuracoes: {
      total: totalApuracoes,
      itens: apuracoes.map((r) => ({ id: r.id, empresa: r.empresa, rotina: nomeRotina(r), status: r.status, etapasApuracao: r.etapasApuracao, prazoInterno: r.prazoInterno })),
    },
    pagamentosAConferir: {
      total: totalPagamentos,
      itens: pagamentos.map((p) => ({ id: p.id, titulo: p.titulo, valorCentavos: p.valorCentavos, vencimento: p.vencimento, pagamentoStatus: p.pagamentoStatus, informadoEm: p.pagamentoInformadoEm, empresa: p.rotinaCompetencia.empresa, rotina: rotinaRef(p.rotinaCompetencia) })),
    },
    /** D356 — em rotinas, como o Painel lista */
    comprovantesAtrasados: comprovantes,
    pedidosNovaGuia: {
      total: pedidos.length,
      itens: pedidos.slice(0, LIMITE).map((p) => ({ id: p.id, mensagem: p.mensagem, criadoEm: p.criadoEm, guia: p.entrega?.titulo ?? null, solicitadoPor: p.solicitadoPor?.nome ?? null, empresa: p.rotinaCompetencia.empresa, rotina: rotinaRef(p.rotinaCompetencia) })),
    },
  };
}
