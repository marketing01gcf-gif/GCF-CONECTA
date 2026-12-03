import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlarmClock,
  Building2,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  FileCheck2,
  FileQuestion,
  FileSearch,
  FileUp,
  Hourglass,
  Inbox,
  Receipt,
  Scale,
  Send,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  DESCRICAO_RECONCILIACAO,
  ROTULO_ORIGEM_DATA_RECOMENDADA,
  ROTULO_RECONCILIACAO,
  ROTULO_STATUS_PAGAMENTO,
  type CategoriaReconciliacao,
  type FiltroReconciliacao,
  type StatusPagamento,
} from '@shared/dominio';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarData, formatarMoeda, formatarPercentual } from '../../lib/formato';
import type { TipoRotina } from '../../lib/tiposRotinas';
import { Badge, CabecalhoPagina, Carregando, Cartao, Checkbox, cx, EstadoErro, TabelaResponsiva, Dica } from '../../components/ui';
import { BadgeAtrasada, BadgeEvidencia, BadgeStatusRotina } from '../../components/status';
import { rotuloTipoDivergencia } from '../../components/divergencias';

type Gravidades = { CRITICA: number; ATENCAO: number; INFORMATIVA: number };
interface RotinaRef {
  id: string;
  nome: string;
  competencia: string;
}
interface Resposta {
  operacao: {
    escopo: 'CARTEIRA' | 'ESCRITORIO';
    competencia: { chave: string; rotulo: string } | null;
    cartoes: {
      empresas: number;
      apuracoesPendentes: number;
      documentoNaoLocalizado: number;
      prontosParaEnvio: number;
      divergencias: Gravidades;
      proximasDaRecomendada: number;
      solicitacoesClientes: { novasGuias: number; enviosAvulsos: number };
      pagamentos: { aConferir: number; vencidosSemPagamento: number; pendentesNoPrazo: number };
      conferencia: number;
    };
    anteriores: { chave: string; rotulo: string; pendentes: number }[];
    proximas: { id: string; empresa: { id: string; razaoSocial: string }; rotina: string; dataRecomendada: string; origem: 'REGRA_GERAL' | 'PREFERENCIA' | null; evidencia: string }[];
    pedidos: { id: string; tipo: string; mensagem: string | null; criadoEm: string; guia: string | null; solicitadoPor: string | null; empresa: { id: string; razaoSocial: string }; rotina: RotinaRef }[];
    pagamentosAConferir: { id: string; titulo: string; valorCentavos: number | null; vencimento: string | null; pagamentoStatus: StatusPagamento; informadoEm: string | null; empresa: { id: string; razaoSocial: string }; rotina: RotinaRef }[];
  };
  gestao: null | {
    visaoGeral: { empresasAtivas: number; rotinas: number; concluidas: number; percentualConcluidas: number | null; aguardandoCliente: number };
    empresasPorSituacao: Record<'ATRASADA' | 'DIVERGENCIA_CRITICA' | 'AGUARDANDO_CLIENTE' | 'EM_ANDAMENTO' | 'CONCLUIDA', number>;
    divergencias: { porGravidade: Gravidades; porTipo: Record<string, number> };
    entregasAtrasadas: {
      total: number;
      cliente: number;
      interno: number;
      lista: { id: string; empresa: { id: string; razaoSocial: string }; rotina: string; motivo: 'CLIENTE' | 'INTERNO' | null; prazoInterno: string | null; vencimentoFiscal: string | null; responsavel: string | null }[];
    };
    inadimplencia: { guias: number; empresas: number; valorCentavos: number; porEmpresa: { empresaId: string; razaoSocial: string; guias: number; valorCentavos: number; maisAntiga: string | null }[] };
    cargaPorFiscal: { usuario: { id: string; nome: string; perfil: string | null } | null; empresas: number; rotinas: number; pendentes: number; atrasadas: number; etapaDocumentoPronto: number; divergenciasAbertas: number }[];
    gruposDivididos: { id: string; nome: string; empresas: number; responsaveis: { id: string | null; nome: string; empresas: number }[]; excecoes: number }[];
    /** 8.11 — empresas sem movimento há N+ competências seguidas (só equipe) */
    semMovimento?: { meses: number; total: number; empresas: { id: string; razaoSocial: string; responsavel: string | null; meses: number; desde: string; ate: string }[] };
  };
}

const SITUACOES = [
  { chave: 'ATRASADA', rotulo: 'Com atraso', cor: 'vermelho', icone: <AlarmClock /> },
  { chave: 'DIVERGENCIA_CRITICA', rotulo: 'Com divergência crítica', cor: 'vermelho', icone: <ShieldAlert /> },
  { chave: 'AGUARDANDO_CLIENTE', rotulo: 'Aguardando cliente', cor: 'ambar', icone: <FileUp /> },
  { chave: 'EM_ANDAMENTO', rotulo: 'Em andamento', cor: 'indigo', icone: <Hourglass /> },
  { chave: 'CONCLUIDA', rotulo: 'Concluídas', cor: 'verde', icone: <CheckCircle2 /> },
] as const;

