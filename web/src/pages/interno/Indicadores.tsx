import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { LineChart as IconeGrafico } from 'lucide-react';
import { ROTULO_EVIDENCIA, type Evidencia } from '@shared/dominio';
import { api, qs } from '../../lib/api';
import { rotuloTipoDivergencia } from '../../components/divergencias';
import { FiltroResponsavel, nomeDoResponsavel, useEmpresasPorResponsavel } from '../../components/filtroResponsavel';
import { FiltrosEmFolha, FiltrosEmUso, ItemDaFolha } from '../../components/filtros';
import { useCelularDaEquipe } from '../../lib/celularDaEquipe';
import { CartaoIndicador, EsqueletoIndicadores } from '../../components/indicador';
import { OpcoesCompetencia } from '../../components/situacaoCompetencia';
import { useCompetencias } from '../../lib/competencias';
import { formatarDias, formatarPercentual } from '../../lib/formato';
import { CabecalhoPagina, Cartao, Carregando, EstadoErro, EstadoVazio, TabelaResponsiva } from '../../components/ui';
import { GrupoDeSecoes, SecaoRecolhida } from '../../components/verMais';
import { useTiposRotina } from './rotinas/ConfigRotinas';
import { CORES_GRAFICO, DICA_GRAFICO, SERIE } from '../../lib/tema';

interface Resumo {
  rotinas: number;
  porStatus: Record<string, number>;
  concluidas: number;
  percentualViaPortal: number | null;
  documentosViaPortal: number;
  documentosForaPortal: number;
  tempoMedioEnvioDias: number | null;
  atrasoDocumentacao: number;
  rotinasComDocumentacao: number;
  percentualAtrasoDocumentacao: number | null;
  atrasadasCliente: number;
  atrasadasInterno: number;
  publicadasAposVencimento: number;
  tempoMedioDocumentacaoAtePublicacaoDias: number | null;
  taxaConfirmacao: number | null;
  tempoMedioConfirmacaoDias: number | null;
  solicitacoes: number;
  solicitacoesResolvidas: number;
  percentualResolvidas: number | null;
  complementosPendentes: number;
  // Bloco 7 — processo real
  evidencias?: Record<string, number>;
  evidenciasIdentificadas: number;
  taxaEvidenciaIdentificada: number | null;
  divergenciasTotal: number;
  divergenciasPorTipo?: Record<string, { abertas: number; resolvidas: number }>;
  entregasDisponibilizadas: number;
  tempoMedioIdentificacaoDisponibilizacaoDias: number | null;
  entregasVisualizadas: number;
  percentualVisualizacao: number | null;
  guiasComPagamentoDevido: number;
  pagamentosNoPrazo: number;
  pagamentosAposVencimento: number;
  guiasVencidasSemPagamento: number;
  percentualPagamentosNoPrazo: number | null;
  rotinasComDataRecomendada: number;
  recomendadasNaoAtendidas: number;
  percentualRecomendadaAtendida: number | null;
  rotinasComPreferencia: number;
  preferenciasNaoAtendidas: number;
}

type Quebra = { id: string; nome: string; total: number; concluidas: number; atrasadas: number; aguardandoCliente: number };
interface Resposta {
  competencia: { chave: string; rotulo: string } | null;
  competencias: { chave: string; rotulo: string }[];
  atual: Resumo | null;
  serie: (Resumo & { competencia: string; chave: string })[];
  porResponsavel: Quebra[];
  porRotina: Quebra[];
}

type Unidade = '%' | 'dias' | 'rotinas';
type Metrica = { id: string; rotulo: string; unidade: Unidade; valor: (r: Resumo) => number | null };
const pct = (v: number | null) => (v === null ? null : Math.round(v * 1000) / 10);
const dias = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);

