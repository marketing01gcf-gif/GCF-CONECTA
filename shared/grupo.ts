/**
 * D314 — nas telas da equipe, o grupo empresarial aparece pelo número ("G54"); o nome completo fica ao passar o mouse
 * e na ficha do grupo. Grupo ainda sem número aparece pelo nome: nenhum número é inventado.
 * O cliente continua vendo só o nome do grupo dele (o número é interno).
 */
export interface GrupoComNumero {
  nome: string;
  numero?: number | null;
}

export const NUMERO_GRUPO_MAXIMO = 99_999;
export const MENSAGEM_NUMERO_GRUPO = `Número do grupo: use um número inteiro de 1 a ${NUMERO_GRUPO_MAXIMO} (ex.: 54).`;

/** "G54"; sem número, o nome do grupo. */
export const siglaGrupo = (g: GrupoComNumero): string => (g.numero ? `G${g.numero}` : g.nome);

/** "G54 · Grupo Exemplo"; sem número, só o nome. Para fichas e listas de escolha, onde o nome precisa aparecer. */
export const grupoPorExtenso = (g: GrupoComNumero): string => (g.numero ? `G${g.numero} · ${g.nome}` : g.nome);

/** Busca pelo número do grupo: "G54", "g 54", "g-54" ou "grupo 54" → "54" (texto, porque pode estar pela metade). */
export function numeroDoGrupoNaBusca(texto: string): string | null {
  const m = /^\s*g(?:rupo)?[\s.-]*0*(\d{1,5})\s*$/i.exec(texto);
  return m && Number(m[1]) > 0 ? m[1] : null;
}

/**
 * Coluna "grupo" da planilha: "G54", "Grupo 54" ou "54" dizem só o número; "G54 - Grupo Exemplo" diz o número e o nome;
 * qualquer outro texto é o nome.
 */
export function lerGrupoDaPlanilha(texto: string): { numero: number | null; nome: string | null } {
  const t = texto.trim();
  if (!t) return { numero: null, nome: null };
  const so = /^(?:g(?:rupo)?[\s.-]*)?0*([1-9]\d{0,4})$/i.exec(t);
  if (so) return { numero: Number(so[1]), nome: null };
  const ambos = /^g[\s.-]*0*([1-9]\d{0,4})\s*[-–—·:]\s*(\S.*)$/i.exec(t);
  if (ambos) return { numero: Number(ambos[1]), nome: ambos[2].trim() };
  return { numero: null, nome: t };
}
