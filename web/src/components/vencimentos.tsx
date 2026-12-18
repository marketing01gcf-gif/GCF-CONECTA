import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useAuth } from '../auth/AuthContext';
import type { LinhaPainel } from '../lib/tiposRotinas';
import { Botao, Carregando, EstadoErro, Paginacao } from './ui';
import { CartaoIndicador, EsqueletoIndicadores, type CorIndicador } from './indicador';
import { empresasDasRotinas, ListaEmpresas } from './listaEmpresas';
import { useCelularDaEquipe } from '../lib/celularDaEquipe';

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

const CONTADORES: { faixa: Faixa; rotulo: string; apoio: string; cor: CorIndicador }[] = [
  { faixa: 'ATRASADAS', rotulo: 'Atrasadas', apoio: 'rotinas fora do prazo', cor: 'vermelho' },
  { faixa: 'HOJE', rotulo: 'Vencem hoje', apoio: 'rotinas com prazo hoje', cor: 'ambar' },
  { faixa: 'PROXIMOS_3', rotulo: 'Vencem nos próximos 3 dias', apoio: 'rotinas a vencer', cor: 'azul' },
];

/** Lista da Gestão (a de Minhas atividades não tem título) */
const TITULO_LISTA: Record<Faixa | 'TODAS', string> = {
  TODAS: 'Atrasadas e vencendo em até 3 dias',
  ATRASADAS: 'Atrasadas',
  HOJE: 'Vencem hoje',
  PROXIMOS_3: 'Vencem nos próximos 3 dias',
};

const GRADE_GESTAO = 'grid grid-cols-2 gap-2 md:grid-cols-3 2xl:grid-cols-6';
/** D343 — Minhas atividades no celular: "Atrasadas" na largura toda e os outros dois lado a lado (antes, um embaixo do outro) */
const GRADE_CARTEIRA_CELULAR = 'grid grid-cols-2 gap-2 [&>:first-child]:col-span-2';
/** D602 — Minhas atividades do Supervisor (o escritório todo, sem os outros indicadores): só os 3 contadores, na linha toda */
const GRADE_SO_CONTADORES = 'grid grid-cols-2 gap-2 [&>:first-child]:col-span-2 md:grid-cols-3 md:[&>:first-child]:col-span-1';

/** D336 — os 6 números e a lista da Gestão enquanto carregam (a própria tela usa o mesmo, antes de chegar aqui). */
export function EsqueletoGestao({ soContadores = false }: { soContadores?: boolean }) {
  return (
    <div className="mb-6">
      <EsqueletoIndicadores n={soContadores ? 3 : 6} className={soContadores ? GRADE_SO_CONTADORES : GRADE_GESTAO} />
      <div className="sombra-suave mt-3 min-h-dvh rounded-2xl border border-borda bg-bloco">
        <Carregando linhas={8} />
      </div>
    </div>
  );
}

/** D341 — Minhas atividades no celular, enquanto carrega: os 3 números e a lista no lugar (a tela não pula). */
function EsqueletoCarteira() {
  return (
    <div className="mb-6">
      <EsqueletoIndicadores n={3} className={GRADE_CARTEIRA_CELULAR} />
      <div className="sombra-suave mt-3 min-h-dvh rounded-2xl border border-borda bg-bloco">
        <Carregando linhas={8} />
      </div>
    </div>
  );
}