/** D318 — o que pode ser visto no gráfico de evolução, uma medida por vez (e todas, lado a lado, na tabela de "Ver mais"). */
const METRICAS: Metrica[] = [
  { id: 'concluidas', rotulo: 'Rotinas com guia disponível', unidade: '%', valor: (r) => pct(r.rotinas ? r.concluidas / r.rotinas : null) },
  { id: 'portal', rotulo: 'Documentos pelo portal', unidade: '%', valor: (r) => pct(r.percentualViaPortal) },
  { id: 'confirmacao', rotulo: 'Confirmação do cliente', unidade: '%', valor: (r) => pct(r.taxaConfirmacao) },
  { id: 'resolvidas', rotulo: 'Solicitações resolvidas', unidade: '%', valor: (r) => pct(r.percentualResolvidas) },
  { id: 'evidencia', rotulo: 'Evidência identificada', unidade: '%', valor: (r) => pct(r.taxaEvidenciaIdentificada) },
  { id: 'visualizacao', rotulo: 'Visualização pelo cliente', unidade: '%', valor: (r) => pct(r.percentualVisualizacao) },
  { id: 'pagamento', rotulo: 'Pagamentos no prazo', unidade: '%', valor: (r) => pct(r.percentualPagamentosNoPrazo) },
  { id: 'publicacao', rotulo: 'Documentos até a publicação', unidade: 'dias', valor: (r) => dias(r.tempoMedioDocumentacaoAtePublicacaoDias) },
  { id: 'envio', rotulo: 'Envio pelo cliente', unidade: 'dias', valor: (r) => dias(r.tempoMedioEnvioDias) },
  { id: 'disponibilizacao', rotulo: 'Identificação até a disponibilização', unidade: 'dias', valor: (r) => dias(r.tempoMedioIdentificacaoDisponibilizacaoDias) },
  { id: 'atrasoDocs', rotulo: 'Atrasadas por documentação', unidade: 'rotinas', valor: (r) => r.atrasoDocumentacao },
];
const comUnidade = (v: number | null | undefined, unidade: Unidade) => {
  if (v === null || v === undefined) return '—';
  const n = String(v).replace('.', ',');
  if (unidade === '%') return `${n}%`;
  return `${n} ${unidade === 'dias' ? (v === 1 ? 'dia' : 'dias') : v === 1 ? 'rotina' : 'rotinas'}`;
};

type Filtro = 'competencia' | 'tipoRotinaId' | 'responsavelId' | 'evolucao';

/**
 * D318 — só o que orienta a decisão fica à vista: 4 números e 2 gráficos simples, cada um com uma série (por isso sem
 * legenda). A medida do gráfico de evolução é escolhida no próprio gráfico; o resto está em "Ver mais".
 */