/**
 * Bloco 7 — Visão geral. Fiscal: a operação da carteira. Administrador/Gestor: a mesma operação
 * (do escritório todo, ou só da própria carteira) e os painéis de gestão.
 */
export function VisaoGeral() {
  const [sp, setSp] = useSearchParams();
  const { tem, sessao } = useAuth();
  const visualizaTudo = tem('carteira.visualizarTudo');
  const competencia = sp.get('competencia') ?? '';
  const minhaCarteira = sp.get('minhaCarteira') ? sp.get('minhaCarteira') === 'true' : sessao?.usuario.perfilInterno === 'FISCAL';
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'visao-geral', competencia, minhaCarteira],
    queryFn: () => api.get<Resposta>(`/interno/visao-geral${qs({ competencia, minhaCarteira: minhaCarteira ? 'true' : '' })}`),
    placeholderData: (a) => a,
  });
  const competencias = useQuery({ queryKey: ['interno', 'competencias'], queryFn: () => api.get<{ ano: number; mes: number; rotulo: string }[]>('/interno/competencias'), staleTime: 60_000 });
  const definir = (mudancas: Record<string, string>) => {
    const novo = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(mudancas)) if (v) novo.set(k, v);
    setSp(novo, { replace: true });
  };

  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const { operacao: o, gestao: g } = data;
  const c = o.cartoes;
  const comp = o.competencia?.chave ?? '';
  const painel = (extra: Record<string, string> = {}) => `/interno${qs({ competencia: comp, ...extra, ...(visualizaTudo ? { minhaCarteira: minhaCarteira ? 'true' : 'false' } : {}) })}`;
  const carteira = visualizaTudo ? `minhaCarteira=${minhaCarteira ? 'true' : 'false'}` : '';

  return (
    <>
      <CabecalhoPagina
        titulo="Visão geral"
        subtitulo={`${o.escopo === 'CARTEIRA' ? 'Sua carteira' : 'Todo o escritório'}${o.competencia ? ` · competência ${o.competencia.rotulo}` : ''}`}
        acoes={
          <div className="flex flex-wrap items-center gap-3">
            {visualizaTudo && <Checkbox rotulo="Somente minha carteira" checked={minhaCarteira} onChange={(e) => definir({ minhaCarteira: e.target.checked ? 'true' : 'false', competencia: comp })} />}
            <select className="campo-input w-32" aria-label="Competência" value={comp} onChange={(e) => definir({ competencia: e.target.value })}>
              {(competencias.data ?? []).map((x) => {
                const ch = `${x.ano}-${String(x.mes).padStart(2, '0')}`;
                return (
                  <option key={ch} value={ch}>
                    {x.rotulo}
                  </option>
                );
              })}
            </select>
          </div>
        }
      />

      <section aria-labelledby="titulo-operacao" className="space-y-5" data-testid="visao-operacao">
        <h2 id="titulo-operacao" className="sr-only">
          Operação
        </h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <CartaoNumero rotulo={o.escopo === 'CARTEIRA' ? 'Empresas da carteira' : 'Empresas ativas'} valor={c.empresas} icone={<Building2 />} cor="cinza" para="/interno/empresas" />
          <CartaoNumero rotulo="Apurações pendentes" valor={c.apuracoesPendentes} icone={<Hourglass />} cor="indigo" para={painel()} ajuda="Programadas, aguardando cliente, documentos em análise ou em andamento na competência" />
          <CartaoNumero rotulo="Documento não localizado" valor={c.documentoNaoLocalizado} icone={<FileSearch />} cor="ambar" para={painel({ documentoNaoLocalizado: 'true' })} />
          <CartaoNumero rotulo="Prontos para envio" valor={c.prontosParaEnvio} icone={<Send />} cor="azul" para={painel({ prontoParaEnvio: 'true' })} ajuda="Documento identificado e ainda não disponibilizado ao cliente" />
          <CartaoNumero rotulo="Perto da data recomendada" valor={c.proximasDaRecomendada} icone={<CalendarClock />} cor="ambar" para="#proximas" ajuda="Entregas ainda não disponibilizadas com a data recomendada vencida ou próxima (todas as competências)" />
          <CartaoNumero rotulo="Itens na conferência" valor={c.conferencia} icone={<Inbox />} cor="cinza" para={`/interno/conferencia${carteira ? `?${carteira}` : ''}`} />
        </div>

        <div className="grid gap-5 lg:grid-cols-3">
          <Cartao titulo="Divergências abertas">
            <div className="grid grid-cols-3 gap-2">
              <Mini rotulo="Críticas" valor={c.divergencias.CRITICA} cor="vermelho" para={`/interno/divergencias?gravidade=CRITICA${carteira ? `&${carteira}` : ''}`} />
              <Mini rotulo="Atenção" valor={c.divergencias.ATENCAO} cor="ambar" para={`/interno/divergencias?gravidade=ATENCAO${carteira ? `&${carteira}` : ''}`} />
              <Mini rotulo="Informativas" valor={c.divergencias.INFORMATIVA} cor="azul" para={`/interno/divergencias?gravidade=INFORMATIVA${carteira ? `&${carteira}` : ''}`} />
            </div>
          </Cartao>
          <Cartao titulo="Solicitações dos clientes">
            <div className="grid grid-cols-2 gap-2">
              <Mini rotulo="Pedidos de nova guia" valor={c.solicitacoesClientes.novasGuias} cor="ambar" para="#pedidos" />
              <Mini rotulo="Envios avulsos em análise" valor={c.solicitacoesClientes.enviosAvulsos} cor="indigo" para="/interno/documentos" />
            </div>
          </Cartao>
          <Cartao titulo="Pagamentos de guias">
            <div className="grid grid-cols-3 gap-2">
              <Mini rotulo="A conferir" valor={c.pagamentos.aConferir} cor="indigo" para="#pagamentos" />
              <Mini rotulo="Vencidas sem informação" valor={c.pagamentos.vencidosSemPagamento} cor="vermelho" />
              <Mini rotulo="Pendentes no prazo" valor={c.pagamentos.pendentesNoPrazo} cor="cinza" />
            </div>
          </Cartao>
        </div>

        {o.anteriores.length > 0 && (
          <div className="rounded-xl border border-atencao-borda bg-atencao-fundo px-4 py-3 text-sm text-atencao" data-testid="competencias-anteriores">
            <strong>Pendências em competências anteriores:</strong>{' '}
            {o.anteriores.map((a, i) => (
              <span key={a.chave}>
                {i > 0 && ' · '}
                <Link className="link" to={`/interno${qs({ competencia: a.chave, ...(visualizaTudo ? { minhaCarteira: minhaCarteira ? 'true' : 'false' } : {}) })}`}>
                  {a.rotulo}: {a.pendentes} apuração(ões)
                </Link>
              </span>
            ))}
          </div>
        )}

        <div className="grid gap-5 xl:grid-cols-3">
          <Cartao titulo={`Entregas próximas da data recomendada (${c.proximasDaRecomendada})`} semPadding className="scroll-mt-20" >
            <div id="proximas" />
            <Lista vazia="Nenhuma entrega perto da data recomendada.">
              {o.proximas.map((p) => (
                <li key={p.id} className="px-4 py-2.5" data-testid="proxima-recomendada">
                  <Link to={`/interno/rotinas/${p.id}`} className="font-medium text-texto hover:text-destaque-hover">
                    {p.empresa.razaoSocial}
                  </Link>
                  <p className="text-xs text-texto-secundario">{p.rotina}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-texto-secundario">
                    Recomendada: <strong>{formatarData(p.dataRecomendada)}</strong>
                    {p.origem && <span className="text-texto-terciario">({ROTULO_ORIGEM_DATA_RECOMENDADA[p.origem]})</span>}
                    <BadgeEvidencia evidencia={p.evidencia} />
                  </p>
                </li>
              ))}
            </Lista>
          </Cartao>
          <Cartao titulo={`Pedidos de nova guia (${c.solicitacoesClientes.novasGuias})`} semPadding className="scroll-mt-20">
            <div id="pedidos" />
            <Lista vazia="Nenhum pedido de nova guia em aberto.">
              {o.pedidos.map((p) => (
                <li key={p.id} className="px-4 py-2.5" data-testid="pedido-cliente">
                  <Link to={`/interno/rotinas/${p.rotina.id}`} className="font-medium text-texto hover:text-destaque-hover">
                    {p.empresa.razaoSocial}
                  </Link>
                  <p className="text-xs text-texto-secundario">
                    {p.rotina.nome} {p.rotina.competencia}
                    {p.guia && ` · ${p.guia}`}
                  </p>
                  <p className="mt-0.5 text-xs text-texto-secundario">
                    Pedido em {formatarData(p.criadoEm)}
                    {p.solicitadoPor && ` por ${p.solicitadoPor}`}
                    {p.mensagem && <span className="block italic text-texto-secundario">“{p.mensagem}”</span>}
                  </p>
                </li>
              ))}
            </Lista>
          </Cartao>
          <Cartao titulo={`Pagamentos a conferir (${c.pagamentos.aConferir})`} semPadding className="scroll-mt-20">
            <div id="pagamentos" />
            <Lista vazia="Nenhum pagamento informado aguardando conferência.">
              {o.pagamentosAConferir.map((p) => (
                <li key={p.id} className="px-4 py-2.5" data-testid="pagamento-a-conferir">
                  <Link to={`/interno/rotinas/${p.rotina.id}`} className="font-medium text-texto hover:text-destaque-hover">
                    {p.empresa.razaoSocial}
                  </Link>
                  <p className="text-xs text-texto-secundario">
                    {p.titulo}
                    {p.valorCentavos !== null && ` · ${formatarMoeda(p.valorCentavos)}`}
                    {p.vencimento && ` · vence ${formatarData(p.vencimento)}`}
                  </p>
                  <p className="mt-0.5 text-xs text-texto-secundario">
                    {ROTULO_STATUS_PAGAMENTO[p.pagamentoStatus] ?? p.pagamentoStatus}
                    {p.informadoEm && ` em ${formatarData(p.informadoEm)}`}
                  </p>
                </li>
              ))}
            </Lista>
          </Cartao>
        </div>
      </section>

      {g && <Gestao g={g} competencia={o.competencia?.rotulo ?? ''} chaveCompetencia={comp} rotinaReconciliacao={sp.get('rotinaReconciliacao') ?? ''} definir={definir} competencias={competencias.data ?? []} />}
    </>
  );
}

