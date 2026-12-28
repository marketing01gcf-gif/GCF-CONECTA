import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { cx } from './ui';

/**
 * D296 — área do Gestor mais simples. As telas são as mesmas do Fiscal (Painel, Empresas, Rotina...), então quem decide
 * a versão enxuta é o perfil: Gestor, Supervisor (D602) e Administrador, que usam as mesmas telas do escritório. Fiscal e
 * cliente não mudam.
 */
export function useGestao() {
  const { sessao } = useAuth();
  const perfil = sessao?.usuario.perfilInterno;
  return perfil === 'GESTOR' || perfil === 'SUPERVISOR' || perfil === 'ADMIN';
}

/**
 * D319 e D601 — só o Gestor (sem o Administrador): acompanha, não opera nem cadastra. Serve para os textos e para as telas
 * que são do Administrador, do Supervisor e do Fiscal; botões e links de operação continuam decididos pela permissão (`tem`).
 */
export function usePerfilGestor() {
  return useAuth().sessao?.usuario.perfilInterno === 'GESTOR';
}

// D297 — o que fica aberto em "Ver mais" é guardado neste navegador (como as gavetas de Minhas atividades, D271)
const CHAVE_ABERTAS = 'gcf:gestor:ver-mais';

function lerAbertas(): string[] {
  try {
    const lista: unknown = JSON.parse(window.localStorage.getItem(CHAVE_ABERTAS) ?? '[]');
    return Array.isArray(lista) ? lista.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function gravarAberta(id: string, aberta: boolean) {
  try {
    const outras = lerAbertas().filter((x) => x !== id);
    window.localStorage.setItem(CHAVE_ABERTAS, JSON.stringify(aberta ? [...outras, id] : outras));
  } catch {
    // navegador sem armazenamento (modo privado etc.): só não guarda
  }
}

/** Aberta ou fechada, guardada no navegador. `abrirAgora`: um link pediu esta seção (abre sem mudar o que está guardado). */
export function useRecolhida(id: string, abrirAgora = false) {
  const [aberta, setAberta] = useState(() => abrirAgora || lerAbertas().includes(id));
  const alternar = useCallback(() => {
    gravarAberta(id, !aberta);
    setAberta(!aberta);
  }, [id, aberta]);
  return [aberta, alternar] as const;
}

/**
 * D297 — seção secundária recolhida: uma linha com o título (e o total), que abre o conteúdo ao tocar. É a mesma gaveta
 * de "Minhas atividades". Com `total` 0 não abre: não há o que mostrar.
 */
export function SecaoRecolhida({
  id,
  titulo,
  total,
  resumo,
  children,
  abrirAgora = false,
  className,
  nivel = 3,
  manterMontada = false,
}: {
  /** Nome curto e fixo: identifica a seção no navegador e nos testes */
  id: string;
  titulo: ReactNode;
  total?: number;
  /** Texto curto à direita do título, visível com a seção fechada */
  resumo?: ReactNode;
  children: ReactNode;
  abrirAgora?: boolean;
  className?: string;
  /** Nível do título: 2 quando a seção está direto na página, sem um grupo em volta */
  nivel?: 2 | 3;
  /** Fechar só esconde (para não perder o que foi digitado e ainda não foi salvo) */
  manterMontada?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const [marcada, alternar] = useRecolhida(id, abrirAgora);
  const vazia = total === 0;
  const aberta = marcada && !vazia;
  const painel = `ver-mais-painel-${id}`;
  const Titulo = nivel === 2 ? 'h2' : 'h3';
  useEffect(() => {
    if (abrirAgora) ref.current?.scrollIntoView({ block: 'start' });
    // Só ao chegar pelo link
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <section ref={ref} className={cx('sombra-suave min-w-0 scroll-mt-20 rounded-2xl border border-borda bg-bloco', className)}>
      <Titulo className="subtitulo">
        <button
          type="button"
          data-testid={`ver-mais-${id}`}
          aria-expanded={aberta}
          aria-controls={aberta ? painel : undefined}
          aria-disabled={vazia || undefined}
          onClick={() => !vazia && alternar()}
          className={cx(
            'flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left transition-colors duration-150',
            aberta ? 'rounded-t-2xl bg-superficie-elevada' : 'rounded-2xl',
            vazia ? 'cursor-default text-texto-secundario' : 'text-texto hover:bg-superficie-elevada',
          )}
        >
          <ChevronRight className={cx('h-4 w-4 shrink-0 transition-transform duration-150', vazia ? 'text-texto-terciario' : 'text-texto-secundario', aberta && 'rotate-90')} aria-hidden />
          <span className="min-w-0 flex-1 break-words">
            {titulo}
            {total !== undefined && <span className="font-normal text-texto-secundario"> ({total})</span>}
          </span>
          {resumo && <span className="shrink-0 text-xs font-normal text-texto-secundario tabular-nums">{resumo}</span>}
        </button>
      </Titulo>
      {(aberta || manterMontada) && (
        <div id={painel} data-testid={painel} className="border-t border-borda" hidden={!aberta}>
          {children}
        </div>
      )}
    </section>
  );
}

/** D297 — botão "Ver mais ..." que mostra e esconde o que vem logo abaixo (ex.: os outros cartões do Painel). */
export function BotaoVerMais({ aberto, aoClicar, rotulo, rotuloAberto = 'Ver menos', controla, testid }: { aberto: boolean; aoClicar: () => void; rotulo: string; rotuloAberto?: string; controla?: string; testid: string }) {
  return (
    <button type="button" onClick={aoClicar} aria-expanded={aberto} aria-controls={aberto ? controla : undefined} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-left text-sm font-medium text-destaque hover:bg-destaque-suave" data-testid={testid}>
      <ChevronDown className={cx('h-4 w-4 shrink-0 transition-transform duration-150', aberto && 'rotate-180')} aria-hidden />
      {aberto ? rotuloAberto : rotulo}
    </button>
  );
}

/** Título de um grupo de seções recolhidas ("Para resolver", "Ver mais"), com uma ação opcional à direita. */
export function GrupoDeSecoes({ id, titulo, acoes, children, testid }: { id: string; titulo: string; acoes?: ReactNode; children: ReactNode; testid?: string }) {
  return (
    <section aria-labelledby={id} className="mt-6" data-testid={testid}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="titulo-secao">
          {titulo}
        </h2>
        {acoes}
      </div>
      <div className="flex min-w-0 flex-col gap-2">{children}</div>
    </section>
  );
}
