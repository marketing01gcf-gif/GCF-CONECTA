import { useState, type ChangeEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, FolderInput, Scale, Send } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { DESCRICAO_RECONCILIACAO, FILTROS_RECONCILIACAO, ROTULO_RECONCILIACAO, ROTULO_REGIME, ROTULO_STATUS_ROTINA, regimesParaEscolher, type FiltroReconciliacao, type Regime, type StatusRotina } from '@shared/dominio';
import { TODAS_COMPETENCIAS } from '@shared/competencia';
import { DIAS_PRAZO_COMPROVANTE } from '@shared/guias';
import { ordemPadraoDasEmpresas } from '@shared/ordem';
import { ETAPAS_APURACAO, ROTULO_FILTRO_ETAPA_APURACAO, type FiltroEtapaApuracao } from '@shared/apuracao';
import type { LinhaPainel, TipoRotina } from '../../lib/tiposRotinas';
import { useCompetencias, chave } from '../../lib/competencias';
import { Botao, CabecalhoPagina, Carregando, Checkbox, EstadoErro, EstadoVazio, Paginacao, TabelaResponsiva, Dica, PainelFiltros } from '../../components/ui';
import { OpcoesCompetencia } from '../../components/situacaoCompetencia';
import { ModalDisponibilizarLote } from '../../components/entregas';
import { CelulasRotinaSimples, empresasDasRotinas, ListaEmpresas, type EmpresaDaLista } from '../../components/listaEmpresas';
import { CartaoIndicador, EsqueletoIndicadores, type CorIndicador } from '../../components/indicador';
import { BotaoVerMais, useGestao, usePerfilGestor, useRecolhida } from '../../components/verMais';
import { BuscaEmpresas } from '../../components/busca';
import { FiltroResponsavel, nomeDoResponsavel, useEmpresasPorResponsavel } from '../../components/filtroResponsavel';
import { useBuscaNaUrl } from '../../lib/buscaNaUrl';
import { useCelularDaEquipe } from '../../lib/celularDaEquipe';
import { FiltrosEmFolha, FiltrosEmUso, ItemDaFolha } from '../../components/filtros';
import { CartoesDePrazo, ContadoresVencimento, ehFaixa, EsqueletoGestao, NadaVencendo, type Faixa } from '../../components/vencimentos';
import { mesDoRotulo, rotuloMes, SeloChecklist } from '../../components/checklistEmpresas';
import { JanelaDaEmpresa, type EmpresaAberta } from '../../components/janelaDaEmpresa';
import { ResumoAtividades } from '../../components/resumoAtividades';
import type { RespostaChecklistEmpresas } from '@shared/checklistEmpresa';

interface RespostaPainel {
  competencia: { id: string; ano: number; mes: number; rotulo: string } | null;
  /** D355 — aberto com `?competencia=todas` (a `competencia` vem nula) */
  todasCompetencias?: boolean;
  resumo: { faixas: Record<Faixa, number>; empresas: number; rotinas: number; porStatus: Record<string, number>; atrasadasCliente: number; atrasadasInterno: number; novosArquivos: number; prontosParaEnvio: number; documentoNaoLocalizado: number; proximasDaRecomendada: number; naoLidasCliente: number; comprovantesAtrasados: number; porEtapaApuracao?: Partial<Record<FiltroEtapaApuracao, number>>; semMovimento?: number; mesesSemMovimento?: number } | null;
  itens: LinhaPainel[];
  total: number;
  /** Só no painel agrupado */
  totalEmpresas?: number;
}

const CHAVE_AGRUPAR = 'gcf:painel:agrupar';
/** D266 — painel de filtros aberto ou fechado (começa fechado) */
const CHAVE_FILTROS = 'gcf:painel:filtros';

const ORDENS = [
  ['numero', 'Número da empresa'],
  ['urgencia', 'Mais urgente'],
  ['empresa', 'Nome da empresa'],
  ['prazo', 'Prazo interno'],
  ['vencimento', 'Vencimento'],
] as const;

/** D337 / D341 — o que fica na folha de filtros do celular da equipe (a busca e os cartões de situação ficam na tela) */
const NA_FOLHA = ['responsavelId', 'tipoRotinaId', 'regime', 'etapaApuracao', 'atrasadas', 'minhaCarteira', 'documentoNaoLocalizado', 'proximasDaRecomendada', 'naoLidasCliente', 'comprovanteAtrasado', 'semMovimento', 'prazoDias', 'ordenar'] as const;
type CampoDaFolha = (typeof NA_FOLHA)[number] | 'agrupar';

const PARAMS = ['competencia', 'tipoRotinaId', 'status', 'responsavelId', 'regime', 'minhaCarteira', 'novosArquivos', 'prazoDias', 'atrasadas', 'aguardandoCliente', 'prontoParaEnvio', 'documentoNaoLocalizado', 'proximasDaRecomendada', 'reconciliacao', 'semMovimento', 'naoLidasCliente', 'paraConferir', 'comprovanteAtrasado', 'etapaApuracao', 'faixa', 'busca', 'ordenar'] as const;

/** D355 — a faixa da Gestão aberta no Painel; só na URL, visível e removível em "Filtros em uso" */
const ROTULO_FAIXA: Record<string, string> = { ATRASADAS: 'Atrasadas', HOJE: 'Vencem hoje', PROXIMOS_3: 'Vencem nos próximos 3 dias', TODAS: 'Atrasadas e vencendo em até 3 dias' };

type ParamPainel = (typeof PARAMS)[number];
type Situacao = { rotulo: string; valor: number; apoio: string; cor: CorIndicador; filtro: Partial<Record<ParamPainel, string>>; ligado: boolean; ajuda?: string };

type Resumo = NonNullable<RespostaPainel['resumo']>;
type Ativo = (m: Partial<Record<string, string>>) => boolean;

