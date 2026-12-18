import { chaveCompetencia, parseCompetencia } from '@shared/dominio';

/**
 * D295 — destino único dos "Enviar" do cliente (Início, rotina e calendário): Documentos, aba Pedidos, na competência
 * certa. `competencia` aceita a chave ("2026-11"), o rótulo ("11/2026") ou um texto que termina no rótulo, como o título
 * de um prazo ("Enviar … — Simples Nacional / DAS 11/2026"). Sem competência reconhecida, abre na mais recente.
 */
export function linkEnviarDocumentos(empresaId: string, competencia?: string | null) {
  const achada = /(\d{4}-\d{2}|\d{2}\/\d{4})$/.exec(competencia?.trim() ?? '')?.[1];
  const ref = achada ? parseCompetencia(achada) : null;
  return `/empresas/${empresaId}/documentos?aba=pedidos${ref ? `&competencia=${chaveCompetencia(ref)}` : ''}`;
}
