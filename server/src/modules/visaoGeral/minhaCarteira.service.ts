import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { hoje } from '../../lib/datas';
import { rotuloCompetencia } from '../../../../shared/dominio';
import { obterConfig } from '../config/config.service';
import { filtroCarteiraRotina } from '../rotinas/painel.service';
import { filtroCarteira } from '../acesso/acesso.service';
import { filtroComprovanteParaBaixa } from '../pagamentos/comprovantes.service';
import { filtroGuiaParaReenviar } from '../pagamentos/pagamentos.regras';
import { arquivoPublico } from '../arquivos/arquivos.service';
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
  const prazoProximo: Prisma.RotinaCompetenciaWhereInput = { AND: [daCarteira, { status: { in: PENDENTES } }, { prazoInterno: { not: null, lte: limitePrazo } }] };
  const aguardandoCliente: Prisma.RotinaCompetenciaWhereInput = { AND: [daCarteira, { status: 'AGUARDANDO_CLIENTE' }] };
  // D504 — a mesma regra do filtro "Apurações em andamento" do Painel
  const emApuracao: Prisma.RotinaCompetenciaWhereInput = { AND: [daCarteira, filtroEtapaApuracao('EM_CURSO')] };
  const paraBaixa: Prisma.EntregaWhereInput = { ...filtroComprovanteParaBaixa, rotinaCompetencia: daCarteira };
  const paraReenviar: Prisma.EntregaWhereInput = { ...filtroGuiaParaReenviar(dataHoje), rotinaCompetencia: daCarteira };

  const [
    empresas,
    guias,
    totalGuias,
    documentos,
    totalDocumentos,
    prazos,
    totalPrazos,
    aguardando,
    totalAguardando,
    comprovantes,
    totalComprovantes,
    vencidas,
    totalVencidas,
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
      where: paraBaixa,
      select: { id: true, titulo: true, valorCentavos: true, pagamentoData: true, comprovantes: { where: { removidoEm: null }, orderBy: { criadoEm: 'desc' }, take: 1 }, rotinaCompetencia: { select: ROTINA_SELECT } },
      orderBy: { pagamentoInformadoEm: 'asc' },
      take: LIMITE,
    }),
    prisma.entrega.count({ where: paraBaixa }),
    prisma.entrega.findMany({
      where: paraReenviar,
      select: { id: true, titulo: true, valorCentavos: true, vencimento: true, rotinaCompetencia: { select: ROTINA_SELECT } },
      orderBy: [{ vencimento: 'asc' }, { id: 'asc' }],
      take: LIMITE,
    }),
    prisma.entrega.count({ where: paraReenviar }),
    prisma.rotinaCompetencia.findMany({ where: emApuracao, select: ROTINA_SELECT, orderBy: [{ prazoInterno: 'asc' }, { empresa: { razaoSocial: 'asc' } }], take: LIMITE }),
    prisma.rotinaCompetencia.count({ where: emApuracao }),
  ]);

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
    /** D520 — venceram sem pagamento, saíram da página do cliente e esperam o reenvio com juros */
    guiasVencidas: {
      total: totalVencidas,
      itens: vencidas.map((g) => ({ id: g.id, titulo: g.titulo, valorCentavos: g.valorCentavos, vencimento: g.vencimento, empresa: g.rotinaCompetencia.empresa, rotina: rotinaRef(g.rotinaCompetencia) })),
    },
    /** D520 — o cliente pagou e mandou o comprovante: falta a baixa */
    comprovantesParaBaixa: {
      total: totalComprovantes,
      itens: comprovantes.map((p) => ({ id: p.id, titulo: p.titulo, valorCentavos: p.valorCentavos, pagoEm: p.pagamentoData, comprovantes: p.comprovantes.map(arquivoPublico), empresa: p.rotinaCompetencia.empresa, rotina: rotinaRef(p.rotinaCompetencia) })),
    },
  };
}
