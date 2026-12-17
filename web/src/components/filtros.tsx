import { useState, type ReactNode } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { useCelularDaGestao } from '../lib/celularDaGestao';
import { Botao, classeBotao, cx, Gaveta } from './ui';

/** Um filtro em uso: o texto da etiqueta e como tirá-lo. */
export interface FiltroEmUso {
  chave: string;
  rotulo: string;
  limpar: () => void;
}

/**
 * "Filtros em uso" (D268): cada filtro com ✕ e, no fim, "Limpar filtros". No celular da gestão (D337), a etiqueta inteira
 * é o alvo do toque.
 */
export function FiltrosEmUso({ filtros, limparTodos }: { filtros: FiltroEmUso[]; limparTodos: () => void }) {
  const celular = useCelularDaGestao();
  if (filtros.length === 0) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2" data-testid="filtros-em-uso">
      <span className={celular ? 'sr-only' : 'text-xs text-texto-secundario'}>Filtros em uso:</span>
      {filtros.map((x) =>
        celular ? (
          <button
            key={x.chave}
            type="button"
            onClick={x.limpar}
            aria-label={`Remover filtro: ${x.rotulo}`}
            // A área de toque passa 4 px da etiqueta para cada lado: 44 px no total, sem encostar na vizinha
            className="relative inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg border border-borda-forte bg-superficie py-1 pr-2 pl-3 text-left text-sm text-texto after:absolute after:-inset-1 after:content-['']"
            data-testid="filtro-em-uso"
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">{x.rotulo}</span>
            <X className="h-4 w-4 shrink-0 text-texto-secundario" aria-hidden />
          </button>
        ) : (
          <span key={x.chave} className="inline-flex items-center gap-1 rounded-md border border-borda-forte bg-superficie py-0.5 pr-0.5 pl-2.5 text-xs text-texto" data-testid="filtro-em-uso">
            {x.rotulo}
            <button type="button" className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-texto-secundario hover:bg-borda hover:text-texto" aria-label={`Remover filtro: ${x.rotulo}`} onClick={x.limpar}>
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </span>
        ),
      )}
      <Botao tamanho="sm" variante="fantasma" onClick={limparTodos} data-testid="limpar-filtros">
        Limpar filtros
      </Botao>
    </div>
  );
}

type Valores<F extends string> = Record<F, string>;

/**
 * D337 — filtros no celular da gestão: o botão "Filtros (n)" abre uma folha de baixo com todos os filtros da tela. O que a
 * pessoa escolhe ali é um rascunho: só vale no "Aplicar"; fechar a folha desiste. "Limpar" volta os campos ao padrão (`vazio`).
 */
export function FiltrosEmFolha<F extends string>({
  valores,
  vazio,
  ativos,
  aoAplicar,
  aoLado,
  className = 'mb-3',
  children,
}: {
  /** O que está valendo agora */
  valores: Valores<F>;
  /** Os campos sem nenhum filtro */
  vazio: Valores<F>;
  /** Quantos filtros estão em uso: o "(n)" do botão */
  ativos: number;
  aoAplicar: (escolhidos: Valores<F>) => void;
  /** O que divide a linha com o botão (a busca, a competência) */
  aoLado?: ReactNode;
  className?: string;
  children: (valores: Valores<F>, mudar: (mudancas: Partial<Valores<F>>) => void) => ReactNode;
}) {
  const [rascunho, setRascunho] = useState<Valores<F> | null>(null);
  const fechar = () => setRascunho(null);
  return (
    <div className={cx('flex items-center gap-2', className)}>
      {aoLado && <div className="min-w-0 flex-1">{aoLado}</div>}
      <button type="button" className={classeBotao('secundario', 'md', 'shrink-0')} aria-haspopup="dialog" aria-expanded={rascunho !== null} onClick={() => setRascunho(valores)} data-testid="botao-filtros">
        <SlidersHorizontal className="h-4 w-4" aria-hidden />
        <span>Filtros{ativos > 0 && <span data-testid="filtros-em-uso-contagem"> ({ativos})</span>}</span>
      </button>
      {rascunho && (
        <Gaveta aberto aoFechar={fechar} rotulo="Filtros" lado="baixo" testid="painel-filtros">
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              aoAplicar(rascunho);
              fechar();
            }}
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-borda py-1 pr-1.5 pl-4">
              <h2 className="titulo-secao">Filtros</h2>
              <button type="button" onClick={fechar} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-texto-secundario hover:bg-superficie-elevada hover:text-texto" aria-label="Fechar">
                <X className="h-5 w-5" aria-hidden />
              </button>
            </header>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3">{children(rascunho, (m) => setRascunho((atual) => ({ ...(atual ?? valores), ...m })))}</div>
            <footer className="flex shrink-0 gap-2 border-t border-borda px-4 py-3">
              <Botao variante="secundario" className="flex-1" onClick={() => setRascunho(vazio)} data-testid="limpar-folha">
                Limpar
              </Botao>
              <Botao type="submit" className="flex-1" data-testid="aplicar-filtros">
                Aplicar
              </Botao>
            </footer>
          </form>
        </Gaveta>
      )}
    </div>
  );
}

/** Um campo da folha, com o nome escrito em cima (no computador, quem diz o que é o campo é a primeira opção dele). */
export function ItemDaFolha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-texto">{rotulo}</span>
      {children}
    </label>
  );
}
