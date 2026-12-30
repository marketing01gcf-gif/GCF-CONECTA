import { prisma } from '../../lib/prisma';
import { chaveCompetencia, rotuloCompetencia, type CompetenciaRef } from '../../../../shared/dominio';
import type { CapacidadeExterna } from '../acesso/capacidades';
import { notificar, usuariosClienteComCapacidade } from './notificacoes.service';

/**
 * D615 — mensagem positiva ao cliente em dia (pedido do T.I. de 30/12/2026; os dois textos foram aprovados por ele).
 *
 * Dois momentos, cada um no máximo UMA vez por empresa e por mês, disparados pelo que acontece (nunca pela rotina diária):
 *  - "Enviou tudo": o cliente envia o último documento pedido do mês;
 *  - "Mês fechado": a última rotina do mês fica concluída e o último pagamento recebe a baixa da equipe.
 *
 * Sai no sino do portal e por e-mail (o e-mail só sai quando o envio está ligado). O tipo é SISTEMA, que já existe: o
 * arquivo de textos de e-mail (templates.ts) não muda. Isolamento: o aviso é da empresa do evento e só chega a quem tem
 * acesso a ela agora (`notificar` confere de novo o vínculo e a permissão).
 */
export const TEXTOS_CLIENTE_EM_DIA = {
  ENVIOU_TUDO: (mes: string) => ({
    titulo: `Recebemos todos os documentos de ${mes}`,
    mensagem: `Obrigado! Você já enviou tudo o que pedimos para ${mes}. Agora é com a gente: avisamos quando as guias e os documentos do mês estiverem disponíveis.`,
  }),
  MES_FECHADO: (mes: string) => ({
    titulo: `${mes} concluído, sem pendências`,
    mensagem: `Tudo certo com ${mes}: documentos entregues, guias recebidas e pagamentos confirmados. Obrigado pela parceria!`,
  }),
} as const;

export type MomentoClienteEmDia = keyof typeof TEXTOS_CLIENTE_EM_DIA;

/** Quem recebe: "Enviou tudo", quem envia documentos; "Mês fechado", quem vê as guias (cada perfil só ouve do que enxerga). */
const CAPACIDADE: Record<MomentoClienteEmDia, CapacidadeExterna> = { ENVIOU_TUDO: 'documento.enviar', MES_FECHADO: 'entrega.visualizar' };

/**
 * Pedido que ainda depende do cliente: o obrigatório que falta enviar, ou qualquer um com complemento pedido. O opcional
 * que o cliente não mandou não segura a mensagem: é como as telas dele já decidem o "depende de você" (shared/etapaCliente.ts).
 */
const PEDIDO_EM_ABERTO = { OR: [{ status: 'COMPLEMENTO_SOLICITADO' }, { status: 'PENDENTE', obrigatorio: true }] };

type Mes = { empresaId: string; competenciaId: string };

const chave = (momento: MomentoClienteEmDia, m: Mes) => `cliente-em-dia:${momento}:${m.empresaId}:${m.competenciaId}`;

const jaEnviado = async (momento: MomentoClienteEmDia, m: Mes) => (await prisma.alertaEnviado.count({ where: { chave: chave(momento, m) } })) > 0;

/**
 * Marca o momento como enviado; devolve false se já tinha sido. Olha antes de gravar para o caso comum (já enviado) não
 * deixar um erro de chave repetida no registro do servidor; a chave única continua garantindo que dois eventos ao mesmo
 * tempo nunca enviem duas vezes.
 */
async function marcarSeNovo(momento: MomentoClienteEmDia, m: Mes): Promise<boolean> {
  if (await jaEnviado(momento, m)) return false;
  try {
    await prisma.alertaEnviado.create({ data: { chave: chave(momento, m) } });
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') return false;
    throw e;
  }
}

/** O mês tem pedido obrigatório e nenhum pedido depende mais do cliente. */
export async function clienteEnviouTudo(m: Mes): Promise<boolean> {
  const [obrigatorios, emAberto] = await Promise.all([
    prisma.solicitacaoDocumento.count({ where: { ...m, obrigatorio: true } }),
    prisma.solicitacaoDocumento.count({ where: { ...m, ...PEDIDO_EM_ABERTO } }),
  ]);
  return obrigatorios > 0 && emAberto === 0;
}