export function Indicadores() {
  // D307 — os filtros ficam na URL, como nas outras telas
  const [sp, setSp] = useSearchParams();
  const f = { competencia: sp.get('competencia') ?? '', tipoRotinaId: sp.get('tipoRotinaId') ?? '', responsavelId: sp.get('responsavelId') ?? '' };
  const metrica = METRICAS.find((m) => m.id === sp.get('evolucao')) ?? METRICAS[0];
  const definir = (mudancas: Partial<Record<Filtro, string>>) =>
    setSp(
      (atual) => {
        const novo = new URLSearchParams(atual);
        for (const [k, v] of Object.entries(mudancas)) {
          if (v) novo.set(k, v);
          else novo.delete(k);
        }
        return novo;
      },
      { replace: true },
    );
  const tipos = useTiposRotina();
  const competencias = useCompetencias();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'indicadores', f],
    queryFn: () => api.get<Resposta>(`/interno/indicadores${qs(f)}`),
    placeholderData: (a) => a,
  });
  const a = data?.atual;
  const serie = data?.serie ?? [];
  const rotulo = data?.competencia?.rotulo ?? '';
  const celular = useCelularDaEquipe();
  const porResponsavel = useEmpresasPorResponsavel('true', celular && !!f.responsavelId);
  const seletorCompetencia = (
    <select className="campo-input w-full sm:w-52" aria-label="Competência" value={f.competencia || data?.competencia?.chave || ''} onChange={(e) => definir({ competencia: e.target.value })}>
      <OpcoesCompetencia lista={competencias.data} />
    </select>
  );
  const seletorRotina = (valor: string, aoMudar: (id: string) => void, className = 'campo-input') => (
    <select className={className} aria-label="Rotina" value={valor} onChange={(e) => aoMudar(e.target.value)}>
      <option value="">Todas as rotinas</option>
      {(tipos.data ?? []).map((t) => (
        <option key={t.id} value={t.id}>
          {t.nome}
        </option>
      ))}
    </select>
  );

  return (
    <>
      <CabecalhoPagina titulo="Indicadores" />

      {celular ? (
        // D337 — celular: a competência à mostra; Rotina e Responsável na folha de filtros
        <>
          <FiltrosEmFolha
            valores={{ tipoRotinaId: f.tipoRotinaId, responsavelId: f.responsavelId }}
            vazio={{ tipoRotinaId: '', responsavelId: '' }}
            ativos={(f.tipoRotinaId ? 1 : 0) + (f.responsavelId ? 1 : 0)}
            aoAplicar={definir}
            aoLado={seletorCompetencia}
          >
            {(v, mudar) => (
              <>
                <ItemDaFolha rotulo="Rotina">{seletorRotina(v.tipoRotinaId, (id) => mudar({ tipoRotinaId: id }))}</ItemDaFolha>
                <ItemDaFolha rotulo="Responsável">
                  <FiltroResponsavel valor={v.responsavelId} aoMudar={(id) => mudar({ responsavelId: id })} />
                </ItemDaFolha>
              </>
            )}
          </FiltrosEmFolha>
          <FiltrosEmUso
            filtros={[
              ...(f.tipoRotinaId ? [{ chave: 'tipoRotinaId', rotulo: `Rotina: ${(tipos.data ?? []).find((t) => t.id === f.tipoRotinaId)?.nome ?? 'a escolhida'}`, limpar: () => definir({ tipoRotinaId: '' }) }] : []),
              ...(f.responsavelId ? [{ chave: 'responsavelId', rotulo: `Responsável: ${nomeDoResponsavel(porResponsavel.data, f.responsavelId)}`, limpar: () => definir({ responsavelId: '' }) }] : []),
            ]}
            limparTodos={() => definir({ tipoRotinaId: '', responsavelId: '' })}
          />
        </>
      ) : (
        /* Filtros: uma linha acima dos gráficos */
        <div className="mb-4 flex flex-wrap gap-2">
          {seletorCompetencia}
          {seletorRotina(f.tipoRotinaId, (id) => definir({ tipoRotinaId: id }), 'campo-input min-w-32 flex-1 sm:max-w-56')}
          <FiltroResponsavel valor={f.responsavelId} aoMudar={(id) => definir({ responsavelId: id })} className="campo-input min-w-32 flex-1 sm:max-w-64" />
        </div>
      )}

      {isLoading ? (
        celular ? <EsqueletoIndicadores n={4} className="grid grid-cols-2 gap-2" /> : <Carregando />
      ) : error ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : !a ? (
        <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
          <EstadoVazio icone={<IconeGrafico className="h-10 w-10" />} titulo="Sem dados ainda" descricao="Os indicadores aparecem depois que a primeira competência é aberta." />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="indicadores-principais">
            <CartaoIndicador rotulo="Guia disponível" valor={formatarPercentual(a.rotinas ? a.concluidas / a.rotinas : null)} apoio={`${a.concluidas} de ${a.rotinas}${a.porStatus.RECEBIMENTO_CONFIRMADO ? ` · ${a.porStatus.RECEBIMENTO_CONFIRMADO} ${a.porStatus.RECEBIMENTO_CONFIRMADO === 1 ? 'confirmada' : 'confirmadas'}` : ''}`} cor="concluido" />
            <CartaoIndicador rotulo="Atrasadas" valor={a.atrasadasCliente + a.atrasadasInterno} apoio={`${a.atrasadasCliente} pelo cliente · ${a.atrasadasInterno} internas`} cor="vermelho" />
            <CartaoIndicador rotulo="Documentos pelo portal" valor={formatarPercentual(a.percentualViaPortal)} apoio={`${a.documentosViaPortal} pelo portal · ${a.documentosForaPortal} por fora`} cor="azul" />
            <CartaoIndicador rotulo={celular ? 'Docs até a publicação' : 'Documentos até a publicação'} valor={formatarDias(a.tempoMedioDocumentacaoAtePublicacaoDias)} apoio={`${a.publicadasAposVencimento} depois do vencimento`} cor="azul" />
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-2" data-testid="indicadores-graficos">
            <Evolucao serie={serie} metrica={metrica} aoMudar={(id) => definir({ evolucao: id === METRICAS[0].id ? '' : id })} />
            {/* Com um responsável escolhido, comparar pessoas não diz nada: compara as rotinas dele */}
            {f.responsavelId ? <Concluidas titulo="Guia disponível por rotina" linhas={data!.porRotina} /> : <Concluidas titulo="Guia disponível por responsável" linhas={data!.porResponsavel} />}
          </div>

          <GrupoDeSecoes id="indicadores-ver-mais" titulo="Ver mais">
            <SecaoRecolhida id="indicadores-processo" titulo="Outros números" resumo={rotulo}>
              <OutrosNumeros a={a} />
            </SecaoRecolhida>
            <SecaoRecolhida id="indicadores-evolucao" titulo="Evolução em tabela" resumo={`${serie.length} competências`}>
              <TabelaEvolucao serie={serie} />
            </SecaoRecolhida>
            <SecaoRecolhida id="indicadores-divergencias" titulo="Divergências por tipo" total={a.divergenciasTotal}>
              <TabelaDivergencias a={a} />
            </SecaoRecolhida>
            <SecaoRecolhida id="indicadores-responsavel" titulo="Por responsável" resumo={rotulo}>
              <TabelaQuebra linhas={data!.porResponsavel} />
            </SecaoRecolhida>
            <SecaoRecolhida id="indicadores-rotina" titulo="Por rotina" resumo={rotulo}>
              <TabelaQuebra linhas={data!.porRotina} />
            </SecaoRecolhida>
          </GrupoDeSecoes>
        </>
      )}
    </>
  );
}

