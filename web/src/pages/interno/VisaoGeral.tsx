import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, CircleAlert } from 'lucide-react';
import {
  DESCRICAO_RECONCILIACAO,
  ROTULO_ORIGEM_DATA_RECOMENDADA,
  ROTULO_RECONCILIACAO,
  ROTULO_STATUS_PAGAMENTO,
  type CategoriaReconciliacao,
  type FiltroReconciliacao,
  type StatusPagamento,
} from '@shared/dominio';
import { TODAS_COMPETENCIAS } from '@shared/competencia';
import { DIAS_PRAZO_COMPROVANTE } from '@shared/guias';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarData, formatarMoeda, formatarPercentual } from '../../lib/formato';
import type { CompetenciaResumo, TipoRotina } from '../../lib/tiposRotinas';
import { Badge, CabecalhoPagina, Carregando, cx, EstadoErro, TabelaResponsiva, Dica } from '../../components/ui';
import { BadgeEvidencia, BadgeStatusRotina } from '../../components/status';
import { rotuloTipoDivergencia } from '../../components/divergencias';
import { ehFaixa, EsqueletoGestao, Vencimentos, type Faixa } from '../../components/vencimentos';
import { CartaoIndicador } from '../../components/indicador';
import { FiltroResponsavel, nomeDoResponsavel, useEmpresasPorResponsavel } from '../../components/filtroResponsavel';
import { FiltrosEmFolha, FiltrosEmUso, ItemDaFolha } from '../../components/filtros';
import { useCelularDaEquipe } from '../../lib/celularDaEquipe';
import { SiglaGrupo } from '../../components/grupo';
import { OpcoesCompetencia } from '../../components/situacaoCompetencia';
import { GrupoDeSecoes, SecaoRecolhida, usePerfilGestor } from '../../components/verMais';
import { DocumentosPorTributacao } from './documentos/DocumentosPorTributacao';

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
      /** Guias importadas aguardando conferência (a outra aba da Conferência) */
      guiasParaConferir: number;
      /** D356 — rotinas de todas as competências com guia sem comprovante depois do prazo */
      comprovantesAtrasados: number;
      /** D339 / D355 — em rotinas de todas as competências, como o Painel lista (só na visão do escritório) */
      rotinasNoPainel: null | { divergenciaCritica: number; paraConferir: number; documentosSemRotina: number };
    };
    anteriores: { chave: string; rotulo: string; pendentes: number }[];
    proximas: { id: string; empresa: { id: string; razaoSocial: string }; rotina: string; dataRecomendada: string; origem: 'REGRA_GERAL' | 'PREFERENCIA' | null; evidencia: string }[];
    pedidos: { id: string; tipo: string; mensagem: string | null; criadoEm: string; guia: string | null; solicitadoPor: string | null; empresa: { id: string; razaoSocial: string }; rotina: RotinaRef }[];
    comprovantesAtrasados: { id: string; empresa: { id: string; razaoSocial: string }; rotina: string; guias: string[]; prazo: string | null }[];
    pagamentosAConferir: { id: string; titulo: string; valorCentavos: number | null; vencimento: string | null; pagamentoStatus: StatusPagamento; informadoEm: string | null; empresa: { id: string; razaoSocial: string }; rotina: RotinaRef }[];
  };
  gestao: null | {
    visaoGeral: { empresasAtivas: number; rotinas: number; concluidas: number; confirmadas: number; percentualConcluidas: number | null; aguardandoCliente: number };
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
    gruposDivididos: { id: string; nome: string; numero: number | null; empresas: number; responsaveis: { id: string | null; nome: string; empresas: number }[]; excecoes: number }[];
    /** 8.11 — empresas sem movimento há N+ competências seguidas (só equipe) */
    semMovimento?: { meses: number; total: number; empresas: { id: string; razaoSocial: string; responsavel: string | null; meses: number; desde: string; ate: string }[] };
  };
}

const SITUACOES = [
  { chave: 'ATRASADA', rotulo: 'Com atraso', cor: 'vermelho' },
  { chave: 'DIVERGENCIA_CRITICA', rotulo: 'Com divergência crítica', cor: 'vermelho' },
  { chave: 'AGUARDANDO_CLIENTE', rotulo: 'Aguardando cliente', cor: 'ambar' },
  { chave: 'EM_ANDAMENTO', rotulo: 'Em andamento', cor: 'indigo' },
  { chave: 'CONCLUIDA', rotulo: 'Com guia disponível', cor: 'verde' },
] as const;