/**
 * O mês da empresa fechou sem pendência: todas as rotinas com o recebimento confirmado pelo cliente (é o último passo:
 * com a guia só "disponível", o Início dele ainda mostra "Confirmar recebimento"), toda guia com a baixa da equipe
 * (pagamento CONFIRMADO, o botão "Dar baixa") e nenhum pedido de documento dependendo do cliente.
 */
export async function mesFechadoSemPendencia(m: Mes): Promise<boolean> {
  const rotinas = await prisma.rotinaCompetencia.findMany({ where: m, select: { status: true } });
  if (rotinas.length === 0 || rotinas.some((r) => r.status !== 'RECEBIMENTO_CONFIRMADO')) return false;
  const [guiasSemBaixa, pedidosEmAberto] = await Promise.all([
    prisma.entrega.count({ where: { ...m, tipo: 'GUIA', canceladaEm: null, substituidaEm: null, controlePagamento: true, pagamentoStatus: { not: 'CONFIRMADO' } } }),
    prisma.solicitacaoDocumento.count({ where: { ...m, ...PEDIDO_EM_ABERTO } }),
  ]);
  return guiasSemBaixa === 0 && pedidosEmAberto === 0;
}

async function enviar(momento: MomentoClienteEmDia, m: Mes, competencia: CompetenciaRef) {
  const capacidade = CAPACIDADE[momento];
  await notificar(await usuariosClienteComCapacidade(m.empresaId, capacidade), {
    tipo: 'SISTEMA',
    ...TEXTOS_CLIENTE_EM_DIA[momento](rotuloCompetencia(competencia)),
    link: `/empresas/${m.empresaId}?competencia=${chaveCompetencia(competencia)}`,
    empresaId: m.empresaId,
    capacidade,
  });
}

/**
 * Confere os dois momentos para o mês da rotina e envia o que couber. `documentoEnviado`: o cliente acabou de enviar um
 * documento pedido (só aí cabe o "Enviou tudo"). Se o mês fecha no mesmo instante, sai só o "Mês fechado"; e depois dele o
 * "Enviou tudo" daquele mês não sai mais, para não agradecer duas vezes seguidas nem fora de ordem.
 */
export async function avaliarClienteEmDia(rotinaId: string, opcoes: { documentoEnviado?: boolean } = {}): Promise<MomentoClienteEmDia | null> {
  const rotina = await prisma.rotinaCompetencia.findUnique({ where: { id: rotinaId }, select: { empresaId: true, competenciaId: true, competencia: { select: { ano: true, mes: true } } } });
  if (!rotina) return null;
  const m: Mes = { empresaId: rotina.empresaId, competenciaId: rotina.competenciaId };

  if (await mesFechadoSemPendencia(m)) {
    if (!(await marcarSeNovo('MES_FECHADO', m))) return null;
    await enviar('MES_FECHADO', m, rotina.competencia);
    return 'MES_FECHADO';
  }
  if (!opcoes.documentoEnviado || (await jaEnviado('MES_FECHADO', m)) || !(await clienteEnviouTudo(m))) return null;
  if (!(await marcarSeNovo('ENVIOU_TUDO', m))) return null;
  await enviar('ENVIOU_TUDO', m, rotina.competencia);
  return 'ENVIOU_TUDO';
}

/**
 * Para os serviços chamarem depois de gravar o que aconteceu (documento enviado ou aceito, recebimento confirmado, baixa do
 * pagamento). A mensagem positiva é um extra: se ela falhar, a operação de quem chamou continua valendo.
 */
export async function avisarClienteEmDia(rotinaId: string, opcoes: { documentoEnviado?: boolean } = {}): Promise<MomentoClienteEmDia | null> {
  try {
    return await avaliarClienteEmDia(rotinaId, opcoes);
  } catch (err) {
    console.error(`[cliente-em-dia] não foi possível avaliar a rotina ${rotinaId}`, err);
    return null;
  }
}
