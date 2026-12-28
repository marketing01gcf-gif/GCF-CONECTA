import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type FocusEvent as ReactFocusEvent,
  type InputHTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { mensagemErro } from '../lib/api';
import { TopoDaTela, useCelularDaEquipe } from '../lib/celularDaEquipe';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Info, Loader2, MoreHorizontal, SlidersHorizontal, TriangleAlert, X } from 'lucide-react';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

// ─────────── Botão ───────────
type Variante = 'primario' | 'secundario' | 'perigo' | 'fantasma' | 'sucesso';
// D270 — mesmos estados em todos os botões: hover, foco (contorno do tema), clique (encolhe de leve) e desabilitado
const VARIANTES: Record<Variante, string> = {
  primario: 'bg-destaque text-sobre-destaque shadow-[var(--shadow-xs),inset_0_1px_0_rgb(255_255_255_/_0.16)] hover:bg-destaque-hover',
  secundario: 'bg-superficie text-texto border border-borda-forte shadow-xs hover:bg-superficie-elevada',
  // D326 — nenhum bloco de cor forte: excluir/recusar é vermelho suave; publicar/confirmar é a ação principal (azul-aço)
  perigo: 'border border-perigo-borda bg-perigo-fundo text-perigo hover:border-perigo-faixa',
  sucesso: 'bg-destaque text-sobre-destaque shadow-[var(--shadow-xs),inset_0_1px_0_rgb(255_255_255_/_0.16)] hover:bg-destaque-hover',
  fantasma: 'text-texto-secundario hover:bg-superficie-elevada hover:text-texto',
};

// D523 — uma altura por tamanho: 34, 40 (a mesma dos campos) e 50 px; no toque, o index.css garante 44 px em todos
const TAMANHOS = { sm: 'min-h-[2.125rem] rounded-[10px] px-3 py-1 text-[0.8125rem] leading-5', md: 'min-h-10 rounded-md px-4 py-2 text-sm', lg: 'min-h-[3.125rem] rounded-xl px-5 py-2.5 text-[0.9375rem]' } as const;

/** Aparência do botão, para links que fazem o papel de um (`<Link className={classeBotao()}>`). */
export function classeBotao(variante: Variante = 'primario', tamanho: keyof typeof TAMANHOS = 'md', className?: string) {
  return cx(
    'inline-flex items-center justify-center gap-2 font-medium transition-[background-color,color,border-color,box-shadow,transform] duration-150 enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:shrink-0',
    TAMANHOS[tamanho],
    VARIANTES[variante],
    className,
  );
}

export function Botao({
  variante = 'primario',
  tamanho = 'md',
  carregando,
  icone,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante; tamanho?: keyof typeof TAMANHOS; carregando?: boolean; icone?: ReactNode }) {
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || carregando}
      className={classeBotao(variante, tamanho, className)}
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
      <input type="checkbox" className="mt-0.5" {...props} />
      <span>{rotulo}</span>
    </label>
  );
}

// ─────────── Estrutura ───────────
/** D306 — cartão dentro de uma seção "Ver mais" (que já tem título e moldura): fica só o conteúdo e o botão dele. */
const SemMolduraCtx = createContext(false);
export function SemMoldura({ children }: { children: ReactNode }) {
  return <SemMolduraCtx.Provider value={true}>{children}</SemMolduraCtx.Provider>;
}

export function Cartao({ titulo, acoes, children, className, semPadding }: { titulo?: ReactNode; acoes?: ReactNode; children: ReactNode; className?: string; semPadding?: boolean }) {
  const semMoldura = useContext(SemMolduraCtx);
  if (semMoldura) {
    return (
      <div className={className}>
        {acoes && <div className="flex flex-wrap justify-end gap-2 px-4 pt-3">{acoes}</div>}
        <div className={semPadding ? '' : 'p-4'}>{children}</div>
      </div>
    );
  }
  return (
    <section className={cx('sombra-suave rounded-2xl border border-borda bg-bloco', className)}>
      {(titulo || acoes) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-3.5 sm:px-5">
          {typeof titulo === 'string' ? <h2 className="titulo-secao">{titulo}</h2> : titulo}
          {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
        </header>
      )}
      <div className={semPadding ? '' : 'p-4 sm:p-5'}>{children}</div>
    </section>
  );
}

/**
 * Tela que virou aba de outra (ex.: "Importar documentos" dentro de "Importar"): o cabeçalho dela fica compacto —
 * o título já está na aba —, sem repetir o título nem o "voltar" da página que a contém.
 */
const DentroDeAbaCtx = createContext(false);
export function ConteudoDeAba({ children }: { children: ReactNode }) {
  return <DentroDeAbaCtx.Provider value={true}>{children}</DentroDeAbaCtx.Provider>;
}