export function Vencimentos({
  escopo,
  indicadores,
  faixa: faixaDeFora,
  aoMudarFaixa,
  resumoAtrasadas,
  responsavelId = '',
  abrirTodasEm,
}: {
  escopo: 'carteira' | 'escritorio';
  /** Outros indicadores, na mesma linha dos contadores (Gestão) */
  indicadores?: ReactNode;
  /** Faixa controlada por quem usa (Gestão: na URL) */
  faixa?: Faixa | null;
  aoMudarFaixa?: (f: Faixa | null) => void;
  /** Detalhe das atrasadas, à mostra quando a faixa "Atrasadas" está escolhida */
  resumoAtrasadas?: string;
  /** D317 — só as rotinas de um responsável (Gestão) */
  responsavelId?: string;
  /** D335 — endereço do "Abrir todas no Painel" (Gestão do Gestor) */
  abrirTodasEm?: string;
}) {
  const { sessao } = useAuth();
  const gestao = escopo === 'escritorio';
  const carteiraNoCelular = useCelularDaEquipe() && !gestao;
  const porPagina = gestao ? POR_PAGINA_GESTAO : POR_PAGINA;
  const [faixaLocal, setFaixaLocal] = useState<Faixa | null>(null);
  const faixa = aoMudarFaixa ? (faixaDeFora ?? null) : faixaLocal;
  const setFaixa = (nova: Faixa | null) => {
    if (!aoMudarFaixa) return setFaixaLocal(nova);
    aoMudarFaixa(nova);
    setPagina(1);
  };
  const [pagina, setPagina] = useState(1);
  // Outro responsável, outra lista: volta à primeira página
  const [responsavelAnterior, setResponsavelAnterior] = useState(responsavelId);
  if (responsavelAnterior !== responsavelId) {
    setResponsavelAnterior(responsavelId);
    setPagina(1);
  }
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'vencimentos', escopo, faixa, pagina, responsavelId],
    queryFn: () => api.get<RespostaVencimentos>(`/interno/vencimentos${qs({ escopo, faixa: faixa ?? '', pagina, porPagina, responsavelId })}`),
    placeholderData: (anterior) => anterior,
  });
  const escolher = (f: Faixa) => {
    setFaixa(faixa === f ? null : f);
    setPagina(1);
  };

  if (isLoading) return gestao ? <EsqueletoGestao soContadores={!indicadores} /> : carteiraNoCelular ? <EsqueletoCarteira /> : <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const c = data.contadores;
  const nada = c.ATRASADAS + c.HOJE + c.PROXIMOS_3 === 0;
  // Gestão: o título diz o recorte da lista, na linha do "Abrir todas"
  const titulo = gestao ? (
    <h2 className="titulo-secao min-w-0" data-testid="titulo-lista-vencimentos">
      {TITULO_LISTA[faixa ?? 'TODAS']} <span className="font-normal text-texto-secundario">({data.total})</span>
      {faixa === 'ATRASADAS' && resumoAtrasadas && <span className="block text-xs font-normal text-texto-secundario">{resumoAtrasadas}</span>}
    </h2>
  ) : undefined;

  return (
    <section className="mb-6" aria-label="Aviso de vencimento" data-testid="faixa-vencimentos">
      <div className={gestao ? (indicadores ? GRADE_GESTAO : GRADE_SO_CONTADORES) : carteiraNoCelular ? GRADE_CARTEIRA_CELULAR : 'grid grid-cols-1 gap-2 sm:grid-cols-3'}>
        {CONTADORES.map(({ faixa: f, rotulo, apoio, cor }) => (
          <CartaoIndicador key={f} rotulo={(gestao || carteiraNoCelular) && f === 'PROXIMOS_3' ? 'Próximos 3 dias' : rotulo} valor={c[f]} apoio={apoio} cor={cor} ativo={faixa === f} aoClicar={() => escolher(f)} testid={`contador-${f}`} />
        ))}
        {indicadores}
      </div>

      {nada ? (
        <p className="mt-3 flex items-center gap-2 rounded-xl border border-borda bg-superficie px-4 py-3 text-sm text-texto" data-testid="nada-vencendo">
          <CheckCircle2 className="h-5 w-5 text-sucesso" aria-hidden /> Nada vencendo nos próximos dias
        </p>
      ) : (
        <div className="sombra-suave mt-3 rounded-2xl border border-borda bg-bloco">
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
              <ListaEmpresas key={`${faixa}|${pagina}|${responsavelId}`} empresas={empresasDasRotinas(data.itens)} mostrarResponsavel={sessao?.usuario.perfilInterno !== 'FISCAL'} mostrarCompetencia titulo={titulo} abrirTodasEm={abrirTodasEm} />
              <Paginacao pagina={pagina} porPagina={porPagina} total={data.totalEmpresas} aoMudar={setPagina} />
            </>
          )}
        </div>
      )}
    </section>
  );
}
