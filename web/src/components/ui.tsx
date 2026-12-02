import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, TriangleAlert, X } from 'lucide-react';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

// ─────────── Botão ───────────
type Variante = 'primario' | 'secundario' | 'perigo' | 'fantasma' | 'sucesso';
const VARIANTES: Record<Variante, string> = {
  primario: 'bg-destaque text-sobre-destaque hover:bg-destaque-hover',
  secundario: 'bg-superficie-elevada text-texto border border-borda-forte hover:bg-borda',
  perigo: 'bg-perigo-solido text-sobre-destaque hover:brightness-110',
  sucesso: 'bg-sucesso-solido text-sobre-destaque hover:brightness-110',
  fantasma: 'text-texto-secundario hover:bg-superficie-elevada hover:text-texto',
};

export function Botao({
  variante = 'primario',
  tamanho = 'md',
  carregando,
  icone,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante; tamanho?: 'sm' | 'md' | 'lg'; carregando?: boolean; icone?: ReactNode }) {
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || carregando}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        tamanho === 'sm' ? 'px-2.5 py-1.5 text-xs' : tamanho === 'lg' ? 'px-5 py-3 text-base' : 'px-4 py-2 text-sm',
        VARIANTES[variante],
        className,
      )}
    >
      {carregando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icone}
      {children}
    </button>
  );
}

// ─────────── Campos ───────────
interface BaseCampo {
  rotulo?: ReactNode;
  erro?: string | null;
  ajuda?: ReactNode;
  obrigatorio?: boolean;
}

function Rotulo({ htmlFor, children, obrigatorio }: { htmlFor: string; children: ReactNode; obrigatorio?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-texto">
      {children}
      {obrigatorio && <span className="ml-0.5 text-perigo">*</span>}
    </label>
  );
}

function Rodape({ id, erro, ajuda }: { id: string; erro?: string | null; ajuda?: ReactNode }) {
  if (erro) return <p id={`${id}-erro`} className="mt-1 text-xs text-perigo">{erro}</p>;
  if (ajuda) return <p className="mt-1 text-xs text-texto-secundario">{ajuda}</p>;
  return null;
}

export function Campo({ rotulo, erro, ajuda, obrigatorio, id, className, ...props }: InputHTMLAttributes<HTMLInputElement> & BaseCampo) {
  const gerado = useId();
  const cid = id ?? gerado;
  return (
    <div className={className}>
      {rotulo && <Rotulo htmlFor={cid} obrigatorio={obrigatorio}>{rotulo}</Rotulo>}
      <input id={cid} aria-invalid={!!erro} aria-describedby={erro ? `${cid}-erro` : undefined} className="campo-input" required={obrigatorio} {...props} />
      <Rodape id={cid} erro={erro} ajuda={ajuda} />
    </div>
  );
}