/** D523 — nome curto da área, acima do título (só visual: o leitor de tela já tem o menu e o título). */
const AREAS: [RegExp, string][] = [
  [/^\/interno\/minha-carteira/, 'Trabalho do dia'],
  [/^\/interno\/(gestao|indicadores)/, 'Visão do escritório'],
  [/^\/interno\/(conferencia|documentos|painel|calendario|parcelamentos|monitor)/, 'Rotinas fiscais'],
  [/^\/interno\/(empresas|grupos|rotinas|tipos|competencias|importar)/, 'Organização'],
  [/^\/interno\/|^\/saude/, 'Administração'],
  [/^\/empresas\/[^/]+/, 'Área do cliente'],
  [/^\/(empresas|perfil|solicitar|notificacoes)/, 'Sua conta'],
];
const nomeDaArea = (caminho: string) => AREAS.find(([re]) => re.test(caminho))?.[1];

/** `acoesLargas`: no celular (até 767 px), as ações ocupam a largura toda, abaixo do título (D295 — Documentos do cliente). */
export function CabecalhoPagina({ titulo, subtitulo, acoes, voltar, acoesLargas }: { titulo: ReactNode; subtitulo?: ReactNode; acoes?: ReactNode; voltar?: ReactNode; acoesLargas?: boolean }) {
  const dentroDeAba = useContext(DentroDeAbaCtx);
  const topo = useContext(TopoDaTela);
  const area = nomeDaArea(useLocation().pathname);
  if (dentroDeAba) {
    return (
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <h2 className="sr-only">{titulo}</h2>
        {subtitulo && <div className="max-w-3xl min-w-0 flex-1 text-sm text-texto-secundario">{subtitulo}</div>}
        {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
      </div>
    );
  }
  // D336 — celular da equipe: nas telas que se abrem a partir de outra, o "voltar" (só a seta) e o título ficam na barra do
  // topo, que não sai da tela ao rolar. D523: nas telas do menu, o topo fica com a marca e o título vai para a página
  if (topo && voltar) {
    return (
      <>
        {createPortal(
          <>
            <div className="voltar-no-topo shrink-0">{voltar}</div>
            <TituloNoTopo>{titulo}</TituloNoTopo>
          </>,
          topo,
        )}
        {(subtitulo || acoes) && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            {subtitulo && <div className="min-w-0 text-sm text-texto-secundario">{subtitulo}</div>}
            {acoes && <div className="flex w-full flex-wrap items-center gap-2">{acoes}</div>}
          </div>
        )}
      </>
    );
  }
  return (
    <div className="mb-6">
      {voltar ? <div className="mb-2">{voltar}</div> : area && <p className="sobretitulo" data-texto={area} aria-hidden />}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="titulo-pagina">{titulo}</h1>
          {subtitulo && <div className="mt-1.5 max-w-3xl text-sm leading-6 text-texto-secundario">{subtitulo}</div>}
        </div>
        {acoes && <div className={cx('flex flex-wrap items-center gap-2', acoesLargas && 'w-full md:w-auto')}>{acoes}</div>}
      </div>
    </div>
  );
}

/** Nome longo (uma empresa, um grupo): até duas linhas no topo; tocar mostra o nome inteiro. */
function TituloNoTopo({ children }: { children: ReactNode }) {
  const [inteiro, setInteiro] = useState(false);
  return (
    <h1 onClick={() => setInteiro(!inteiro)} className={cx('min-w-0 text-base leading-5 font-semibold text-texto [overflow-wrap:anywhere]', !inteiro && 'line-clamp-2')}>
      {children}
    </h1>
  );
}

const CORES_BADGE = {
  cinza: 'bg-superficie-elevada text-texto-secundario ring-borda-forte',
  ambar: 'bg-atencao-fundo text-atencao ring-atencao-borda',
  azul: 'bg-info-fundo text-info ring-info-borda',
  indigo: 'bg-andamento-fundo text-andamento ring-andamento-borda',
  verde: 'bg-sucesso-fundo text-sucesso ring-sucesso-borda',
  verdeEscuro: 'bg-sucesso-fundo text-sucesso ring-sucesso-faixa',
  vermelho: 'bg-perigo-fundo text-perigo ring-perigo-borda',
  marca: 'bg-apoio-fundo text-apoio-texto ring-apoio-borda',
  /** D328 — só o contorno: informação que não pede ação */
  contorno: 'text-texto-secundario ring-borda',
} as const;
export type CorBadge = keyof typeof CORES_BADGE;

export function Badge({ cor = 'cinza', children, className, titulo }: { cor?: CorBadge; children: ReactNode; className?: string; titulo?: string }) {
  return (
    // D270 — selos menores e mais discretos (mesmas cores validadas no contraste)
    <span title={titulo} className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs leading-4 font-medium whitespace-nowrap ring-1 ring-inset [&_svg]:h-3 [&_svg]:w-3', CORES_BADGE[cor], className)}>
      {children}
    </span>
  );
}

// ─────────── Estados ───────────
/**
 * D270 — carregamento com esqueleto (linhas que pulsam) em vez do texto "Carregando...". O texto continua para os
 * leitores de tela (e para quem espera a tela assentar).
 */
