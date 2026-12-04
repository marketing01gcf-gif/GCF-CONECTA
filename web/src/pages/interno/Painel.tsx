import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlarmClock, Building2, CheckCircle2, ClipboardCheck, FileSearch, FileUp, FolderInput, Hourglass, PackageCheck, Scale, Search, Send, TriangleAlert } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarData } from '../../lib/formato';
import { DESCRICAO_RECONCILIACAO, FILTROS_RECONCILIACAO, REGIMES, ROTULO_RECONCILIACAO, ROTULO_REGIME, ROTULO_STATUS_ROTINA, STATUS_ROTINA, type FiltroReconciliacao, type Regime } from '@shared/dominio';
import type { LinhaPainel, TipoRotina } from '../../lib/tiposRotinas';
import { useCompetencias, chave } from '../../lib/competencias';
import { Badge, Botao, CabecalhoPagina, Carregando, Checkbox, cx, EstadoErro, EstadoVazio, Paginacao, TabelaResponsiva, Dica, PainelFiltros } from '../../components/ui';
import { BadgeAtrasada, BadgeEtapa, BadgeStatusRotina } from '../../components/status';
import { ModalDisponibilizarLote } from '../../components/entregas';
import { BadgeGravidade } from '../../components/divergencias';
import { CartaoResumo } from '../cliente/Dashboard';
import { useEquipe } from './Empresas';

interface RespostaPainel {
  competencia: { id: string; ano: number; mes: number; rotulo: string } | null;
  resumo: { empresas: number; rotinas: number; porStatus: Record<string, number>; atrasadasCliente: number; atrasadasInterno: number; novosArquivos: number; prontosParaEnvio: number; documentoNaoLocalizado: number; comDivergencia: number; proximasDaRecomendada: number; semMovimento?: number; mesesSemMovimento?: number } | null;
  itens: LinhaPainel[];
  total: number;
}

const PARAMS = ['competencia', 'tipoRotinaId', 'status', 'responsavelId', 'regime', 'minhaCarteira', 'novosArquivos', 'prazoDias', 'atrasadas', 'aguardandoCliente', 'prontoParaEnvio', 'documentoNaoLocalizado', 'comDivergencia', 'proximasDaRecomendada', 'reconciliacao', 'semMovimento', 'busca', 'ordenar'] as const;