/** Gráfico 1: como UMA medida andou nas últimas competências. A medida é o título (um seletor). */
function Evolucao({ serie, metrica, aoMudar }: { serie: Resposta['serie']; metrica: Metrica; aoMudar: (id: string) => void }) {
  // D338 — no celular, menos sobra à direita (o valor do último ponto ainda cabe)
  const celular = useCelularDaEquipe();
  const pontos = serie.map((s) => ({ competencia: s.competencia, valor: metrica.valor(s) }));
  const temDados = pontos.some((p) => p.valor !== null);
  const tinta = { fontSize: 12, fill: CORES_GRAFICO.tintaSecundaria };
  return (
    <Cartao
      titulo="Evolução"
      acoes={
        <select className="campo-input w-full sm:w-72" aria-label="Medida do gráfico" value={metrica.id} onChange={(e) => aoMudar(e.target.value)} data-testid="medida-evolucao">
          {METRICAS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.rotulo} ({m.unidade})
            </option>
          ))}
        </select>
      }
    >
      {temDados ? (
        <Grafico altura={240}>
          <LineChart data={pontos} margin={{ top: 16, right: celular ? 36 : 48, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} stroke={CORES_GRAFICO.grade} />
            <XAxis dataKey="competencia" tick={tinta} axisLine={{ stroke: CORES_GRAFICO.eixo }} tickLine={false} />
            <YAxis domain={metrica.unidade === '%' ? [0, 100] : [0, 'auto']} ticks={metrica.unidade === '%' ? [0, 50, 100] : undefined} tickCount={4} allowDecimals={false} tickFormatter={(v) => (metrica.unidade === '%' ? `${v}%` : String(v))} tick={tinta} axisLine={false} tickLine={false} />
            <Tooltip {...DICA_GRAFICO} cursor={{ stroke: CORES_GRAFICO.eixo }} formatter={(v) => [comUnidade(v as number | null, metrica.unidade), metrica.rotulo]} />
            <Line type="linear" dataKey="valor" stroke={SERIE[0]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: CORES_GRAFICO.superficie }} activeDot={{ r: 6 }} connectNulls isAnimationActive={false}>
              {/* Só o último ponto leva o valor escrito; os outros aparecem ao passar o mouse e na tabela */}
              <LabelList
                dataKey="valor"
                content={(p) => {
                  const { x, y, value, index } = p as { x?: number; y?: number; value?: number | null; index?: number };
                  if (index !== pontos.length - 1 || value === null || value === undefined || x === undefined || y === undefined) return null;
                  return (
                    <text x={Number(x) + 9} y={Number(y) + 4} fontSize={12} fontWeight={600} fill={CORES_GRAFICO.tinta}>
                      {String(value).replace('.', ',')}
                      {metrica.unidade === '%' && '%'}
                    </text>
                  );
                }}
              />
            </Line>
          </LineChart>
        </Grafico>
      ) : (
        <p className="py-16 text-center text-sm text-texto-secundario">Sem dados desta medida nas últimas competências.</p>
      )}
    </Cartao>
  );
}