export function Carregando({ texto = 'Carregando...', linhas = 4 }: { texto?: string; linhas?: number }) {
  return (
    <div role="status" aria-busy="true" className="space-y-3 p-4" data-testid="carregando">
      <span className="sr-only">{texto}</span>
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} className="flex items-center gap-3" aria-hidden>
          <div className="esqueleto h-9 w-9 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="esqueleto h-3" style={{ width: `${72 - i * 9}%` }} />
            <div className="esqueleto h-2.5 w-2/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** D270 — estado vazio com orientação: sem descrição própria, diz o que fazer ("Nada por aqui — …"). */
export function EstadoVazio({ titulo, descricao, icone, acao }: { titulo: string; descricao?: ReactNode; icone?: ReactNode; acao?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
      {icone && <div className="mb-3 inline-flex rounded-full bg-superficie-elevada p-3 text-detalhe [&_svg]:h-7 [&_svg]:w-7">{icone}</div>}
      <p className="font-medium text-texto">{titulo}</p>
      <p className="mt-1 max-w-md text-sm text-texto-secundario">{descricao ?? 'Nada por aqui — quando houver algo, aparece nesta lista.'}</p>
      {acao && <div className="mt-4">{acao}</div>}
    </div>
  );
}

export function EstadoErro({ erro, tentarNovamente }: { erro: unknown; tentarNovamente?: () => void }) {
  const msg = erro ? mensagemErro(erro) : 'Não foi possível carregar as informações.';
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
      <div className="min-w-0 [overflow-wrap:anywhere]">
        {titulo && <p className="font-semibold">{titulo}</p>}
        {children && <div className={titulo ? 'mt-0.5' : ''}>{children}</div>}
      </div>
    </div>
  );
}

// ─────────── Paginação ───────────
export function Paginacao({ pagina, porPagina, total, aoMudar }: { pagina: number; porPagina: number; total: number; aoMudar: (p: number) => void }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  // Uma página só: não há para onde ir, e o total a tela já diz (D521)
  if (paginas === 1) return null;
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

// ─────────── Foco preso (modal e gaveta) ───────────
const FOCAVEIS = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),iframe,[tabindex]:not([tabindex="-1"])';

/**
 * Enquanto `ativo`: Tab e Shift+Tab circulam só dentro de `ref`, Esc chama `aoFechar`, a página de trás não rola
 * e o foco vai para o primeiro campo de `[data-foco-inicial]` (ou o primeiro elemento focável). Ao fechar, o foco
 * volta para quem abriu.
 */
/** As janelas abertas, da primeira à de cima: só a de cima responde ao Esc e ao Tab (D519, uma janela aberta por outra) */
const janelasAbertas: RefObject<HTMLElement | null>[] = [];

export function useFocoPreso(ref: RefObject<HTMLElement | null>, ativo: boolean, aoFechar: () => void) {
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    if (!ativo) return;
    janelasAbertas.push(ref);
    const anterior = document.activeElement as HTMLElement | null;
    const focaveis = () => [...(ref.current?.querySelectorAll<HTMLElement>(FOCAVEIS) ?? [])].filter((el) => el.getClientRects().length > 0);
    const tecla = (e: KeyboardEvent) => {
      if (janelasAbertas.at(-1) !== ref) return;
      if (e.key === 'Escape') {
        fechar.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const lista = focaveis();
      if (lista.length === 0) return e.preventDefault();
      const [primeiro, ultimo] = [lista[0], lista[lista.length - 1]];
      const dentro = ref.current?.contains(document.activeElement);
      if (e.shiftKey && (!dentro || document.activeElement === primeiro)) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && (!dentro || document.activeElement === ultimo)) {
        e.preventDefault();
        primeiro.focus();
      }
    };
    document.addEventListener('keydown', tecla);
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => {
      const inicial = ref.current?.querySelector<HTMLElement>(`[data-foco-inicial] :is(${FOCAVEIS})`);
      (inicial ?? focaveis()[0])?.focus();
    }, 0);
    return () => {
      janelasAbertas.splice(janelasAbertas.indexOf(ref), 1);
      clearTimeout(t);
      document.removeEventListener('keydown', tecla);
      document.body.style.overflow = overflowAnterior;
      anterior?.focus?.();
    };
  }, [ativo, ref]);
}

// ─────────── Modal ───────────
/** Janela de diálogo: no celular ocupa a tela inteira; do tablet em diante, centralizada. */
/** Sem ação: usado quando a janela não pode ser fechada pelo X, pelo Esc nem pelo clique fora. */
const nadaAFazer = () => undefined;