export function CampoSelect({ rotulo, erro, ajuda, obrigatorio, id, className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & BaseCampo) {
  const gerado = useId();
  const cid = id ?? gerado;
  return (
    <div className={className}>
      {rotulo && <Rotulo htmlFor={cid} obrigatorio={obrigatorio}>{rotulo}</Rotulo>}
      <select id={cid} aria-invalid={!!erro} className="campo-input pr-8" required={obrigatorio} {...props}>
        {children}
      </select>
      <Rodape id={cid} erro={erro} ajuda={ajuda} />
    </div>
  );
}

export function CampoTexto({ rotulo, erro, ajuda, obrigatorio, id, className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & BaseCampo) {
  const gerado = useId();
  const cid = id ?? gerado;
  return (
    <div className={className}>
      {rotulo && <Rotulo htmlFor={cid} obrigatorio={obrigatorio}>{rotulo}</Rotulo>}
      <textarea id={cid} aria-invalid={!!erro} rows={3} className="campo-input" required={obrigatorio} {...props} />
      <Rodape id={cid} erro={erro} ajuda={ajuda} />
    </div>
  );
}

export function Checkbox({ rotulo, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { rotulo: ReactNode }) {
  return (
    <label className={cx('inline-flex items-start gap-2 text-sm text-texto', className)}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-borda-forte accent-destaque focus:ring-destaque" {...props} />
      <span>{rotulo}</span>
    </label>
  );
}

// ─────────── Estrutura ───────────
export function Cartao({ titulo, acoes, children, className, semPadding }: { titulo?: ReactNode; acoes?: ReactNode; children: ReactNode; className?: string; semPadding?: boolean }) {
  return (
    <section className={cx('rounded-xl border border-borda bg-superficie shadow-xs', className)}>
      {(titulo || acoes) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-3">
          {typeof titulo === 'string' ? <h2 className="text-base font-semibold text-texto">{titulo}</h2> : titulo}
          {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
        </header>
      )}
      <div className={semPadding ? '' : 'p-4'}>{children}</div>
    </section>
  );
}

export function CabecalhoPagina({ titulo, subtitulo, acoes, voltar }: { titulo: ReactNode; subtitulo?: ReactNode; acoes?: ReactNode; voltar?: ReactNode }) {
  return (
    <div className="mb-5">
      {voltar && <div className="mb-2">{voltar}</div>}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-texto sm:text-2xl">{titulo}</h1>
          {subtitulo && <div className="mt-1 text-sm text-texto-secundario">{subtitulo}</div>}
        </div>
        {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
      </div>
    </div>
  );
}

const CORES_BADGE = {
  cinza: 'bg-superficie-elevada text-texto-secundario ring-borda-forte',
  ambar: 'bg-atencao-fundo text-atencao ring-atencao-borda',
  azul: 'bg-info-fundo text-info ring-info-borda',
  indigo: 'bg-andamento-fundo text-andamento ring-andamento-borda',
  verde: 'bg-sucesso-fundo text-sucesso ring-sucesso-borda',
  verdeEscuro: 'bg-sucesso-solido text-sobre-destaque ring-sucesso-solido',
  vermelho: 'bg-perigo-fundo text-perigo ring-perigo-borda',
  marca: 'bg-destaque-suave text-destaque ring-destaque/40',
} as const;
export type CorBadge = keyof typeof CORES_BADGE;

export function Badge({ cor = 'cinza', children, className, titulo }: { cor?: CorBadge; children: ReactNode; className?: string; titulo?: string }) {
  return (
    <span title={titulo} className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset', CORES_BADGE[cor], className)}>
      {children}
    </span>
  );
}

// ─────────── Estados ───────────
export function Carregando({ texto = 'Carregando...' }: { texto?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-texto-secundario">
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> {texto}
    </div>
  );
}

export function EstadoVazio({ titulo, descricao, icone, acao }: { titulo: string; descricao?: ReactNode; icone?: ReactNode; acao?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
      {icone && <div className="mb-3 text-texto-terciario">{icone}</div>}
      <p className="font-medium text-texto">{titulo}</p>
      {descricao && <p className="mt-1 max-w-md text-sm text-texto-secundario">{descricao}</p>}
      {acao && <div className="mt-4">{acao}</div>}
    </div>
  );
}

export function EstadoErro({ erro, tentarNovamente }: { erro: unknown; tentarNovamente?: () => void }) {
  const msg = erro instanceof Error ? erro.message : 'Não foi possível carregar as informações.';
  return (
    <div role="alert" className="flex flex-col items-center justify-center px-4 py-10 text-center">
      <AlertCircle className="mb-2 h-8 w-8 text-perigo" aria-hidden />
      <p className="font-medium text-texto">Não foi possível carregar</p>
      <p className="mt-1 text-sm text-texto-secundario">{msg}</p>
      {tentarNovamente && (
        <Botao variante="secundario" className="mt-4" onClick={tentarNovamente}>
          Tentar novamente
        </Botao>
      )}
    </div>
  );
}

const ESTILO_ALERTA = {
  info: { cls: 'border-info-borda bg-info-fundo text-texto', icone: 'text-info', Icone: Info },
  sucesso: { cls: 'border-sucesso-borda bg-sucesso-fundo text-texto', icone: 'text-sucesso', Icone: CheckCircle2 },
  aviso: { cls: 'border-atencao-borda bg-atencao-fundo text-texto', icone: 'text-atencao', Icone: TriangleAlert },
  erro: { cls: 'border-perigo-borda bg-perigo-fundo text-texto', icone: 'text-perigo', Icone: AlertCircle },
};

export function Alerta({ tipo = 'info', titulo, children, className }: { tipo?: keyof typeof ESTILO_ALERTA; titulo?: ReactNode; children?: ReactNode; className?: string }) {
  const { cls, icone, Icone } = ESTILO_ALERTA[tipo];
  return (
    <div role={tipo === 'erro' ? 'alert' : 'status'} className={cx('flex gap-3 rounded-lg border p-3 text-sm', cls, className)}>
      <Icone className={cx('mt-0.5 h-4 w-4 shrink-0', icone)} aria-hidden />
      <div className="min-w-0">
        {titulo && <p className="font-semibold">{titulo}</p>}
        {children && <div className={titulo ? 'mt-0.5' : ''}>{children}</div>}
      </div>
    </div>
  );
}

// ─────────── Paginação ───────────
export function Paginacao({ pagina, porPagina, total, aoMudar }: { pagina: number; porPagina: number; total: number; aoMudar: (p: number) => void }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  if (total === 0) return null;
  const inicio = (pagina - 1) * porPagina + 1;
  const fim = Math.min(total, pagina * porPagina);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-borda px-4 py-3 text-sm text-texto-secundario">
      <span>
        {inicio}–{fim} de {total}
      </span>
      <div className="flex items-center gap-1">
        <Botao variante="secundario" tamanho="sm" disabled={pagina <= 1} onClick={() => aoMudar(pagina - 1)} aria-label="Página anterior" icone={<ChevronLeft className="h-4 w-4" />} />
        <span className="px-2">
          Página {pagina} de {paginas}
        </span>
        <Botao variante="secundario" tamanho="sm" disabled={pagina >= paginas} onClick={() => aoMudar(pagina + 1)} aria-label="Próxima página" icone={<ChevronRight className="h-4 w-4" />} />
      </div>
    </div>
  );
}

// ─────────── Modal ───────────
export function Modal({ aberto, aoFechar, titulo, children, rodape, largura = 'md' }: { aberto: boolean; aoFechar: () => void; titulo: ReactNode; children: ReactNode; rodape?: ReactNode; largura?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const anterior = document.activeElement as HTMLElement | null;
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar();
    document.addEventListener('keydown', tecla);
    document.body.style.overflow = 'hidden';
    setTimeout(() => ref.current?.querySelector<HTMLElement>('input,select,textarea,button')?.focus(), 0);
    return () => {
      document.removeEventListener('keydown', tecla);
      document.body.style.overflow = '';
      anterior?.focus?.();
    };
  }, [aberto, aoFechar]);
  if (!aberto) return null;
  const larg = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-5xl' }[largura];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}>
      <div ref={ref} role="dialog" aria-modal="true" className={cx('flex max-h-[92vh] w-full flex-col rounded-t-2xl border border-borda bg-superficie shadow-xl shadow-black/40 sm:rounded-2xl', larg)}>
        <header className="flex items-center justify-between gap-4 border-b border-borda px-5 py-3">
          <h2 className="text-base font-semibold text-texto">{titulo}</h2>
          <button type="button" onClick={aoFechar} className="rounded-md p-1 text-texto-terciario hover:bg-superficie-elevada hover:text-texto" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {rodape && <footer className="flex flex-wrap justify-end gap-2 border-t border-borda px-5 py-3">{rodape}</footer>}
      </div>
    </div>
  );
}

// ─────────── Abas ───────────
export function Abas<T extends string>({ abas, ativa, aoMudar }: { abas: { id: T; rotulo: ReactNode }[]; ativa: T; aoMudar: (id: T) => void }) {
  return (
    <div className="mb-4 overflow-x-auto border-b border-borda">
      <nav className="-mb-px flex gap-1" role="tablist">
        {abas.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={a.id === ativa}
            onClick={() => aoMudar(a.id)}
            className={cx(
              'border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap',
              a.id === ativa ? 'border-destaque text-destaque' : 'border-transparent text-texto-secundario hover:border-borda-forte hover:text-texto',
            )}
          >
            {a.rotulo}
          </button>
        ))}
      </nav>
    </div>
  );
}

