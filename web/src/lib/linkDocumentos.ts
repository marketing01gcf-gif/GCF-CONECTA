/** id do bloco "Documentos pedidos pela equipe", no Início. */
export const ID_DOCUMENTOS_PEDIDOS = 'documentos-pedidos';

/**
 * D295, D524 — destino único dos "Enviar" do cliente (rotina, calendário e avisos): o bloco "Documentos pedidos pela
 * equipe" do Início, que mostra os pedidos de todas as competências.
 */
export const linkEnviarDocumentos = (empresaId: string) => `/empresas/${empresaId}#${ID_DOCUMENTOS_PEDIDOS}`;