const NO_GRAFICO = 8;

/** Gráfico 2: barras de "quanto já tem guia disponível" (D357: inclui as já confirmadas), com o valor escrito ao lado (quem está mais longe de terminar vem primeiro). */
function Concluidas({ titulo, linhas }: { titulo: string; linhas: Quebra[] }) {
  const parte = (l: Quebra) => (l.total ? l.concluidas / l.total : 0);
  const ordenadas = [...linhas].sort((x, y) => parte(x) - parte(y) || y.total - x.total);
  const aVista = ordenadas.slice(0, NO_GRAFICO);
  return (
    <Cartao titulo={titulo}>
      {aVista.length === 0 ? (
        <p className="py-16 text-center text-sm text-texto-secundario">Nenhuma rotina com estes filtros.</p>
      ) : (
        <ul className="space-y-3" data-testid="grafico-concluidas">
          {aVista.map((l) => (
            <li key={l.id}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-texto" title={l.nome}>
                  {l.nome}
                </span>
                <span className="shrink-0 text-xs text-texto-secundario tabular-nums">
                  <strong className="text-sm font-semibold text-texto">{formatarPercentual(parte(l))}</strong> · {l.concluidas} de {l.total}
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-xs bg-borda" aria-hidden>
                <div className="h-full rounded-r-xs" style={{ width: `${parte(l) * 100}%`, background: SERIE[0] }} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {linhas.length > NO_GRAFICO && (
        <p className="mt-3 text-xs text-texto-secundario">
          Os {NO_GRAFICO} com menos guias disponíveis, de {linhas.length}. Todos em "Ver mais".
        </p>
      )}
    </Cartao>
  );
}

/** Os números de apoio da competência: cliente, processo (evidência → pagamento) e divergências. */
function OutrosNumeros({ a }: { a: Resumo }) {
  const ev = a.evidencias ?? {};
  const tipos = Object.values(a.divergenciasPorTipo ?? {});
  const soma = (k: 'abertas' | 'resolvidas') => tipos.reduce((s, v) => s + v[k], 0);
  return (
    <div className="grid gap-x-6 sm:grid-cols-2 xl:grid-cols-3" data-testid="indicadores-processo">
      <Numero rotulo="Envio pelo cliente" valor={formatarDias(a.tempoMedioEnvioDias)} apoio="Do pedido ao primeiro envio" />
      <Numero rotulo="Atrasadas por documentação" valor={a.atrasoDocumentacao} apoio={`${formatarPercentual(a.percentualAtrasoDocumentacao)} das ${a.rotinasComDocumentacao} rotinas com documentos`} />
      <Numero rotulo="Solicitações resolvidas" valor={formatarPercentual(a.percentualResolvidas)} apoio={`${a.solicitacoesResolvidas} de ${a.solicitacoes} · ${a.complementosPendentes} com complemento`} />
      <Numero
        rotulo="Evidência identificada"
        valor={formatarPercentual(a.taxaEvidenciaIdentificada)}
        apoio={`${a.evidenciasIdentificadas} de ${a.rotinas} rotinas · ${(['NAO_LOCALIZADA', 'EM_CONFERENCIA', 'DIVERGENTE'] as Evidencia[]).map((k) => `${ev[k] ?? 0} ${ROTULO_EVIDENCIA[k].toLowerCase()}`).join(' · ')}`}
      />
      <Numero rotulo="Identificação → disponibilização" valor={formatarDias(a.tempoMedioIdentificacaoDisponibilizacaoDias)} apoio={`${a.entregasDisponibilizadas} entrega(s) disponibilizada(s)`} />
      <Numero rotulo="Confirmação do cliente" valor={formatarPercentual(a.taxaConfirmacao)} apoio={`Em média, ${formatarDias(a.tempoMedioConfirmacaoDias)}`} />
      <Numero rotulo="Visualização pelo cliente" valor={formatarPercentual(a.percentualVisualizacao)} apoio={`${a.entregasVisualizadas} de ${a.entregasDisponibilizadas} entregas abertas ou baixadas`} />
      <Numero
        rotulo="Pagamentos informados até o vencimento"
        valor={formatarPercentual(a.percentualPagamentosNoPrazo)}
        apoio={`${a.pagamentosNoPrazo} no prazo · ${a.pagamentosAposVencimento} depois · ${a.guiasVencidasSemPagamento} vencida(s) sem informação`}
      />
      <Numero
        rotulo="Data recomendada atendida"
        valor={formatarPercentual(a.percentualRecomendadaAtendida)}
        apoio={`${a.recomendadasNaoAtendidas} não atendida(s) de ${a.rotinasComDataRecomendada} · preferências não atendidas: ${a.preferenciasNaoAtendidas} de ${a.rotinasComPreferencia}`}
      />
      <Numero rotulo="Divergências na competência" valor={a.divergenciasTotal} apoio={`${soma('abertas')} aberta(s) · ${soma('resolvidas')} resolvida(s)`} />
    </div>
  );
}

/** Número de apoio, sem cartão: rótulo, valor e uma linha curta. */
function Numero({ rotulo, valor, apoio }: { rotulo: string; valor: string | number; apoio: string }) {
  return (
    <div className="min-w-0 border-b border-borda px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-texto">{rotulo}</span>
        <strong className="shrink-0 text-base font-semibold text-texto tabular-nums">{valor}</strong>
      </div>
      <p className="mt-0.5 text-xs text-texto-secundario">{apoio}</p>
    </div>
  );
}

/** Todas as medidas, uma por linha, com as competências nas colunas. */
function TabelaEvolucao({ serie }: { serie: Resposta['serie'] }) {
  return (
    <TabelaResponsiva>
      <table className="tabela tabular-nums" data-testid="tabela-evolucao">
        <thead>
          <tr>
            <th>Medida</th>
            {serie.map((s) => (
              <th key={s.chave} className="text-right">
                {s.competencia}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {METRICAS.map((m) => (
            <tr key={m.id}>
              <td className="font-medium text-texto">{m.rotulo}</td>
              {serie.map((s) => (
                <td key={s.chave} className="text-right whitespace-nowrap">
                  {comUnidade(m.valor(s), m.unidade)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TabelaResponsiva>
  );
}

function TabelaDivergencias({ a }: { a: Resumo }) {
  const tipos = Object.entries(a.divergenciasPorTipo ?? {}).sort((x, y) => y[1].abertas + y[1].resolvidas - (x[1].abertas + x[1].resolvidas));
  return (
    <TabelaResponsiva>
      <table className="tabela tabular-nums" data-testid="divergencias-por-tipo">
        <thead>
          <tr>
            <th>Tipo</th>
            <th className="text-right">Abertas</th>
            <th className="text-right">Resolvidas</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {tipos.map(([tipo, v]) => (
            <tr key={tipo}>
              <td>{rotuloTipoDivergencia(tipo)}</td>
              <td className={v.abertas ? 'text-right font-semibold text-texto' : 'text-right'}>{v.abertas}</td>
              <td className="text-right">{v.resolvidas}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TabelaResponsiva>
  );
}

function TabelaQuebra({ linhas }: { linhas: Quebra[] }) {
  return (
    <TabelaResponsiva>
      <table className="tabela tabular-nums">
        <thead>
          <tr>
            <th>Nome</th>
            <th className="text-right">Rotinas</th>
            <th className="text-right">Guia disponível</th>
            <th className="text-right">Aguardando cliente</th>
            <th className="text-right">Atrasadas</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {linhas.map((l) => (
            <tr key={l.id}>
              <td>{l.nome}</td>
              <td className="text-right">{l.total}</td>
              <td className="text-right">
                {l.concluidas} <span className="text-xs text-texto-terciario">({formatarPercentual(l.total ? l.concluidas / l.total : null)})</span>
              </td>
              <td className="text-right">{l.aguardandoCliente}</td>
              <td className={l.atrasadas ? 'text-right font-semibold text-perigo' : 'text-right'}>{l.atrasadas}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TabelaResponsiva>
  );
}

function Grafico({ altura, children }: { altura: number; children: ReactNode }) {
  return (
    <div style={{ height: altura }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        {children as React.ReactElement}
      </ResponsiveContainer>
    </div>
  );
}
