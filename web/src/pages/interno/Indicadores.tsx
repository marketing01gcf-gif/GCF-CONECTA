import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { LineChart as IconeGrafico } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { formatarDias, formatarPercentual } from '../../lib/formato';
import { CabecalhoPagina, Cartao, Carregando, EstadoErro, EstadoVazio, TabelaResponsiva } from '../../components/ui';
import { useEquipe } from './Empresas';
import { useTiposRotina } from './rotinas/ConfigRotinas';

interface Resumo {
  rotinas: number;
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
}

interface Resposta {
  competencia: { chave: string; rotulo: string } | null;
  competencias: { chave: string; rotulo: string }[];
  atual: Resumo | null;
  serie: (Resumo & { competencia: string; chave: string })[];
  porResponsavel: { id: string; nome: string; total: number; concluidas: number; atrasadas: number; aguardandoCliente: number }[];
  porRotina: { id: string; nome: string; total: number; concluidas: number; atrasadas: number; aguardandoCliente: number }[];
}

// Paleta categórica (slots 1–3) validada para daltonismo; tinta de texto separada da cor das séries.
const SERIE = ['#257de0', '#f47230', '#00b894'];
const GRADE = '#e7e7e7';
const EIXO = '#c2c2c2';
const TINTA_SECUNDARIA = '#666666';

const pct = (v: number | null) => (v === null ? null : Math.round(v * 1000) / 10);

