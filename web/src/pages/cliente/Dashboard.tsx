import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, BellDot, CalendarClock, CheckCircle2, ChevronRight, CircleAlert, FileDown, FileText, FileUp, FileWarning, Hourglass, ListChecks, MessageSquareText, Wallet } from 'lucide-react';
import { api, mensagemErro, qs } from '../../lib/api';
import { linkEnviarDocumentos } from '../../lib/linkDocumentos';
import { useAuth } from '../../auth/AuthContext';
import { formatarData, formatarMoeda } from '../../lib/formato';
import { ROTULO_TIPO_ENTREGA, textoDocumentosNovos } from '@shared/dominio';
import { ROTULO_ETAPA_DO_CLIENTE, type EtapaDoCliente } from '@shared/etapaCliente';
import type { Dashboard as DadosDashboard, PainelCliente, RotinaCliente } from '../../lib/tiposRotinas';
import { Badge, Botao, CabecalhoPagina, Carregando, cx, EstadoErro, EstadoVazio, useToast, Dica } from '../../components/ui';
import { BadgeAtrasada, BadgeEtapaDoCliente, BadgeNovo, BadgeStatusSolicitacao } from '../../components/status';
import { ArquivosEntregaCliente, BadgeGuiaVencida, PagamentoGuiaCliente } from '../../components/pagamentos';
import { SubtituloEmpresaCliente } from '../../components/empresaCliente';
import type { GuiaPendente } from '../../lib/tiposRotinas';

/** Filtro rápido pelos cartões: um dos 4 passos do cliente ou as atrasadas. */
type Filtro = EtapaDoCliente | 'atrasadas' | null;

const passaNoFiltro = (f: Exclude<Filtro, null>) => (r: RotinaCliente) => (f === 'atrasadas' ? !!r.atraso : r.etapaCliente.etapa === f);