type Competencias = CompetenciaResumo[];

/**
 * D335 / D355 — a faixa da Gestão no Painel: "Abrir todas no Painel" leva a mesma regra dos contadores e todas as
 * competências. Sem faixa escolhida, a lista é "Atrasadas e vencendo em até 3 dias" (as três juntas).
 */
const FAIXA_NO_PAINEL: Record<Faixa | 'TODAS', Record<string, string>> = { ATRASADAS: { atrasadas: 'TODAS' }, HOJE: { faixa: 'HOJE' }, PROXIMOS_3: { faixa: 'PROXIMOS_3' }, TODAS: { faixa: 'TODAS' } };

/** D355 — os números de atalho contam todas as competências, e o link abre o Painel com "Todas". */
const noPainel = (filtros: Record<string, string>) => `/interno/painel${qs({ competencia: TODAS_COMPETENCIAS, ...filtros })}`;

/**
 * Gestão do escritório (Administrador e Gestor): sempre o escritório todo; a carteira de cada um fica no Painel.
 * D298 — três partes: 6 indicadores; abaixo, só o que pede ação (a lista do que venceu ou vence em até 3 dias, pedidos de
 * nova guia, pagamentos e envios avulsos); e "Ver mais", com o resto recolhido. Cada número aparece num lugar só.
 * O topo vale para todas as competências; a competência escolhida (?competencia=) vale para "Ver mais".
 * D317 — o filtro "Responsável" (?responsavelId=) vale para a tela toda, inclusive para os links dos indicadores.
 */
