import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Calculator, CircleCheck, Clock, FileText, Layers, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cx, Dica } from './ui';

/** Cor do ícone do cartão de indicador, pelo significado. O número é sempre na cor do texto: a cor fica só no detalhe. */
const ESTILOS = {
  vermelho: 'faixa-perigo',
  ambar: 'faixa-atencao',
  azul: 'faixa-info',
  indigo: 'faixa-andamento',
  verde: 'faixa-sucesso',
  concluido: 'faixa-sucesso',
  cinza: 'faixa-neutra',
} as const;
export type CorIndicador = keyof typeof ESTILOS;

/** Ícone de cada significado, quando a tela não escolhe outro */
const ICONES: Record<CorIndicador, LucideIcon> = { vermelho: TriangleAlert, ambar: Clock, azul: FileText, indigo: Calculator, verde: CircleCheck, concluido: CircleCheck, cinza: Layers };

/** D336 — o lugar dos indicadores enquanto carregam, com a altura dos cartões: a tela não pula quando os números chegam. */
export function EsqueletoIndicadores({ n, className = 'grid grid-cols-2 gap-2 md:grid-cols-3' }: { n: number; className?: string }) {
  return (
    <div role="status" aria-busy="true" className={className} data-testid="carregando">
      <span className="sr-only">Carregando...</span>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="cartao-indicador faixa-neutra flex h-[7.5rem] flex-col justify-between border border-borda p-3.5 sm:p-4" aria-hidden>
          <div className="esqueleto h-3 w-2/3" />
          <div className="esqueleto h-6 w-1/4" />
          <div className="esqueleto h-2.5 w-1/2" />
        </div>
      ))}
    </div>
  );
}

/**
 * D310/D523 — cartão de indicador, o mesmo em todas as áreas: ícone na cor do significado ao lado do nome, número grande
 * e uma linha curta de apoio. A grade em volta vira a bandeja cinza (index.css).
 * Com zero, o ícone também fica neutro: só tem cor o que tem algo a mostrar.
 * Vira botão (filtro) com `aoClicar`, link com `para` ou só informação. `ajuda` é a explicação longa, no "i".
 */
export function CartaoIndicador({
  rotulo,
  valor,
  apoio,
  cor,
  icone,
  ativo,
  aoClicar,
  para,
  ajuda,
  testid,
}: {
  rotulo: ReactNode;
  valor: number | string;
  apoio?: ReactNode;
  cor: CorIndicador;
  icone?: LucideIcon;
  ativo?: boolean;
  aoClicar?: () => void;
  para?: string;
  ajuda?: string;
  testid?: string;
}) {
  const zero = valor === 0;
  const Icone = icone ?? ICONES[cor];
  const classe = cx(
    'cartao-indicador flex h-full w-full min-w-0 flex-col items-start border p-3.5 text-left transition-[border-color,box-shadow] duration-150 sm:p-4',
    ESTILOS[zero ? 'cinza' : cor],
    ajuda && 'pr-10 sm:pr-10',
    ativo ? 'border-destaque-texto ring-2 ring-foco/40' : 'border-borda',
    (aoClicar || para) && 'hover:border-borda-forte hover:shadow-md',
  );
  const conteudo = (
    <>
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="icone-quadro" aria-hidden>
          <Icone className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 text-[0.8125rem] leading-4 font-medium text-texto-secundario [overflow-wrap:anywhere]">{rotulo}</span>
      </span>
      <span className={cx('numero-grande mt-auto block pt-3', zero ? 'text-texto-secundario' : 'text-texto')} data-testid="valor-contador">
        {valor}
      </span>
      {apoio && <span className="block text-xs text-texto-secundario">{apoio}</span>}
    </>
  );
  const cartao = para ? (
    <Link to={para} className={classe} data-testid={testid}>
      {conteudo}
    </Link>
  ) : aoClicar ? (
    <button type="button" onClick={aoClicar} aria-pressed={!!ativo} className={classe} data-testid={testid}>
      {conteudo}
    </button>
  ) : (
    <div className={classe} data-testid={testid}>
      {conteudo}
    </div>
  );
  if (!ajuda) return cartao;
  return (
    <div className="relative min-w-0">
      {cartao}
      <Dica texto={ajuda} rotulo="Sobre este número" className="absolute top-1 right-1 text-texto-secundario" />
    </div>
  );
}