export function Modal({
  aberto,
  aoFechar,
  titulo,
  children,
  rodape,
  largura = 'md',
  fechavel = true,
  centralizada = false,
  testid,
}: {
  aberto: boolean;
  aoFechar: () => void;
  titulo: ReactNode;
  children: ReactNode;
  rodape?: ReactNode;
  largura?: 'sm' | 'md' | 'lg' | 'xl';
  /** `false`: sem X, sem Esc e sem clique fora (a saída fica por conta dos botões da própria janela) */
  fechavel?: boolean;
  /** D525 — no centro da tela também no celular, em vez de subir de baixo */
  centralizada?: boolean;
  testid?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const idTitulo = useId();
  const fechar = fechavel ? aoFechar : nadaAFazer;
  // D523 — no celular a janela sobe de baixo, com os cantos de cima redondos; na equipe, também com o aparelho deitado
  // (de 640 a 767 px, D336)
  const telaCheia = useCelularDaEquipe();
  useFocoPreso(ref, aberto, fechar);
  if (!aberto) return null;
  const larg = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-5xl' }[largura];
  return (
    <div className={cx('fixed inset-0 z-50 flex justify-center bg-menu/50 backdrop-blur-[6px]', centralizada ? 'items-center p-4' : 'items-end', !telaCheia && 'sm:items-center sm:p-4')} onMouseDown={(e) => e.target === e.currentTarget && fechar()} data-testid={testid ? `${testid}-fundo` : undefined}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={idTitulo} data-testid={testid} className={cx('janela surgir flex max-h-[94dvh] w-full flex-col overflow-hidden border border-borda bg-superficie shadow-xl', centralizada ? 'rounded-3xl' : 'rounded-t-3xl', !telaCheia && ['sm:max-h-[92vh] sm:rounded-3xl', larg].join(' '))}>
        <header className="flex items-center justify-between gap-4 border-b border-borda px-5 py-4 sm:px-6">
          <h2 id={idTitulo} className="titulo-secao min-w-0 text-xl [overflow-wrap:anywhere]">{titulo}</h2>
          {fechavel && (
            <button type="button" onClick={aoFechar} className="inline-flex shrink-0 items-center justify-center rounded-[10px] border border-borda p-1.5 text-texto-terciario hover:bg-superficie-elevada hover:text-texto" aria-label="Fechar">
              <X className="h-5 w-5" />
            </button>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6" data-foco-inicial>
          {children}
        </div>
        {/* No celular da equipe, os botões dividem a largura: o principal fica perto do polegar */}
        {rodape && <footer className={cx('flex flex-wrap justify-end gap-2 border-t border-borda bg-subnivel px-5 py-4 max-sm:[&>button]:flex-1 sm:px-6', telaCheia && '[&>button]:flex-1')}>{rodape}</footer>}
      </div>
    </div>
  );
}

// ─────────── Gaveta (menu lateral no celular e tablet) ───────────
/** Painel que desliza da esquerda: fecha com Esc, clique fora e (quem usa) ao navegar; foco preso enquanto aberta. */
/** Menu em gaveta (lateral) ou, com `lado="baixo"`, numa folha que sobe do rodapé (celular). */
export function Gaveta({
  aberto,
  aoFechar,
  rotulo,
  children,
  className,
  lado = 'esquerda',
  testid,
}: {
  aberto: boolean;
  aoFechar: () => void;
  rotulo: string;
  children: ReactNode;
  className?: string;
  lado?: 'esquerda' | 'baixo';
  testid?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocoPreso(ref, aberto, aoFechar);
  if (!aberto) return null;
  return (
    <div className={cx('fixed inset-0 z-40', className)}>
      <div className="absolute inset-0 bg-menu/50 backdrop-blur-[6px]" onClick={aoFechar} aria-hidden data-testid="gaveta-fundo" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={rotulo}
        className={cx(
          'absolute flex flex-col overflow-y-auto overscroll-contain bg-superficie shadow-xl',
          lado === 'baixo' ? 'folha-inferior inset-x-0 bottom-0 max-h-[85dvh] rounded-t-3xl border-t border-borda' : 'inset-y-0 left-0 w-72 max-w-[85%]',
        )}
        data-testid={testid ?? (lado === 'baixo' ? 'folha-inferior' : 'gaveta')}
      >
        {children}
      </div>
    </div>
  );
}

// ─────────── Filtros e ações que não cabem ───────────
/**
 * Filtros de uma lista: do notebook (1024 px) em diante ficam à mostra; abaixo disso viram um botão "Filtros"
 * (com a quantidade de filtros em uso) que abre e fecha o painel com os mesmos campos.
 */
export function PainelFiltros({
  children,
  ativos = 0,
  className,
  sempreRecolhivel = false,
  chaveArmazenamento,
  aoLadoDoBotao,
  rotulo = 'Filtros',
  botaoDepois = false,
}: {
  children: ReactNode;
  ativos?: number;
  className?: string;
  /** D266 — o botão "Filtros" vale em qualquer tamanho de tela (o painel começa escondido) */
  sempreRecolhivel?: boolean;
  /** Guarda neste navegador se o painel ficou aberto ou fechado */
  chaveArmazenamento?: string;
  /** Conteúdo sempre à mostra ao lado do botão (ex.: a busca) */
  aoLadoDoBotao?: ReactNode;
  /** D296 — "Mais filtros" quando os filtros principais já estão ao lado do botão */
  rotulo?: string;
  /** O botão vem depois do que está à mostra (busca e filtros principais primeiro) */
  botaoDepois?: boolean;
}) {
  const [aberto, setAberto] = useState(() => {
    if (!chaveArmazenamento) return false;
    try {
      return localStorage.getItem(chaveArmazenamento) === 'aberto';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!chaveArmazenamento) return;
    try {
      localStorage.setItem(chaveArmazenamento, aberto ? 'aberto' : 'fechado');
    } catch {
      /* armazenamento indisponível: vale só nesta tela */
    }
  }, [aberto, chaveArmazenamento]);
  const id = useId();
  const botao = (
    <button
      type="button"
      className={classeBotao('secundario', 'md', cx(!sempreRecolhivel && 'lg:hidden'))}
      aria-expanded={aberto}
      aria-controls={id}
      onClick={() => setAberto((a) => !a)}
      data-testid="botao-filtros"
    >
      <SlidersHorizontal className="h-4 w-4" aria-hidden />
      {rotulo}
      {ativos > 0 && (
        <span className="rounded-sm bg-destaque px-1.5 text-xs font-semibold text-sobre-destaque" data-testid="filtros-em-uso-contagem" aria-label={`${ativos} em uso`}>
          {ativos}
        </span>
      )}
      <ChevronDown className={cx('h-4 w-4 transition-transform', aberto && 'rotate-180')} aria-hidden />
    </button>
  );
  return (
    <div className={className}>
      {aoLadoDoBotao ? (
        <div className="flex flex-wrap items-center gap-2">
          {!botaoDepois && botao}
          {aoLadoDoBotao}
          {botaoDepois && botao}
        </div>
      ) : (
        botao
      )}
      <div id={id} className={cx(aberto ? 'mt-3 block' : 'hidden', !sempreRecolhivel && 'lg:mt-0 lg:block')} data-testid="painel-filtros">
        {children}
      </div>
    </div>
  );
}

export interface AcaoMenu {
  rotulo: string;
  icone?: ReactNode;
  aoClicar?: () => void;
  /** Ação que leva a outra tela do sistema. */
  para?: string;
  /** Ação que é um link comum (ex.: baixar uma planilha). */
  href?: string;
  perigo?: boolean;
  desabilitada?: boolean;
}

/**
 * Ações secundárias agrupadas num botão "Mais ações" (abre por clique/toque; fecha com Esc, clique fora ou ao
 * escolher). `soNoCelular`: do tablet (640 px) em diante as ações ficam à mostra como botões.
 */
export function MenuMaisAcoes({ acoes, soNoCelular, rotulo = 'Mais ações' }: { acoes: AcaoMenu[]; soNoCelular?: boolean; rotulo?: string }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent | TouchEvent) => ref.current && !ref.current.contains(e.target as Node) && setAberto(false);
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && setAberto(false);
    document.addEventListener('mousedown', fora);
    document.addEventListener('touchstart', fora);
    document.addEventListener('keydown', tecla);
    setTimeout(() => ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus(), 0);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('touchstart', fora);
      document.removeEventListener('keydown', tecla);
    };
  }, [aberto]);
  const visiveis = acoes.filter(Boolean);
  if (visiveis.length === 0) return null;
  const classeItem = (a: AcaoMenu) => cx('flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm disabled:opacity-50', a.perigo ? 'text-perigo hover:bg-perigo-fundo' : 'text-texto hover:bg-superficie-elevada');
  return (
    <>
      {soNoCelular && (
        <div className="hidden flex-wrap items-center gap-2 sm:flex">
          {visiveis.map((a) =>
            a.para ? (
              <Link key={a.rotulo} to={a.para} className={classeBotao('secundario')}>
                {a.icone}
                {a.rotulo}
              </Link>
            ) : a.href ? (
              <a key={a.rotulo} href={a.href} className={classeBotao('secundario')}>
                {a.icone}
                {a.rotulo}
              </a>
            ) : (
              <Botao key={a.rotulo} variante={a.perigo ? 'perigo' : 'secundario'} icone={a.icone} onClick={a.aoClicar} disabled={a.desabilitada}>
                {a.rotulo}
              </Botao>
            ),
          )}
        </div>
      )}
      <div ref={ref} className={cx('relative', soNoCelular && 'sm:hidden')}>
        <Botao variante="secundario" icone={<MoreHorizontal className="h-4 w-4" />} aria-haspopup="menu" aria-expanded={aberto} aria-controls={id} onClick={() => setAberto((a) => !a)} data-testid="mais-acoes">
          {rotulo}
        </Botao>
        {aberto && (
          <div id={id} role="menu" className="absolute right-0 z-40 mt-1 w-64 max-w-[calc(100vw-1.5rem)] rounded-xl border border-borda-forte bg-superficie p-1 shadow-lg">
            {visiveis.map((a) =>
              a.para ? (
                <Link key={a.rotulo} role="menuitem" to={a.para} className={classeItem(a)} onClick={() => setAberto(false)}>
                  {a.icone}
                  {a.rotulo}
                </Link>
              ) : a.href ? (
                <a key={a.rotulo} role="menuitem" href={a.href} className={classeItem(a)} onClick={() => setAberto(false)}>
                  {a.icone}
                  {a.rotulo}
                </a>
              ) : (
                <button
                  key={a.rotulo}
                  type="button"
                  role="menuitem"
                  disabled={a.desabilitada}
                  className={classeItem(a)}
                  onClick={() => {
                    setAberto(false);
                    a.aoClicar?.();
                  }}
                >
                  {a.icone}
                  {a.rotulo}
                </button>
              ),
            )}
          </div>
        )}
      </div>
    </>
  );
}

