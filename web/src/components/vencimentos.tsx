import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlarmClock, CalendarClock, CalendarDays, CheckCircle2, ChevronRight } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useAuth } from '../auth/AuthContext';
import type { LinhaPainel } from '../lib/tiposRotinas';
import { Botao, Carregando, cx, EstadoErro, Paginacao } from './ui';
import { ListaPorEmpresa } from './listaPorEmpresa';

/**
 * Aviso de vencimento (ajustes do supervisor, item 3): três contadores clicáveis — "Atrasadas", "Vencem hoje" e
 * "Vencem nos próximos 3 dias" — pelo prazo interno E pelo vencimento fiscal. Cada contador filtra a lista abaixo
 * (agrupada por empresa); tocar de novo tira o filtro. Na "Minha carteira", só a carteira; na Gestão, o escritório todo.
 * D298 — na Gestão, os três contadores dividem a linha com os outros indicadores (`indicadores`) e a faixa escolhida
 * vem da URL (`faixa` e `aoMudarFaixa`).
 */

export type Faixa = 'ATRASADAS' | 'HOJE' | 'PROXIMOS_3';
export const ehFaixa = (v: string | null): v is Faixa => v === 'ATRASADAS' || v === 'HOJE' || v === 'PROXIMOS_3';

interface RespostaVencimentos {
  escopo: 'carteira' | 'escritorio';
  faixa: Faixa | null;
  diasProximos: number;
  contadores: Record<Faixa, number>;
  itens: LinhaPainel[];
  totalEmpresas: number;
  total: number;
}

const POR_PAGINA = 10;
/** Na Gestão a lista é mais curta: o que pede ação primeiro, o resto na paginação */
const POR_PAGINA_GESTAO = 6;

const CONTADORES: { faixa: Faixa; rotulo: string; icone: typeof AlarmClock; cor: string; listra: string; ativo: string }[] = [
  { faixa: 'ATRASADAS', rotulo: 'Atrasadas', icone: AlarmClock, cor: 'text-perigo', listra: 'faixa-perigo', ativo: 'border-perigo-borda bg-perigo-fundo' },
  { faixa: 'HOJE', rotulo: 'Vencem hoje', icone: CalendarClock, cor: 'text-atencao', listra: 'faixa-atencao', ativo: 'border-atencao-borda bg-atencao-fundo' },
  { faixa: 'PROXIMOS_3', rotulo: 'Vencem nos próximos 3 dias', icone: CalendarDays, cor: 'text-info', listra: 'faixa-info', ativo: 'border-info-borda bg-info-fundo' },
];

/** Lista da Gestão (a de Minhas atividades não tem título) */
const TITULO_LISTA: Record<Faixa | 'TODAS', string> = {
  TODAS: 'Atrasadas e vencendo em até 3 dias',
  ATRASADAS: 'Atrasadas',
  HOJE: 'Vencem hoje',
  PROXIMOS_3: 'Vencem nos próximos 3 dias',
};

const CORES_INDICADOR = {
  perigo: { texto: 'text-perigo', listra: 'faixa-perigo' },
  atencao: { texto: 'text-atencao', listra: 'faixa-atencao' },
  sucesso: { texto: 'text-sucesso', listra: 'faixa-sucesso' },
} as const;

/** D298 — indicador da Gestão que leva a outra tela, no mesmo desenho dos contadores de vencimento. */
export function IndicadorComLink({ para, valor, rotulo, icone: Icone, cor, testid }: { para: string; valor: number | string; rotulo: string; icone: typeof AlarmClock; cor: keyof typeof CORES_INDICADOR; testid: string }) {
  const zero = valor === 0;
  return (
    <Link
      to={para}
      className={cx('faixa-topo flex items-center gap-3 rounded-xl border border-borda bg-superficie px-3 py-3 text-left transition-colors hover:border-borda-forte sm:px-4', zero ? 'faixa-neutra' : CORES_INDICADOR[cor].listra)}
      data-testid={testid}
    >
      <Icone className={cx('h-6 w-6 shrink-0', zero ? 'text-texto-terciario' : CORES_INDICADOR[cor].texto)} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className={cx('block text-2xl leading-none font-semibold tabular-nums', zero ? 'text-texto-secundario' : 'text-texto')} data-testid="valor-contador">
          {valor}
        </span>
        <span className="text-sm leading-tight text-texto-secundario">{rotulo}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-texto-terciario" aria-hidden />
    </Link>
  );
}

