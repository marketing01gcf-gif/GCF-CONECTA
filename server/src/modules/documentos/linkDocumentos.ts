import { chaveCompetencia, type CompetenciaRef } from '../../../../shared/dominio';

/**
 * D403 (A-15) — destino dos avisos de documento ao cliente: Documentos, aba Pedidos, na competência do pedido. Sem a
 * competência, a tela abria na mais recente e o cliente não via o que foi pedido. Mesmo endereço dos botões "Enviar" da
 * tela (`web/src/lib/linkDocumentos.ts`, D295).
 */
export const linkPedidosDoCliente = (empresaId: string, competencia: CompetenciaRef) =>
  `/empresas/${empresaId}/documentos?aba=pedidos&competencia=${chaveCompetencia(competencia)}`;
