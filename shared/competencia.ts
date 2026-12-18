/**
 * D315 — situação de uma competência, calculada pelas rotinas dela (só para a equipe; o cliente nunca vê).
 * A ordem da regra importa: competência toda concluída é "Fechada" mesmo que tenha atrasado no caminho; havendo rotina
 * fora do prazo, é "Atrasada"; sem atraso, "Em andamento" quando o escritório já começou alguma rotina; senão, "Aberta".
 */
export const SITUACOES_COMPETENCIA = ['ABERTA', 'EM_ANDAMENTO', 'ATRASADA', 'FECHADA'] as const;
export type SituacaoCompetencia = (typeof SITUACOES_COMPETENCIA)[number];

export const ROTULO_SITUACAO_COMPETENCIA: Record<SituacaoCompetencia, string> = {
  ABERTA: 'Aberta',
  EM_ANDAMENTO: 'Em andamento',
  ATRASADA: 'Atrasada',
  FECHADA: 'Fechada',
};

export const DESCRICAO_SITUACAO_COMPETENCIA: Record<SituacaoCompetencia, string> = {
  ABERTA: 'nenhuma rotina começou',
  EM_ANDAMENTO: 'há rotinas em execução, todas no prazo',
  ATRASADA: 'há rotina fora do prazo',
  FECHADA: 'todas as rotinas com guia disponível',
};

/** D355 — valor de `?competencia=` para "todas as competências": o Painel que os números de atalho abrem. */
export const TODAS_COMPETENCIAS = 'todas';

export function situacaoCompetencia(n: { total: number; concluidas: number; atrasadas: number; iniciadas: number }): SituacaoCompetencia {
  if (n.total > 0 && n.concluidas >= n.total) return 'FECHADA';
  if (n.atrasadas > 0) return 'ATRASADA';
  return n.iniciadas > 0 || n.concluidas > 0 ? 'EM_ANDAMENTO' : 'ABERTA';
}