// ─────────── Dica (por toque ou clique; nada depende de passar o mouse) ───────────
/**
 * Explicação curta atrás de um ícone: abre com clique, toque ou Enter (não depende de passar o mouse) e fecha
 * com Esc, clique fora ou rolagem. O texto fica posicionado dentro da tela, sem criar rolagem lateral.
 * D312 — com `aoPassar` (o ⚠ do vencimento), abre também ao passar o mouse e ao chegar com o Tab, e fecha ao sair. O
 * clique ou o toque prende a dica aberta; clicar de novo fecha.
 */
export function Dica({ texto, children, rotulo = 'Mais informações', className, aoPassar = false }: { texto: ReactNode; children?: ReactNode; rotulo?: string; className?: string; aoPassar?: boolean }) {
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const presa = useRef(false);
  const saida = useRef<number | null>(null);
  const id = useId();
  const cancelarSaida = () => {
    if (saida.current) window.clearTimeout(saida.current);
    saida.current = null;
  };
  useEffect(() => () => void (saida.current && window.clearTimeout(saida.current)), []);
  useEffect(() => {
    if (!pos) return;
    const fechar = () => setPos(null);
    const fora = (e: MouseEvent | TouchEvent) => ref.current && !ref.current.contains(e.target as Node) && fechar();
    // Na captura e sem seguir adiante: o Esc fecha só a dica, não o painel ou a janela em volta dela
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      fechar();
    };
    document.addEventListener('mousedown', fora);
    document.addEventListener('touchstart', fora);
    document.addEventListener('keydown', tecla, true);
    window.addEventListener('scroll', fechar, true);
    window.addEventListener('resize', fechar);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('touchstart', fora);
      document.removeEventListener('keydown', tecla, true);
      window.removeEventListener('scroll', fechar, true);
      window.removeEventListener('resize', fechar);
    };
  }, [pos]);
  const abrir = () => {
    cancelarSaida();
    const r = ref.current?.getBoundingClientRect();
    if (!r || pos) return;
    const largura = Math.min(256, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left + r.width / 2 - largura / 2, window.innerWidth - largura - 8));
    // Perto do rodapé, a dica sobe
    setPos(window.innerHeight - r.bottom < 120 ? { left, bottom: window.innerHeight - r.top + 4 } : { left, top: r.bottom + 4 });
  };
  const alternar = () => {
    if (pos && (presa.current || !aoPassar)) {
      presa.current = false;
      return setPos(null);
    }
    presa.current = true;
    abrir();
  };
  const sair = () => {
    if (presa.current) return;
    cancelarSaida();
    saida.current = window.setTimeout(() => setPos(null), 150);
  };
  useEffect(() => {
    if (!pos) presa.current = false;
  }, [pos]);
  // Só o mouse "passa por cima": no toque, quem abre é o próprio toque (o clique)
  const passar = aoPassar
    ? {
        onPointerEnter: (e: ReactPointerEvent) => e.pointerType === 'mouse' && abrir(),
        onPointerLeave: (e: ReactPointerEvent) => e.pointerType === 'mouse' && sair(),
      }
    : {};
  const foco = aoPassar
    ? {
        onFocus: (e: ReactFocusEvent<HTMLButtonElement>) => e.currentTarget.matches(':focus-visible') && abrir(),
        onBlur: () => {
          presa.current = false;
          sair();
        },
      }
    : {};
  return (
    <span ref={ref} className={cx('inline-flex align-middle', className)} {...passar}>
      <button type="button" aria-label={rotulo} aria-expanded={!!pos} aria-describedby={pos ? id : undefined} onClick={alternar} {...foco} className="inline-flex items-center justify-center rounded-md p-0.5 text-current hover:bg-superficie-elevada" data-testid="dica">
        {children ?? <Info className="h-4 w-4" aria-hidden />}
      </button>
      {pos && (
        <span id={id} role="tooltip" style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: Math.min(256, window.innerWidth - 16) }} className="fixed z-70 rounded-lg border border-borda-forte bg-superficie-elevada p-3 text-left text-xs font-normal tracking-normal text-texto normal-case shadow-lg" data-testid="dica-texto">
          {texto}
        </span>
      )}
    </span>
  );
}

