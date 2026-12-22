import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { api, qs } from '../lib/api';
import type { LinhaPainel } from '../lib/tiposRotinas';
import { Botao, Carregando, EstadoErro, Paginacao } from './ui';
import { CartaoIndicador, EsqueletoIndicadores, type CorIndicador } from './indicador';
import { empresasDasRotinas, ListaEmpresas } from './listaEmpresas';

/**
 * Aviso de vencimento (ajustes do supervisor, item 3): três contadores clicáveis — "Atrasadas", "Vencem hoje" e
 * "Vencem nos próximos 3 dias" — pelo prazo interno E pelo vencimento fiscal. Cada contador filtra a lista abaixo
 * (agrupada por empresa); tocar de novo tira o filtro. Os contadores servem à Gestão (o escritório todo) e a Minhas
 * atividades (D515, dentro do Painel); a lista daqui é a da Gestão.
 * D298 — na Gestão, os três contadores dividem a linha com os outros indicadores (`indicadores`) e a faixa escolhida
 * vem da URL (`faixa` e `aoMudarFaixa`).
 */

export type Faixa = 'ATRASADAS' | 'HOJE' | 'PROXIMOS_3';
export const ehFaixa = (v: string | null): v is Faixa => v === 'ATRASADAS' || v === 'HOJE' || v === 'PROXIMOS_3';

interface RespostaVencimentos {
  faixa: Faixa | null;
  diasProximos: number;
  contadores: Record<Faixa, number>;
  itens: LinhaPainel[];
  totalEmpresas: number;
  total: number;
}

/** Na Gestão a lista é mais curta: o que pede ação primeiro, o resto na paginação */
const POR_PAGINA = 6;

const CONTADORES: { faixa: Faixa; rotulo: string; apoio: string; cor: CorIndicador }[] = [
  { faixa: 'ATRASADAS', rotulo: 'Atrasadas', apoio: 'rotinas fora do prazo', cor: 'vermelho' },
  { faixa: 'HOJE', rotulo: 'Vencem hoje', apoio: 'rotinas com prazo hoje', cor: 'ambar' },
  { faixa: 'PROXIMOS_3', rotulo: 'Vencem nos próximos 3 dias', apoio: 'rotinas a vencer', cor: 'azul' },
];

const TITULO_LISTA: Record<Faixa | 'TODAS', string> = {
  TODAS: 'Atrasadas e vencendo em até 3 dias',
  ATRASADAS: 'Atrasadas',
  HOJE: 'Vencem hoje',
  PROXIMOS_3: 'Vencem nos próximos 3 dias',
};

const GRADE_GESTAO = 'grid grid-cols-2 gap-2 [&>:first-child]:col-span-2 md:grid-cols-5 md:[&>:first-child]:col-span-1';
/** Minhas atividades: só os 3 contadores, na linha toda; no celular (D343), "Atrasadas" na largura toda e os outros dois lado a lado */
const GRADE_SO_CONTADORES = 'grid grid-cols-2 gap-2 [&>:first-child]:col-span-2 md:grid-cols-3 md:[&>:first-child]:col-span-1';

/** D336 e D341 — os números e a lista enquanto carregam: a tela não pula (Gestão, 6 números; Minhas atividades, 3). */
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

interface PropsContadores {
  valores: Record<Faixa, number>;
  faixa: Faixa | null;
  aoEscolher: (f: Faixa | null) => void;
  curto?: boolean;
}

/** Os três cartões, para a grade de quem os usa (Gestão e o resumo de Minhas atividades, D516). */
export function CartoesDePrazo({ valores, faixa, aoEscolher, curto }: PropsContadores) {
  return (
    <>
      {CONTADORES.map(({ faixa: f, rotulo, apoio, cor }) => (
        <CartaoIndicador key={f} rotulo={curto && f === 'PROXIMOS_3' ? 'Próximos 3 dias' : rotulo} valor={valores[f]} apoio={apoio} cor={cor} ativo={faixa === f} aoClicar={() => aoEscolher(faixa === f ? null : f)} testid={`contador-${f}`} />
      ))}
    </>
  );
}