export function VisaoGeral() {
  const [sp, setSp] = useSearchParams();
  const { sessao, tem } = useAuth();
  const competencia = sp.get('competencia') ?? '';
  const faixaUrl = sp.get('faixa');
  const responsavelId = sp.get('responsavelId') ?? '';
  const fiscal = sessao?.usuario.perfilInterno === 'FISCAL';
  // D322 — para o Gestor, divergências e conferência são só a quantidade: as telas que resolvem são do Fiscal e do Administrador
  const gestor = usePerfilGestor();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'visao-geral', competencia, responsavelId],
    queryFn: () => api.get<Resposta>(`/interno/visao-geral${qs({ competencia, responsavelId })}`),
    placeholderData: (a) => a,
    enabled: !fiscal,
  });
  const competencias = useQuery({ queryKey: ['interno', 'competencias'], queryFn: () => api.get<Competencias>('/interno/competencias'), staleTime: 60_000 });
  const celular = useCelularDaEquipe();
  const porResponsavel = useEmpresasPorResponsavel('true', celular && !!responsavelId);
  const definir = (mudancas: Record<string, string>) => {
    const novo = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(mudancas)) {
      if (v) novo.set(k, v);
      else novo.delete(k);
    }
    setSp(novo, { replace: true });
  };

  // O Fiscal não tem tela do escritório inteiro: a tela inicial dele é "Minhas atividades"
  if (fiscal) return <Navigate to="/interno/minha-carteira" replace />;
  const subtitulo = gestor ? 'Como estão a equipe e o escritório hoje, em todas as competências.' : 'O que pede ação hoje, em todas as competências.';
  // D337 — celular: o subtítulo e "Filtros" na mesma linha; o responsável escolhido fica em "Filtros em uso"
  const cabecalho = celular ? (
    <>
      <CabecalhoPagina
        titulo="Gestão do escritório"
        acoes={
          <FiltrosEmFolha
            className="w-full"
            valores={{ responsavelId }}
            vazio={{ responsavelId: '' }}
            ativos={responsavelId ? 1 : 0}
            aoAplicar={(v) => definir(v)}
            aoLado={<p className="text-sm text-texto-secundario">{subtitulo}</p>}
          >
            {(v, mudar) => (
              <ItemDaFolha rotulo="Responsável">
                <FiltroResponsavel valor={v.responsavelId} aoMudar={(id) => mudar({ responsavelId: id })} />
              </ItemDaFolha>
            )}
          </FiltrosEmFolha>
        }
      />
      <FiltrosEmUso filtros={responsavelId ? [{ chave: 'responsavelId', rotulo: `Responsável: ${nomeDoResponsavel(porResponsavel.data, responsavelId)}`, limpar: () => definir({ responsavelId: '' }) }] : []} limparTodos={() => definir({ responsavelId: '' })} />
    </>
  ) : (
    <CabecalhoPagina titulo="Gestão do escritório" subtitulo={subtitulo} acoes={<FiltroResponsavel valor={responsavelId} aoMudar={(id) => definir({ responsavelId: id })} className="campo-input w-full sm:w-64" />} />
  );
  // O título e o filtro já aparecem enquanto os números chegam
  if (isLoading)
    return (
      <>
        {cabecalho}
        <EsqueletoGestao />
      </>
    );
  if (error || !data)
    return (
      <>
        {cabecalho}
        <EstadoErro erro={error} tentarNovamente={refetch} />
      </>
    );
  const { operacao: o, gestao: g } = data;
  const c = o.cartoes;
  const comp = o.competencia?.chave ?? '';
  // D339 — quem não resolve (a Gestora) abre o Painel só para consulta, com a lista que dá o mesmo número do cartão
  const criticasNoPainel = !tem('divergencia.resolver') ? c.rotinasNoPainel?.divergenciaCritica : undefined;
  const conferirNoPainel = !tem('conferencia.operar') ? c.rotinasNoPainel?.paraConferir : undefined;
  const semRotina = c.rotinasNoPainel?.documentosSemRotina ?? 0;
  const emRotinas = celular ? 'rotinas' : 'rotinas em todas as competências';

  return (
    <>
      {cabecalho}

      <Vencimentos
        escopo="escritorio"
        responsavelId={responsavelId}
        faixa={ehFaixa(faixaUrl) ? faixaUrl : null}
        abrirTodasEm={gestor ? noPainel({ responsavelId, ...FAIXA_NO_PAINEL[ehFaixa(faixaUrl) ? faixaUrl : 'TODAS'] }) : undefined}
        aoMudarFaixa={(f: Faixa | null) => definir({ faixa: f ?? '' })}
        resumoAtrasadas={g ? `${g.entregasAtrasadas.cliente} por documentação do cliente · ${g.entregasAtrasadas.interno} internas` : undefined}
        indicadores={
          <>
            <CartaoIndicador
              para={
                tem('divergencia.resolver')
                  ? `/interno/divergencias${qs({ gravidade: 'CRITICA', responsavelId })}`
                  : criticasNoPainel === undefined
                    ? undefined
                    : noPainel({ divergenciaCritica: 'true', responsavelId })
              }
              valor={criticasNoPainel ?? c.divergencias.CRITICA}
              rotulo="Divergências críticas"
              apoio={criticasNoPainel !== undefined ? emRotinas : gestor ? 'abertas com a equipe' : 'abertas para resolver'}
              cor="vermelho"
              testid="indicador-divergencias"
            />
            {/* Soma as duas abas da Conferência: guias para publicar e documentos não identificados */}
            <CartaoIndicador
              para={tem('conferencia.operar') ? `/interno/conferencia${qs({ responsavelId })}` : conferirNoPainel === undefined ? undefined : noPainel({ paraConferir: 'true', responsavelId })}
              valor={conferirNoPainel ?? c.conferencia + c.guiasParaConferir}
              rotulo="Para conferir"
              // D338 — no celular cabe numa linha só, como os outros cartões. O que a lista não mostra fica dito aqui
              apoio={conferirNoPainel !== undefined ? `${emRotinas}${semRotina === 0 ? '' : celular ? ` · +${semRotina} sem rotina` : ` · +${semRotina} ${semRotina === 1 ? 'documento' : 'documentos'} sem rotina`}` : gestor && !celular ? 'guias e documentos, com a equipe' : 'guias e documentos'}
              cor="ambar"
              testid="indicador-conferencia"
            />
            {g && <CartaoIndicador para={`/interno/painel${qs({ competencia: comp, responsavelId })}`} valor={formatarPercentual(g.visaoGeral.percentualConcluidas)} rotulo={`Guia disponível em ${o.competencia?.rotulo ?? '—'}`} apoio={`${g.visaoGeral.concluidas} de ${g.visaoGeral.rotinas}${celular ? '' : ' rotinas'}${g.visaoGeral.confirmadas ? ` · ${g.visaoGeral.confirmadas} ${g.visaoGeral.confirmadas === 1 ? 'confirmada' : 'confirmadas'}` : ''}`} cor="concluido" testid="indicador-concluidas" />}
          </>
        }
      />

      <GrupoDeSecoes id="titulo-operacao" titulo={gestor ? 'Pendências da equipe' : 'Para resolver'} testid="visao-operacao">
        <SecaoRecolhida id="pedidos" titulo="Pedidos de nova guia" total={c.solicitacoesClientes.novasGuias}>
          <ul className="divide-y divide-borda">
            {o.pedidos.map((p) => (
              <li key={p.id} className="px-4 py-3" data-testid="pedido-cliente">
                <Link to={`/interno/rotinas/${p.rotina.id}`} className="font-medium text-texto hover:text-destaque-hover">
                  {p.empresa.razaoSocial}
                </Link>
                <p className="text-xs text-texto-secundario">
                  {p.rotina.nome} {p.rotina.competencia} · pedido em {formatarData(p.criadoEm)}
                  {p.solicitadoPor && ` por ${p.solicitadoPor}`}
                </p>
                {p.mensagem && <p className="text-xs text-texto-secundario italic">“{p.mensagem}”</p>}
              </li>
            ))}
          </ul>
          <Mostrando n={o.pedidos.length} total={c.solicitacoesClientes.novasGuias} />
        </SecaoRecolhida>

        <SecaoRecolhida id="pagamentos" titulo="Pagamentos a conferir" total={c.pagamentos.aConferir}>
          <ul className="divide-y divide-borda">
            {o.pagamentosAConferir.map((p) => (
              <li key={p.id} className="px-4 py-3" data-testid="pagamento-a-conferir">
                <Link to={`/interno/rotinas/${p.rotina.id}`} className="font-medium text-texto hover:text-destaque-hover">
                  {p.empresa.razaoSocial}
                </Link>
                <p className="text-xs text-texto-secundario">
                  {p.titulo}
                  {p.valorCentavos !== null && ` · ${formatarMoeda(p.valorCentavos)}`}
                  {p.vencimento && ` · vence ${formatarData(p.vencimento)}`} · {ROTULO_STATUS_PAGAMENTO[p.pagamentoStatus] ?? p.pagamentoStatus}
                  {p.informadoEm && ` em ${formatarData(p.informadoEm)}`}
                </p>
              </li>
            ))}
          </ul>
          <Mostrando n={o.pagamentosAConferir.length} total={c.pagamentos.aConferir} />
        </SecaoRecolhida>

        {/* D356 — só consulta: a lista e o Painel com o mesmo filtro (o número é o total da lista) */}
        <SecaoRecolhida id="comprovantes" titulo="Comprovantes atrasados" total={c.comprovantesAtrasados}>
          <p className="px-4 pt-3 text-xs text-texto-secundario">
            Rotinas com guia vencida há mais de {DIAS_PRAZO_COMPROVANTE} dias e ainda sem o comprovante do cliente.
          </p>
          <ul className="divide-y divide-borda">
            {o.comprovantesAtrasados.map((r) => (
              <li key={r.id} className="px-4 py-3" data-testid="comprovante-atrasado">
                <Link to={`/interno/rotinas/${r.id}`} className="font-medium text-texto hover:text-destaque-hover">
                  {r.empresa.razaoSocial}
                </Link>
                <p className="text-xs text-texto-secundario">
                  {r.rotina} · {r.guias.join(', ')}
                  {r.prazo && ` · o prazo era ${formatarData(r.prazo)}`}
                </p>
              </li>
            ))}
          </ul>
          <Mostrando n={o.comprovantesAtrasados.length} total={c.comprovantesAtrasados} para={noPainel({ comprovanteAtrasado: 'true', responsavelId })} />
        </SecaoRecolhida>

        {c.solicitacoesClientes.enviosAvulsos > 0 && !tem('documento.analisar') && (
          <p className="sombra-suave flex min-h-11 items-center rounded-2xl border border-borda bg-bloco px-4 py-2 text-sm font-semibold text-texto" data-testid="envios-avulsos">
            <span>
              Envios avulsos para analisar <span className="font-normal text-texto-secundario">({c.solicitacoesClientes.enviosAvulsos})</span>
            </span>
          </p>
        )}
        {c.solicitacoesClientes.enviosAvulsos > 0 && tem('documento.analisar') && (
          <Link to={`/interno/documentos${qs({ responsavelId })}`} className="sombra-suave flex min-h-11 items-center gap-2 rounded-2xl border border-borda bg-bloco px-4 py-2 text-sm font-semibold text-texto hover:bg-superficie-elevada" data-testid="envios-avulsos">
            <ArrowRight className="h-4 w-4 shrink-0 text-texto-secundario" aria-hidden />
            <span>
              Envios avulsos para analisar <span className="font-normal text-texto-secundario">({c.solicitacoesClientes.enviosAvulsos})</span>
            </span>
          </Link>
        )}
      </GrupoDeSecoes>

      {g && <VerMais g={g} o={o} rotinaReconciliacao={sp.get('rotinaReconciliacao') ?? ''} definir={definir} competencias={competencias.data ?? []} responsavelId={responsavelId} />}
    </>
  );
}