// ─────────── Toasts ───────────
interface Toast {
  id: number;
  tipo: 'sucesso' | 'erro' | 'info';
  texto: string;
}
const ToastCtx = createContext<(tipo: Toast['tipo'], texto: string) => void>(() => {});

export function ProvedorToast({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const mostrar = useCallback((tipo: Toast['tipo'], texto: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, tipo, texto }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tipo === 'erro' ? 7000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={mostrar}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:items-end">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              'pointer-events-auto flex max-w-md items-start gap-2 rounded-lg px-4 py-3 text-sm font-medium shadow-lg shadow-black/40',
              t.tipo === 'sucesso' ? 'bg-sucesso-solido text-sobre-destaque' : t.tipo === 'erro' ? 'bg-perigo-solido text-sobre-destaque' : 'border border-borda-forte bg-superficie-elevada text-texto',
            )}
          >
            {t.tipo === 'sucesso' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : t.tipo === 'erro' ? <AlertCircle className="h-4 w-4 shrink-0" /> : <Info className="h-4 w-4 shrink-0" />}
            <span>{t.texto}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}

// ─────────── Diversos ───────────
export function ItemDefinicao({ rotulo, children }: { rotulo: ReactNode; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium tracking-wide text-texto-secundario uppercase">{rotulo}</dt>
      <dd className="mt-0.5 text-sm text-texto">{children}</dd>
    </div>
  );
}

export function TabelaResponsiva({ children }: { children: ReactNode }) {
  return <div className="overflow-x-auto">{children}</div>;
}