function situacoesDaGestao(r: Resumo, f: Record<ParamPainel, string>, ativo: Ativo) {
  const ps = r.porStatus;
  const porStatus = (status: StatusRotina, rotulo: string, apoio: string, cor: CorIndicador): Situacao => ({ rotulo, valor: ps[status] ?? 0, apoio, cor, filtro: { status }, ligado: ativo({ status }) });
  const principais: Situacao[] = [
    { rotulo: 'Atrasadas', valor: r.atrasadasCliente + r.atrasadasInterno, apoio: `${r.atrasadasCliente} do cliente · ${r.atrasadasInterno} internas`, cor: 'vermelho', filtro: { atrasadas: 'TODAS' }, ligado: !!f.atrasadas },
    { ...porStatus('AGUARDANDO_CLIENTE', 'Docs pendentes', 'esperando o cliente', 'ambar'), ligado: ativo({ status: 'AGUARDANDO_CLIENTE' }) || f.aguardandoCliente === 'true' },
    { rotulo: 'Novos arquivos', valor: r.novosArquivos, apoio: 'para analisar', cor: 'azul', filtro: { novosArquivos: 'true' }, ligado: ativo({ novosArquivos: 'true' }) },
    porStatus('EM_ANDAMENTO', 'Em apuração', 'com a equipe', 'indigo'),
    { rotulo: 'Prontos para envio', valor: r.prontosParaEnvio, apoio: 'falta publicar', cor: 'azul', filtro: { prontoParaEnvio: 'true' }, ligado: ativo({ prontoParaEnvio: 'true' }), ajuda: 'Documento preparado pela equipe, ainda não visível ao cliente' },
    porStatus('DISPONIVEL', ROTULO_STATUS_ROTINA.DISPONIVEL, 'falta o cliente confirmar', 'concluido'),
  ];
  const outras: Situacao[] = [
    porStatus('DOCUMENTOS_EM_ANALISE', 'Docs em análise', 'com a equipe', 'azul'),
    porStatus('PROGRAMADO', 'Programadas', 'ainda não começaram', 'cinza'),
    porStatus('RECEBIMENTO_CONFIRMADO', ROTULO_STATUS_ROTINA.RECEBIMENTO_CONFIRMADO, 'pelo cliente', 'concluido'),
  ];
  return { principais, outras };
}

/**
 * D301 — Painel da gestão: 6 situações à vista e as outras em "Ver mais situações" (abertas se o filtro em uso for uma
 * delas). Tocar de novo no cartão escolhido tira o filtro; o total de empresas e rotinas fica só acima da lista.
 */
function SituacoesGestao({
  r,
  f,
  ativo,
  filtroRapido,
  outrasAbertas,
  alternarOutras,
}: {
  r: Resumo;
  f: Record<ParamPainel, string>;
  ativo: Ativo;
  filtroRapido: (m: Partial<Record<ParamPainel, string>>) => void;
  outrasAbertas: boolean;
  alternarOutras: () => void;
}) {
  const { principais, outras } = situacoesDaGestao(r, f, ativo);
  const escondidaEmUso = outras.some((s) => s.ligado);
  const abertas = outrasAbertas || escondidaEmUso;
  const cartao = (s: Situacao) => <CartaoIndicador key={s.rotulo} rotulo={s.rotulo} valor={s.valor} apoio={s.apoio} cor={s.cor} ativo={s.ligado} aoClicar={() => filtroRapido(s.ligado ? {} : s.filtro)} ajuda={s.ajuda} />;
  return (
    <div className="mb-3">
      <div id="cartoes-painel" className="grid grid-cols-2 gap-2 md:grid-cols-3" data-testid="cartoes-painel">
        {principais.map(cartao)}
        {abertas && outras.map(cartao)}
      </div>
      {/* Com um dos escondidos em uso, continuam à mostra até tirar o filtro */}
      {!escondidaEmUso && <BotaoVerMais aberto={abertas} aoClicar={alternarOutras} rotulo={`Ver mais situações (${outras.length})`} controla="cartoes-painel" testid="ver-mais-situacoes" />}
    </div>
  );
}

/**
 * D515 — as opções de "Situação" de Minhas atividades. As atrasadas têm o contador; documentos para analisar,
 * apurações em andamento e comprovantes atrasados têm a seção deles, embaixo da lista.
 */
const SITUACOES_ATIVIDADES: { rotulo: string; param: ParamPainel; valor: string; total: (r: Resumo) => number }[] = [
  ...(['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'] as const).map(porStatusNaLista),
  { rotulo: 'Pronto para publicar', param: 'prontoParaEnvio', valor: 'true', total: (r) => r.prontosParaEnvio },
  ...(['DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'] as const).map(porStatusNaLista),
  { rotulo: 'Não lida pelo cliente', param: 'naoLidasCliente', valor: 'true', total: (r) => r.naoLidasCliente },
];
function porStatusNaLista(status: StatusRotina) {
  return { rotulo: ROTULO_STATUS_ROTINA[status], param: 'status' as const, valor: status, total: (r: Resumo) => r.porStatus[status] ?? 0 };
}

/** D515 — os filtros de Minhas atividades: no computador, numa linha só; no celular, na folha "Filtros". */
type CampoAtividades = 'competencia' | 'situacao' | 'tipoRotinaId' | 'regime' | 'responsavelId';

/**
 * Painel de apuração. D515 — com `atividades`, é a lista de Minhas atividades (Fiscal e Supervisor, que não têm mais o
 * Painel no menu), enxuta a pedido do T.I.: os 3 contadores de prazo, uma linha de filtros e a lista com o checklist em cada
 * empresa. Os filtros que saíram continuam valendo pelos links antigos, em "Filtros em uso". Sem competência na URL, vale o mês do checklist e o que está atrasado ou vencendo nas
 * outras; com competência (os links antigos do Painel), só ela.
 */