export function Vencimentos({
  escopo,
  indicadores,
  faixa: faixaDeFora,
  aoMudarFaixa,
  resumoAtrasadas,
}: {
  escopo: 'carteira' | 'escritorio';
  /** Outros indicadores, na mesma linha dos contadores (Gestão) */
  indicadores?: ReactNode;
  /** Faixa controlada por quem usa (Gestão: na URL) */
  faixa?: Faixa | null;
  aoMudarFaixa?: (f: Faixa | null) => void;
  /** Detalhe das atrasadas, à mostra quando a faixa "Atrasadas" está escolhida */
  resumoAtrasadas?: string;
}) {
  const { sessao } = useAuth();
  const gestao = escopo === 'escritorio';
  const porPagina = gestao ? POR_PAGINA_GESTAO : POR_PAGINA;
  const [faixaLocal, setFaixaLocal] = useState<Faixa | null>(null);
  const faixa = aoMudarFaixa ? (faixaDeFora ?? null) : faixaLocal;
  const setFaixa = (nova: Faixa | null) => {
    if (!aoMudarFaixa) return setFaixaLocal(nova);
    aoMudarFaixa(nova);
    setPagina(1);
  };
  const [pagina, setPagina] = useState(1);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'vencimentos', escopo, faixa, pagina],
    queryFn: () => api.get<RespostaVencimentos>(`/interno/vencimentos${qs({ escopo, faixa: faixa ?? '', pagina, porPagina })}`),
    placeholderData: (anterior) => anterior,
  });
  const escolher = (f: Faixa) => {
    setFaixa(faixa === f ? null : f);
    setPagina(1);
  };

  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const c = data.contadores;
  const nada = c.ATRASADAS + c.HOJE + c.PROXIMOS_3 === 0;
  // Gestão: o título diz o recorte da lista, na linha do "Abrir todas"
  const titulo = gestao ? (
    <h2 className="min-w-0 text-base font-semibold text-texto" data-testid="titulo-lista-vencimentos">
      {TITULO_LISTA[faixa ?? 'TODAS']} <span className="font-normal text-texto-secundario">({data.total})</span>
      {faixa === 'ATRASADAS' && resumoAtrasadas && <span className="block text-xs font-normal text-texto-secundario">{resumoAtrasadas}</span>}
    </h2>
  ) : undefined;

  return (
    <section className="mb-6" aria-label="Aviso de vencimento" data-testid="faixa-vencimentos">
      <div className={gestao ? 'grid grid-cols-2 gap-2 md:grid-cols-3 2xl:grid-cols-6' : 'grid grid-cols-1 gap-2 sm:grid-cols-3'}>
        {CONTADORES.map(({ faixa: f, rotulo, icone: Icone, cor, listra, ativo }) => (
          <button
            key={f}
            type="button"
            aria-pressed={faixa === f}
            onClick={() => escolher(f)}
            className={cx(
              'faixa-topo flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors hover:border-borda-forte',
              gestao && 'max-sm:px-3',
              // D294: faixa fina no topo (só no tema claro), na cor do ícone
              c[f] > 0 ? listra : 'faixa-neutra',
              faixa === f ? ativo : 'border-borda bg-superficie',
            )}
            data-testid={`contador-${f}`}
          >
            <Icone className={cx('h-6 w-6 shrink-0', c[f] > 0 ? cor : 'text-texto-terciario')} aria-hidden />
            <span>
              <span className={cx('block text-2xl leading-none font-semibold', c[f] > 0 ? 'text-texto' : 'text-texto-secundario')} data-testid="valor-contador">
                {c[f]}
              </span>
              <span className="text-sm text-texto-secundario">{gestao && f === 'PROXIMOS_3' ? 'Próximos 3 dias' : rotulo}</span>
            </span>
          </button>
        ))}
        {indicadores}
      </div>

      {nada ? (
        <p className="mt-3 flex items-center gap-2 rounded-xl border border-borda bg-superficie px-4 py-3 text-sm text-texto" data-testid="nada-vencendo">
          <CheckCircle2 className="h-5 w-5 text-sucesso" aria-hidden /> Nada vencendo nos próximos dias
        </p>
      ) : (
        <div className="sombra-suave mt-3 rounded-2xl border border-borda bg-superficie">
          {/* Minhas atividades: sem título no cartão (os 3 contadores de cima já explicam a lista); "Abrir todas" fica no topo. */}
          {data.itens.length === 0 && faixa && (
            <div className="flex justify-end border-b border-borda px-3 py-1.5">
              <Botao tamanho="sm" variante="fantasma" onClick={() => setFaixa(null)}>
                Ver todas as faixas
              </Botao>
            </div>
          )}
          {data.itens.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-texto-secundario">Nenhuma rotina nesta faixa.</p>
          ) : (
            <>
              <ListaPorEmpresa key={`${faixa}|${pagina}`} itens={data.itens} mostrarResponsavel={sessao?.usuario.perfilInterno !== 'FISCAL'} mostrarCompetencia titulo={titulo} />
              <Paginacao pagina={pagina} porPagina={porPagina} total={data.totalEmpresas} aoMudar={setPagina} />
            </>
          )}
        </div>
      )}
    </section>
  );
}