export function Indicadores() {
  const [f, setF] = useState({ competencia: '', tipoRotinaId: '', responsavelId: '' });
  const tipos = useTiposRotina();
  const equipe = useEquipe();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'indicadores', f],
    queryFn: () => api.get<Resposta>(`/interno/indicadores${qs(f)}`),
    placeholderData: (a) => a,
  });

  const serie = (data?.serie ?? []).map((s) => ({
    competencia: s.competencia,
    portal: pct(s.percentualViaPortal),
    confirmacao: pct(s.taxaConfirmacao),
    resolvidas: pct(s.percentualResolvidas),
    envio: s.tempoMedioEnvioDias === null ? null : Math.round(s.tempoMedioEnvioDias * 10) / 10,
    publicacao: s.tempoMedioDocumentacaoAtePublicacaoDias === null ? null : Math.round(s.tempoMedioDocumentacaoAtePublicacaoDias * 10) / 10,
    atrasoDocs: s.atrasoDocumentacao,
  }));
  const a = data?.atual;

  return (
    <>
      <CabecalhoPagina titulo="Indicadores" subtitulo={data?.competencia ? `Competência ${data.competencia.rotulo} · evolução das últimas ${serie.length} competências` : undefined} />

      {/* Filtros: uma linha acima dos gráficos */}
      <div className="mb-5 flex flex-wrap gap-3">
        <select className="campo-input w-40" aria-label="Competência" value={f.competencia || data?.competencia?.chave || ''} onChange={(e) => setF({ ...f, competencia: e.target.value })}>
          {(data?.competencias ?? []).map((c) => (
            <option key={c.chave} value={c.chave}>
              {c.rotulo}
            </option>
          ))}
        </select>
        <select className="campo-input w-56" aria-label="Rotina" value={f.tipoRotinaId} onChange={(e) => setF({ ...f, tipoRotinaId: e.target.value })}>
          <option value="">Todas as rotinas</option>
          {(tipos.data ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </select>
        <select className="campo-input w-56" aria-label="Responsável" value={f.responsavelId} onChange={(e) => setF({ ...f, responsavelId: e.target.value })}>
          <option value="">Todos os responsáveis</option>
          {(equipe.data ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.nome}
            </option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <Carregando />
      ) : error ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : !a ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <EstadoVazio icone={<IconeGrafico className="h-10 w-10" />} titulo="Sem dados ainda" descricao="Os indicadores aparecem depois que a primeira competência é aberta." />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Indicador rotulo="Documentos recebidos pelo portal" valor={formatarPercentual(a.percentualViaPortal)} contexto={`${a.documentosViaPortal} pelo portal · ${a.documentosForaPortal} por outros canais`} />
            <Indicador rotulo="Tempo médio de envio pelo cliente" valor={formatarDias(a.tempoMedioEnvioDias)} contexto="Da solicitação até o primeiro envio" />
            <Indicador
              rotulo="Apurações atrasadas por documentação"
              valor={String(a.atrasoDocumentacao)}
              contexto={`${formatarPercentual(a.percentualAtrasoDocumentacao)} das ${a.rotinasComDocumentacao} rotinas com documentos · hoje: ${a.atrasadasCliente} por documentação, ${a.atrasadasInterno} internas`}
            />
            <Indicador rotulo="Documentação completa → publicação" valor={formatarDias(a.tempoMedioDocumentacaoAtePublicacaoDias)} contexto={`${a.publicadasAposVencimento} publicada(s) após o vencimento`} />
            <Indicador rotulo="Taxa de confirmação de recebimento" valor={formatarPercentual(a.taxaConfirmacao)} contexto={`Tempo médio até confirmar: ${formatarDias(a.tempoMedioConfirmacaoDias)}`} />
            <Indicador rotulo="Solicitações resolvidas" valor={formatarPercentual(a.percentualResolvidas)} contexto={`${a.solicitacoesResolvidas} de ${a.solicitacoes} · ${a.complementosPendentes} complemento(s) pendente(s)`} />
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Cartao titulo="Portal, confirmação e resolução (%)">
              <Grafico altura={260}>
                <LineChart data={serie} margin={{ top: 16, right: 56, bottom: 4, left: -8 }}>
                  <CartesianGrid vertical={false} stroke={GRADE} />
                  <XAxis dataKey="competencia" tick={{ fontSize: 12, fill: TINTA_SECUNDARIA }} axisLine={{ stroke: EIXO }} tickLine={false} />
                  <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 12, fill: TINTA_SECUNDARIA }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(v) => (v === null || v === undefined ? '—' : `${String(v).replace('.', ',')}%`)} />
                  <Legend wrapperStyle={{ fontSize: 12, color: TINTA_SECUNDARIA }} />
                  {linha({ chave: 'portal', nome: 'Recebidos pelo portal', cor: SERIE[0], total: serie.length, sufixo: '%', })}
                  {linha({ chave: 'confirmacao', nome: 'Confirmação de recebimento', cor: SERIE[1], total: serie.length, sufixo: '%', })}
                  {linha({ chave: 'resolvidas', nome: 'Solicitações resolvidas', cor: SERIE[2], total: serie.length, sufixo: '%', })}
                </LineChart>
              </Grafico>
            </Cartao>

            <Cartao titulo="Tempos médios (dias)">
              <Grafico altura={260}>
                <LineChart data={serie} margin={{ top: 16, right: 56, bottom: 4, left: -8 }}>
                  <CartesianGrid vertical={false} stroke={GRADE} />
                  <XAxis dataKey="competencia" tick={{ fontSize: 12, fill: TINTA_SECUNDARIA }} axisLine={{ stroke: EIXO }} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: TINTA_SECUNDARIA }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(v) => (v === null || v === undefined ? '—' : `${String(v).replace('.', ',')} dia(s)`)} />
                  <Legend wrapperStyle={{ fontSize: 12, color: TINTA_SECUNDARIA }} />
                  {linha({ chave: 'envio', nome: 'Envio pelo cliente', cor: SERIE[0], total: serie.length, sufixo: 'd', })}
                  {linha({ chave: 'publicacao', nome: 'Documentação completa → publicação', cor: SERIE[1], total: serie.length, sufixo: 'd', })}
                </LineChart>
              </Grafico>
            </Cartao>

            <Cartao titulo="Rotinas com documentação enviada após o prazo">
              <Grafico altura={220}>
                <BarChart data={serie} margin={{ top: 20, right: 8, bottom: 4, left: -16 }}>
                  <CartesianGrid vertical={false} stroke={GRADE} />
                  <XAxis dataKey="competencia" tick={{ fontSize: 12, fill: TINTA_SECUNDARIA }} axisLine={{ stroke: EIXO }} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: TINTA_SECUNDARIA }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: 'rgba(11,11,11,0.04)' }} formatter={(v) => [`${v} rotina(s)`, 'Documentação após o prazo']} />
                  <Bar dataKey="atrasoDocs" name="Documentação após o prazo" fill={SERIE[0]} radius={[4, 4, 0, 0]} maxBarSize={36}>
                    <LabelList dataKey="atrasoDocs" position="top" style={{ fontSize: 11, fill: TINTA_SECUNDARIA }} />
                  </Bar>
                </BarChart>
              </Grafico>
            </Cartao>

            <Cartao titulo="Tabela da evolução" semPadding>
              <TabelaResponsiva>
                <table className="tabela tabular-nums">
                  <thead>
                    <tr>
                      <th>Competência</th>
                      <th>Portal</th>
                      <th>Confirmação</th>
                      <th>Resolvidas</th>
                      <th>Envio (dias)</th>
                      <th>Publicação (dias)</th>
                      <th>Docs após prazo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {serie.map((s) => (
                      <tr key={s.competencia}>
                        <td className="font-medium">{s.competencia}</td>
                        <td>{s.portal === null ? '—' : `${String(s.portal).replace('.', ',')}%`}</td>
                        <td>{s.confirmacao === null ? '—' : `${String(s.confirmacao).replace('.', ',')}%`}</td>
                        <td>{s.resolvidas === null ? '—' : `${String(s.resolvidas).replace('.', ',')}%`}</td>
                        <td>{s.envio === null ? '—' : String(s.envio).replace('.', ',')}</td>
                        <td>{s.publicacao === null ? '—' : String(s.publicacao).replace('.', ',')}</td>
                        <td>{s.atrasoDocs}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TabelaResponsiva>
            </Cartao>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <TabelaQuebra titulo={`Por responsável — ${data?.competencia?.rotulo}`} linhas={data!.porResponsavel} />
            <TabelaQuebra titulo={`Por rotina — ${data?.competencia?.rotulo}`} linhas={data!.porRotina} />
          </div>
        </div>
      )}
    </>
  );
}