/** Os três contadores; com `outros`, os demais indicadores dividem a linha (Gestão). */
export function ContadoresVencimento({ outros, ...props }: PropsContadores & { outros?: ReactNode }) {
  return (
    <div className={outros ? GRADE_GESTAO : GRADE_SO_CONTADORES}>
      <CartoesDePrazo {...props} />
      {outros}
    </div>
  );
}

export function NadaVencendo() {
  return (
    <p className="mt-3 flex items-center gap-2 rounded-xl border border-borda bg-superficie px-4 py-3 text-sm text-texto" data-testid="nada-vencendo">
      <CheckCircle2 className="h-5 w-5 text-sucesso" aria-hidden /> Nada vencendo nos próximos dias
    </p>
  );
}

export function Vencimentos({
  indicadores,
  faixa,
  aoMudarFaixa,
  resumoAtrasadas,
  responsavelId = '',
  abrirTodasEm,
}: {
  /** Outros indicadores, na mesma linha dos contadores */
  indicadores: ReactNode;
  /** A faixa escolhida fica na URL da Gestão */
  faixa: Faixa | null;
  aoMudarFaixa: (f: Faixa | null) => void;
  /** Detalhe das atrasadas, à mostra quando a faixa "Atrasadas" está escolhida */
  resumoAtrasadas?: string;
  /** D317 — só as rotinas de um responsável */
  responsavelId?: string;
  /** D335 — endereço do "Abrir todas no Painel" (Gestor) */
  abrirTodasEm?: string;
}) {
  const [pagina, setPagina] = useState(1);
  const setFaixa = (nova: Faixa | null) => {
    aoMudarFaixa(nova);
    setPagina(1);
  };
  // Outro responsável, outra lista: volta à primeira página
  const [responsavelAnterior, setResponsavelAnterior] = useState(responsavelId);
  if (responsavelAnterior !== responsavelId) {
    setResponsavelAnterior(responsavelId);
    setPagina(1);
  }
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'vencimentos', faixa, pagina, responsavelId],
    queryFn: () => api.get<RespostaVencimentos>(`/interno/vencimentos${qs({ escopo: 'escritorio', faixa: faixa ?? '', pagina, porPagina: POR_PAGINA, responsavelId })}`),
    placeholderData: (anterior) => anterior,
  });

  if (isLoading) return <EsqueletoGestao />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const c = data.contadores;
  const nada = c.ATRASADAS + c.HOJE + c.PROXIMOS_3 === 0;
  // O título diz o recorte da lista, na linha do "Abrir todas"
  const titulo = (
    <h2 className="titulo-secao min-w-0" data-testid="titulo-lista-vencimentos">
      {TITULO_LISTA[faixa ?? 'TODAS']} <span className="font-normal text-texto-secundario">({data.total})</span>
      {faixa === 'ATRASADAS' && resumoAtrasadas && <span className="block text-xs font-normal text-texto-secundario">{resumoAtrasadas}</span>}
    </h2>
  );

  return (
    <section className="mb-6" aria-label="Aviso de vencimento" data-testid="faixa-vencimentos">
      <ContadoresVencimento valores={c} faixa={faixa} aoEscolher={setFaixa} curto outros={indicadores} />
      {nada ? (
        <NadaVencendo />
      ) : (
        <div className="sombra-suave mt-3 rounded-2xl border border-borda bg-bloco">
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
              <ListaEmpresas key={`${faixa}|${pagina}|${responsavelId}`} empresas={empresasDasRotinas(data.itens)} mostrarResponsavel mostrarCompetencia titulo={titulo} abrirTodasEm={abrirTodasEm} />
              <Paginacao pagina={pagina} porPagina={POR_PAGINA} total={data.totalEmpresas} aoMudar={setPagina} />
            </>
          )}
        </div>
      )}
    </section>
  );
}