/** Cartões do painel do cliente: os 4 passos, na linguagem do cliente (sem status internos). */
const CARTOES_ETAPA: { etapa: EtapaDoCliente; rotulo: string; icone: React.ReactNode; cor: keyof typeof CORES_CARTAO; ajuda: string }[] = [
  { etapa: 'ENVIAR_DOCUMENTOS', rotulo: ROTULO_ETAPA_DO_CLIENTE.ENVIAR_DOCUMENTOS, icone: <FileUp />, cor: 'ambar', ajuda: 'Rotinas aguardando seus documentos' },
  { etapa: 'ESCRITORIO_TRABALHANDO', rotulo: ROTULO_ETAPA_DO_CLIENTE.ESCRITORIO_TRABALHANDO, icone: <Hourglass />, cor: 'indigo', ajuda: 'Nada pendente com você: o escritório está preparando' },
  { etapa: 'GUIA_DISPONIVEL', rotulo: ROTULO_ETAPA_DO_CLIENTE.GUIA_DISPONIVEL, icone: <FileDown />, cor: 'azul', ajuda: 'Guia ou documento para baixar; falta confirmar o recebimento ou informar o pagamento' },
  { etapa: 'CONCLUIDO', rotulo: 'Concluídas', icone: <CheckCircle2 />, cor: 'verde', ajuda: 'Recebimento confirmado ou pagamento informado: nada pendente' },
];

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
  // D295 — "Enviar agora": o envio já na competência aberta no Início (antes abria na mais recente)
  const enviarAgora = linkEnviarDocumentos(empresaId, data.competencia?.chave);
  // Bloco 8.6 — documentos novos (todas as competências), só para quem vê entregas
  const novos = empresa.capacidades.includes('entrega.visualizar') ? (data.resumo.documentosNovos ?? 0) : 0;
  const lista = filtro ? data.rotinas.filter(passaNoFiltro(filtro)) : data.rotinas;
  const alternar = (f: Exclude<Filtro, null>) => setFiltro(filtro === f ? null : f);

  return (
    <>
      <CabecalhoPagina
        titulo="Meu Acompanhamento Fiscal"
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
        acoes={
          <>
            {novos > 0 && (
              <a href="#documentos-recentes" className="inline-flex items-center gap-1.5 rounded-full border border-info-borda bg-info-fundo px-3 py-1 text-sm font-medium text-info hover:underline" data-testid="contador-documentos-novos" title="Documentos disponibilizados pelo escritório que você ainda não abriu">
                <BellDot className="h-4 w-4" /> {textoDocumentosNovos(novos)}
              </a>
            )}
            {data.competencias.length > 0 && (
              <label className="flex items-center gap-2 text-sm text-texto-secundario">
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
            )}
          </>
        }
      />

      {!data.competencia ? (
        <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
          <EstadoVazio icone={<ListChecks className="h-10 w-10" />} titulo="Ainda não há rotinas para esta empresa" descricao="Assim que o escritório programar as rotinas da competência, elas aparecerão aqui." />
        </div>
      ) : (
        <>
          {dependentes.length > 0 && (
            <div className="mb-5 rounded-xl border-2 border-atencao-borda bg-atencao-fundo p-4">
              <div className="flex items-center gap-2 text-atencao">
                <CircleAlert className="h-5 w-5" />
                <h2 className="font-semibold">Depende de você ({dependentes.length})</h2>
              </div>
              <ul className="mt-3 space-y-2">
                {dependentes.map((r) => {
                  const p = r.etapaCliente;
                  const enviar = p.etapa === 'ENVIAR_DOCUMENTOS';
                  return (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-superficie px-3 py-2 shadow-xs">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-medium text-texto">
                          {r.nome} <BadgeEtapaDoCliente etapa={p.etapa} titulo={p.titulo} />
                        </p>
                        <p className="text-sm text-texto-secundario">
                          {p.proximoPasso}
                          {enviar && r.inicioPrevisto && ` Envie até ${formatarData(r.inicioPrevisto)}.`}
                          {r.documentosEmAtraso && <span className="ml-1 font-medium text-perigo">Prazo de envio vencido.</span>}
                        </p>
                      </div>
                      {enviar ? (
                        p.acao === 'ENVIAR_DOCUMENTOS' && podeDocs ? (
                          <Link to={enviarAgora}>
                            <Botao tamanho="sm" icone={<FileUp className="h-4 w-4" />}>
                              Enviar agora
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
                  );
                })}
              </ul>
            </div>
          )}

          <PagamentosPendentes empresaId={empresaId} guias={data.pagamentos ?? []} pendentes={data.resumo.pagamentosPendentes ?? 0} vencidas={data.resumo.guiasVencidas ?? 0} />

          {data.painel && (
            <PainelDoCliente
              empresaId={empresaId}
              painel={data.painel}
              veEntregas={!!empresa.capacidades.includes('entrega.visualizar')}
              veDocumentos={!!empresa.capacidades.includes('documento.visualizar')}
            />
          )}

          {/* Os 4 passos do cliente + atrasadas: 2 por linha no celular, 3 no tablet, 5 do notebook em diante */}
          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="cartoes-etapas">
            {CARTOES_ETAPA.map((c) => (
              <CartaoResumo
                key={c.etapa}
                rotulo={c.rotulo}
                valor={data.resumo.porEtapa?.[c.etapa] ?? data.rotinas.filter(passaNoFiltro(c.etapa)).length}
                icone={c.icone}
                cor={c.cor}
                ajuda={c.ajuda}
                ativo={filtro === c.etapa}
                aoClicar={() => alternar(c.etapa)}
              />
            ))}
            <CartaoResumo rotulo="Atrasadas" valor={data.resumo.atrasadas} icone={<AlarmClock />} cor="vermelho" ativo={filtro === 'atrasadas'} aoClicar={() => alternar('atrasadas')} />
          </div>

          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold text-texto">
              Rotinas da competência {data.competencia.rotulo}
              {filtro && <span className="ml-2 text-sm font-normal text-texto-secundario">(filtradas)</span>}
            </h2>
            {filtro && (
              <button type="button" className="text-sm link" onClick={() => setFiltro(null)}>
                Mostrar todas
              </button>
            )}
          </div>
          {lista.length === 0 ? (
            <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
              <EstadoVazio titulo="Nenhuma rotina neste filtro" descricao="Nada por aqui — toque em outro cartão acima para ver as demais rotinas." />
            </div>
          ) : (
            <ul className="space-y-3">
              {lista.map((r) => (
                <CartaoRotina key={r.id} r={r} empresaId={empresaId} enviarAgora={podeDocs ? enviarAgora : null} confirmando={confirmar.isPending && confirmar.variables === r.id} aoConfirmar={() => confirmar.mutate(r.id)} />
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
            <li key={g.id} className={cx('rounded-xl border bg-superficie p-3 shadow-xs', g.vencida ? 'border-perigo-borda' : 'border-atencao-borda')} data-testid="guia-pendente">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-texto">{g.titulo}</p>
                  <Link to={`/empresas/${empresaId}/rotinas/${g.rotina.id}`} className="text-xs link">
                    {g.rotina.nome} · {g.rotina.competencia}
                  </Link>
                </div>
                <div className="text-right text-sm">
                  {g.valorCentavos !== null && <p className="font-semibold text-texto">{formatarMoeda(g.valorCentavos)}</p>}
                  {g.vencimento && <p className={cx('text-xs', g.vencida ? 'font-medium text-perigo' : 'text-texto-secundario')}>Vencimento {formatarData(g.vencimento)}</p>}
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

const ROTULO_PEDIDO = { ABERTO: 'Aguardando o escritório', ATENDIDO: 'Atendido', ENCERRADO: 'Encerrado' } as const;
const COR_PEDIDO = { ABERTO: 'ambar', ATENDIDO: 'verde', ENCERRADO: 'cinza' } as const;
const ROTULO_PRAZO = { PRAZO_DOCUMENTOS: 'Documento pedido pelo escritório', GUIA_VENCE: 'Vencimento da guia' } as const;

/**
 * Bloco 7 — documentos recentes, próximos prazos (30 dias), pendências e solicitações (todas as competências).
 * Cada bloco só aparece para quem pode vê-lo (ex.: o perfil Administrativo não vê documentos nem guias).
 */
function PainelDoCliente({ empresaId, painel, veEntregas, veDocumentos }: { empresaId: string; painel: PainelCliente; veEntregas: boolean; veDocumentos: boolean }) {
  const { documentosRecentes, prazos, pendencias, solicitacoes } = painel;
  const pendentes = (pendencias?.documentosPendentes ?? 0) + (pendencias?.complementosSolicitados ?? 0);
  return (
    <div className="mb-5 grid gap-4 lg:grid-cols-3" data-testid="painel-cliente">
      {veEntregas && (
        <BlocoPainel titulo="Documentos recentes" icone={<FileText />} testid="documentos-recentes">
          {documentosRecentes.length === 0 ? (
            <p className="px-4 py-5 text-sm text-texto-secundario">Nenhum documento disponibilizado ainda.</p>
          ) : (
            <ul className="divide-y divide-borda">
              {documentosRecentes.map((d) => (
                <li key={d.id} className={cx('px-4 py-2.5', d.substituida && 'opacity-60')}>
                  <div className="flex items-start justify-between gap-2">
                    <Link to={`/empresas/${empresaId}/rotinas/${d.rotina.id}`} className="min-w-0 font-medium text-texto hover:text-destaque-hover">
                      {d.titulo}
                    </Link>
                    {d.novo && <BadgeNovo />}
                    {d.substituida && <span className="text-xs text-texto-secundario">(substituído)</span>}
                  </div>
                  <p className="text-xs text-texto-secundario">
                    {ROTULO_TIPO_ENTREGA[d.tipo]} · {d.rotina.nome} {d.rotina.competencia}
                    {d.disponibilizadaEm && ` · disponível em ${formatarData(d.disponibilizadaEm)}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </BlocoPainel>
      )}

      <BlocoPainel titulo="Próximos prazos (30 dias)" icone={<CalendarClock />} testid="proximos-prazos" acao={<Link to={`/empresas/${empresaId}/calendario`} className="text-xs link">Calendário</Link>}>
        {prazos.length === 0 ? (
          <p className="px-4 py-5 text-sm text-texto-secundario" data-testid="sem-prazos">Nenhum prazo pendente com o escritório</p>
        ) : (
          <ul className="divide-y divide-borda">
            {prazos.map((p, i) => (
              <li key={`${p.tipo}-${p.rotinaId}-${i}`} className="flex items-start gap-3 px-4 py-2.5">
                <span
                  className={cx(
                    'w-12 shrink-0 rounded-md py-1 text-center text-xs font-semibold tabular-nums ring-1',
                    p.concluido ? 'bg-superficie-elevada text-texto-secundario ring-borda' : p.atrasado ? 'bg-perigo-fundo text-perigo ring-perigo/40' : 'bg-destaque-suave text-destaque ring-destaque/40',
                  )}
                >
                  {formatarData(p.data).slice(0, 5)}
                </span>
                <span className="min-w-0">
                  <Link
                    to={p.tipo === 'PRAZO_DOCUMENTOS' ? linkEnviarDocumentos(empresaId, p.titulo) : `/empresas/${empresaId}/rotinas/${p.rotinaId}`}
                    className="block text-sm font-medium text-texto hover:text-destaque-hover"
                    data-testid="prazo-cliente"
                  >
                    {p.titulo}
                  </Link>
                  <span className="text-xs text-texto-secundario">
                    {ROTULO_PRAZO[p.tipo]}
                    {p.atrasado && <span className="font-medium text-perigo"> · prazo vencido</span>}
                    {p.valorCentavos !== null && ` · ${formatarMoeda(p.valorCentavos)}`}
                    {p.concluido && ' · concluído'}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </BlocoPainel>

      {(veDocumentos || veEntregas) && (
        <BlocoPainel titulo="Pendências e solicitações" icone={<MessageSquareText />} testid="pendencias-solicitacoes">
          <div className="space-y-3 px-4 py-3">
            {pendencias && (
              <div className={cx('rounded-lg px-3 py-2 text-sm', pendentes > 0 ? 'bg-atencao-fundo text-atencao' : 'bg-superficie-elevada text-texto-secundario')}>
                {pendentes > 0 ? (
                  <>
                    <strong>{pendencias.documentosPendentes}</strong> documento(s) a enviar
                    {pendencias.complementosSolicitados > 0 && (
                      <>
                        {' '}
                        · <strong>{pendencias.complementosSolicitados}</strong> complemento(s) solicitado(s)
                      </>
                    )}
                    <Link to={linkEnviarDocumentos(empresaId, pendencias.competencia)} className="ml-1 link">
                      Enviar
                    </Link>
                  </>
                ) : (
                  'Nenhum documento pendente de envio.'
                )}
              </div>
            )}
            {veEntregas && (
              <div>
                <p className="mb-1 text-xs font-semibold text-texto-secundario uppercase">Pedidos de nova guia</p>
                {solicitacoes.pedidos.length === 0 ? (
                  <p className="text-sm text-texto-secundario">Nenhum pedido recente.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {solicitacoes.pedidos.map((p) => (
                      <li key={p.id} className="text-sm" data-testid="pedido-nova-guia">
                        <span className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-medium text-texto">{p.guia ?? 'Nova guia'}</span>
                          <Badge cor={COR_PEDIDO[p.status]}>{ROTULO_PEDIDO[p.status]}</Badge>
                        </span>
                        <span className="block text-xs text-texto-secundario">
                          Pedido em {formatarData(p.criadoEm)}
                          {p.rotina && ` · ${p.rotina.nome} ${p.rotina.competencia}`}
                        </span>
                        {p.resposta && <span className="block text-xs text-texto-secundario italic">Resposta: {p.resposta}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {veDocumentos && (
              <div>
                <p className="mb-1 text-xs font-semibold text-texto-secundario uppercase">Envios avulsos</p>
                {solicitacoes.enviosAvulsos.length === 0 ? (
                  <p className="text-sm text-texto-secundario">Nenhum envio avulso.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {solicitacoes.enviosAvulsos.map((s) => (
                      <li key={s.id} className="text-sm" data-testid="envio-avulso">
                        <span className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-medium text-texto">{s.titulo}</span>
                          <BadgeStatusSolicitacao status={s.status} />
                        </span>
                        <span className="block text-xs text-texto-secundario">
                          Enviado em {formatarData(s.criadoEm)} · {s.rotina.nome} {s.rotina.competencia}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </BlocoPainel>
      )}
    </div>
  );
}

function BlocoPainel({ titulo, icone, testid, acao, children }: { titulo: string; icone: React.ReactNode; testid: string; acao?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={testid} className="scroll-mt-20 rounded-xl border border-borda bg-superficie shadow-xs" data-testid={testid} aria-label={titulo}>
      <div className="flex items-center justify-between gap-2 border-b border-borda px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-texto [&_svg]:h-4 [&_svg]:w-4 [&_svg]:text-texto-terciario">
          {icone} {titulo}
        </h2>
        {acao}
      </div>
      {children}
    </section>
  );
}

const CORES_CARTAO = {
  verde: 'text-sucesso bg-sucesso-fundo ring-sucesso-borda',
  indigo: 'text-andamento bg-andamento-fundo ring-andamento-borda',
  ambar: 'text-atencao bg-atencao-fundo ring-atencao-borda',
  vermelho: 'text-perigo bg-perigo-fundo ring-perigo-borda',
  azul: 'text-info bg-info-fundo ring-info-borda',
  cinza: 'text-texto bg-superficie-elevada ring-borda',
  marca: 'text-destaque bg-destaque-suave ring-destaque/40',
};
/** D294 — faixa fina no topo do cartão (só no tema claro), na cor do ícone */
const FAIXA_CARTAO: Record<keyof typeof CORES_CARTAO, string> = {
  verde: 'faixa-sucesso',
  indigo: 'faixa-andamento',
  ambar: 'faixa-atencao',
  vermelho: 'faixa-perigo',
  azul: 'faixa-info',
  cinza: 'faixa-neutra',
  marca: 'faixa-destaque',
};

/** Cartão de resumo (também filtro rápido). A explicação (`ajuda`) abre por toque ou clique no "i" — não depende de passar o mouse. */
export function CartaoResumo({ rotulo, valor, icone, cor, ativo, aoClicar, ajuda }: { rotulo: string; valor: number | string; icone: React.ReactNode; cor: keyof typeof CORES_CARTAO; ativo?: boolean; aoClicar?: () => void; ajuda?: string }) {
  const cartao = (
    <button
      type="button"
      onClick={aoClicar}
      disabled={!aoClicar}
      aria-pressed={ativo}
      className={cx('faixa-topo', FAIXA_CARTAO[cor], 'flex h-full w-full min-w-0 items-center gap-3 sombra-suave rounded-2xl border bg-superficie p-3 text-left transition duration-150 enabled:hover:-translate-y-px enabled:hover:shadow-md sm:p-4', ajuda && 'pr-10', ativo ? 'border-destaque ring-2 ring-destaque/40' : 'border-borda')}
    >
      <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ring-1 [&_svg]:h-5 [&_svg]:w-5', CORES_CARTAO[cor])}>{icone}</span>
      <span className="min-w-0">
        <span className="block text-2xl leading-tight font-bold text-texto">{valor}</span>
        <span className="block text-xs font-medium [overflow-wrap:anywhere] text-texto-secundario">{rotulo}</span>
      </span>
    </button>
  );
  if (!ajuda) return cartao;
  return (
    <div className="relative min-w-0">
      {cartao}
      <Dica texto={ajuda} rotulo="Sobre este número" className="absolute top-1 right-1 text-texto-terciario" />
    </div>
  );
}

/**
 * Rotina na visão do cliente: o passo atual (Enviar documentos, Escritório trabalhando, Guia disponível, Concluído),
 * a situação em uma frase e o próximo passo — sem status internos nem linha do tempo.
 * `enviarAgora`: endereço do envio na competência da rotina (null para quem não envia documentos).
 */
function CartaoRotina({ r, empresaId, enviarAgora, confirmando, aoConfirmar }: { r: RotinaCliente; empresaId: string; enviarAgora: string | null; confirmando: boolean; aoConfirmar: () => void }) {
  const p = r.etapaCliente;
  return (
    <li className={cx('rounded-xl border bg-superficie p-4 shadow-xs', r.dependeDoCliente ? 'border-atencao-borda border-l-4 border-l-atencao-solido' : 'border-borda')} data-testid="rotina-cliente">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link to={`/empresas/${empresaId}/rotinas/${r.id}`} className="font-semibold text-texto hover:text-destaque-hover">
            {r.nome}
          </Link>
          <p className="text-sm text-texto-secundario">{p.situacao}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <BadgeEtapaDoCliente etapa={p.etapa} titulo={p.titulo} />
          <BadgeAtrasada motivo={r.atraso} />
        </div>
      </div>

      <p className="mt-2 text-sm text-texto" data-testid="proximo-passo">
        <span className="font-medium">Próximo passo:</span> {p.proximoPasso}
      </p>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        {p.etapa === 'ENVIAR_DOCUMENTOS' && r.inicioPrevisto && (
          <div>
            <dt className="text-xs text-texto-secundario">Enviar documentos até</dt>
            <dd className={cx('font-medium', r.documentosEmAtraso ? 'text-perigo' : 'text-texto')}>{formatarData(r.inicioPrevisto)}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-texto-secundario">Vencimento fiscal</dt>
          <dd className="font-medium text-texto">{formatarData(r.vencimentoFiscal)}</dd>
        </div>
        {r.disponibilizadoEm && (
          <div>
            <dt className="text-xs text-texto-secundario">Disponível em</dt>
            <dd className="font-medium text-texto">{formatarData(r.disponibilizadoEm)}</dd>
          </div>
        )}
        {r.confirmadoEm && (
          <div>
            <dt className="text-xs text-texto-secundario">Recebimento confirmado</dt>
            <dd className="font-medium text-texto">{formatarData(r.confirmadoEm)}</dd>
          </div>
        )}
      </dl>

      {r.entregas.length > 0 && (
        <ul className="mt-3 divide-y divide-borda rounded-lg border border-borda bg-superficie-elevada/60">
          {r.entregas.map((e) => (
            <li key={e.id} className={cx('flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm', e.substituida && 'opacity-60')}>
              <span className="min-w-0">
                <span className="font-medium text-texto">{e.titulo}</span>
                {e.novo && <BadgeNovo className="ml-2" />}
                {e.substituida && <span className="ml-2 text-xs text-texto-secundario">(substituída)</span>}
                {e.bloqueio?.codigo === 'GUIA_VENCIDA' && <BadgeGuiaVencida />}
                <span className="ml-2 text-xs text-texto-secundario">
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
        <span className="flex flex-wrap items-center gap-2">
          {p.acao === 'ENVIAR_DOCUMENTOS' && enviarAgora && (
            <Link to={enviarAgora}>
              <Botao tamanho="sm" icone={<FileUp className="h-4 w-4" />}>
                Enviar agora
              </Botao>
            </Link>
          )}
          {r.podeConfirmar && (
            <Botao variante="sucesso" carregando={confirmando} onClick={aoConfirmar} icone={<CheckCircle2 className="h-4 w-4" />}>
              Confirmar recebimento
            </Botao>
          )}
        </span>
      </div>
    </li>
  );
}