export function Painel({ atividades = false, aposResumo }: { atividades?: boolean; /** Entre o resumo e a lista de Minhas atividades */ aposResumo?: ReactNode }) {
  const cache = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const [pagina, setPagina] = useState(1);
  const { tem, sessao } = useAuth();
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [disponibilizar, setDisponibilizar] = useState(false);
  // D519 — a empresa da janela fica guardada aqui: depois de publicar, ela pode sair da lista filtrada e a janela continua
  const [empresaAberta, setEmpresaAberta] = useState<EmpresaAberta | null>(null);
  const podeDisponibilizar = tem('entrega.publicar');
  const perfilDeGestao = useGestao();
  const gestao = perfilDeGestao && !atividades;
  const gestor = usePerfilGestor();
  const [outrasSituacoes, alternarOutras] = useRecolhida('painel-situacoes');
  const f = Object.fromEntries(PARAMS.map((k) => [k, sp.get(k) ?? ''])) as Record<(typeof PARAMS)[number], string>;
  // D252: o Fiscal vê SÓ a própria carteira (o servidor garante) e não tem os filtros "Responsável" nem "Minha carteira".
  // Administrador e Gestor veem tudo; só o Administrador pode restringir à carteira dele (o Gestor não tem carteira, D324).
  const veTudo = tem('carteira.visualizarTudo');
  const temCarteira = veTudo && tem('rotina.alterarStatus');
  // D550 — sem escolha, quem vê todas as empresas segue o número; o Fiscal, o mais urgente (D328)
  const ordemPadrao = ordemPadraoDasEmpresas(veTudo);
  const minhaCarteira = temCarteira && f.minhaCarteira === 'true';
  const competencias = useCompetencias();
  const porResponsavel = useEmpresasPorResponsavel('true', veTudo);
  const tipos = useQuery({ queryKey: ['interno', 'tipos-rotina'], queryFn: () => api.get<TipoRotina[]>('/interno/tipos-rotina'), staleTime: 300_000 });

  // Agrupar por empresa (ligado por padrão; a escolha fica salva neste navegador). Agrupado, a página conta empresas.
  const [agrupado, setAgrupar] = useState(() => localStorage.getItem(CHAVE_AGRUPAR) !== 'nao');
  // Minhas atividades é sempre por empresa: o checklist fica dentro dela
  const agrupar = atividades || agrupado;
  const mudarAgrupar = (sim: boolean) => {
    localStorage.setItem(CHAVE_AGRUPAR, sim ? 'sim' : 'nao');
    setAgrupar(sim);
    setPagina(1);
  };
  const celular = useCelularDaEquipe();
  const todas = f.competencia === TODAS_COMPETENCIAS;
  const porPagina = !agrupar ? 30 : atividades ? 10 : 20;
  // D510 — o checklist é de um mês: o da URL ou, com "todas" ou sem escolha, o mais recente da carteira
  const mesDaUrl = todas ? '' : f.competencia;
  const consultaChecklist = useQuery({
    queryKey: ['interno', 'checklist-empresas', veTudo, mesDaUrl, veTudo && f.responsavelId],
    queryFn: () => api.get<RespostaChecklistEmpresas>(`/interno/checklist-empresas${qs({ todas: veTudo, competencia: mesDaUrl, responsavelId: veTudo ? f.responsavelId : '' })}`),
    placeholderData: (anterior) => anterior,
    enabled: atividades,
  });
  const checklist = atividades && consultaChecklist.data?.competencia ? consultaChecklist.data : null;
  const comUrgentes = atividades && !f.competencia;
  const competenciaDaLista = comUrgentes ? (checklist?.competencia ?? '') : f.competencia;
  // O Fiscal não vê a coluna "Responsável" (a carteira é dele); Gestor e Administrador continuam vendo
  const mostrarResponsavel = sessao?.usuario.perfilInterno !== 'FISCAL';

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    // Minhas atividades espera saber o mês do checklist, para a lista não chegar pela metade e mudar de lugar
    enabled: !atividades || !consultaChecklist.isLoading,
    queryKey: ['interno', 'painel', f, minhaCarteira, pagina, agrupar, porPagina, comUrgentes, competenciaDaLista],
    queryFn: () => api.get<RespostaPainel>(`/interno/painel${qs({ ...f, competencia: competenciaDaLista, comUrgentes: comUrgentes ? 'true' : '', ordenar: f.ordenar || ordemPadrao, minhaCarteira: minhaCarteira ? 'true' : '', agrupar: agrupar ? 'true' : '', pagina, porPagina })}`),
    placeholderData: (anterior) => anterior,
  });
  const alternarSelecao = (id: string) =>
    setSelecionadas((atual) => {
      const n = new Set(atual);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const prontas = (data?.itens ?? []).filter((l) => l.prontasParaEnvio > 0);
  const rotuloSelecionarPagina = 'Selecionar as rotinas desta página com documento pronto';
  const selecionarPagina = {
    checked: prontas.length > 0 && prontas.every((l) => selecionadas.has(l.id)),
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const marcar = e.target.checked;
      setSelecionadas((atual) => {
        const n = new Set(atual);
        for (const l of prontas) {
          if (marcar) n.add(l.id);
          else n.delete(l.id);
        }
        return n;
      });
    },
  };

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
    definir({ status: '', atrasadas: '', aguardandoCliente: '', novosArquivos: '', prazoDias: '', prontoParaEnvio: '', documentoNaoLocalizado: '', proximasDaRecomendada: '', reconciliacao: '', semMovimento: '', naoLidasCliente: '', paraConferir: '', comprovanteAtrasado: '', etapaApuracao: '', faixa: '', ...m });
  const ativo = (m: Partial<Record<string, string>>) => Object.entries(m).every(([k, v]) => f[k as (typeof PARAMS)[number]] === v);

  // D313 — a busca fica na URL um instante depois de a pessoa parar de digitar (escolher uma sugestão só preenche a caixa)
  const [busca, setBusca] = useBuscaNaUrl(true);
  const mudarBusca = (valor: string) => {
    setBusca(valor);
    setPagina(1);
  };

  const r = data?.resumo;
  const ps = r?.porStatus ?? {};
  // Bloco 8.3 — aberto por um número da reconciliação (Visão geral): mesma regra, filtro visível e removível
  const reconciliacao = (FILTROS_RECONCILIACAO as readonly string[]).includes(f.reconciliacao) ? (f.reconciliacao as FiltroReconciliacao) : null;
  const tipoReconciliacao = (tipos.data ?? []).find((t) => t.id === f.tipoRotinaId)?.nome;

  // D268 — filtros em uso: a contagem do botão "Filtros" e a linha "Filtros em uso" (cada um removível). Vale também
  // para os parâmetros de links antigos que não têm mais controle no painel (ex.: ?aguardandoCliente=true, ?status=...).
  // A reconciliação tem a faixa própria (abaixo).
  // D301 — na gestão, o botão "Mais filtros" conta só o que está dentro dele (o resto já aparece à vista).
  type Param = (typeof PARAMS)[number];
  const nomeRotina = (tipos.data ?? []).find((t) => t.id === f.tipoRotinaId)?.nome ?? 'a escolhida';
  const nomeResponsavel = nomeDoResponsavel(porResponsavel.data, f.responsavelId);
  const ROTULO_ATRASADAS: Record<string, string> = { TODAS: 'Atrasadas', CLIENTE: 'Atrasadas por documentação do cliente', INTERNO: 'Atrasadas internamente' };
  const ligado = (k: Param, rotulo: string) => (f[k] === 'true' ? [{ chave: k, rotulo, limpar: { [k]: '' } as Partial<Record<Param, string>> }] : []);
  const comValor = (k: Param, rotulo: string, ok = true) => (f[k] && ok ? [{ chave: k, rotulo, limpar: { [k]: '' } as Partial<Record<Param, string>> }] : []);
  const filtrosEmUso: { chave: string; rotulo: string; limpar: Partial<Record<Param, string>> }[] = [
    ...comValor('busca', `Busca: "${f.busca}"`),
    ...comValor('status', ROTULO_STATUS_ROTINA[f.status as StatusRotina] ?? f.status),
    ...ligado('aguardandoCliente', 'Aguardando cliente'),
    ...ligado('novosArquivos', 'Novos arquivos'),
    ...ligado('prontoParaEnvio', 'Prontos para envio'),
    ...comValor('atrasadas', ROTULO_ATRASADAS[f.atrasadas] ?? 'Atrasadas'),
    ...comValor('tipoRotinaId', `Rotina: ${nomeRotina}`),
    ...comValor('responsavelId', `Responsável: ${nomeResponsavel}`, veTudo),
    ...comValor('regime', `Tributação: ${ROTULO_REGIME[f.regime as Regime] ?? f.regime}`),
    ...(minhaCarteira ? [{ chave: 'minhaCarteira', rotulo: 'Somente minha carteira', limpar: { minhaCarteira: '' } as Partial<Record<Param, string>> }] : []),
    ...ligado('documentoNaoLocalizado', 'Documento não localizado'),
    ...ligado('proximasDaRecomendada', 'Perto da data recomendada'),
    ...ligado('semMovimento', 'Sem movimento'),
    ...ligado('naoLidasCliente', 'Não lidas pelo cliente'),
    ...ligado('comprovanteAtrasado', 'Comprovante atrasado'),
    // D339 — abertos pelos cartões da Gestão (Gestora); só na URL, visíveis e removíveis aqui
    ...ligado('paraConferir', 'Guia ou documento para conferir'),
    ...comValor('etapaApuracao', f.etapaApuracao in ROTULO_FILTRO_ETAPA_APURACAO ? `Etapa da apuração: ${ROTULO_FILTRO_ETAPA_APURACAO[f.etapaApuracao as FiltroEtapaApuracao]}` : f.etapaApuracao),
    ...comValor('faixa', ROTULO_FAIXA[f.faixa] ?? f.faixa),
    ...comValor('prazoDias', f.prazoDias === '0' ? 'Prazo hoje' : `Prazo nos próximos ${f.prazoDias} dia(s)`),
  ];
  const aVista = ['busca', 'status', 'aguardandoCliente', 'novosArquivos', 'prontoParaEnvio', 'paraConferir', 'faixa', 'tipoRotinaId', 'responsavelId', ...(f.atrasadas === 'TODAS' ? ['atrasadas'] : [])];

  const seletorRotina = (
    <select className="campo-input" aria-label="Rotina" value={f.tipoRotinaId} onChange={(e) => definir({ tipoRotinaId: e.target.value })}>
      <option value="">Todas as rotinas</option>
      {(tipos.data ?? []).map((t) => (
        <option key={t.id} value={t.id}>
          {t.nome}
        </option>
      ))}
    </select>
  );
  // D504 — a etapa em que a rotina está na linha do tempo (a próxima a marcar), com quantas há em cada uma
  const opcoesEtapa = (
    <>
      <option value="">Todas as etapas da apuração</option>
      {([...ETAPAS_APURACAO, 'CONCLUIDA', 'EM_CURSO'] as const).map((e, i) => (
        <option key={e} value={e}>
          {i < ETAPAS_APURACAO.length ? `${i + 1}. ` : ''}
          {ROTULO_FILTRO_ETAPA_APURACAO[e]}
          {r?.porEtapaApuracao ? ` (${r.porEtapaApuracao[e] ?? 0})` : ''}
        </option>
      ))}
    </>
  );
  const opcoesDeOrdem = ORDENS.map(([valor, nome]) => (
    <option key={valor} value={valor === ordemPadrao ? '' : valor}>
      {nome}
    </option>
  ));
  const seletorResponsavel = veTudo && <FiltroResponsavel valor={f.responsavelId} aoMudar={(id) => definir({ responsavelId: id })} />;

  // D337 / D341 — celular da equipe: a busca e "Filtros (n)" na mesma linha; o resto numa folha que sobe de baixo e só vale no
  // "Aplicar". Os cartões de situação continuam sendo o filtro rápido, fora da folha. "Agrupar por empresa" vai junto.
  const valoresDaFolha = {
    ...(Object.fromEntries(NA_FOLHA.map((k) => [k, f[k]])) as Record<(typeof NA_FOLHA)[number], string>),
    minhaCarteira: minhaCarteira ? 'true' : '',
    agrupar: agrupar ? 'sim' : 'nao',
  };
  const folhaVazia = { ...(Object.fromEntries(NA_FOLHA.map((k) => [k, ''])) as Record<(typeof NA_FOLHA)[number], string>), agrupar: valoresDaFolha.agrupar };
  const marcar = (v: Record<CampoDaFolha, string>, mudar: (m: Partial<Record<CampoDaFolha, string>>) => void, k: CampoDaFolha, rotulo: string) => (
    <Checkbox rotulo={rotulo} checked={v[k] === 'true'} onChange={(e) => mudar({ [k]: e.target.checked ? 'true' : '' })} />
  );
  const folha = (
    <FiltrosEmFolha<CampoDaFolha>
      valores={valoresDaFolha}
      vazio={folhaVazia}
      ativos={filtrosEmUso.filter((x) => (NA_FOLHA as readonly string[]).includes(x.chave)).length}
      aoAplicar={({ agrupar: ag, ...escolhidos }) => {
        if ((ag === 'sim') !== agrupar) mudarAgrupar(ag === 'sim');
        definir(escolhidos);
      }}
      aoLado={<BuscaEmpresas className="w-full" placeholder="Nome, CNPJ ou nº" valor={busca} aoMudar={mudarBusca} />}
    >
      {(v, mudar) => (
        <>
          {veTudo && (
            <ItemDaFolha rotulo="Responsável">
              <FiltroResponsavel valor={v.responsavelId} aoMudar={(id) => mudar({ responsavelId: id })} />
            </ItemDaFolha>
          )}
          <ItemDaFolha rotulo="Rotina">
            <select className="campo-input" value={v.tipoRotinaId} onChange={(e) => mudar({ tipoRotinaId: e.target.value })}>
              <option value="">Todas as rotinas</option>
              {(tipos.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nome}
                </option>
              ))}
            </select>
          </ItemDaFolha>
          <ItemDaFolha rotulo="Tributação">
            <select className="campo-input" value={v.regime} onChange={(e) => mudar({ regime: e.target.value })}>
              <option value="">Todas as tributações</option>
              {regimesParaEscolher(f.regime).map((g) => (
                <option key={g} value={g}>
                  {ROTULO_REGIME[g]}
                </option>
              ))}
            </select>
          </ItemDaFolha>
          <ItemDaFolha rotulo="Etapa da apuração">
            <select className="campo-input" value={v.etapaApuracao} onChange={(e) => mudar({ etapaApuracao: e.target.value })}>
              {opcoesEtapa}
            </select>
          </ItemDaFolha>
          {/* O cartão "Atrasadas" escolhe "todas"; aqui também dá para escolher o motivo */}
          <ItemDaFolha rotulo="Atraso">
            <select className="campo-input" value={v.atrasadas} onChange={(e) => mudar({ atrasadas: e.target.value })}>
              <option value="">Com ou sem atraso</option>
              <option value="TODAS">Só as atrasadas</option>
              <option value="CLIENTE">Atrasadas por documentação do cliente</option>
              <option value="INTERNO">Atrasadas internamente</option>
            </select>
          </ItemDaFolha>
          <ItemDaFolha rotulo="Prazo interno">
            <select className="campo-input" value={v.prazoDias} onChange={(e) => mudar({ prazoDias: e.target.value })}>
              <option value="">Qualquer prazo</option>
              <option value="0">Hoje</option>
              {[1, 3, 5, 7, 15].map((d) => (
                <option key={d} value={d}>
                  Nos próximos {d} dia{d > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </ItemDaFolha>
          <ItemDaFolha rotulo="Ordenar por">
            <select className="campo-input" value={v.ordenar} onChange={(e) => mudar({ ordenar: e.target.value })}>
              {opcoesDeOrdem}
            </select>
          </ItemDaFolha>
          <fieldset className="flex flex-col">
            <legend className="mb-1 text-sm font-medium text-texto">Mostrar só</legend>
            {temCarteira && marcar(v, mudar, 'minhaCarteira', 'Somente minha carteira')}
            {marcar(v, mudar, 'documentoNaoLocalizado', `Documento não localizado${r ? ` (${r.documentoNaoLocalizado})` : ''}`)}
            {marcar(v, mudar, 'proximasDaRecomendada', `Perto da data recomendada${r ? ` (${r.proximasDaRecomendada})` : ''}`)}
            <span data-testid="filtro-nao-lidas-cliente">{marcar(v, mudar, 'naoLidasCliente', `Não lidas pelo cliente${r ? ` (${r.naoLidasCliente})` : ''}`)}</span>
            <span data-testid="filtro-comprovante-atrasado">{marcar(v, mudar, 'comprovanteAtrasado', `Comprovante atrasado${r ? ` (${r.comprovantesAtrasados})` : ''}`)}</span>
            <span data-testid="filtro-sem-movimento">{marcar(v, mudar, 'semMovimento', `Sem movimento há ${r?.mesesSemMovimento ?? 3}+ meses${r ? ` (${r.semMovimento ?? 0})` : ''}`)}</span>
          </fieldset>
          <div className="border-t border-borda pt-1">
            <Checkbox rotulo="Agrupar por empresa" checked={v.agrupar === 'sim'} onChange={(e) => mudar({ agrupar: e.target.checked ? 'sim' : 'nao' })} data-testid="agrupar-por-empresa" />
          </div>
        </>
      )}
    </FiltrosEmFolha>
  );

  const checklistDe = new Map(checklist?.itens.map((e) => [e.id, e]));
  const empresas = empresasDasRotinas(data?.itens ?? []).map((e) => {
    const passos = checklistDe.get(e.id);
    return passos ? { ...e, selo: <SeloChecklist empresa={passos} /> } : e;
  });
  /** Os meses que a janela mostra: o do checklist e os das rotinas da linha. Com filtro em uso, começa pelo da rotina filtrada. */
  const abrirEmpresa = ({ id, razaoSocial, cnpj, rotinas }: EmpresaDaLista) => {
    const dasRotinas = rotinas.map((l) => mesDoRotulo(l.competencia));
    const doChecklist = checklist?.competencia && checklistDe.has(id) ? [checklist.competencia] : [];
    const semFiltro = filtrosEmUso.every((x) => ['busca', 'regime', 'responsavelId'].includes(x.chave)) && !todas;
    setEmpresaAberta({ id, razaoSocial, cnpj, meses: [...new Set(semFiltro ? [...doChecklist, ...dasRotinas] : [...dasRotinas, ...doChecklist])] });
  };
  // Para publicar de uma vez, marca-se a empresa: as rotinas dela que têm documento pronto entram juntas
  const prontasDaEmpresa = (id: string) => prontas.filter((l) => l.empresa.id === id).map((l) => l.id);
  const empresasMarcadas = {
    selecionadas: new Set(empresas.filter((e) => prontasDaEmpresa(e.id).length > 0 && prontasDaEmpresa(e.id).every((id) => selecionadas.has(id))).map((e) => e.id)),
    alternar: (id: string) =>
      setSelecionadas((atual) => {
        const n = new Set(atual);
        const ids = prontasDaEmpresa(id);
        const tirar = ids.every((x) => n.has(x));
        for (const x of ids) if (tirar) n.delete(x);
          else n.add(x);
        return n;
      }),
  };
  const publicandoVarias = atividades && podeDisponibilizar && prontas.length > 0 && (!!f.prontoParaEnvio || selecionadas.size > 0);
  const faixaEscolhida = ehFaixa(f.faixa) ? f.faixa : null;
  // D515 — os filtros de Minhas atividades
  const situacaoEmUso = SITUACOES_ATIVIDADES.find((s) => f[s.param] === s.valor || (s.valor === 'AGUARDANDO_CLIENTE' && f.aguardandoCliente === 'true'));
  const filtrosAtividades: Record<CampoAtividades, string> = { competencia: f.competencia, situacao: situacaoEmUso?.valor === 'true' ? situacaoEmUso.param : (situacaoEmUso?.valor ?? ''), tipoRotinaId: f.tipoRotinaId, regime: f.regime, responsavelId: f.responsavelId };
  const definirAtividades = ({ situacao, ...outros }: Partial<Record<CampoAtividades, string>>) => {
    const s = SITUACOES_ATIVIDADES.find((x) => x.valor === situacao || x.param === situacao);
    const deSituacao = situacao === undefined || situacao === filtrosAtividades.situacao ? {} : { status: '', aguardandoCliente: '', prontoParaEnvio: '', naoLidasCliente: '', faixa: '', ...(s && { [s.param]: s.valor }) };
    // A reconciliação é de uma competência só
    definir({ ...outros, ...deSituacao, ...(outros.competencia === TODAS_COMPETENCIAS ? { reconciliacao: '' } : {}) });
  };
  const prazos = { valores: r?.faixas ?? { ATRASADAS: 0, HOJE: 0, PROXIMOS_3: 0 }, faixa: faixaEscolhida, aoEscolher: (faixa: Faixa | null) => filtroRapido({ faixa: faixa ?? '' }) };
  const meses = checklist?.competencias ?? [];
  const camposAtividades = (v: Record<CampoAtividades, string>, mudar: (m: Partial<Record<CampoAtividades, string>>) => void): { rotulo: string; campo: ReactNode }[] => [
    {
      rotulo: 'Situação',
      campo: (
        <select className="campo-input" aria-label="Situação" value={v.situacao} onChange={(e) => mudar({ situacao: e.target.value })}>
          <option value="">Todas as situações</option>
          {SITUACOES_ATIVIDADES.map((s) => (
            <option key={s.rotulo} value={s.valor === 'true' ? s.param : s.valor}>
              {s.rotulo}
              {r && ` (${s.total(r)})`}
            </option>
          ))}
        </select>
      ),
    },
    {
      rotulo: 'Tributação',
      campo: (
        <select className="campo-input" aria-label="Tributação" value={v.regime} onChange={(e) => mudar({ regime: e.target.value })}>
          <option value="">Todas as tributações</option>
          {regimesParaEscolher(f.regime).map((g) => (
            <option key={g} value={g}>
              {ROTULO_REGIME[g]}
            </option>
          ))}
        </select>
      ),
    },
    {
      rotulo: 'Rotina',
      campo: (
        <select className="campo-input" aria-label="Rotina" value={v.tipoRotinaId} onChange={(e) => mudar({ tipoRotinaId: e.target.value })}>
          <option value="">Todas as rotinas</option>
          {(tipos.data ?? []).map((x) => (
            <option key={x.id} value={x.id}>
              {x.nome}
            </option>
          ))}
        </select>
      ),
    },
    ...(veTudo ? [{ rotulo: 'Responsável', campo: <FiltroResponsavel valor={v.responsavelId} aoMudar={(id) => mudar({ responsavelId: id })} /> }] : []),
    {
      rotulo: 'Competência',
      campo: (
        <select className="campo-input" aria-label="Competência" value={v.competencia} onChange={(e) => mudar({ competencia: e.target.value })}>
          <option value="">Mês atual</option>
          <option value={TODAS_COMPETENCIAS}>Todos os meses</option>
          {(mesDaUrl && !meses.includes(mesDaUrl) ? [mesDaUrl, ...meses] : meses).map((m) => (
            <option key={m} value={m}>
              {rotuloMes(m)}
            </option>
          ))}
        </select>
      ),
    },
  ];
  const buscaAtividades = <BuscaEmpresas className="w-full" placeholder={celular ? 'Nome, CNPJ ou nº' : 'Buscar empresa'} valor={busca} aoMudar={mudarBusca} />;
  /** Só o que não tem campo nem contador à vista: o que veio de um link antigo ou das seções de baixo */
  const semCampo = filtrosEmUso.filter((x) => !(['busca', 'tipoRotinaId', 'regime', 'responsavelId', 'aguardandoCliente'] as string[]).includes(x.chave) && x.chave !== situacaoEmUso?.param && !(x.chave === 'faixa' && faixaEscolhida));
  const etiquetas = atividades && !celular ? semCampo : filtrosEmUso;

  if (atividades && (isLoading || consultaChecklist.isLoading)) return <EsqueletoGestao soContadores />;

  const conteudo = (
    <>
      {atividades && r && (
        <div className="mb-3">
          {checklist?.resumo ? (
            <ResumoAtividades resumo={checklist.resumo} competencia={checklist.competencia!}>
              <CartoesDePrazo {...prazos} curto />
            </ResumoAtividades>
          ) : (
            <ContadoresVencimento {...prazos} curto={celular} />
          )}
          {filtrosEmUso.length === 0 && r.faixas.ATRASADAS + r.faixas.HOJE + r.faixas.PROXIMOS_3 === 0 && <NadaVencendo />}
        </div>
      )}
      {aposResumo}
      {!atividades && (
      <CabecalhoPagina
        voltar={
          // D335 — o Gestor chega aqui por dentro da Gestão (o Painel não está no menu dele)
          gestor && (
            <Link to={`/interno/gestao${qs({ responsavelId: f.responsavelId })}`} className="inline-flex items-center gap-1 text-sm link" data-testid="voltar-gestao">
              <ArrowLeft className="h-4 w-4" aria-hidden /> Gestão do escritório
            </Link>
          )
        }
        titulo="Painel de apuração fiscal"
        subtitulo={gestao ? undefined : data?.todasCompetencias ? 'Todas as competências' : data?.competencia ? `Competência ${data.competencia.rotulo}` : undefined}
        acoes={
          <>
            {/* D355 — "Todas" é o que os números de atalho abrem. A reconciliação é de uma competência só: sai junto */}
            <select
              className="campo-input w-56"
              aria-label="Competência"
              value={f.competencia || (data?.competencia ? chave(data.competencia) : '')}
              onChange={(e) => definir({ competencia: e.target.value, ...(e.target.value === TODAS_COMPETENCIAS ? { reconciliacao: '' } : {}) })}
            >
              <option value={TODAS_COMPETENCIAS}>Todas as competências</option>
              <OpcoesCompetencia lista={competencias.data} />
            </select>
            {/* D301 — na gestão, "Competências" já está no menu */}
            {tem('competencia.abrir') && !gestao && (
              <Link to="/interno/competencias">
                <Botao variante="secundario" icone={<FolderInput className="h-4 w-4" />}>
                  Abrir competência
                </Botao>
              </Link>
            )}
          </>
        }
      />
      )}

      {/* D267 — 10 cartões = os atalhos de situação (cada status tem o seu; o filtro "Status" saiu por repetir os cartões).
          2 por linha no celular, 3 no tablet/notebook pequeno, 5 do notebook em diante. */}
      {/* D343 — no celular, o Fiscal vê as situações como a gestão: 6 à vista e as outras em "Ver mais situações" (o total
          de empresas e rotinas fica no topo da lista) */}
      {!r && !atividades && (gestao || celular) && isLoading && <EsqueletoIndicadores n={6} className="mb-14 grid grid-cols-2 gap-2 md:grid-cols-3" />}
      {r && !atividades && (gestao || celular) && <SituacoesGestao r={r} ativo={ativo} f={f} filtroRapido={filtroRapido} outrasAbertas={outrasSituacoes} alternarOutras={alternarOutras} />}
      {r && !atividades && !gestao && !celular && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" data-testid="cartoes-painel">
          <CartaoIndicador rotulo="Empresas" valor={r.empresas} apoio={`${r.rotinas} rotinas`} cor="cinza" ativo={!f.status && !f.atrasadas && !f.aguardandoCliente && !f.novosArquivos && !f.prontoParaEnvio && !f.reconciliacao && !f.faixa} aoClicar={() => filtroRapido({})} ajuda={`Total de empresas com rotinas ${todas ? 'em todas as competências' : 'na competência'} (limpa os filtros de situação)`} />
          <CartaoIndicador rotulo="Docs pendentes" valor={ps.AGUARDANDO_CLIENTE ?? 0} apoio="esperando o cliente" cor="ambar" ativo={ativo({ status: 'AGUARDANDO_CLIENTE' }) || f.aguardandoCliente === 'true'} aoClicar={() => filtroRapido({ status: 'AGUARDANDO_CLIENTE' })} />
          <CartaoIndicador rotulo="Novos arquivos" valor={r.novosArquivos} apoio="para analisar" cor="azul" ativo={ativo({ novosArquivos: 'true' })} aoClicar={() => filtroRapido({ novosArquivos: 'true' })} />
          <CartaoIndicador rotulo="Docs em análise" valor={ps.DOCUMENTOS_EM_ANALISE ?? 0} apoio="com a equipe" cor="azul" ativo={ativo({ status: 'DOCUMENTOS_EM_ANALISE' })} aoClicar={() => filtroRapido({ status: 'DOCUMENTOS_EM_ANALISE' })} />
          <CartaoIndicador rotulo="Em apuração" valor={ps.EM_ANDAMENTO ?? 0} apoio="com a equipe" cor="indigo" ativo={ativo({ status: 'EM_ANDAMENTO' })} aoClicar={() => filtroRapido({ status: 'EM_ANDAMENTO' })} />
          <CartaoIndicador rotulo="Programadas" valor={ps.PROGRAMADO ?? 0} apoio="ainda não começaram" cor="cinza" ativo={ativo({ status: 'PROGRAMADO' })} aoClicar={() => filtroRapido({ status: 'PROGRAMADO' })} />
          <CartaoIndicador rotulo="Prontos para envio" valor={r.prontosParaEnvio} apoio="falta publicar" cor="azul" ativo={ativo({ prontoParaEnvio: 'true' })} aoClicar={() => filtroRapido({ prontoParaEnvio: 'true' })} ajuda="Documento preparado pela equipe, ainda não visível ao cliente (as guias importadas aguardando conferência ficam em Conferência)" />
          <CartaoIndicador rotulo={ROTULO_STATUS_ROTINA.DISPONIVEL} valor={ps.DISPONIVEL ?? 0} apoio="falta o cliente confirmar" cor="concluido" ativo={ativo({ status: 'DISPONIVEL' })} aoClicar={() => filtroRapido({ status: 'DISPONIVEL' })} />
          <CartaoIndicador rotulo={ROTULO_STATUS_ROTINA.RECEBIMENTO_CONFIRMADO} valor={ps.RECEBIMENTO_CONFIRMADO ?? 0} apoio="pelo cliente" cor="concluido" ativo={ativo({ status: 'RECEBIMENTO_CONFIRMADO' })} aoClicar={() => filtroRapido({ status: 'RECEBIMENTO_CONFIRMADO' })} />
          <CartaoIndicador rotulo="Atrasadas" valor={r.atrasadasCliente + r.atrasadasInterno} apoio={`${r.atrasadasCliente} do cliente · ${r.atrasadasInterno} internas`} cor="vermelho" ativo={!!f.atrasadas} aoClicar={() => filtroRapido({ atrasadas: 'TODAS' })} />
        </div>
      )}

      {/* D266 — "Filtros" (com a quantidade em uso) mostra e esconde o painel; começa escondido e a escolha fica salva.
          A busca fica sempre à mostra, ao lado do botão. */}
      {atividades ? (
        celular ? (
          <FiltrosEmFolha<CampoAtividades>
            valores={filtrosAtividades}
            vazio={{ competencia: '', situacao: '', tipoRotinaId: '', regime: '', responsavelId: '' }}
            ativos={Object.values(filtrosAtividades).filter(Boolean).length}
            aoAplicar={definirAtividades}
            aoLado={buscaAtividades}
          >
            {(v, mudar) =>
              camposAtividades(v, mudar).map((c) => (
                <ItemDaFolha key={c.rotulo} rotulo={c.rotulo}>
                  {c.campo}
                </ItemDaFolha>
              ))
            }
          </FiltrosEmFolha>
        ) : (
          <div className="mb-3 flex flex-wrap gap-2" data-testid="filtros-atividades">
            <div className="min-w-56 flex-[1.5]">{buscaAtividades}</div>
            {camposAtividades(filtrosAtividades, definirAtividades).map((c) => (
              <div key={c.rotulo} className="min-w-36 flex-1">
                {c.campo}
              </div>
            ))}
          </div>
        )
      ) : celular ? folha : (
      <PainelFiltros
        ativos={(gestao ? filtrosEmUso.filter((x) => !aVista.includes(x.chave)) : filtrosEmUso).length}
        className="mb-3"
        sempreRecolhivel
        chaveArmazenamento={CHAVE_FILTROS}
        rotulo={gestao ? 'Mais filtros' : undefined}
        botaoDepois={gestao}
        aoLadoDoBotao={
          <>
            <BuscaEmpresas className="w-full sm:w-80" placeholder="Nome, CNPJ, número ou grupo (G54)" valor={busca} aoMudar={mudarBusca} />
            {/* D301 — gestão: Responsável e Rotina à vista; os outros filtros em "Mais filtros" */}
            {gestao && <div className="min-w-32 flex-1 sm:max-w-56">{seletorResponsavel}</div>}
            {gestao && <div className="min-w-32 flex-1 sm:max-w-56">{seletorRotina}</div>}
          </>
        }
      >
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {!gestao && seletorRotina}
          {!gestao && seletorResponsavel}
          {/* Item 4: na tela o filtro se chama "Tributação"; o parâmetro continua `regime` (links antigos valem) */}
          <select className="campo-input" aria-label="Tributação" value={f.regime} onChange={(e) => definir({ regime: e.target.value })}>
            <option value="">Todas as tributações</option>
            {regimesParaEscolher(f.regime).map((g) => (
              <option key={g} value={g}>
                {ROTULO_REGIME[g]}
              </option>
            ))}
          </select>
          <select className="campo-input" aria-label="Etapa da apuração" value={f.etapaApuracao} onChange={(e) => definir({ etapaApuracao: e.target.value })}>
            {opcoesEtapa}
          </select>
          {/* D267 — "Todas as atrasadas" é o cartão; aqui ficam só os dois recortes */}
          <select className="campo-input" aria-label="Atrasadas por" value={f.atrasadas === 'CLIENTE' || f.atrasadas === 'INTERNO' ? f.atrasadas : ''} onChange={(e) => definir({ atrasadas: e.target.value })}>
            <option value="">Atrasadas: qualquer motivo</option>
            <option value="CLIENTE">Atrasadas por documentação do cliente</option>
            <option value="INTERNO">Atrasadas internamente</option>
          </select>
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
          {temCarteira && <Checkbox rotulo="Somente minha carteira" checked={minhaCarteira} onChange={(e) => definir({ minhaCarteira: e.target.checked ? 'true' : 'false' })} />}
          <Checkbox rotulo={`Documento não localizado${r ? ` (${r.documentoNaoLocalizado})` : ''}`} checked={f.documentoNaoLocalizado === 'true'} onChange={(e) => definir({ documentoNaoLocalizado: e.target.checked ? 'true' : '' })} />
          <span className="inline-flex items-center gap-1">
            <Checkbox
              rotulo={`Perto da data recomendada${r ? ` (${r.proximasDaRecomendada})` : ''}`}
              checked={f.proximasDaRecomendada === 'true'}
              onChange={(e) => definir({ proximasDaRecomendada: e.target.checked ? 'true' : '' })}
            />
            <Dica texto="Ainda não disponibilizadas, com a data recomendada de entrega próxima ou já passada" rotulo="Sobre o filtro Perto da data recomendada" className="text-texto-terciario" />
          </span>
          {/* D331 — mesma regra da tela da rotina: "lido" é a confirmação do cliente, e basta uma pessoa da empresa */}
          <span className="inline-flex items-center gap-1" data-testid="filtro-nao-lidas-cliente">
            <Checkbox
              rotulo={`Não lidas pelo cliente${r ? ` (${r.naoLidasCliente})` : ''}`}
              checked={f.naoLidasCliente === 'true'}
              onChange={(e) => definir({ naoLidasCliente: e.target.checked ? 'true' : '' })}
            />
            <Dica texto={'Rotinas com aviso que ninguém da empresa confirmou ("Li e estou ciente") ou com guia publicada que o cliente ainda não abriu ou não confirmou'} rotulo="Sobre o filtro Não lidas pelo cliente" className="text-texto-terciario" />
          </span>
          {/* D356 — o cliente envia o comprovante até 5 dias depois do vencimento da guia */}
          <span className="inline-flex items-center gap-1" data-testid="filtro-comprovante-atrasado">
            <Checkbox
              rotulo={`Comprovante atrasado${r ? ` (${r.comprovantesAtrasados})` : ''}`}
              checked={f.comprovanteAtrasado === 'true'}
              onChange={(e) => definir({ comprovanteAtrasado: e.target.checked ? 'true' : '' })}
            />
            <Dica texto={`Rotinas com guia vencida há mais de ${DIAS_PRAZO_COMPROVANTE} dias e ainda sem o comprovante do cliente`} rotulo="Sobre o filtro Comprovante atrasado" className="text-texto-terciario" />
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
            <select className="campo-input w-48 py-1" value={f.ordenar} onChange={(e) => definir({ ordenar: e.target.value })}>
              {opcoesDeOrdem}
            </select>
          </label>
          {isFetching && <span className="text-xs text-texto-terciario">atualizando...</span>}
        </div>
      </PainelFiltros>
      )}

      {/* D268 — filtros em uso sempre à mostra (inclusive os de links antigos, sem controle no painel), cada um com ✕ */}
      <FiltrosEmUso filtros={etiquetas.map((x) => ({ chave: x.chave, rotulo: x.rotulo, limpar: () => definir(x.limpar) }))} limparTodos={() => definir(Object.assign({}, ...etiquetas.map((x) => x.limpar)))} />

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
      {/* D301 — na gestão agrupada, o total vai para o topo da lista. D337 — no celular, "Agrupar" está na folha */}
      {!atividades && (!celular || (data && !(agrupar && data.itens.length > 0))) && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          {!celular && <Checkbox rotulo="Agrupar por empresa" checked={agrupar} onChange={(e) => mudarAgrupar(e.target.checked)} data-testid="agrupar-por-empresa" />}
          {data && !(gestao && agrupar && data.itens.length > 0) && (
            <span className="text-xs text-texto-secundario">
              {agrupar ? `${data.totalEmpresas ?? 0} empresa(s) · ` : ''}
              {data.total} rotina(s)
            </span>
          )}
        </div>
      )}
      <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : !data?.competencia && !data?.todasCompetencias ? (
          <EstadoVazio
            icone={<FolderInput className="h-10 w-10" />}
            titulo="Nenhuma competência aberta"
            descricao={gestor || !tem('competencia.abrir') ? 'A lista aparece assim que o Administrador abrir a competência.' : 'Configure as rotinas das empresas e abra a competência para gerar o painel.'}
            acao={tem('competencia.abrir') && <Link to="/interno/competencias"><Botao>Abrir competência</Botao></Link>}
          />
        ) : data.itens.length === 0 ? (
          <EstadoVazio icone={<CheckCircle2 className="h-10 w-10" />} titulo="Nenhuma rotina com estes filtros" descricao={"Nada por aqui — tire um filtro em \"Filtros em uso\", toque em outro cartão ou escolha outra competência."} />
        ) : (
          <>
            {agrupar ? (
              <ListaEmpresas
                key={`${sp.toString()}|${pagina}`}
                empresas={empresas}
                mostrarResponsavel={mostrarResponsavel}
                mostrarCompetencia={todas || atividades}
                parcial={!!reconciliacao || filtrosEmUso.some((x) => !['busca', 'regime', 'minhaCarteira', 'semMovimento'].includes(x.chave))}
                selecaoRotinas={podeDisponibilizar && !atividades ? { selecionadas, alternar: alternarSelecao } : undefined}
                aoAbrir={atividades ? abrirEmpresa : undefined}
                selecaoEmpresas={publicandoVarias ? empresasMarcadas : null}
                // Em Minhas atividades, só para quem está publicando
                acoes={(atividades ? publicandoVarias : podeDisponibilizar && prontas.length > 0) && <Checkbox rotulo={rotuloSelecionarPagina} {...selecionarPagina} />}
                titulo={
                  gestao || celular || atividades ? (
                    <span className="text-sm text-texto-secundario" data-testid="total-painel">
                      {data.totalEmpresas ?? 0} empresa(s) · {data.total} rotina(s)
                    </span>
                  ) : undefined
                }
              />
            ) : (
              <TabelaResponsiva cabecalhoFixo>
                <table className="tabela">
                  <thead>
                    <tr>
                      {podeDisponibilizar && (
                        <th className="w-8">
                          <input type="checkbox" aria-label={rotuloSelecionarPagina} {...selecionarPagina} />
                        </th>
                      )}
                      <th>Empresa</th>
                      <th>Rotina</th>
                      {mostrarResponsavel && <th>Responsável</th>}
                      <th>Prazo interno</th>
                      <th>Vencimento</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borda">
                    {data.itens.map((l) => (
                      <tr key={l.id} data-testid="linha-rotina">
                        {podeDisponibilizar && (
                          <td>
                            {l.prontasParaEnvio > 0 && (
                              <input type="checkbox" aria-label={`Selecionar ${l.empresa.razaoSocial} — ${l.rotina.nome}`} checked={selecionadas.has(l.id)} onChange={() => alternarSelecao(l.id)} />
                            )}
                          </td>
                        )}
                        <CelulasRotinaSimples l={l} mostrarResponsavel={mostrarResponsavel} mostrarCompetencia={todas} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TabelaResponsiva>
            )}
            <Paginacao pagina={pagina} porPagina={porPagina} total={agrupar ? (data.totalEmpresas ?? 0) : data.total} aoMudar={setPagina} />
          </>
        )}
      </div>
      {empresaAberta && <JanelaDaEmpresa empresa={empresaAberta} checklist={checklist} aoFechar={() => setEmpresaAberta(null)} />}
      {disponibilizar && (
        <ModalDisponibilizarLote
          rotinaIds={[...selecionadas]}
          aoFechar={() => setDisponibilizar(false)}
          aoConcluir={() => {
            setSelecionadas(new Set());
            // Em Minhas atividades, a publicação também muda o checklist e as seções de baixo
            cache.invalidateQueries({ queryKey: ['interno'] });
          }}
        />
      )}
    </>
  );
  return atividades ? (
    <section className="mb-6" aria-label="Prazos e empresas" data-testid="faixa-vencimentos">
      {conteudo}
    </section>
  ) : (
    conteudo
  );
}
