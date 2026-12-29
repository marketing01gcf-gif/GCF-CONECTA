import { STATUS_CONCLUIDOS } from '../../../../shared/dominio';
import { hoje } from '../../lib/datas';

/**
 * D351 (A-9 da auditoria) — o prazo de envio de documentos QUE VALE PARA O CLIENTE, numa regra só:
 * - vale o prazo do PEDIDO (o que a equipe escolheu em "Pedir ao cliente");
 * - pedido sem prazo segue a data da rotina ("Início previsto"), enquanto a rotina ainda espera esse documento;
 * - a rotina mostra o prazo mais próximo entre os obrigatórios que faltam.
 * Usada no Início, na rotina, em Documentos, em Meus envios, no calendário e no lembrete diário: nenhuma tela do
 * cliente lê `inicioPrevisto` ou `prazo` direto.
 */

/** Pedido de documento ainda sem envio aceito: pendente ou com complemento pedido. */
export const SOLICITACAO_PENDENTE = ['PENDENTE', 'COMPLEMENTO_SOLICITADO'];

interface PedidoComPrazo {
  status: string;
  obrigatorio: boolean;
  prazo: Date | null;
}

interface RotinaComData {
  status: string;
  inicioPrevisto: Date | null;
}

const pendente = (s: { status: string }) => SOLICITACAO_PENDENTE.includes(s.status);

/** Com a guia publicada, a data de início da rotina já não diz nada sobre o documento que falta. */
const concluida = (r: { status: string }) => (STATUS_CONCLUIDOS as readonly string[]).includes(r.status);

/** A rotina ainda espera este documento: espera o cliente, ou o documento é obrigatório e a guia não saiu. */
const rotinaEspera = (s: { obrigatorio: boolean }, r: { status: string }) => r.status === 'AGUARDANDO_CLIENTE' || (s.obrigatorio && !concluida(r));

/** Prazo de UM pedido ainda pendente; `null` quando não há o que enviar ou não há data. */
export function prazoDoPedido(s: PedidoComPrazo, r: RotinaComData): Date | null {
  if (!pendente(s)) return null;
  return s.prazo ?? (rotinaEspera(s, r) ? r.inicioPrevisto : null);
}

/**
 * Prazo de envio da rotina: o mais próximo entre os pedidos obrigatórios que faltam (sem obrigatório pendente, entre os
 * opcionais com data). Nada pendente: a data da rotina, só como informação.
 */
export function prazoDeEnvio(r: RotinaComData & { solicitacoes: PedidoComPrazo[] }): Date | null {
  const faltam = r.solicitacoes.filter(pendente);
  const obrigatorios = faltam.filter((s) => s.obrigatorio);
  const datas = (obrigatorios.length > 0 ? obrigatorios : faltam).map((s) => prazoDoPedido(s, r)).filter((d): d is Date => !!d);
  if (datas.length === 0) return r.inicioPrevisto;
  return new Date(Math.min(...datas.map((d) => d.getTime())));
}

/** Cliente com envio de documentos vencido: a rotina ainda espera documento dele, e o prazo de envio já passou. */
export function documentosEmAtraso(r: RotinaComData & { solicitacoes: PedidoComPrazo[] }, dataHoje: Date = hoje()): boolean {
  const esperaCliente = r.status === 'AGUARDANDO_CLIENTE' || (!concluida(r) && r.solicitacoes.some((s) => s.obrigatorio && pendente(s)));
  const prazo = prazoDeEnvio(r);
  return esperaCliente && !!prazo && prazo.getTime() < dataHoje.getTime();
}
