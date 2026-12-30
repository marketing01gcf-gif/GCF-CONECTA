/**
 * D563 — as duas datas da rotina (T.I., 30/12/2026).
 *
 * O "prazo legal" é o vencimento da rotina (`vencimentoFiscal`, a data da lei). A guia traz a data dela, que pode ser outra:
 * guia emitida com outro vencimento, ou atualizada com juros. A equipe vê as duas; sem guia publicada, só o prazo legal.
 *
 * Só o que se lê muda: a ordem das listas, "Atrasadas", "Vencem hoje" e os lembretes continuam como eram.
 */
import { guiaComPagamento } from './guias';

type DataIso = string | Date | null | undefined;

export interface GuiaDaRotina {
  tipo: string;
  vencimento: DataIso;
  /** null = ainda guardada ou à espera da conferência (o cliente não vê); sem o campo, quem chama já filtrou */
  disponibilizadaEm?: DataIso;
  canceladaEm?: DataIso;
  substituidaEm?: DataIso;
  pagamentoStatus?: string | null;
  /** A lista do cliente manda só o sim ou não da substituição, e o pagamento num objeto */
  substituida?: boolean;
  pagamento?: { status: string } | null;
}

export interface DuasDatas {
  /** Vencimento da guia publicada, em "AAAA-MM-DD"; null = a rotina ainda não tem guia com data */
  guia: string | null;
  /** Vencimento da rotina (a data da lei), em "AAAA-MM-DD" */
  prazoLegal: string | null;
}

const dia = (d: DataIso) => (d ? (typeof d === 'string' ? d : d.toISOString()).slice(0, 10) : null);

/**
 * A data de guia que vale para a rotina. Conta só a guia que o cliente vê: publicada, não cancelada nem substituída, com
 * vencimento. Com mais de uma (a complementar, D347), a mais próxima ainda sem pagamento informado; se todas já têm
 * pagamento, a mais recente.
 */
export function vencimentoDaGuia(entregas: readonly GuiaDaRotina[]): string | null {
  const guias = entregas.filter((e) => e.tipo === 'GUIA' && e.disponibilizadaEm !== null && !e.canceladaEm && !e.substituidaEm && !e.substituida && !!dia(e.vencimento));
  const datas = (lista: readonly GuiaDaRotina[]) => lista.map((e) => dia(e.vencimento)!).sort();
  const semPagamento = guias.filter((e) => !guiaComPagamento({ tipo: e.tipo, pagamentoStatus: e.pagamentoStatus ?? e.pagamento?.status }));
  return datas(semPagamento)[0] ?? datas(guias).at(-1) ?? null;
}

export const duasDatas = (rotina: { vencimentoFiscal: DataIso }, entregas: readonly GuiaDaRotina[]): DuasDatas => ({
  guia: vencimentoDaGuia(entregas),
  prazoLegal: dia(rotina.vencimentoFiscal),
});

/**
 * Para a equipe: "guia vence 24/12 · prazo legal 21/12". Sem guia, só "prazo legal 21/12"; rotina sem data, só a da guia.
 * `formatar` recebe "AAAA-MM-DD" e devolve a data do jeito da tela.
 */
export function datasParaEquipe(d: DuasDatas, formatar: (iso: string) => string): string {
  return [d.guia && `guia vence ${formatar(d.guia)}`, d.prazoLegal && `prazo legal ${formatar(d.prazoLegal)}`].filter(Boolean).join(' · ');
}