export function Painel() {
  const [sp, setSp] = useSearchParams();
  const [pagina, setPagina] = useState(1);
  const { tem, sessao } = useAuth();
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [disponibilizar, setDisponibilizar] = useState(false);
  const podeDisponibilizar = tem('entrega.publicar');
  const f = Object.fromEntries(PARAMS.map((k) => [k, sp.get(k) ?? ''])) as Record<(typeof PARAMS)[number], string>;
  // Fiscal abre o painel na própria carteira; Administrador e Gestor veem tudo.
  // Sem o parâmetro na URL vale o padrão do perfil; desmarcar grava "false" explicitamente.
  const minhaCarteira = f.minhaCarteira ? f.minhaCarteira === 'true' : sessao?.usuario.perfilInterno === 'FISCAL';
  const competencias = useCompetencias();
  const equipe = useEquipe();
  const tipos = useQuery({ queryKey: ['interno', 'tipos-rotina'], queryFn: () => api.get<TipoRotina[]>('/interno/tipos-rotina'), staleTime: 300_000 });

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['interno', 'painel', f, minhaCarteira, pagina],
    queryFn: () => api.get<RespostaPainel>(`/interno/painel${qs({ ...f, minhaCarteira: minhaCarteira ? 'true' : '', pagina, porPagina: 30 })}`),
    placeholderData: (anterior) => anterior,
  });

  const definir = (mudancas: Partial<Record<(typeof PARAMS)[number], string>>) => {
    const novo = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(mudancas)) {
      if (v) novo.set(k, v);
      else novo.delete(k);
    }
    setSp(novo, { replace: true });
    setPagina(1);
  };
  /** Cartões funcionam como filtro rápido (limpam os outros filtros de situação). */
  const filtroRapido = (m: Partial<Record<(typeof PARAMS)[number], string>>) =>
    definir({ status: '', atrasadas: '', aguardandoCliente: '', novosArquivos: '', prazoDias: '', prontoParaEnvio: '', documentoNaoLocalizado: '', comDivergencia: '', proximasDaRecomendada: '', reconciliacao: '', semMovimento: '', ...m });
  const ativo = (m: Partial<Record<string, string>>) => Object.entries(m).every(([k, v]) => f[k as (typeof PARAMS)[number]] === v);

  const r = data?.resumo;
  const ps = r?.porStatus ?? {};
  // Bloco 8.3 — aberto por um número da reconciliação (Visão geral): mesma regra, filtro visível e removível
  const reconciliacao = (FILTROS_RECONCILIACAO as readonly string[]).includes(f.reconciliacao) ? (f.reconciliacao as FiltroReconciliacao) : null;
  const tipoReconciliacao = (tipos.data ?? []).find((t) => t.id === f.tipoRotinaId)?.nome;

  // Filtros em uso (para o botão "Filtros" no celular e tablet)
  const filtrosAtivos =
    (['tipoRotinaId', 'status', 'responsavelId', 'regime', 'novosArquivos', 'prazoDias', 'atrasadas', 'aguardandoCliente', 'prontoParaEnvio', 'documentoNaoLocalizado', 'comDivergencia', 'proximasDaRecomendada', 'semMovimento', 'busca'] as const).filter((k) => f[k]).length +
    (minhaCarteira ? 1 : 0);

  return (
    <>
      <CabecalhoPagina
        titulo="Painel de apuração fiscal"
        subtitulo={data?.competencia ? `Competência ${data.competencia.rotulo}` : undefined}
        acoes={
          <>
            <select className="campo-input w-36" aria-label="Competência" value={f.competencia || (data?.competencia ? chave(data.competencia) : '')} onChange={(e) => definir({ competencia: e.target.value })}>
              {(competencias.data ?? []).map((c) => (
                <option key={c.id} value={chave(c)}>
                  {c.rotulo}
                </option>
              ))}
            </select>
            {tem('competencia.abrir') && (
              <Link to="/interno/competencias">
                <Botao variante="secundario" icone={<FolderInput className="h-4 w-4" />}>
                  Abrir competência
                </Botao>
              </Link>
            )}
          </>
        }
      />

      {/* 9 cartões: 2 por linha no celular, 3 no tablet/notebook pequeno, 5 do notebook em diante (em 1366 px, nove numa linha ficavam apertados) */}
      {r && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <CartaoResumo rotulo="Empresas" valor={r.empresas} icone={<Building2 />} cor="marca" ativo={!f.status && !f.atrasadas && !f.aguardandoCliente && !f.novosArquivos && !f.prontoParaEnvio && !f.reconciliacao} aoClicar={() => filtroRapido({})} ajuda="Total de empresas com rotinas na competência (limpa os filtros de situação)" />
          <CartaoResumo rotulo="Docs pendentes" valor={ps.AGUARDANDO_CLIENTE ?? 0} icone={<FileUp />} cor="ambar" ativo={ativo({ status: 'AGUARDANDO_CLIENTE' })} aoClicar={() => filtroRapido({ status: 'AGUARDANDO_CLIENTE' })} />
          <CartaoResumo rotulo="Novos arquivos" valor={r.novosArquivos} icone={<FileSearch />} cor="azul" ativo={ativo({ novosArquivos: 'true' })} aoClicar={() => filtroRapido({ novosArquivos: 'true' })} />
          <CartaoResumo rotulo="Docs em análise" valor={ps.DOCUMENTOS_EM_ANALISE ?? 0} icone={<ClipboardCheck />} cor="azul" ativo={ativo({ status: 'DOCUMENTOS_EM_ANALISE' })} aoClicar={() => filtroRapido({ status: 'DOCUMENTOS_EM_ANALISE' })} />
          <CartaoResumo rotulo="Em apuração" valor={ps.EM_ANDAMENTO ?? 0} icone={<Hourglass />} cor="indigo" ativo={ativo({ status: 'EM_ANDAMENTO' })} aoClicar={() => filtroRapido({ status: 'EM_ANDAMENTO' })} />
          <CartaoResumo rotulo="Programadas" valor={ps.PROGRAMADO ?? 0} icone={<FolderInput />} cor="cinza" ativo={ativo({ status: 'PROGRAMADO' })} aoClicar={() => filtroRapido({ status: 'PROGRAMADO' })} />
          <CartaoResumo rotulo="Prontos para envio" valor={r.prontosParaEnvio} icone={<Send />} cor="marca" ativo={ativo({ prontoParaEnvio: 'true' })} aoClicar={() => filtroRapido({ prontoParaEnvio: 'true' })} ajuda="Documento identificado, ainda não visível ao cliente" />
          <CartaoResumo rotulo="Disponíveis / confirmadas" valor={`${ps.DISPONIVEL ?? 0} / ${ps.RECEBIMENTO_CONFIRMADO ?? 0}`} icone={<PackageCheck />} cor="verde" ativo={ativo({ status: 'DISPONIVEL' })} aoClicar={() => filtroRapido({ status: 'DISPONIVEL' })} />
          <CartaoResumo rotulo={`Atrasadas (${r.atrasadasCliente} cliente)`} valor={r.atrasadasCliente + r.atrasadasInterno} icone={<AlarmClock />} cor="vermelho" ativo={ativo({ atrasadas: 'TODAS' })} aoClicar={() => filtroRapido({ atrasadas: 'TODAS' })} />
        </div>
      )}

      <PainelFiltros ativos={filtrosAtivos} className="mb-3">
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-texto-terciario" />
            <input className="campo-input pl-9" placeholder="Razão social ou CNPJ" defaultValue={f.busca} onKeyDown={(e) => e.key === 'Enter' && definir({ busca: (e.target as HTMLInputElement).value })} onBlur={(e) => e.target.value !== f.busca && definir({ busca: e.target.value })} />
          </div>
          <select className="campo-input" aria-label="Rotina" value={f.tipoRotinaId} onChange={(e) => definir({ tipoRotinaId: e.target.value })}>
            <option value="">Todas as rotinas</option>
            {(tipos.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome}
              </option>
            ))}
          </select>
          <select className="campo-input" aria-label="Status" value={f.status} onChange={(e) => definir({ status: e.target.value })}>
            <option value="">Todos os status</option>
            {STATUS_ROTINA.map((s) => (
              <option key={s} value={s}>
                {ROTULO_STATUS_ROTINA[s]}
              </option>
            ))}
          </select>
          <select className="campo-input" aria-label="Responsável" value={f.responsavelId} onChange={(e) => definir({ responsavelId: e.target.value })}>
            <option value="">Todos os responsáveis</option>
            {(equipe.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.nome}
              </option>
            ))}
          </select>
          <select className="campo-input" aria-label="Regime" value={f.regime} onChange={(e) => definir({ regime: e.target.value })}>
            <option value="">Todos os regimes</option>
            {REGIMES.map((g) => (
              <option key={g} value={g}>
                {ROTULO_REGIME[g]}
              </option>
            ))}
          </select>
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
          <Checkbox rotulo="Somente minha carteira" checked={minhaCarteira} onChange={(e) => definir({ minhaCarteira: e.target.checked ? 'true' : 'false' })} />
          <Checkbox rotulo="Novos arquivos" checked={f.novosArquivos === 'true'} onChange={(e) => definir({ novosArquivos: e.target.checked ? 'true' : '' })} />
          <Checkbox rotulo="Aguardando cliente" checked={f.aguardandoCliente === 'true'} onChange={(e) => definir({ aguardandoCliente: e.target.checked ? 'true' : '' })} />
          <Checkbox rotulo="Pronto para envio" checked={f.prontoParaEnvio === 'true'} onChange={(e) => definir({ prontoParaEnvio: e.target.checked ? 'true' : '' })} />
          <Checkbox rotulo={`Documento não localizado${r ? ` (${r.documentoNaoLocalizado})` : ''}`} checked={f.documentoNaoLocalizado === 'true'} onChange={(e) => definir({ documentoNaoLocalizado: e.target.checked ? 'true' : '' })} />
          <Checkbox rotulo={`Com divergência${r ? ` (${r.comDivergencia})` : ''}`} checked={f.comDivergencia === 'true'} onChange={(e) => definir({ comDivergencia: e.target.checked ? 'true' : '' })} />
          <span className="inline-flex items-center gap-1">
            <Checkbox
              rotulo={`Perto da data recomendada${r ? ` (${r.proximasDaRecomendada})` : ''}`}
              checked={f.proximasDaRecomendada === 'true'}
              onChange={(e) => definir({ proximasDaRecomendada: e.target.checked ? 'true' : '' })}
            />
            <Dica texto="Ainda não disponibilizadas, com a data recomendada de entrega próxima ou já passada" rotulo="Sobre o filtro Perto da data recomendada" className="text-texto-terciario" />
          </span>
          <span className="inline-flex items-center gap-1" data-testid="filtro-sem-movimento">
            <Checkbox
              rotulo={`Sem movimento há ${r?.mesesSemMovimento ?? 3}+ meses${r ? ` (${r.semMovimento ?? 0})` : ''}`}
              checked={f.semMovimento === 'true'}
              onChange={(e) => definir({ semMovimento: e.target.checked ? 'true' : '' })}
            />
            <Dica texto="Empresas com competências SEGUIDAS sem movimento (arquivo da automação ou marcação da equipe). Aviso só interno." rotulo="Sobre o filtro Sem movimento" className="text-texto-terciario" />
          </span>
          <label className="inline-flex items-center gap-2 text-sm text-texto">
            Atrasadas
            <select className="campo-input w-40 py-1" value={f.atrasadas} onChange={(e) => definir({ atrasadas: e.target.value })}>
              <option value="">—</option>
              <option value="TODAS">Todas</option>
              <option value="CLIENTE">Por documentação do cliente</option>
              <option value="INTERNO">Internamente</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-texto">
            Prazo nos próximos
            <select className="campo-input w-24 py-1" value={f.prazoDias} onChange={(e) => definir({ prazoDias: e.target.value })}>
              <option value="">—</option>
              {[1, 3, 5, 7, 15].map((d) => (
                <option key={d} value={d}>
                  {d} dia{d > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-texto">
            Ordenar por
            <select className="campo-input w-36 py-1" value={f.ordenar} onChange={(e) => definir({ ordenar: e.target.value })}>
              <option value="">Empresa</option>
              <option value="prazo">Prazo interno</option>
              <option value="vencimento">Vencimento</option>
            </select>
          </label>
          {isFetching && <span className="text-xs text-texto-terciario">atualizando...</span>}
        </div>
      </PainelFiltros>

      {reconciliacao && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-destaque/40 bg-destaque-suave px-4 py-2 text-sm" data-testid="filtro-reconciliacao">
          <Scale className="h-4 w-4 shrink-0 text-destaque" />
          <span className="text-texto">
            Reconciliação da competência: <strong>{ROTULO_RECONCILIACAO[reconciliacao]}</strong>
            {tipoReconciliacao && ` · ${tipoReconciliacao}`}
            {data && ` · ${data.total} rotina(s)`}
          </span>
          <span className="text-xs text-texto-secundario">{DESCRICAO_RECONCILIACAO[reconciliacao]}</span>
          <span className="ml-auto flex items-center gap-2">
            <Link to={`/interno/gestao${qs({ competencia: f.competencia, rotinaReconciliacao: f.tipoRotinaId })}`} className="text-xs link">
              Voltar à reconciliação
            </Link>
            <Botao tamanho="sm" variante="fantasma" onClick={() => definir({ reconciliacao: '' })}>
              Limpar filtro
            </Botao>
          </span>
        </div>
      )}

      {podeDisponibilizar && selecionadas.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-destaque/40 bg-destaque-suave px-4 py-2 text-sm">
          <span className="font-medium text-destaque">{selecionadas.size} rotina(s) com documento pronto selecionada(s)</span>
          <Botao tamanho="sm" variante="sucesso" icone={<Send className="h-4 w-4" />} onClick={() => setDisponibilizar(true)}>
            Publicar selecionadas para o cliente
          </Botao>
          <Botao tamanho="sm" variante="fantasma" onClick={() => setSelecionadas(new Set())}>
            Limpar seleção
          </Botao>
        </div>
      )}
      <div className="rounded-xl border border-borda bg-superficie">
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : !data?.competencia ? (
          <EstadoVazio
            icone={<FolderInput className="h-10 w-10" />}
            titulo="Nenhuma competência aberta"
            descricao="Configure as rotinas das empresas e abra a competência para gerar o painel."
            acao={tem('competencia.abrir') && <Link to="/interno/competencias"><Botao>Abrir competência</Botao></Link>}
          />
        ) : data.itens.length === 0 ? (
          <EstadoVazio icone={<CheckCircle2 className="h-10 w-10" />} titulo="Nenhuma rotina com estes filtros" />
        ) : (
          <>
            <TabelaResponsiva>
              <table className="tabela">
                <thead>
                  <tr>
                    {podeDisponibilizar && (
                      <th className="w-8">
                        <input
                          type="checkbox"
                          aria-label="Selecionar as rotinas desta página com documento pronto"
                          checked={data.itens.some((l) => l.prontasParaEnvio > 0) && data.itens.filter((l) => l.prontasParaEnvio > 0).every((l) => selecionadas.has(l.id))}
                          onChange={(e) =>
                            setSelecionadas((atual) => {
                              const n = new Set(atual);
                              for (const l of data.itens.filter((x) => x.prontasParaEnvio > 0)) {
                                if (e.target.checked) n.add(l.id);
                                else n.delete(l.id);
                              }
                              return n;
                            })
                          }
                        />
                      </th>
                    )}
                    <th>Empresa</th>
                    <th>Rotina</th>
                    <th>Responsável</th>
                    <th>Prazo interno</th>
                    <th>Vencimento</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {data.itens.map((l) => {
                    const dependeCliente = l.status === 'AGUARDANDO_CLIENTE';
                    return (
                      <tr key={l.id} className={cx(dependeCliente && 'bg-atencao-fundo/45 hover:bg-atencao-fundo/70', l.atraso && 'border-l-4 border-l-perigo-solido')}>
                        {podeDisponibilizar && (
                          <td>
                            {l.prontasParaEnvio > 0 && (
                              <input
                                type="checkbox"
                                aria-label={`Selecionar ${l.empresa.razaoSocial} — ${l.rotina.nome}`}
                                checked={selecionadas.has(l.id)}
                                onChange={() =>
                                  setSelecionadas((atual) => {
                                    const n = new Set(atual);
                                    if (n.has(l.id)) n.delete(l.id);
                                    else n.add(l.id);
                                    return n;
                                  })
                                }
                              />
                            )}
                          </td>
                        )}
                        <td>
                          <Link to={`/interno/rotinas/${l.id}`} className="link">
                            {l.empresa.razaoSocial}
                          </Link>
                          <p className="text-xs text-texto-secundario">
                            <span className="font-mono">{formatarCnpj(l.empresa.cnpj)}</span>
                            <span data-testid="regime-empresa-painel"> · {ROTULO_REGIME[l.empresa.regime as Regime] ?? l.empresa.regime}</span>
                          </p>
                        </td>
                        <td>
                          {l.rotina.nome}
                          {!!l.documentosPendentes && <p className="text-xs font-medium text-atencao">{l.documentosPendentes} documento(s) pendente(s)</p>}
                          {!!l.documentosEmAnalise && <p className="text-xs font-medium text-info">{l.documentosEmAnalise} para analisar</p>}
                        </td>
                        <td>{l.responsavel?.nome ?? <span className="text-texto-terciario">—</span>}</td>
                        <td className="whitespace-nowrap">
                          {formatarData(l.prazoInterno)}
                          {l.dataRecomendada && (
                            <p className="text-xs text-texto-secundario" title={l.dataRecomendadaOrigem === 'PREFERENCIA' ? 'Data recomendada pela preferência da empresa' : 'Data recomendada pela regra geral do escritório'}>
                              Rec.: {formatarData(l.dataRecomendada)}
                              {l.dataRecomendadaOrigem === 'PREFERENCIA' && ' (preferência)'}
                            </p>
                          )}
                          {l.recomendadaNaoAtendida && <Badge cor="ambar">Preferência não atendida</Badge>}
                        </td>
                        <td className="whitespace-nowrap">
                          {formatarData(l.vencimentoFiscal)}
                          {l.alertaVencimento && (
                            <span className="ml-1 inline-flex align-middle text-atencao" data-testid="alerta-vencimento">
                              <Dica texto={l.alertaVencimento.mensagem} rotulo={`Alerta de vencimento: ${l.alertaVencimento.mensagem}`}>
                                <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
                              </Dica>
                            </span>
                          )}
                        </td>
                        <td>
                          <div className="flex flex-col items-start gap-1">
                            <BadgeStatusRotina status={l.status} />
                            <BadgeEtapa etapa={l.etapa} />
                            {l.divergenciasAbertas > 0 && (
                              <Link to={`/interno/rotinas/${l.id}`} title="Divergências abertas" className="inline-flex items-center gap-1">
                                <BadgeGravidade gravidade={l.divergenciaMaisGrave} />
                                <span className="text-xs text-texto-secundario">{l.divergenciasAbertas} divergência(s)</span>
                              </Link>
                            )}
                            <BadgeAtrasada motivo={l.atraso} />
                            {dependeCliente && <Badge cor="ambar">Depende do cliente</Badge>}
                            {!!l.aguardandoConferencia && <Badge cor="ambar">Guia aguardando conferência</Badge>}
                            {l.semMovimento && <Badge cor="ambar">Sem movimento há {l.semMovimento.meses} meses</Badge>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TabelaResponsiva>
            <Paginacao pagina={pagina} porPagina={30} total={data.total} aoMudar={setPagina} />
          </>
        )}
      </div>
      {disponibilizar && (
        <ModalDisponibilizarLote
          rotinaIds={[...selecionadas]}
          aoFechar={() => setDisponibilizar(false)}
          aoConcluir={() => {
            setSelecionadas(new Set());
            refetch();
          }}
        />
      )}
    </>
  );
}
