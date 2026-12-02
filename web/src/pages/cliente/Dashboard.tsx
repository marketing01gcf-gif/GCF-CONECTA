import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, CheckCircle2, ChevronRight, CircleAlert, FileUp, FileWarning, Hourglass, ListChecks, Wallet } from 'lucide-react';
import { api, mensagemErro, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarData, formatarMoeda } from '../../lib/formato';
import { ROTULO_TIPO_ENTREGA } from '@shared/dominio';
import type { Dashboard as DadosDashboard, RotinaCliente } from '../../lib/tiposRotinas';
import { Alerta, Botao, CabecalhoPagina, Carregando, cx, EstadoErro, EstadoVazio, useToast } from '../../components/ui';
import { BadgeAtrasada, BadgeEtapaCliente, BadgeStatusRotina } from '../../components/status';
import { ArquivosEntregaCliente, BadgeGuiaVencida, PagamentoGuiaCliente } from '../../components/pagamentos';
import type { GuiaPendente } from '../../lib/tiposRotinas';

type Filtro = 'concluidas' | 'emAndamento' | 'aguardandoCliente' | 'atrasadas' | null;

const FILTROS: Record<Exclude<Filtro, null>, (r: RotinaCliente) => boolean> = {
  concluidas: (r) => r.status === 'DISPONIVEL' || r.status === 'RECEBIMENTO_CONFIRMADO',
  emAndamento: (r) => ['PROGRAMADO', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'].includes(r.status),
  aguardandoCliente: (r) => r.status === 'AGUARDANDO_CLIENTE',
  atrasadas: (r) => !!r.atraso,
};

export function useConfirmarRecebimento(empresaId: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (rotinaId: string) => api.post(`/cliente/empresas/${empresaId}/rotinas/${rotinaId}/confirmar`),
    onSuccess: () => {
      toast('sucesso', 'Recebimento confirmado. Obrigado!');
      qc.invalidateQueries({ queryKey: ['cliente'] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
}

export function Dashboard() {
  const { empresaId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const competencia = params.get('competencia') ?? undefined;
  const [filtro, setFiltro] = useState<Filtro>(null);
  const { sessao } = useAuth();
  const empresa = sessao?.empresas.find((e) => e.id === empresaId);
  const podeDocs = !!empresa?.capacidades.includes('documento.enviar');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['cliente', 'dashboard', empresaId, competencia],
    queryFn: () => api.get<DadosDashboard>(`/cliente/empresas/${empresaId}/dashboard${qs({ competencia })}`),
  });
  const confirmar = useConfirmarRecebimento(empresaId);

  if (!empresa) return <EstadoVazio titulo="Empresa não encontrada" descricao="Você não tem acesso a esta empresa ou o acesso foi revogado." acao={<Link to="/"><Botao>Voltar</Botao></Link>} />;
  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;

  const dependentes = data.rotinas.filter((r) => r.dependeDoCliente);
  const lista = filtro ? data.rotinas.filter(FILTROS[filtro]) : data.rotinas;

  return (
    <>
      <CabecalhoPagina
        titulo="Meu Acompanhamento Fiscal"
        subtitulo={
          <>
            <span className="font-medium text-slate-700">{empresa.razaoSocial}</span> · <span className="font-mono">{formatarCnpj(empresa.cnpj)}</span>
          </>
        }
        acoes={
          data.competencias.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Competência
              <select
                className="campo-input w-32"
                value={data.competencia?.chave ?? ''}
                onChange={(e) => {
                  setParams({ competencia: e.target.value });
                  setFiltro(null);
                }}
              >
                {data.competencias.map((c) => (
                  <option key={c.chave} value={c.chave}>
                    {c.rotulo}
                  </option>
                ))}
              </select>
            </label>
          )
        }
      />

      {!data.competencia ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <EstadoVazio icone={<ListChecks className="h-10 w-10" />} titulo="Ainda não há rotinas para esta empresa" descricao="Assim que o escritório programar as rotinas da competência, elas aparecerão aqui." />
        </div>
      ) : (
        <>
          {dependentes.length > 0 && (
            <div className="mb-5 rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
              <div className="flex items-center gap-2 text-amber-900">
                <CircleAlert className="h-5 w-5" />
                <h2 className="font-semibold">Depende de você ({dependentes.length})</h2>
              </div>
              <ul className="mt-3 space-y-2">
                {dependentes.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 shadow-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">{r.nome}</p>
                      <p className="text-sm text-slate-600">
                        {r.status === 'AGUARDANDO_CLIENTE'
                          ? `Envie os documentos solicitados${r.inicioPrevisto ? ` até ${formatarData(r.inicioPrevisto)}` : ''}.`
                          : 'Guia disponível — baixe e confirme o recebimento.'}
                        {r.documentosEmAtraso && <span className="ml-1 font-medium text-red-700">Prazo de envio vencido.</span>}
                      </p>
                    </div>
                    {r.status === 'AGUARDANDO_CLIENTE' ? (
                      podeDocs ? (
                        <Link to={`/empresas/${empresaId}/documentos`}>
                          <Botao tamanho="sm" icone={<FileUp className="h-4 w-4" />}>
                            Enviar documentos
                          </Botao>
                        </Link>
                      ) : (
                        <Link to={`/empresas/${empresaId}/rotinas/${r.id}`} className="text-sm link">
                          Ver detalhes
                        </Link>
                      )
                    ) : (
                      <Botao tamanho="sm" variante="sucesso" carregando={confirmar.isPending && confirmar.variables === r.id} onClick={() => confirmar.mutate(r.id)} icone={<CheckCircle2 className="h-4 w-4" />}>
                        Confirmar recebimento
                      </Botao>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <PagamentosPendentes empresaId={empresaId} guias={data.pagamentos ?? []} pendentes={data.resumo.pagamentosPendentes ?? 0} vencidas={data.resumo.guiasVencidas ?? 0} />

          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <CartaoResumo rotulo="Concluídas" valor={data.resumo.concluidas} icone={<CheckCircle2 />} cor="verde" ativo={filtro === 'concluidas'} aoClicar={() => setFiltro(filtro === 'concluidas' ? null : 'concluidas')} />
            <CartaoResumo rotulo="Em andamento" valor={data.resumo.emAndamento} icone={<Hourglass />} cor="indigo" ativo={filtro === 'emAndamento'} aoClicar={() => setFiltro(filtro === 'emAndamento' ? null : 'emAndamento')} />
            <CartaoResumo rotulo="Aguardando você" valor={data.resumo.aguardandoCliente} icone={<FileUp />} cor="ambar" ativo={filtro === 'aguardandoCliente'} aoClicar={() => setFiltro(filtro === 'aguardandoCliente' ? null : 'aguardandoCliente')} />
            <CartaoResumo rotulo="Atrasadas" valor={data.resumo.atrasadas} icone={<AlarmClock />} cor="vermelho" ativo={filtro === 'atrasadas'} aoClicar={() => setFiltro(filtro === 'atrasadas' ? null : 'atrasadas')} />
          </div>

          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold text-slate-800">
              Rotinas da competência {data.competencia.rotulo}
              {filtro && <span className="ml-2 text-sm font-normal text-slate-500">(filtradas)</span>}
            </h2>
            {filtro && (
              <button type="button" className="text-sm link" onClick={() => setFiltro(null)}>
                Mostrar todas
              </button>
            )}
          </div>
          {lista.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white">
              <EstadoVazio titulo="Nenhuma rotina neste filtro" />
            </div>
          ) : (
            <ul className="space-y-3">
              {lista.map((r) => (
                <CartaoRotina key={r.id} r={r} empresaId={empresaId} confirmando={confirmar.isPending && confirmar.variables === r.id} aoConfirmar={() => confirmar.mutate(r.id)} />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

/** Bloco 5.6 — destaque para pagamentos pendentes de informação e guias vencidas (todas as competências). */
function PagamentosPendentes({ empresaId, guias, pendentes, vencidas }: { empresaId: string; guias: GuiaPendente[]; pendentes: number; vencidas: number }) {
  const [aberto, setAberto] = useState<'pendentes' | 'vencidas' | null>(vencidas > 0 ? 'vencidas' : null);
  if (pendentes + vencidas === 0) return null;
  const lista = aberto === 'vencidas' ? guias.filter((g) => g.vencida) : aberto === 'pendentes' ? guias.filter((g) => !g.vencida) : [];
  return (
    <section className="mb-5" aria-label="Pagamentos">
      <div className="grid grid-cols-2 gap-3">
        <CartaoResumo rotulo="Pagamentos pendentes de informação" valor={pendentes} icone={<Wallet />} cor="ambar" ativo={aberto === 'pendentes'} aoClicar={() => setAberto(aberto === 'pendentes' ? null : 'pendentes')} />
        <CartaoResumo rotulo="Guias vencidas" valor={vencidas} icone={<FileWarning />} cor="vermelho" ativo={aberto === 'vencidas'} aoClicar={() => setAberto(aberto === 'vencidas' ? null : 'vencidas')} />
      </div>
      {lista.length > 0 && (
        <ul className="mt-3 space-y-2">
          {lista.map((g) => (
            <li key={g.id} className={cx('rounded-xl border bg-white p-3 shadow-xs', g.vencida ? 'border-red-200' : 'border-amber-200')} data-testid="guia-pendente">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{g.titulo}</p>
                  <Link to={`/empresas/${empresaId}/rotinas/${g.rotina.id}`} className="text-xs link">
                    {g.rotina.nome} · {g.rotina.competencia}
                  </Link>
                </div>
                <div className="text-right text-sm">
                  {g.valorCentavos !== null && <p className="font-semibold text-slate-900">{formatarMoeda(g.valorCentavos)}</p>}
                  {g.vencimento && <p className={cx('text-xs', g.vencida ? 'font-medium text-red-700' : 'text-slate-500')}>Vencimento {formatarData(g.vencimento)}</p>}
                </div>
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                <ArquivosEntregaCliente empresaId={empresaId} entrega={g} />
              </div>
              <PagamentoGuiaCliente empresaId={empresaId} entrega={g} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const CORES_CARTAO = {
  verde: 'text-emerald-700 bg-emerald-50 ring-emerald-200',
  indigo: 'text-indigo-700 bg-indigo-50 ring-indigo-200',
  ambar: 'text-amber-700 bg-amber-50 ring-amber-200',
  vermelho: 'text-red-700 bg-red-50 ring-red-200',
  azul: 'text-blue-700 bg-blue-50 ring-blue-200',
  cinza: 'text-slate-700 bg-slate-50 ring-slate-200',
  marca: 'text-marca-700 bg-marca-50 ring-marca-200',
};

export function CartaoResumo({ rotulo, valor, icone, cor, ativo, aoClicar, ajuda }: { rotulo: string; valor: number | string; icone: React.ReactNode; cor: keyof typeof CORES_CARTAO; ativo?: boolean; aoClicar?: () => void; ajuda?: string }) {
  return (
    <button
      type="button"
      onClick={aoClicar}
      disabled={!aoClicar}
      aria-pressed={ativo}
      title={ajuda}
      className={cx('flex items-center gap-3 rounded-xl border bg-white p-4 text-left shadow-xs transition enabled:hover:shadow-md', ativo ? 'border-marca-600 ring-2 ring-marca-200' : 'border-slate-200')}
    >
      <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ring-1 [&_svg]:h-5 [&_svg]:w-5', CORES_CARTAO[cor])}>{icone}</span>
      <span>
        <span className="block text-2xl leading-tight font-bold text-slate-900">{valor}</span>
        <span className="block text-xs font-medium text-slate-500">{rotulo}</span>
      </span>
    </button>
  );
}

function CartaoRotina({ r, empresaId, confirmando, aoConfirmar }: { r: RotinaCliente; empresaId: string; confirmando: boolean; aoConfirmar: () => void }) {
  return (
    <li className={cx('rounded-xl border bg-white p-4 shadow-xs', r.dependeDoCliente ? 'border-amber-300 border-l-4 border-l-amber-500' : 'border-slate-200')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link to={`/empresas/${empresaId}/rotinas/${r.id}`} className="font-semibold text-slate-900 hover:text-marca-700">
            {r.nome}
          </Link>
          <p className="text-sm text-slate-500">{r.etapa}</p>
          {!!r.documentosPendentes && (
            <Link to={`/empresas/${empresaId}/documentos`} className="text-sm font-medium text-amber-700 hover:underline">
              {r.documentosPendentes} documento(s) pendente(s) — enviar
            </Link>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <BadgeStatusRotina status={r.status} />
          {r.etapaReal && r.etapaReal !== 'EM_PREPARACAO' && <BadgeEtapaCliente etapa={r.etapaReal} />}
          <BadgeAtrasada motivo={r.atraso} />
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        {r.status === 'AGUARDANDO_CLIENTE' && r.inicioPrevisto && (
          <div>
            <dt className="text-xs text-slate-500">Enviar documentos até</dt>
            <dd className={cx('font-medium', r.documentosEmAtraso ? 'text-red-700' : 'text-slate-800')}>{formatarData(r.inicioPrevisto)}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-slate-500">Vencimento fiscal</dt>
          <dd className="font-medium text-slate-800">{formatarData(r.vencimentoFiscal)}</dd>
        </div>
        {r.disponibilizadoEm && (
          <div>
            <dt className="text-xs text-slate-500">Disponível em</dt>
            <dd className="font-medium text-slate-800">{formatarData(r.disponibilizadoEm)}</dd>
          </div>
        )}
        {r.confirmadoEm && (
          <div>
            <dt className="text-xs text-slate-500">Recebimento confirmado</dt>
            <dd className="font-medium text-slate-800">{formatarData(r.confirmadoEm)}</dd>
          </div>
        )}
      </dl>

      {r.entregas.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100 bg-slate-50/60">
          {r.entregas.map((e) => (
            <li key={e.id} className={cx('flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm', e.substituida && 'opacity-60')}>
              <span className="min-w-0">
                <span className="font-medium text-slate-800">{e.titulo}</span>
                {e.substituida && <span className="ml-2 text-xs text-slate-500">(substituída)</span>}
                {e.bloqueio?.codigo === 'GUIA_VENCIDA' && <BadgeGuiaVencida />}
                <span className="ml-2 text-xs text-slate-500">
                  {ROTULO_TIPO_ENTREGA[e.tipo]}
                  {e.valorCentavos !== null && ` · ${formatarMoeda(e.valorCentavos)}`}
                  {e.vencimento && ` · vence ${formatarData(e.vencimento)}`}
                </span>
              </span>
              <span className="flex flex-wrap gap-1">
                <ArquivosEntregaCliente empresaId={empresaId} entrega={e} />
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Link to={`/empresas/${empresaId}/rotinas/${r.id}`} className="inline-flex items-center gap-1 text-sm link">
          Ver detalhes <ChevronRight className="h-4 w-4" />
        </Link>
        {r.podeConfirmar && (
          <Botao variante="sucesso" carregando={confirmando} onClick={aoConfirmar} icone={<CheckCircle2 className="h-4 w-4" />}>
            Confirmar recebimento
          </Botao>
        )}
      </div>
      {r.status === 'RECEBIMENTO_CONFIRMADO' && <Alerta tipo="sucesso" className="mt-3">Recebimento confirmado. Nada pendente nesta rotina.</Alerta>}
    </li>
  );
}
