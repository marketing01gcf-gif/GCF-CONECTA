import { useEffect, useId, useRef, useState } from 'react';
import { Check, Moon, Sun, SunMoon } from 'lucide-react';
import { OPCOES_TEMA, useTema, type EscolhaTema } from '../lib/preferenciaTema';
import { cx } from './ui';

const ICONE: Record<EscolhaTema, typeof Sun> = { claro: Sun, escuro: Moon, automatico: SunMoon };
const rotuloDe = (e: EscolhaTema) => OPCOES_TEMA.find((o) => o.valor === e)?.rotulo ?? '';

/**
 * Ajustes do supervisor, item 9 — botão de tema no cabeçalho (ícone de sol, lua ou os dois no Automático), com as três
 * opções num menu. No celular o cabeçalho não tem o botão: as mesmas opções ficam no "Menu" da barra inferior.
 */
export function SeletorTema({ className }: { className?: string }) {
  const { escolha, escolher } = useTema();
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const Icone = ICONE[escolha];

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent | TouchEvent) => ref.current && !ref.current.contains(e.target as Node) && setAberto(false);
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setAberto(false);
      ref.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus();
    };
    document.addEventListener('mousedown', fora);
    document.addEventListener('touchstart', fora);
    document.addEventListener('keydown', tecla);
    setTimeout(() => ref.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')?.focus(), 0);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('touchstart', fora);
      document.removeEventListener('keydown', tecla);
    };
  }, [aberto]);

  return (
    <div ref={ref} className={cx('relative', className)}>
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        className="relative inline-flex items-center justify-center rounded-lg p-2 text-texto-secundario hover:bg-superficie-elevada"
        aria-label={`Tema: ${rotuloDe(escolha)}. Mudar tema`}
        title="Tema claro ou escuro"
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={id}
        data-testid="seletor-tema"
      >
        <Icone className="h-5 w-5" aria-hidden />
      </button>
      {aberto && (
        <div id={id} role="menu" aria-label="Tema" className="absolute right-0 z-40 mt-1 w-44 rounded-xl border border-borda-forte bg-superficie p-1 shadow-lg shadow-black/40">
          {OPCOES_TEMA.map((o) => {
            const I = ICONE[o.valor];
            return (
              <button
                key={o.valor}
                type="button"
                role="menuitemradio"
                aria-checked={escolha === o.valor}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-texto hover:bg-superficie-elevada"
                onClick={() => {
                  escolher(o.valor);
                  setAberto(false);
                }}
                data-testid={`tema-${o.valor}`}
              >
                <I className="h-4 w-4 text-texto-secundario" aria-hidden />
                <span className="flex-1">{o.rotulo}</span>
                {escolha === o.valor && <Check className="h-4 w-4 text-destaque" aria-hidden />}
              </button>
            );
          })}
          <p className="px-3 pt-1 pb-1.5 text-xs text-texto-terciario">Automático segue o tema do aparelho.</p>
        </div>
      )}
    </div>
  );
}

/** As três opções lado a lado, para o "Menu" do celular (folha que sobe de baixo). */
export function OpcoesTema() {
  const { escolha, escolher } = useTema();
  return (
    <div className="px-5 py-3" data-testid="opcoes-tema">
      <p className="mb-2 text-xs font-semibold tracking-wide text-texto-secundario uppercase" id="rotulo-opcoes-tema">
        Tema
      </p>
      <div role="radiogroup" aria-labelledby="rotulo-opcoes-tema" className="grid grid-cols-3 gap-1 rounded-xl border border-borda bg-fundo p-1">
        {OPCOES_TEMA.map((o) => {
          const I = ICONE[o.valor];
          const marcado = escolha === o.valor;
          return (
            <button
              key={o.valor}
              type="button"
              role="radio"
              aria-checked={marcado}
              onClick={() => escolher(o.valor)}
              className={cx(
                'flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium',
                marcado ? 'bg-destaque-suave text-destaque' : 'text-texto-secundario hover:bg-superficie-elevada hover:text-texto',
              )}
              data-testid={`opcao-tema-${o.valor}`}
            >
              <I className="h-4 w-4 shrink-0" aria-hidden />
              {o.rotulo}
            </button>
          );
        })}
      </div>
    </div>
  );
}
