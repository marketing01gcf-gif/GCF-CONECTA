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
  primario: 'bg-marca-700 text-white hover:bg-marca-800 disabled:bg-marca-300',
  secundario: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:text-slate-400',
  perigo: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-red-300',
  sucesso: 'bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-emerald-300',
  fantasma: 'text-slate-600 hover:bg-slate-100 disabled:text-slate-300',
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
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed',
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
    <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-slate-700">
      {children}
      {obrigatorio && <span className="ml-0.5 text-red-600">*</span>}
    </label>
  );
}

function Rodape({ id, erro, ajuda }: { id: string; erro?: string | null; ajuda?: ReactNode }) {
  if (erro) return <p id={`${id}-erro`} className="mt-1 text-xs text-red-600">{erro}</p>;
  if (ajuda) return <p className="mt-1 text-xs text-slate-500">{ajuda}</p>;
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
    <label className={cx('inline-flex items-start gap-2 text-sm text-slate-700', className)}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-marca-700 focus:ring-marca-500" {...props} />
      <span>{rotulo}</span>
    </label>
  );
}

// ─────────── Estrutura ───────────
export function Cartao({ titulo, acoes, children, className, semPadding }: { titulo?: ReactNode; acoes?: ReactNode; children: ReactNode; className?: string; semPadding?: boolean }) {
  return (
    <section className={cx('rounded-xl border border-slate-200 bg-white shadow-xs', className)}>
      {(titulo || acoes) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          {typeof titulo === 'string' ? <h2 className="text-base font-semibold text-slate-800">{titulo}</h2> : titulo}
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
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{titulo}</h1>
          {subtitulo && <div className="mt-1 text-sm text-slate-500">{subtitulo}</div>}
        </div>
        {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
      </div>
    </div>
  );
}

const CORES_BADGE = {
  cinza: 'bg-slate-100 text-slate-700 ring-slate-300',
  ambar: 'bg-amber-100 text-amber-800 ring-amber-300',
  azul: 'bg-blue-100 text-blue-800 ring-blue-300',
  indigo: 'bg-indigo-100 text-indigo-800 ring-indigo-300',
  verde: 'bg-green-100 text-green-800 ring-green-300',
  verdeEscuro: 'bg-emerald-700 text-white ring-emerald-800',
  vermelho: 'bg-red-100 text-red-800 ring-red-300',
  marca: 'bg-marca-100 text-marca-800 ring-marca-300',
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
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> {texto}
    </div>
  );
}

export function EstadoVazio({ titulo, descricao, icone, acao }: { titulo: string; descricao?: ReactNode; icone?: ReactNode; acao?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
      {icone && <div className="mb-3 text-slate-300">{icone}</div>}
      <p className="font-medium text-slate-700">{titulo}</p>
      {descricao && <p className="mt-1 max-w-md text-sm text-slate-500">{descricao}</p>}
      {acao && <div className="mt-4">{acao}</div>}
    </div>
  );
}

export function EstadoErro({ erro, tentarNovamente }: { erro: unknown; tentarNovamente?: () => void }) {
  const msg = erro instanceof Error ? erro.message : 'Não foi possível carregar as informações.';
  return (
    <div role="alert" className="flex flex-col items-center justify-center px-4 py-10 text-center">
      <AlertCircle className="mb-2 h-8 w-8 text-red-400" aria-hidden />
      <p className="font-medium text-slate-700">Não foi possível carregar</p>
      <p className="mt-1 text-sm text-slate-500">{msg}</p>
      {tentarNovamente && (
        <Botao variante="secundario" className="mt-4" onClick={tentarNovamente}>
          Tentar novamente
        </Botao>
      )}
    </div>
  );
}

const ESTILO_ALERTA = {
  info: { cls: 'border-blue-200 bg-blue-50 text-blue-900', Icone: Info },
  sucesso: { cls: 'border-green-200 bg-green-50 text-green-900', Icone: CheckCircle2 },
  aviso: { cls: 'border-amber-200 bg-amber-50 text-amber-900', Icone: TriangleAlert },
  erro: { cls: 'border-red-200 bg-red-50 text-red-900', Icone: AlertCircle },
};

export function Alerta({ tipo = 'info', titulo, children, className }: { tipo?: keyof typeof ESTILO_ALERTA; titulo?: ReactNode; children?: ReactNode; className?: string }) {
  const { cls, Icone } = ESTILO_ALERTA[tipo];
  return (
    <div role={tipo === 'erro' ? 'alert' : 'status'} className={cx('flex gap-3 rounded-lg border p-3 text-sm', cls, className)}>
      <Icone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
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
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}>
      <div ref={ref} role="dialog" aria-modal="true" className={cx('flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl', larg)}>
        <header className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 py-3">
          <h2 className="text-base font-semibold text-slate-900">{titulo}</h2>
          <button type="button" onClick={aoFechar} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {rodape && <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-3">{rodape}</footer>}
      </div>
    </div>
  );
}

// ─────────── Abas ───────────
export function Abas<T extends string>({ abas, ativa, aoMudar }: { abas: { id: T; rotulo: ReactNode }[]; ativa: T; aoMudar: (id: T) => void }) {
  return (
    <div className="mb-4 overflow-x-auto border-b border-slate-200">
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
              a.id === ativa ? 'border-marca-700 text-marca-800' : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700',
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
              'pointer-events-auto flex max-w-md items-start gap-2 rounded-lg px-4 py-3 text-sm text-white shadow-lg',
              t.tipo === 'sucesso' ? 'bg-emerald-700' : t.tipo === 'erro' ? 'bg-red-700' : 'bg-slate-800',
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
      <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{rotulo}</dt>
      <dd className="mt-0.5 text-sm text-slate-800">{children}</dd>
    </div>
  );
}

export function TabelaResponsiva({ children }: { children: ReactNode }) {
  return <div className="overflow-x-auto">{children}</div>;
}
