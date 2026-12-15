import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cx, Dica } from './ui';

/** Cores dos cartões de indicador, pelo significado. `concluido` usa o verde-água de apoio com o número em verde. */
const ESTILOS = {
  vermelho: { faixa: 'faixa-perigo', numero: 'text-perigo' },
  ambar: { faixa: 'faixa-atencao', numero: 'text-atencao' },
  azul: { faixa: 'faixa-info', numero: 'text-info' },
  indigo: { faixa: 'faixa-andamento', numero: 'text-andamento' },
  verde: { faixa: 'faixa-sucesso', numero: 'text-sucesso' },
  concluido: { faixa: 'faixa-apoio', numero: 'text-sucesso' },
  cinza: { faixa: 'faixa-neutra', numero: 'text-texto' },
} as const;
export type CorIndicador = keyof typeof ESTILOS;

/**
 * D310 — cartão de indicador, o mesmo em todas as áreas (visual do GCF Processos): faixa de 3 px à esquerda e fundo
 * levemente tingido da mesma cor, rótulo em maiúsculas pequenas, número grande e uma linha curta de apoio.
 * Com zero, o cartão fica neutro: só tem cor o que tem algo a mostrar.
 * Vira botão (filtro) com `aoClicar`, link com `para` ou só informação. `ajuda` é a explicação longa, no "i".
 */
export function CartaoIndicador({
  rotulo,
  valor,
  apoio,
  cor,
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
  ativo?: boolean;
  aoClicar?: () => void;
  para?: string;
  ajuda?: string;
  testid?: string;
}) {
  const zero = valor === 0;
  const estilo = ESTILOS[zero ? 'cinza' : cor];
  const classe = cx(
    'cartao-indicador flex h-full w-full min-w-0 flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-[border-color,box-shadow] duration-150 sm:px-4',
    estilo.faixa,
    ajuda && 'pr-10 sm:pr-10',
    ativo ? 'border-destaque ring-2 ring-destaque/50' : 'border-borda',
    (aoClicar || para) && 'hover:border-borda-campo',
  );
  const conteudo = (
    <>
      <span className={cx('rotulo [overflow-wrap:anywhere]', cor === 'concluido' && !zero && 'text-texto-dado')}>{rotulo}</span>
      <span className={cx('mt-0.5 block text-2xl leading-8 font-semibold', zero ? 'text-texto-secundario' : estilo.numero)} data-testid="valor-contador">
        {valor}
      </span>
      {apoio && <span className={cx('block text-xs', cor === 'concluido' && !zero ? 'text-texto-dado' : 'text-texto-secundario')}>{apoio}</span>}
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
