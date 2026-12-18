// Etapa real de uma rotina (Bloco 2.5) — FUNÇÃO ÚNICA usada no painel, no calendário e nos dashboards.
//
// O status da máquina de estados (Programado → … → Recebimento confirmado) continua existindo.
// A etapa real olha o PROCESSO verificável, a partir das entregas:
//   apuração não identificada → documento pronto (aguardando envio) → enviado → visualizado
//   → recebido → pagamento pendente → pago
//
// Regras:
// - entregas canceladas e guias substituídas não contam;
// - "enviado" = ao menos uma entrega disponibilizada ao cliente;
// - download conta como "visualizado" (quem baixou viu), mas NÃO é confirmação de recebimento;
// - "recebido" = o cliente confirmou o recebimento (status RECEBIMENTO_CONFIRMADO);
// - pagamento só entra quando há guia válida com status de pagamento informado na entrada:
//   todas as guias com pagamento informado (ou além) → "pago"; recebida e sem pagamento → "pagamento pendente".

export const ETAPAS = [
  'APURACAO_NAO_IDENTIFICADA',
  'DOCUMENTO_PRONTO',
  'ENVIADO',
  'VISUALIZADO',
  'RECEBIDO',
  'PAGAMENTO_PENDENTE',
  'PAGO',
] as const;
export type Etapa = (typeof ETAPAS)[number];

export const ROTULO_ETAPA: Record<Etapa, string> = {
  APURACAO_NAO_IDENTIFICADA: 'Apuração não identificada',
  DOCUMENTO_PRONTO: 'Documento pronto (aguardando envio)',
  ENVIADO: 'Enviado',
  VISUALIZADO: 'Visualizado',
  RECEBIDO: 'Recebimento confirmado',
  PAGAMENTO_PENDENTE: 'Pagamento pendente',
  PAGO: 'Pago',
};

/** O cliente não vê a preparação interna: antes do envio, tudo é "Em preparação". */
export type EtapaCliente = 'EM_PREPARACAO' | 'ENVIADO' | 'VISUALIZADO' | 'RECEBIDO' | 'PAGAMENTO_PENDENTE' | 'PAGO';

export const ROTULO_ETAPA_CLIENTE: Record<EtapaCliente, string> = {
  EM_PREPARACAO: 'Em preparação',
  ENVIADO: 'Disponível para você',
  VISUALIZADO: 'Visualizado',
  RECEBIDO: 'Recebimento confirmado',
  PAGAMENTO_PENDENTE: 'Pagamento pendente',
  PAGO: 'Pago',
};

export function etapaParaCliente(e: Etapa): EtapaCliente {
  return e === 'APURACAO_NAO_IDENTIFICADA' || e === 'DOCUMENTO_PRONTO' ? 'EM_PREPARACAO' : e;
}

/** Status de pagamento considerados "informados" (Bloco 5). */
const PAGAMENTO_INFORMADO = ['INFORMADO', 'COMPROVANTE_ANEXADO', 'CONFERIDO', 'CONFIRMADO'];

type Data = Date | string | null | undefined;

export interface EntregaParaEtapa {
  tipo: string;
  disponibilizadaEm: Data;
  visualizadaEm?: Data;
  baixadaEm?: Data;
  canceladaEm?: Data;
  substituidaEm?: Data;
  /** Presente a partir do Bloco 5 (somente guias) */
  pagamentoStatus?: string | null;
}

export interface EntradaEtapa {
  /** Status da rotina (máquina de estados) */
  status: string;
  entregas: EntregaParaEtapa[];
}

export function etapaReal(r: EntradaEtapa): Etapa {
  const validas = r.entregas.filter((e) => !e.canceladaEm && !e.substituidaEm);
  const enviadas = validas.filter((e) => !!e.disponibilizadaEm);
  if (enviadas.length === 0) return validas.length > 0 ? 'DOCUMENTO_PRONTO' : 'APURACAO_NAO_IDENTIFICADA';

  const guias = enviadas.filter((e) => e.tipo === 'GUIA' && e.pagamentoStatus !== undefined);
  if (guias.length > 0 && guias.every((g) => PAGAMENTO_INFORMADO.includes(g.pagamentoStatus ?? ''))) return 'PAGO';
  if (r.status === 'RECEBIMENTO_CONFIRMADO') return guias.length > 0 ? 'PAGAMENTO_PENDENTE' : 'RECEBIDO';
  if (enviadas.some((e) => !!e.visualizadaEm || !!e.baixadaEm)) return 'VISUALIZADO';
  return 'ENVIADO';
}