// ─────────── Rolagem só quando precisa ───────────
/**
 * Área com rolagem horizontal própria (abas, tabela, calendário): uma sobra de 1–3 px — arredondamento de largura
 * em certas telas — não vira barra de rolagem: é cortada (cai na margem interna, ninguém perde conteúdo).
 * Rolagem de verdade só quando falta espaço de verdade.
 */
export function ajustarRolagemHorizontal(el: HTMLElement) {
  const sobra = el.scrollWidth - el.clientWidth;
  const valor = sobra > 0 && sobra <= 3 ? 'hidden' : '';
  if (el.style.overflowX !== valor) el.style.overflowX = valor;
}

/** Ref para uma área com rolagem horizontal: reavalia a sobra quando ela ou o conteúdo mudam de tamanho. */
export function useRolagemHorizontalSoSePrecisa<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ajustar = () => ajustarRolagemHorizontal(el);
    ajustar();
    // border-box: a barra de rolagem entrar/sair não muda o tamanho observado (sem laço do ResizeObserver)
    const tamanho = new ResizeObserver(ajustar);
    tamanho.observe(el, { box: 'border-box' });
    for (const filho of Array.from(el.children)) tamanho.observe(filho, { box: 'border-box' });
    return () => tamanho.disconnect();
  }, []);
  return ref;
}

