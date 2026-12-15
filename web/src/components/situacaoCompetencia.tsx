import { CircleCheck, CircleDashed, CirclePlay, TriangleAlert } from 'lucide-react';
import { DESCRICAO_SITUACAO_COMPETENCIA, ROTULO_SITUACAO_COMPETENCIA, SITUACOES_COMPETENCIA, type SituacaoCompetencia } from '@shared/competencia';
import { chave } from '../lib/competencias';
import { Badge, cx, type CorBadge } from './ui';

/**
 * D315 — cada situação de competência tem cor, ícone e texto próprios: aberta (azul), em andamento (âmbar), atrasada
 * (vermelho) e fechada (verde). A cor nunca vai sozinha.
 */
export const ESTILO_SITUACAO_COMPETENCIA: Record<SituacaoCompetencia, { cor: CorBadge; Icone: typeof CircleCheck; barra: string; borda: string }> = {
  ABERTA: { cor: 'azul', Icone: CircleDashed, barra: 'bg-info-solido', borda: 'border-l-info-solido' },
  EM_ANDAMENTO: { cor: 'ambar', Icone: CirclePlay, barra: 'bg-atencao-faixa', borda: 'border-l-atencao-faixa' },
  ATRASADA: { cor: 'vermelho', Icone: TriangleAlert, barra: 'bg-perigo-solido', borda: 'border-l-perigo-solido' },
  FECHADA: { cor: 'verde', Icone: CircleCheck, barra: 'bg-sucesso-solido', borda: 'border-l-sucesso-solido' },
};

export function SeloSituacaoCompetencia({ situacao, className }: { situacao: SituacaoCompetencia; className?: string }) {
  const { cor, Icone } = ESTILO_SITUACAO_COMPETENCIA[situacao];
  return (
    <Badge cor={cor} titulo={DESCRICAO_SITUACAO_COMPETENCIA[situacao]} className={cx('py-0.5 font-semibold', className)}>
      <Icone aria-hidden />
      <span data-testid="situacao-competencia">{ROTULO_SITUACAO_COMPETENCIA[situacao]}</span>
    </Badge>
  );
}

/** Legenda das quatro situações, ao lado de onde as cores aparecem. */
export function LegendaSituacaoCompetencia() {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-texto-secundario" aria-label="Legenda das situações" data-testid="legenda-competencias">
      {SITUACOES_COMPETENCIA.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5">
          <SeloSituacaoCompetencia situacao={s} />
          {DESCRICAO_SITUACAO_COMPETENCIA[s]}
        </li>
      ))}
    </ul>
  );
}

/** Opções de um seletor de competência: "11/2026 · Em andamento" (na lista do navegador só dá para escrever, não colorir). */
export function OpcoesCompetencia({ lista }: { lista?: { ano: number; mes: number; rotulo: string; situacao?: SituacaoCompetencia }[] }) {
  return (
    <>
      {(lista ?? []).map((c) => (
        <option key={chave(c)} value={chave(c)}>
          {c.rotulo}
          {c.situacao && ` · ${ROTULO_SITUACAO_COMPETENCIA[c.situacao]}`}
        </option>
      ))}
    </>
  );
}