interface PropsGestao {
  g: NonNullable<Resposta['gestao']>;
  competencia: string;
  chaveCompetencia: string;
  rotinaReconciliacao: string;
  definir: (m: Record<string, string>) => void;
  competencias: { ano: number; mes: number; rotulo: string }[];
}

function Gestao({ g, competencia, chaveCompetencia, rotinaReconciliacao, definir, competencias }: PropsGestao) {
  const tipos = Object.entries(g.divergencias.porTipo).sort((a, b) => b[1] - a[1]);
  return (
    <section aria-labelledby="titulo-gestao" className="mt-8 space-y-5" data-testid="visao-gestao">
      <div className="border-t border-borda pt-5">
        <h2 id="titulo-gestao" className="text-lg font-semibold text-texto">
          Gestão do escritório
        </h2>
        <p className="text-sm text-texto-secundario">Sempre o escritório todo{competencia ? ` · competência ${competencia}` : ''}. Divergências, atrasos e guias vencidas sem informação de pagamento valem para todas as competências.</p>
      </div>

      <Reconciliacao competencia={chaveCompetencia} rotina={rotinaReconciliacao} definir={definir} competencias={competencias} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <CartaoNumero rotulo="Empresas ativas" valor={g.visaoGeral.empresasAtivas} icone={<Building2 />} cor="cinza" />
        <CartaoNumero rotulo="Rotinas na competência" valor={g.visaoGeral.rotinas} icone={<Receipt />} cor="indigo" />
        <CartaoNumero rotulo={`Concluídas (${formatarPercentual(g.visaoGeral.percentualConcluidas)})`} valor={g.visaoGeral.concluidas} icone={<CheckCircle2 />} cor="verde" />
        <CartaoNumero rotulo="Aguardando cliente" valor={g.visaoGeral.aguardandoCliente} icone={<FileUp />} cor="ambar" />
      </div>

      <Cartao titulo="Empresas por situação na competência" className="scroll-mt-20">
        <p className="mb-3 text-xs text-texto-secundario">Cada empresa entra uma vez, pela situação mais grave entre as suas rotinas (atraso &gt; divergência crítica &gt; aguardando cliente &gt; em andamento &gt; concluída).</p>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5" data-testid="empresas-por-situacao">
          {SITUACOES.map((s) => (
            <div key={s.chave} className="flex items-center gap-3 rounded-lg border border-borda p-3">
              <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 [&_svg]:h-4 [&_svg]:w-4', CORES[s.cor])}>{s.icone}</span>
              <span>
                <span className="block text-xl leading-tight font-bold text-texto">{g.empresasPorSituacao[s.chave]}</span>
                <span className="block text-xs text-texto-secundario">{s.rotulo}</span>
              </span>
            </div>
          ))}
        </div>
      </Cartao>

      <div className="grid gap-5 xl:grid-cols-2">
        <Cartao titulo={`Entregas atrasadas (${g.entregasAtrasadas.total})`} semPadding>
          <p className="px-4 pt-3 text-xs text-texto-secundario">
            {g.entregasAtrasadas.cliente} por documentação do cliente · {g.entregasAtrasadas.interno} internas
          </p>
          <Lista vazia="Nenhuma entrega atrasada.">
            {g.entregasAtrasadas.lista.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5" data-testid="entrega-atrasada">
                <div className="min-w-0">
                  <Link to={`/interno/rotinas/${r.id}`} className="font-medium text-texto hover:text-destaque-hover">
                    {r.empresa.razaoSocial}
                  </Link>
                  <p className="text-xs text-texto-secundario">
                    {r.rotina} · prazo interno {formatarData(r.prazoInterno)}
                    {r.responsavel && ` · ${r.responsavel}`}
                  </p>
                </div>
                <BadgeAtrasada motivo={r.motivo} />
              </li>
            ))}
          </Lista>
        </Cartao>

        <Cartao titulo="Guias vencidas sem informação de pagamento" semPadding>
          <div className="grid grid-cols-3 gap-2 px-4 pt-3">
            <Mini rotulo="Guias" valor={g.inadimplencia.guias} cor="vermelho" />
            <Mini rotulo="Empresas" valor={g.inadimplencia.empresas} cor="vermelho" />
            <Mini rotulo="Valor" valor={formatarMoeda(g.inadimplencia.valorCentavos)} cor="vermelho" />
          </div>
          <p className="px-4 pt-2 text-xs text-texto-secundario" data-testid="aviso-sem-informacao">
            O cliente ainda não informou o pagamento destas guias. A falta de informação não comprova que a guia não foi paga.
          </p>
          <Lista vazia="Nenhuma guia vencida sem informação de pagamento.">
            {g.inadimplencia.porEmpresa.map((e) => (
              <li key={e.empresaId} className="flex items-center justify-between gap-2 px-4 py-2.5" data-testid="inadimplencia-empresa">
                <div className="min-w-0">
                  <Link to={`/interno/empresas/${e.empresaId}`} className="font-medium text-texto hover:text-destaque-hover">
                    {e.razaoSocial}
                  </Link>
                  <p className="text-xs text-texto-secundario">
                    {e.guias} guia(s){e.maisAntiga && ` · mais antiga vencida em ${formatarData(e.maisAntiga)}`}
                  </p>
                </div>
                <span className="font-semibold text-texto tabular-nums">{formatarMoeda(e.valorCentavos)}</span>
              </li>
            ))}
          </Lista>
        </Cartao>
      </div>

      {g.semMovimento && (
        <Cartao
          titulo={`Empresas sem movimento há ${g.semMovimento.meses}+ meses (${g.semMovimento.total})`}
          semPadding
          acoes={
            g.semMovimento.total > 0 && (
              <Link to={`/interno${qs({ competencia: chaveCompetencia, semMovimento: 'true', minhaCarteira: 'false' })}`} className="text-sm link">
                Ver no painel
              </Link>
            )
          }
        >
          <p className="px-4 pt-3 text-xs text-texto-secundario">
            Competências SEGUIDAS sem movimento (arquivo da automação ou marcação da equipe). Aviso só interno: o cliente não vê.
          </p>
          <Lista vazia="Nenhuma empresa sem movimento há tanto tempo.">
            {g.semMovimento.empresas.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5" data-testid="empresa-sem-movimento">
                <div className="min-w-0">
                  <Link to={`/interno/empresas/${e.id}`} className="font-medium text-texto hover:text-destaque-hover">
                    {e.razaoSocial}
                  </Link>
                  <p className="text-xs text-texto-secundario">
                    {rotuloAAAAMM(e.desde)} a {rotuloAAAAMM(e.ate)}
                    {e.responsavel && ` · ${e.responsavel}`}
                  </p>
                </div>
                <Badge cor="ambar">{e.meses} meses</Badge>
              </li>
            ))}
          </Lista>
        </Cartao>
      )}

      <Cartao titulo={`Carga por fiscal — competência ${competencia}`} semPadding>
        <TabelaResponsiva>
          <table className="tabela tabular-nums" data-testid="carga-por-fiscal">
            <thead>
              <tr>
                <th>Responsável</th>
                <th className="text-right">Empresas</th>
                <th className="text-right">Rotinas</th>
                <th className="text-right">Pendentes</th>
                <th className="text-right">Atrasadas</th>
                <th className="text-right" title="Documento pronto (identificado) ainda não disponibilizado">Prontas p/ envio</th>
                <th className="text-right">Divergências abertas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {g.cargaPorFiscal.map((l) => (
                <tr key={l.usuario?.id ?? 'sem'}>
                  <td className={l.usuario ? 'font-medium text-texto' : 'text-texto-secundario italic'}>
                    {l.usuario ? (
                      <Link className="hover:text-destaque-hover" to={`/interno?responsavelId=${l.usuario.id}`}>
                        {l.usuario.nome}
                      </Link>
                    ) : (
                      'Sem responsável'
                    )}
                  </td>
                  <td className="text-right">{l.empresas}</td>
                  <td className="text-right">{l.rotinas}</td>
                  <td className="text-right">{l.pendentes}</td>
                  <td className={l.atrasadas ? 'text-right font-semibold text-perigo' : 'text-right'}>{l.atrasadas}</td>
                  <td className="text-right">{l.etapaDocumentoPronto}</td>
                  <td className="text-right">{l.divergenciasAbertas}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TabelaResponsiva>
      </Cartao>

      <div className="grid gap-5 xl:grid-cols-2">
        <Cartao titulo="Divergências abertas por tipo" semPadding>
          <div className="grid grid-cols-3 gap-2 px-4 pt-3">
            <Mini rotulo="Críticas" valor={g.divergencias.porGravidade.CRITICA} cor="vermelho" para="/interno/divergencias?gravidade=CRITICA&minhaCarteira=false" />
            <Mini rotulo="Atenção" valor={g.divergencias.porGravidade.ATENCAO} cor="ambar" para="/interno/divergencias?gravidade=ATENCAO&minhaCarteira=false" />
            <Mini rotulo="Informativas" valor={g.divergencias.porGravidade.INFORMATIVA} cor="azul" para="/interno/divergencias?gravidade=INFORMATIVA&minhaCarteira=false" />
          </div>
          <Lista vazia="Nenhuma divergência aberta.">
            {tipos.map(([tipo, n]) => (
              <li key={tipo} className="flex items-center justify-between px-4 py-2 text-sm">
                <Link className="text-texto hover:text-destaque-hover" to={`/interno/divergencias?tipo=${tipo}&minhaCarteira=false`}>
                  {rotuloTipoDivergencia(tipo)}
                </Link>
                <span className="font-semibold tabular-nums">{n}</span>
              </li>
            ))}
          </Lista>
        </Cartao>

        <Cartao titulo={`Grupos com responsabilidade dividida (${g.gruposDivididos.length})`} semPadding>
          <Lista vazia="Nenhum grupo dividido entre responsáveis.">
            {g.gruposDivididos.map((gr) => (
              <li key={gr.id} className="px-4 py-2.5" data-testid="grupo-dividido">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link to={`/interno/grupos/${gr.id}`} className="font-medium text-texto hover:text-destaque-hover">
                    {gr.nome}
                  </Link>
                  <span className="flex items-center gap-1.5">
                    <Badge cor="ambar">
                      <Users className="h-3 w-3" /> Dividido
                    </Badge>
                    {gr.excecoes > 0 && <Badge cor="cinza">{gr.excecoes} exceção(ões)</Badge>}
                  </span>
                </div>
                <p className="text-xs text-texto-secundario">
                  {gr.empresas} empresa(s): {gr.responsaveis.map((r) => `${r.nome} (${r.empresas})`).join(' · ')}
                </p>
              </li>
            ))}
          </Lista>
        </Cartao>
      </div>
    </section>
  );
}

interface RespostaReconciliacao {
  competencia: { chave: string; rotulo: string } | null;
  tipoRotina: { id: string; nome: string; codigo: string } | null;
  esperadas: number;
  contagens: Record<CategoriaReconciliacao, number>;
  classificadas: number;
  fecha: boolean;
  naoClassificadas: {
    empresa: { id: string; razaoSocial: string; cnpj: string };
    rotinas: { id: string; nome: string; status: string; evidencia: string; responsavel: string | null; motivo: string }[];
  }[];
}

/** Na ordem da especificação; a precedência (quem ganha quando há mais de uma) está em CATEGORIAS_RECONCILIACAO. */
const CARTOES_RECONCILIACAO = [
  { chave: 'IDENTIFICADO', cor: 'verde', icone: <FileCheck2 /> },
  { chave: 'AGUARDANDO_DOCUMENTO', cor: 'ambar', icone: <FileUp /> },
  { chave: 'SEM_EVIDENCIA', cor: 'vermelho', icone: <FileSearch /> },
  { chave: 'DIVERGENCIA', cor: 'vermelho', icone: <ShieldAlert /> },
] as const;

/**
 * Bloco 8.3 — reconciliação da competência: as empresas esperadas (ativas, com a rotina na competência)
 * divididas em categorias exclusivas. A soma precisa fechar; o que sobra aparece como "Não classificadas", com a lista.
 * Cada número abre o painel com a mesma regra.
 */
function Reconciliacao({ competencia, rotina, definir, competencias }: { competencia: string; rotina: string; definir: (m: Record<string, string>) => void; competencias: { ano: number; mes: number; rotulo: string }[] }) {
  const tipos = useQuery({ queryKey: ['interno', 'tipos-rotina'], queryFn: () => api.get<TipoRotina[]>('/interno/tipos-rotina'), staleTime: 300_000 });
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'reconciliacao', competencia, rotina],
    queryFn: () => api.get<RespostaReconciliacao>(`/interno/visao-geral/reconciliacao${qs({ competencia, tipoRotinaId: rotina })}`),
    placeholderData: (a) => a,
  });
  const painel = (filtro: FiltroReconciliacao) => `/interno${qs({ competencia: data?.competencia?.chave, tipoRotinaId: data?.tipoRotina?.id, reconciliacao: filtro, minhaCarteira: 'false' })}`;
  const n = data?.contagens;
  const diferenca = n?.NAO_CLASSIFICADA ?? 0;

  return (
    <Cartao
      className="scroll-mt-20"
      titulo={
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-texto">
            <Scale className="h-4 w-4 text-destaque" /> Reconciliação da competência
          </h3>
          <p className="text-xs text-texto-secundario">Empresas ativas com a rotina na competência. Cada empresa entra uma vez, pela primeira regra que se aplica: divergência aberta › aguardando documento › documento identificado › sem evidência.</p>
        </div>
      }
      acoes={
        <>
          <select className="campo-input w-52" aria-label="Rotina da reconciliação" value={data?.tipoRotina?.id ?? rotina} onChange={(e) => definir({ rotinaReconciliacao: e.target.value })}>
            {(tipos.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome}
              </option>
            ))}
          </select>
          <select className="campo-input w-32" aria-label="Competência da reconciliação" value={data?.competencia?.chave ?? competencia} onChange={(e) => definir({ competencia: e.target.value })}>
            {competencias.map((x) => {
              const ch = `${x.ano}-${String(x.mes).padStart(2, '0')}`;
              return (
                <option key={ch} value={ch}>
                  {x.rotulo}
                </option>
              );
            })}
          </select>
        </>
      }
    >
      <div data-testid="reconciliacao">
        {isLoading ? (
          <Carregando />
        ) : error || !data || !n ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : !data.competencia || !data.tipoRotina ? (
          <p className="text-sm text-texto-secundario">Nenhuma competência aberta para esta rotina.</p>
        ) : (
          <>
            <div className={cx('grid grid-cols-2 gap-3 md:grid-cols-3', diferenca !== 0 ? 'xl:grid-cols-6' : 'xl:grid-cols-5')}>
              <CartaoNumero rotulo={ROTULO_RECONCILIACAO.ESPERADAS} valor={data.esperadas} icone={<Building2 />} cor="cinza" para={painel('ESPERADAS')} ajuda={DESCRICAO_RECONCILIACAO.ESPERADAS} testid="reconciliacao-ESPERADAS" />
              {CARTOES_RECONCILIACAO.map((c) => (
                <CartaoNumero key={c.chave} rotulo={ROTULO_RECONCILIACAO[c.chave]} valor={n[c.chave]} icone={c.icone} cor={c.cor} para={painel(c.chave)} ajuda={DESCRICAO_RECONCILIACAO[c.chave]} testid={`reconciliacao-${c.chave}`} />
              ))}
              {diferenca !== 0 && (
                <CartaoNumero rotulo={ROTULO_RECONCILIACAO.NAO_CLASSIFICADA} valor={diferenca} icone={<CircleAlert />} cor="ambar" para={painel('NAO_CLASSIFICADA')} ajuda={DESCRICAO_RECONCILIACAO.NAO_CLASSIFICADA} testid="reconciliacao-NAO_CLASSIFICADA" />
              )}
            </div>

            <p className={cx('mt-3 flex flex-wrap items-center gap-1.5 text-sm tabular-nums', data.fecha ? 'text-sucesso' : 'text-atencao')} data-testid="reconciliacao-soma">
              {data.fecha ? <CheckCircle2 className="h-4 w-4" /> : <CircleAlert className="h-4 w-4" />}
              <span>
                {CARTOES_RECONCILIACAO.map((c) => n[c.chave]).join(' + ')} = <strong>{data.classificadas}</strong> de <strong>{data.esperadas}</strong> esperadas
                {data.fecha ? ' · a soma fecha.' : ` · a soma não fecha: ${diferenca} empresa(s) não classificada(s).`}
              </span>
              <span className="text-xs text-texto-secundario">
                {data.tipoRotina.nome} · competência {data.competencia.rotulo}
              </span>
            </p>

            {data.naoClassificadas.length > 0 && (
              <div id="nao-classificadas" className="mt-4 scroll-mt-20 rounded-lg border border-atencao-borda" data-testid="lista-nao-classificadas">
                <p className="border-b border-atencao-borda bg-atencao-fundo px-4 py-2 text-sm font-medium text-atencao">
                  Não classificadas ({data.naoClassificadas.length}): {DESCRICAO_RECONCILIACAO.NAO_CLASSIFICADA.toLowerCase()}
                </p>
                <ul className="divide-y divide-borda">
                  {data.naoClassificadas.map((e) => (
                    <li key={e.empresa.id} className="px-4 py-2.5" data-testid="nao-classificada">
                      <p className="font-medium text-texto">
                        {e.empresa.razaoSocial} <span className="font-mono text-xs font-normal text-texto-secundario">{formatarCnpj(e.empresa.cnpj)}</span>
                      </p>
                      {e.rotinas.map((r) => (
                        <p key={r.id} className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-texto-secundario">
                          <Link to={`/interno/rotinas/${r.id}`} className="link">
                            {r.nome}
                          </Link>
                          <BadgeStatusRotina status={r.status} />
                          <BadgeEvidencia evidencia={r.evidencia} />
                          <span>{r.motivo}</span>
                          {r.responsavel && <span className="text-texto-terciario">· {r.responsavel}</span>}
                        </p>
                      ))}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </Cartao>
  );
}

const CORES = {
  verde:'text-sucesso bg-sucesso-fundo ring-sucesso-borda',
  indigo: 'text-andamento bg-andamento-fundo ring-andamento-borda',
  ambar: 'text-atencao bg-atencao-fundo ring-atencao-borda',
  vermelho: 'text-perigo bg-perigo-fundo ring-perigo-borda',
  azul: 'text-info bg-info-fundo ring-info-borda',
  cinza: 'text-texto bg-superficie-elevada ring-borda',
} as const;

/** Cartão de número com atalho para a lista correspondente. */
function CartaoNumero({ rotulo, valor, icone, cor, para, ajuda, testid = 'cartao-numero' }: { rotulo: string; valor: number | string; icone: ReactNode; cor: keyof typeof CORES; para?: string; ajuda?: string; testid?: string }) {
  const conteudo = (
    <>
      <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ring-1 [&_svg]:h-5 [&_svg]:w-5', CORES[cor])}>{icone}</span>
      <span className="min-w-0">
        <span className="block text-2xl leading-tight font-bold text-texto tabular-nums">{valor}</span>
        <span className="block text-xs font-medium [overflow-wrap:anywhere] text-texto-secundario">{rotulo}</span>
      </span>
    </>
  );
  const classe = cx('flex h-full min-w-0 items-center gap-3 rounded-xl border border-borda bg-superficie p-3 text-left shadow-xs sm:p-4', ajuda && 'pr-10');
  const cartao = !para ? (
    <div className={classe} data-testid={testid}>
      {conteudo}
    </div>
  ) : para.startsWith('#') ? (
    <a href={para} className={cx(classe, 'transition hover:shadow-md')} data-testid={testid}>
      {conteudo}
    </a>
  ) : (
    <Link to={para} className={cx(classe, 'transition hover:shadow-md')} data-testid={testid}>
      {conteudo}
    </Link>
  );
  if (!ajuda) return cartao;
  // A explicação abre por toque ou clique no "i" (não depende de passar o mouse)
  return (
    <div className="relative min-w-0 [&>*:first-child]:h-full">
      {cartao}
      <Dica texto={ajuda} rotulo="Sobre este número" className="absolute top-1 right-1 text-texto-terciario" />
    </div>
  );
}

function Mini({ rotulo, valor, cor, para }: { rotulo: string; valor: number | string; cor: keyof typeof CORES; para?: string }) {
  const corpo = (
    <>
      <span className={cx('block text-xl leading-tight font-bold tabular-nums', Number(valor) === 0 ? 'text-texto-terciario' : CORES[cor].split(' ')[0])}>{valor}</span>
      <span className="block text-xs text-texto-secundario">{rotulo}</span>
    </>
  );
  const classe = 'block rounded-lg border border-borda bg-superficie-elevada/60 px-3 py-2';
  if (!para) return <div className={classe}>{corpo}</div>;
  if (para.startsWith('#'))
    return (
      <a href={para} className={cx(classe, 'hover:border-destaque/60 hover:bg-destaque-suave/40')}>
        {corpo}
      </a>
    );
  return (
    <Link to={para} className={cx(classe, 'hover:border-destaque/60 hover:bg-destaque-suave/40')}>
      {corpo}
    </Link>
  );
}

function Lista({ vazia, children }: { vazia: string; children: ReactNode[] }) {
  if (children.length === 0) return <p className="flex items-center gap-2 px-4 py-6 text-sm text-texto-secundario"><FileQuestion className="h-4 w-4" /> {vazia}</p>;
  return <ul className="divide-y divide-borda">{children}</ul>;
}


/** "2026-11" → "11/2026" */
function rotuloAAAAMM(c: string) {
  const [a, m] = c.split('-');
  return `${m}/${a}`;
}