/** `<div className="overflow-x-auto">` que só mostra barra quando falta espaço de verdade (ex.: grade do calendário). */
export function AreaRolagemHorizontal({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRolagemHorizontalSoSePrecisa<HTMLDivElement>();
  return (
    <div ref={ref} className={cx('overflow-x-auto', className)}>
      {children}
    </div>
  );
}

// ─────────── Abas ───────────
export function Abas<T extends string>({ abas, ativa, aoMudar, rotulo }: { abas: { id: T; rotulo: ReactNode; testid?: string }[]; ativa: T; aoMudar: (id: T) => void; rotulo?: string }) {
  // Só rolagem horizontal, e só quando as abas não cabem: sem "overflow-y-hidden" o navegador ligava também a
  // rolagem vertical (a borda da aba ativa passava 1 px da faixa) e aparecia uma barrinha com setas ↑↓ ao lado das abas.
  // A linha de base é uma sombra interna: a borda da aba ativa fica por cima dela sem sair da faixa.
  const ref = useRolagemHorizontalSoSePrecisa<HTMLDivElement>();
  const celular = useCelularDaEquipe();
  // D338 — celular da equipe, sem rolagem para o lado: com mais de 3 abas, uma lista de escolha "Seção"; até 3, um
  // seletor que divide a largura (o texto pode quebrar em duas linhas)
  const textos = abas.map((a) => (typeof a.rotulo === 'string' || typeof a.rotulo === 'number' ? String(a.rotulo) : null));
  if (celular && abas.length > 3 && textos.every((t) => t !== null))
    return (
      <label className="mb-4 block">
        <span className="mb-1 block text-sm font-medium text-texto">{rotulo ?? 'Seção'}</span>
        <select className="campo-input" value={ativa} onChange={(e) => aoMudar(e.target.value as T)} data-testid="abas-no-celular">
          {abas.map((a, i) => (
            <option key={a.id} value={a.id}>
              {textos[i]}
            </option>
          ))}
        </select>
      </label>
    );
  if (celular)
    return (
      <nav className={cx('abas-segmentadas mb-4 grid gap-1 p-1', abas.length === 2 ? 'grid-cols-2' : 'grid-cols-3')} role="tablist" aria-label={rotulo}>
        {abas.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={a.id === ativa}
            data-testid={a.testid}
            onClick={() => aoMudar(a.id)}
            className="aba-segmentada px-2 py-1 text-center text-sm leading-tight font-medium"
          >
            {a.rotulo}
          </button>
        ))}
      </nav>
    );
  return (
    <div ref={ref} className="mb-5 overflow-x-auto overflow-y-hidden">
      <nav className="abas-segmentadas inline-flex gap-1 p-1" role="tablist" aria-label={rotulo}>
        {abas.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={a.id === ativa}
            data-testid={a.testid}
            onClick={() => aoMudar(a.id)}
            className="aba-segmentada min-h-8 px-2 py-1.5 sm:px-3.5 text-sm font-medium whitespace-nowrap"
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
      <div aria-live="polite" className="area-toasts pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              'pointer-events-auto flex max-w-md items-start gap-2.5 rounded-xl border border-menu-borda bg-menu px-4 py-3 text-sm font-medium text-sobre-menu-ativo shadow-lg [&>svg]:mt-0.5',
              t.tipo === 'sucesso' ? '[&>svg]:text-sucesso-faixa' : t.tipo === 'erro' ? '[&>svg]:text-perigo-faixa' : '[&>svg]:text-menu-marca',
            )}
          >
            {t.tipo === 'sucesso' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : t.tipo === 'erro' ? <AlertCircle className="h-4 w-4 shrink-0" /> : <Info className="h-4 w-4 shrink-0" />}
            {/* D534 — nome de arquivo comprido quebra dentro da tela do celular */}
            <span className="min-w-0 [overflow-wrap:anywhere]">{t.texto}</span>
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
export function ItemDefinicao({ rotulo, children, className }: { rotulo: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="rotulo">{rotulo}</dt>
      <dd className="mt-0.5 text-sm text-texto">{children}</dd>
    </div>
  );
}

