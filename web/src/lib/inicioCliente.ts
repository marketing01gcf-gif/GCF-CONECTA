import { useQuery } from '@tanstack/react-query';
import { chaveCompetencia, parseCompetencia } from '@shared/dominio';
import type { FiltroRotinasCliente } from '@shared/inicioCliente';
import { api, qs } from './api';
import type { Dashboard } from './tiposRotinas';

/**
 * Consulta e endereços do Início do cliente. As contas e os recortes (o que entra em cada cartão e em cada lista) ficam
 * em shared/inicioCliente.ts.
 */

/**
 * O painel do cliente. A chave segue a convenção [área, recurso, empresaId, ...]: ao trocar de empresa, a resposta da
 * anterior sai do cache (isolamento). Sem `competencia`, o servidor usa a mais recente com rotinas; guias para pagar,
 * prazos e pedidos de nova guia não dependem da competência.
 */
export function useDashboardCliente(empresaId: string, competencia?: string, ativa = true) {
  return useQuery({
    queryKey: ['cliente', 'dashboard', empresaId, competencia],
    queryFn: () => api.get<Dashboard>(`/cliente/empresas/${empresaId}/dashboard${qs({ competencia })}`),
    enabled: ativa,
    // D526 — a barra de andamento acompanha a equipe com a tela aberta
    refetchInterval: 60_000,
  });
}

/** ?competencia= do endereço: "2026-11" ou "11/2026" → "2026-11". Vazio ou inválido → undefined (a mais recente). */
export function lerCompetencia(valor: string | null | undefined): string | undefined {
  const c = valor ? parseCompetencia(valor.trim()) : null;
  return c ? chaveCompetencia(c) : undefined;
}

/** Valor de ?filtro= que mostra só as guias para pagar, na aba Guias de Documentos. */
export const FILTRO_GUIAS_PARA_PAGAR = 'pagar';

/** id do bloco "Próximos prazos" (âncora do cartão do Início no Calendário). */
export const ID_PROXIMOS_PRAZOS = 'proximos-prazos';

export const urlInicioCliente = (empresaId: string, competencia?: string | null) => `/empresas/${empresaId}${qs({ competencia })}`;
export const urlRotinaCliente = (empresaId: string, rotinaId: string) => `/empresas/${empresaId}/rotinas/${rotinaId}`;
/** Lista de rotinas ('todas' fica fora do endereço). */
export const urlRotinasCliente = (empresaId: string, filtro: FiltroRotinasCliente = 'todas', competencia?: string | null) =>
  `/empresas/${empresaId}/rotinas${qs({ competencia, filtro: filtro === 'todas' ? undefined : filtro })}`;
export const urlGuiasDocumentos = (empresaId: string) => `/empresas/${empresaId}/documentos?aba=guias`;
export const urlGuiasParaPagar = (empresaId: string) => `${urlGuiasDocumentos(empresaId)}&filtro=${FILTRO_GUIAS_PARA_PAGAR}`;
/** D524 — o que o cliente já mandou ao escritório */
export const urlMeusEnvios = (empresaId: string, competencia?: string | null) => `/empresas/${empresaId}/envios${qs({ competencia })}`;
export const urlProximosPrazos = (empresaId: string) => `/empresas/${empresaId}/calendario#${ID_PROXIMOS_PRAZOS}`;