function Indicador({ rotulo, valor, contexto }: { rotulo: string; valor: string; contexto: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <p className="text-sm font-medium text-slate-600">{rotulo}</p>
      <p className="mt-1 text-3xl font-bold text-slate-900">{valor}</p>
      <p className="mt-1 text-xs text-slate-500">{contexto}</p>
    </div>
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

/** Linha de 2px com marcadores de 8px e rótulo direto apenas no último ponto. */
function linha({ chave, nome, cor, total, sufixo }: { chave: string; nome: string; cor: string; total: number; sufixo: string }) {
  return (
    <Line type="monotone" dataKey={chave} name={nome} stroke={cor} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: '#ffffff' }} activeDot={{ r: 6 }} connectNulls isAnimationActive={false}>
      <LabelList
        dataKey={chave}
        content={(p) => {
          const { x, y, value, index } = p as { x?: number; y?: number; value?: number | null; index?: number };
          if (index !== total - 1 || value === null || value === undefined || x === undefined || y === undefined) return null;
          return (
            <text x={Number(x) + 8} y={Number(y) + 4} fontSize={11} fill="#191919">
              {`${String(value).replace('.', ',')}${sufixo === '%' ? '%' : 'd'}`}
            </text>
          );
        }}
      />
    </Line>
  );
}

function TabelaQuebra({ titulo, linhas }: { titulo: string; linhas: Resposta['porResponsavel'] }) {
  return (
    <Cartao titulo={titulo} semPadding>
      <TabelaResponsiva>
        <table className="tabela tabular-nums">
          <thead>
            <tr>
              <th>Nome</th>
              <th className="text-right">Rotinas</th>
              <th className="text-right">Concluídas</th>
              <th className="text-right">Aguardando cliente</th>
              <th className="text-right">Atrasadas</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {linhas.map((l) => (
              <tr key={l.id}>
                <td>{l.nome}</td>
                <td className="text-right">{l.total}</td>
                <td className="text-right">
                  {l.concluidas} <span className="text-xs text-slate-400">({formatarPercentual(l.total ? l.concluidas / l.total : null)})</span>
                </td>
                <td className="text-right">{l.aguardandoCliente}</td>
                <td className={l.atrasadas ? 'text-right font-semibold text-red-700' : 'text-right'}>{l.atrasadas}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TabelaResponsiva>
    </Cartao>
  );
}
