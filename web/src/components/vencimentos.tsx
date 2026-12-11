import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlarmClock, CalendarClock, CalendarDays, CheckCircle2 } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useAuth } from '../auth/AuthContext';
import type { LinhaPainel } from '../lib/tiposRotinas';
import { Botao, Carregando, cx, EstadoErro, Paginacao } from './ui';
import { ListaPorEmpresa } from './listaPorEmpresa';

/**
 * Aviso de vencimento (ajustes do supervisor, item 3): três contadores clicáveis — "Atrasadas", "Vencem hoje" e
 * "Vencem nos próximos 3 dias" — pelo prazo interno E pelo vencimento fiscal. Cada contador filtra a lista abaixo
 * (agrupada por empresa); tocar de novo tira o filtro. Na "Minha carteira", só a carteira; na Gestão, o escritório todo.
 */

type Faixa = 'ATRASADAS' | 'HOJE' | 'PROXIMOS_3';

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

const CONTADORES: { faixa: Faixa; rotulo: string; icone: typeof AlarmClock; cor: string; listra: string; ativo: string }[] = [
  { faixa: 'ATRASADAS', rotulo: 'Atrasadas', icone: AlarmClock, cor: 'text-perigo', listra: 'faixa-perigo', ativo: 'border-perigo-borda bg-perigo-fundo' },
  { faixa: 'HOJE', rotulo: 'Vencem hoje', icone: CalendarClock, cor: 'text-atencao', listra: 'faixa-atencao', ativo: 'border-atencao-borda bg-atencao-fundo' },
  { faixa: 'PROXIMOS_3', rotulo: 'Vencem nos próximos 3 dias', icone: CalendarDays, cor: 'text-info', listra: 'faixa-info', ativo: 'border-info-borda bg-info-fundo' },
];

const TITULO_LISTA: Record<Faixa | 'TODAS', string> = {
  TODAS: 'Atrasadas, vencendo hoje e nos próximos 3 dias',
  ATRASADAS: 'Atrasadas',
  HOJE: 'Vencem hoje',
  PROXIMOS_3: 'Vencem nos próximos 3 dias',
};

export function Vencimentos({ escopo }: { escopo: 'carteira' | 'escritorio' }) {
  const { sessao } = useAuth();
  const [faixa, setFaixa] = useState<Faixa | null>(null);
  const [pagina, setPagina] = useState(1);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'vencimentos', escopo, faixa, pagina],
    queryFn: () => api.get<RespostaVencimentos>(`/interno/vencimentos${qs({ escopo, faixa: faixa ?? '', pagina, porPagina: POR_PAGINA })}`),
    placeholderData: (anterior) => anterior,
  });
  const escolher = (f: Faixa) => {
    setFaixa((atual) => (atual === f ? null : f));
    setPagina(1);
  };

  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const c = data.contadores;
  const nada = c.ATRASADAS + c.HOJE + c.PROXIMOS_3 === 0;

  return (
    <section className="mb-6" aria-label="Aviso de vencimento" data-testid="faixa-vencimentos">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {CONTADORES.map(({ faixa: f, rotulo, icone: Icone, cor, listra, ativo }) => (
          <button
            key={f}
            type="button"
            aria-pressed={faixa === f}
            onClick={() => escolher(f)}
            className={cx(
              'faixa-topo flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors hover:border-borda-forte',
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
              <span className="text-sm text-texto-secundario">{rotulo}</span>
            </span>
          </button>
        ))}
      </div>

      {nada ? (
        <p className="mt-3 flex items-center gap-2 rounded-xl border border-borda bg-superficie px-4 py-3 text-sm text-texto" data-testid="nada-vencendo">
          <CheckCircle2 className="h-5 w-5 text-sucesso" aria-hidden /> Nada vencendo nos próximos dias
        </p>
      ) : (
        <div className="sombra-suave mt-3 rounded-2xl border border-borda bg-superficie">
          {/* Minhas atividades: sem título no cartão (os 3 contadores de cima já explicam a lista); "Abrir todas" fica no topo. */}
          {escopo === 'escritorio' ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-2.5">
              <h2 className="text-base font-semibold text-texto" data-testid="titulo-lista-vencimentos">
                {TITULO_LISTA[faixa ?? 'TODAS']} <span className="text-texto-secundario">({data.total})</span>
              </h2>
              {faixa && (
                <Botao tamanho="sm" variante="fantasma" onClick={() => setFaixa(null)}>
                  Ver todas as faixas
                </Botao>
              )}
            </div>
          ) : (
            data.itens.length === 0 &&
            faixa && (
              <div className="flex justify-end border-b border-borda px-3 py-1.5">
                <Botao tamanho="sm" variante="fantasma" onClick={() => setFaixa(null)}>
                  Ver todas as faixas
                </Botao>
              </div>
            )
          )}
          {data.itens.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-texto-secundario">Nenhuma rotina nesta faixa.</p>
          ) : (
            <>
              <ListaPorEmpresa key={`${faixa}|${pagina}`} itens={data.itens} mostrarResponsavel={sessao?.usuario.perfilInterno !== 'FISCAL'} mostrarCompetencia />
              <Paginacao pagina={pagina} porPagina={POR_PAGINA} total={data.totalEmpresas} aoMudar={setPagina} />
            </>
          )}
        </div>
      )}
    </section>
  );
}