interface PropsVerMais {
  g: NonNullable<Resposta['gestao']>;
  o: Resposta['operacao'];
  rotinaReconciliacao: string;
  definir: (m: Record<string, string>) => void;
  competencias: Competencias;
  responsavelId: string;
}

/** D298 — "Ver mais": os quadros de acompanhamento, recolhidos. Os quatro primeiros são da competência escolhida aqui. */
function VerMais({ g, o, rotinaReconciliacao, definir, competencias, responsavelId }: PropsVerMais) {
  // D322 — sem a tela Divergências, o tipo e a gravidade são só a quantidade
  const abreDivergencias = useAuth().tem('divergencia.resolver');
  const tipos = Object.entries(g.divergencias.porTipo).sort((a, b) => b[1] - a[1]);
  const totalDivergencias = tipos.reduce((s, [, n]) => s + n, 0);
  const comp = o.competencia?.chave ?? '';
  const rotulo = o.competencia?.rotulo ?? '';
  return (
    <GrupoDeSecoes
      id="titulo-gestao"
      titulo="Ver mais"
      testid="visao-gestao"
      acoes={
        <label className="inline-flex items-center gap-2 text-sm text-texto-secundario">
          Competência
          <select className="campo-input w-52" value={comp} onChange={(e) => definir({ competencia: e.target.value })}>
            <OpcoesCompetencia lista={competencias} />
          </select>
        </label>
      }
    >
      {/* Aberta pelo "Voltar à reconciliação" do Painel (a rotina vem na URL) */}
      <SecaoRecolhida id="reconciliacao" titulo="Reconciliação da competência" resumo={rotulo} abrirAgora={!!rotinaReconciliacao}>
        <Reconciliacao competencia={comp} rotina={rotinaReconciliacao} responsavelId={responsavelId} definir={definir} />
      </SecaoRecolhida>

      <SecaoRecolhida id="carteiras" titulo="Carteiras dos fiscais" resumo={rotulo}>
        <TabelaResponsiva>
          <table className="tabela tabular-nums" data-testid="carga-por-fiscal">
            <thead>
              <tr>
                <th>Responsável</th>
                <th className="text-right">Empresas</th>
                <th className="text-right">Pendentes</th>
                <th className="text-right">Atrasadas</th>
                <th className="text-right">Divergências</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {g.cargaPorFiscal.map((l) => (
                <tr key={l.usuario?.id ?? 'sem'}>
                  <td className={l.usuario ? 'font-medium text-texto' : 'text-texto-secundario italic'}>
                    <span className="inline-flex items-center gap-1.5">
                      {l.usuario ? (
                        <Link className="hover:text-destaque-hover" to={`/interno/painel${qs({ competencia: comp, responsavelId: l.usuario.id })}`}>
                          {l.usuario.nome}
                        </Link>
                      ) : (
                        'Sem responsável'
                      )}
                      <Dica
                        rotulo={`Detalhes da carteira: ${l.usuario?.nome ?? 'sem responsável'}`}
                        className="text-texto-secundario"
                        texto={`${l.rotinas} rotina(s) na competência · ${l.etapaDocumentoPronto} pronta(s) para envio`}
                      />
                    </span>
                  </td>
                  <td className="text-right">{l.empresas}</td>
                  <td className="text-right">{l.pendentes}</td>
                  <td className={l.atrasadas ? 'text-right font-semibold text-perigo' : 'text-right'}>{l.atrasadas}</td>
                  <td className="text-right">{l.divergenciasAbertas}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TabelaResponsiva>
      </SecaoRecolhida>

      <SecaoRecolhida id="situacao" titulo="Empresas por situação" resumo={rotulo}>
        <div className="p-4">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5" data-testid="empresas-por-situacao">
            {SITUACOES.map((s) => (
              <CartaoIndicador key={s.chave} rotulo={s.rotulo} valor={g.empresasPorSituacao[s.chave]} cor={s.cor} />
            ))}
          </div>
          <p className="mt-3 text-xs text-texto-secundario">
            Cada empresa conta uma vez, pela situação mais grave. {g.visaoGeral.empresasAtivas} empresas ativas · {g.visaoGeral.concluidas} de {g.visaoGeral.rotinas} rotinas com guia disponível.
          </p>
        </div>
      </SecaoRecolhida>

      {/* D358 — veio da Análise de documentos; só consulta, com a competência e o responsável desta tela */}
      <SecaoRecolhida id="documentos-tributacao" titulo="Documentos por tributação" resumo={rotulo}>
        <DocumentosPorTributacao competencia={comp} responsavelId={responsavelId} />
      </SecaoRecolhida>

      <SecaoRecolhida id="recomendada" titulo="Perto da data recomendada" total={o.cartoes.proximasDaRecomendada}>
        <ul className="divide-y divide-borda">
          {o.proximas.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3" data-testid="proxima-recomendada">
              <div className="min-w-0">
                <Link to={`/interno/rotinas/${p.id}`} className="font-medium text-texto hover:text-destaque-hover">
                  {p.empresa.razaoSocial}
                </Link>
                <p className="text-xs text-texto-secundario">
                  {p.rotina} · {formatarData(p.dataRecomendada)}
                  {p.origem && ` (${ROTULO_ORIGEM_DATA_RECOMENDADA[p.origem]})`}
                </p>
              </div>
              <BadgeEvidencia evidencia={p.evidencia} />
            </li>
          ))}
        </ul>
        <Mostrando n={o.proximas.length} total={o.cartoes.proximasDaRecomendada} para={noPainel({ proximasDaRecomendada: 'true', responsavelId })} />
      </SecaoRecolhida>

      <SecaoRecolhida id="vencidas" titulo="Guias vencidas sem informação de pagamento" total={g.inadimplencia.guias} resumo={g.inadimplencia.guias > 0 ? formatarMoeda(g.inadimplencia.valorCentavos) : undefined}>
        <p className="px-4 pt-3 text-xs text-texto-secundario" data-testid="aviso-sem-informacao">
          O cliente ainda não informou o pagamento destas guias. A falta de informação não comprova que a guia não foi paga.
        </p>
        <ul className="divide-y divide-borda">
          {g.inadimplencia.porEmpresa.map((e) => (
            <li key={e.empresaId} className="flex items-center justify-between gap-2 px-4 py-3" data-testid="inadimplencia-empresa">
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
        </ul>
        <Mostrando n={g.inadimplencia.porEmpresa.length} total={g.inadimplencia.empresas} />
        <p className="border-t border-borda px-4 py-2 text-xs text-texto-secundario">Ainda no prazo, sem pagamento informado: {o.cartoes.pagamentos.pendentesNoPrazo} guia(s).</p>
      </SecaoRecolhida>

      {g.semMovimento && (
        <SecaoRecolhida id="sem-movimento" titulo={`Empresas sem movimento há ${g.semMovimento.meses}+ meses`} total={g.semMovimento.total}>
          <ul className="divide-y divide-borda">
            {g.semMovimento.empresas.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3" data-testid="empresa-sem-movimento">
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
          </ul>
          <p className="border-t border-borda px-4 py-1 text-sm">
            <Link to={noPainel({ semMovimento: 'true', responsavelId })} className="inline-flex min-h-11 items-center link">
              Ver no Painel
            </Link>
          </p>
        </SecaoRecolhida>
      )}

      <SecaoRecolhida id="divergencias" titulo="Divergências por tipo" total={totalDivergencias}>
        <ul className="divide-y divide-borda">
          {tipos.map(([tipo, n]) => (
            <li key={tipo} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-sm">
              {abreDivergencias ? (
                <Link className="text-texto hover:text-destaque-hover" to={`/interno/divergencias${qs({ tipo, responsavelId })}`}>
                  {rotuloTipoDivergencia(tipo)}
                </Link>
              ) : (
                <span className="text-texto">{rotuloTipoDivergencia(tipo)}</span>
              )}
              <span className="font-semibold tabular-nums">{n}</span>
            </li>
          ))}
        </ul>
        {abreDivergencias ? (
          <p className="flex flex-wrap gap-x-4 border-t border-borda px-4 py-1 text-sm">
            <Link className="inline-flex min-h-11 items-center link" to={`/interno/divergencias${qs({ gravidade: 'ATENCAO', responsavelId })}`}>
              De atenção ({g.divergencias.porGravidade.ATENCAO})
            </Link>
            <Link className="inline-flex min-h-11 items-center link" to={`/interno/divergencias${qs({ gravidade: 'INFORMATIVA', responsavelId })}`}>
              Informativas ({g.divergencias.porGravidade.INFORMATIVA})
            </Link>
          </p>
        ) : (
          <p className="border-t border-borda px-4 py-3 text-sm text-texto-secundario">
            Críticas: {g.divergencias.porGravidade.CRITICA} · De atenção: {g.divergencias.porGravidade.ATENCAO} · Informativas: {g.divergencias.porGravidade.INFORMATIVA}. Por responsável: em "Carteiras dos fiscais".
          </p>
        )}
      </SecaoRecolhida>

      <SecaoRecolhida id="grupos" titulo="Grupos com responsabilidade dividida" total={g.gruposDivididos.length}>
        <ul className="divide-y divide-borda">
          {g.gruposDivididos.map((gr) => (
            <li key={gr.id} className="px-4 py-3" data-testid="grupo-dividido">
              <SiglaGrupo grupo={gr} para={`/interno/grupos/${gr.id}`} className="font-medium" />
              <p className="text-xs text-texto-secundario">
                {gr.empresas} empresa(s): {gr.responsaveis.map((r) => `${r.nome} (${r.empresas})`).join(' · ')}
                {gr.excecoes > 0 && ` · ${gr.excecoes} exceção(ões)`}
              </p>
            </li>
          ))}
        </ul>
      </SecaoRecolhida>

      <SecaoRecolhida id="anteriores" titulo={rotulo ? `Pendências anteriores a ${rotulo}` : 'Pendências em competências anteriores'} total={o.anteriores.length}>
        <ul className="divide-y divide-borda" data-testid="competencias-anteriores">
          {o.anteriores.map((a) => (
            <li key={a.chave} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-sm">
              <Link className="text-texto hover:text-destaque-hover" to={`/interno/painel${qs({ competencia: a.chave, responsavelId })}`}>
                {a.rotulo}
              </Link>
              <span className="text-texto-secundario tabular-nums">{a.pendentes} apuração(ões)</span>
            </li>
          ))}
        </ul>
      </SecaoRecolhida>
    </GrupoDeSecoes>
  );
}

/** Rodapé de uma lista que mostra só os primeiros: quantos são ao todo e, quando há, onde ver todos. */
function Mostrando({ n, total, para }: { n: number; total: number; para?: string }) {
  if (n >= total && !para) return null;
  return (
    <p className="flex min-h-11 flex-wrap items-center gap-x-3 border-t border-borda px-4 py-1 text-xs text-texto-secundario">
      {n < total && `Mostrando ${n} de ${total}.`}
      {para && (
        <Link to={para} className="inline-flex min-h-11 items-center text-sm link">
          Ver no Painel
        </Link>
      )}
    </p>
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
  { chave: 'IDENTIFICADO', cor: 'verde' },
  { chave: 'AGUARDANDO_DOCUMENTO', cor: 'ambar' },
  { chave: 'SEM_EVIDENCIA', cor: 'vermelho' },
  { chave: 'DIVERGENCIA', cor: 'vermelho' },
] as const;

/**
 * Bloco 8.3 — reconciliação da competência: as empresas esperadas (ativas, com a rotina na competência)
 * divididas em categorias exclusivas. A soma precisa fechar; o que sobra aparece como "Não classificadas", com a lista.
 * Cada número abre o painel com a mesma regra.
 */
function Reconciliacao({ competencia, rotina, responsavelId, definir }: { competencia: string; rotina: string; responsavelId: string; definir: (m: Record<string, string>) => void }) {
  const tipos = useQuery({ queryKey: ['interno', 'tipos-rotina'], queryFn: () => api.get<TipoRotina[]>('/interno/tipos-rotina'), staleTime: 300_000 });
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'reconciliacao', competencia, rotina, responsavelId],
    queryFn: () => api.get<RespostaReconciliacao>(`/interno/visao-geral/reconciliacao${qs({ competencia, tipoRotinaId: rotina, responsavelId })}`),
    placeholderData: (a) => a,
  });
  const painel = (filtro: FiltroReconciliacao) => `/interno/painel${qs({ competencia: data?.competencia?.chave, tipoRotinaId: data?.tipoRotina?.id, reconciliacao: filtro, minhaCarteira: 'false', responsavelId })}`;
  const n = data?.contagens;
  const diferenca = n?.NAO_CLASSIFICADA ?? 0;

  return (
    <div className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select className="campo-input w-full sm:w-64" aria-label="Rotina da reconciliação" value={data?.tipoRotina?.id ?? rotina} onChange={(e) => definir({ rotinaReconciliacao: e.target.value })}>
          {(tipos.data ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </select>
        <Dica
          rotulo="Como a reconciliação conta"
          className="text-texto-secundario"
          texto="Empresas ativas com a rotina na competência. Cada uma conta uma vez, pela primeira regra que se aplica: divergência aberta, aguardando documento, documento identificado, sem evidência."
        />
      </div>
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
              <CartaoIndicador rotulo={ROTULO_RECONCILIACAO.ESPERADAS} valor={data.esperadas} cor="cinza" para={painel('ESPERADAS')} ajuda={DESCRICAO_RECONCILIACAO.ESPERADAS} testid="reconciliacao-ESPERADAS" />
              {CARTOES_RECONCILIACAO.map((c) => (
                <CartaoIndicador key={c.chave} rotulo={ROTULO_RECONCILIACAO[c.chave]} valor={n[c.chave]} cor={c.cor} para={painel(c.chave)} ajuda={DESCRICAO_RECONCILIACAO[c.chave]} testid={`reconciliacao-${c.chave}`} />
              ))}
              {diferenca !== 0 && (
                <CartaoIndicador rotulo={ROTULO_RECONCILIACAO.NAO_CLASSIFICADA} valor={diferenca} cor="ambar" para={painel('NAO_CLASSIFICADA')} ajuda={DESCRICAO_RECONCILIACAO.NAO_CLASSIFICADA} testid="reconciliacao-NAO_CLASSIFICADA" />
              )}
            </div>

            <p className={cx('mt-3 flex flex-wrap items-center gap-1.5 text-sm tabular-nums', data.fecha ? 'text-sucesso' : 'text-atencao')} data-testid="reconciliacao-soma">
              {data.fecha ? <CheckCircle2 className="h-4 w-4" /> : <CircleAlert className="h-4 w-4" />}
              <span>
                {CARTOES_RECONCILIACAO.map((c) => n[c.chave]).join(' + ')} = <strong>{data.classificadas}</strong> de <strong>{data.esperadas}</strong> esperadas
                {data.fecha ? ' · a soma fecha.' : ` · a soma não fecha: ${diferenca} empresa(s) não classificada(s).`}
              </span>
            </p>

            {data.naoClassificadas.length > 0 && (
              <div id="nao-classificadas" className="mt-4 scroll-mt-20 rounded-lg border border-atencao-borda" data-testid="lista-nao-classificadas">
                <p className="border-b border-atencao-borda bg-atencao-fundo px-4 py-2 text-sm font-medium text-atencao">
                  Não classificadas ({data.naoClassificadas.length}): {DESCRICAO_RECONCILIACAO.NAO_CLASSIFICADA.toLowerCase()}
                </p>
                <ul className="divide-y divide-borda">
                  {data.naoClassificadas.map((e) => (
                    <li key={e.empresa.id} className="px-4 py-3" data-testid="nao-classificada">
                      <p className="font-medium text-texto">
                        {e.empresa.razaoSocial} <span className="dado-empresa">{formatarCnpj(e.empresa.cnpj)}</span>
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
    </div>
  );
}

/** "2026-11" → "11/2026" */
function rotuloAAAAMM(c: string) {
  const [a, m] = c.split('-');
  return `${m}/${a}`;
}
