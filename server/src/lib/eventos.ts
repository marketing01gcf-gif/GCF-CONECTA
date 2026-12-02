/**
 * Barramento de eventos de domínio (ponto de extensão para integrações).
 *
 * Os serviços EMITEM eventos somente depois que a operação foi gravada (após o
 * commit). Integrações futuras — webhooks, WhatsApp, sincronização com o sistema
 * contábil, BI — apenas ASSINAM eventos, sem tocar nas regras de negócio.
 *
 * Exemplo:
 *   assinar('entrega.publicada', async (e) => { await enviarWebhook(e) });
 *
 * Ouvintes rodam de forma assíncrona e isolada: uma falha num ouvinte é registrada
 * em log e não afeta a requisição do usuário nem os demais ouvintes.
 */
export interface EventosDominio {
  'competencia.aberta': { competenciaId: string; ano: number; mes: number; criadas: number };
  'rotina.statusAlterado': { rotinaId: string; empresaId: string; de: string; para: string; ator: 'INTERNO' | 'SISTEMA' | 'CLIENTE'; usuarioId: string | null };
  'documento.enviado': { solicitacaoId: string; arquivoId: string; empresaId: string; rotinaId: string; avulso: boolean };
  'documento.analisado': { solicitacaoId: string; empresaId: string; rotinaId: string; resultado: 'ACEITO' | 'COMPLEMENTO_SOLICITADO' };
  'entrega.publicada': { entregaId: string; rotinaId: string; empresaId: string; tipo: string; valorCentavos: number | null };
  'entrega.cancelada': { entregaId: string; rotinaId: string; empresaId: string; motivo: string };
  /** Entrega identificada/preparada, ainda NÃO visível ao cliente ("pronta para envio") */
  'entrega.preparada': { entregaId: string; rotinaId: string; empresaId: string; tipo: string; origem: string };
  /** Entrega "pronta para envio" passou a ser visível ao cliente */
  'entrega.disponibilizada': { entregaId: string; rotinaId: string; empresaId: string; tipo: string; automatico: boolean };
  'entrega.recebimentoConfirmado': { rotinaId: string; empresaId: string; usuarioId: string };
  'empresa.importada': { criadas: number; atualizadas: number; origem: string };
  /** Situação informada pelo gestor atual importada (planilha hoje; API no futuro) */
  'demandas.importadas': { atualizadas: number; conferencia: number; origem: string };
  /** Lote de documentos concluído (tela, ZIP ou, no futuro, agente local/Domínio) */
  'lote.concluido': { loteId: string; total: number; identificados: number; conferencia: number; duplicados: number };
  /** Cliente informou o pagamento de uma guia */
  'pagamento.informado': { entregaId: string; rotinaId: string; empresaId: string; comprovante: boolean };
  /** Equipe conferiu, confirmou ou recusou a informação de pagamento */
  'pagamento.atualizado': { entregaId: string; rotinaId: string; empresaId: string; de: string; para: string };
  'pedido.novaGuia': { pedidoId: string; entregaId: string; rotinaId: string; empresaId: string };
  'divergencia.aberta': { divergenciaId: string; rotinaId: string; empresaId: string; tipo: string; gravidade: string };
  'divergencia.resolvida': { divergenciaId: string; rotinaId: string; empresaId: string; tipo: string; resolucao: 'MANUAL' | 'AUTOMATICA' };
}

export type NomeEvento = keyof EventosDominio;
type Ouvinte<K extends NomeEvento> = (dados: EventosDominio[K] & { ocorridoEm: Date }) => void | Promise<void>;

const ouvintes = new Map<NomeEvento, Set<Ouvinte<NomeEvento>>>();

/** Registra um ouvinte; retorna a função para cancelar a assinatura. */
export function assinar<K extends NomeEvento>(evento: K, ouvinte: Ouvinte<K>): () => void {
  const lista = ouvintes.get(evento) ?? new Set();
  lista.add(ouvinte as Ouvinte<NomeEvento>);
  ouvintes.set(evento, lista);
  return () => lista.delete(ouvinte as Ouvinte<NomeEvento>);
}

/** Emite o evento para todos os ouvintes (não bloqueia; nunca lança erro). */
export function emitir<K extends NomeEvento>(evento: K, dados: EventosDominio[K]): void {
  const lista = ouvintes.get(evento);
  if (!lista?.size) return;
  const carga = { ...dados, ocorridoEm: new Date() };
  for (const o of lista) {
    queueMicrotask(() => {
      Promise.resolve()
        .then(() => o(carga))
        .catch((err) => console.error(`[eventos] ouvinte de "${evento}" falhou`, err));
    });
  }
}