/**
 * Tabela larga responsiva (todas as tabelas do sistema passam por aqui):
 * - celular (< 640 px): cada linha vira um cartão; cada célula mostra o nome da coluna (tirado do cabeçalho,
 *   automaticamente, em `data-rotulo`; um `<th data-rotulo="...">` troca o texto). Coluna sem título (ações)
 *   ocupa a largura toda;
 * - tablet e notebook pequeno: se a tabela não couber, rola só dentro dela, com a primeira coluna fixa;
 * - `cartoes={false}`: mantém a grade também no celular (rolagem interna), para tabelas que só fazem sentido
 *   assim (ex.: matrizes de números).
 */
export function TabelaResponsiva({ children, cartoes = true, cabecalhoFixo = false }: { children: ReactNode; cartoes?: boolean; /** D270 — lista longa: o cabeçalho fica fixo e a lista rola dentro do quadro (do tablet em diante) */ cabecalhoFixo?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // D338 — celular da equipe (até 767 px, também deitado): cartões próprios, com título, campos que têm valor e ações
  const cartoesNoCelular = useCelularDaEquipe() && cartoes;
  useLayoutEffect(() => {
    const raiz = ref.current;
    if (!raiz) return;
    const rotular = () => {
      raiz.querySelectorAll('table').forEach((t) => {
        // 1ª coluna = caixa de seleção: fixa também a 2ª (o nome), senão ele rola para fora
        const primeira = t.querySelector<HTMLTableCellElement>('thead tr:last-child > th:first-child');
        const fixas = primeira?.querySelector('input[type="checkbox"]') ? '2' : '1';
        if (t.dataset.fixas !== fixas) t.dataset.fixas = fixas;
        if (fixas === '2' && primeira) t.style.setProperty('--largura-col1', `${primeira.offsetWidth}px`);
        const rotulos: string[] = [];
        t.querySelectorAll<HTMLTableCellElement>('thead tr:last-child > th').forEach((th) => {
          const texto = (th.dataset.rotulo ?? th.textContent ?? '').trim();
          for (let i = 0; i < (th.colSpan || 1); i++) rotulos.push(texto);
        });
        t.querySelectorAll<HTMLTableRowElement>(':scope > tbody > tr, :scope > tfoot > tr').forEach((tr) => {
          let coluna = 0;
          let titulo = false;
          for (const celula of Array.from(tr.cells)) {
            // Célula que junta colunas (ex.: "nenhum registro") fica sem rótulo
            const rotulo = celula.colSpan > 1 ? '' : (rotulos[coluna] ?? '');
            if (celula.dataset.rotulo !== rotulo) celula.dataset.rotulo = rotulo;
            coluna += celula.colSpan || 1;
            // D338 — no cartão: a 1ª célula com texto é o título; "—" ou nada não aparece; a caixa de seleção vai no canto
            const texto = (celula.textContent ?? '').trim();
            const selecao = !texto && !!celula.querySelector('input[type="checkbox"]');
            const vazia = !selecao && (texto === '' || texto === '—') && !celula.querySelector('a, button, input, select, img, svg');
            const ehTitulo = !titulo && !selecao && !vazia;
            if (ehTitulo) titulo = true;
            marcar(celula, 'titulo', ehTitulo);
            marcar(celula, 'vazia', vazia);
            marcar(celula, 'selecao', selecao);
          }
        });
      });
      raiz.classList.toggle('rola', raiz.scrollWidth > raiz.clientWidth + 1);
      ajustarRolagemHorizontal(raiz);
    };
    rotular();
    const mutacoes = new MutationObserver(rotular);
    mutacoes.observe(raiz, { childList: true, subtree: true });
    const tamanho = new ResizeObserver(rotular);
    tamanho.observe(raiz);
    return () => {
      mutacoes.disconnect();
      tamanho.disconnect();
    };
  }, []);
  return (
    <div ref={ref} className={cx('tabela-responsiva', cartoes && 'tabela-cartoes', cartoesNoCelular && 'cartoes-celular', cabecalhoFixo && 'cabecalho-fixo')}>
      {children}
    </div>
  );
}

/** Liga ou desliga um `data-*` sem valor, só quando muda (o MutationObserver da tabela não entra em laço). */
function marcar(el: HTMLElement, chave: string, ligado: boolean) {
  if (ligado && el.dataset[chave] === undefined) el.dataset[chave] = '';
  else if (!ligado && el.dataset[chave] !== undefined) delete el.dataset[chave];
}
