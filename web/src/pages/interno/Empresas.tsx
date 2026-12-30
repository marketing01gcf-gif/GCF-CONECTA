import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, ChevronDown, Plus, Users2 } from 'lucide-react';
import { api, mensagemErro, qs } from '../../lib/api';
import { useBuscaNaUrl } from '../../lib/buscaNaUrl';
import { useAuth } from '../../auth/AuthContext';
import { cnpjValido, formatarCnpj, formatarTelefone, mascararCnpj, mascararTelefone } from '../../lib/formato';
import { useAtraso } from '../../lib/useAtraso';
import { MENSAGEM_TELEFONE, normalizarTelefone, telefoneValido } from '@shared/telefone';
import { grupoPorExtenso, MENSAGEM_NUMERO_GRUPO, siglaGrupo } from '@shared/grupo';
import { ordemPadraoDasEmpresas } from '@shared/ordem';
import { MENSAGEM_NUMERO_EMPRESA, PREFERENCIAS_ENTREGA, REGEX_NUMERO_EMPRESA, REGIMES, ROTULO_PREFERENCIA_ENTREGA, ROTULO_REGIME, UFS, normalizarNumeroEmpresa, regimesParaEscolher, type PreferenciaEntrega, type Regime } from '@shared/dominio';
import type { Paginado } from '../../lib/tipos';
import type { LinhaPainel } from '../../lib/tiposRotinas';
import { ListaEmpresas, type EmpresaDaLista } from '../../components/listaEmpresas';
import { Alerta, Badge, Botao, cx, CabecalhoPagina, Campo, CampoSelect, CampoTexto, Carregando, Checkbox, EstadoErro, EstadoVazio, MenuMaisAcoes, Modal, Paginacao, PainelFiltros, TabelaResponsiva, useToast } from '../../components/ui';
import { OpcoesEquipe, useEquipe } from '../../components/opcoesEquipe';
import { useGestao } from '../../components/verMais';
import { BuscaEmpresas } from '../../components/busca';
import { SiglaGrupo } from '../../components/grupo';
import { FiltroResponsavel, nomeDoResponsavel, useEmpresasPorResponsavel } from '../../components/filtroResponsavel';
import { corpoResolucao, extrairConflito, ModalConflitoResponsabilidade, type DadosConflito, type ResolucaoConflito } from '../../components/responsabilidade';
import { extrairAcessoGrupo, ModalAcessoGrupo, type AcessoPorGrupo } from '../../components/acessoGrupo';
import { FiltrosEmFolha, FiltrosEmUso, ItemDaFolha, type FiltroEmUso } from '../../components/filtros';
import { useCelularDaEquipe } from '../../lib/celularDaEquipe';
import { EscolhaDaTributacao } from '../../components/rotinasDaTributacao';
import type { OpcoesDaTributacao } from '@shared/documentosApuracao';

export interface EmpresaInterna {
  id: string;
  /** D260 — número interno da empresa no escritório (ex.: 474) */
  numero: string | null;
  razaoSocial: string;
  nomeFantasia: string | null;
  cnpj: string;
  regime: Regime;
  uf: string;
  municipio: string;
  inscricaoEstadual: string | null;
  inscricaoMunicipal: string | null;
  /** D316 — só os dígitos, com DDD; só a equipe vê */
  telefone: string | null;
  ativa: boolean;
  grupoId: string | null;
  responsavelFiscalId: string | null;
  grupo: { id: string; nome: string; numero: number | null; responsavelFiscal?: { id: string; nome: string } | null } | null;
  responsavelFiscal: { id: string; nome: string } | null;
  responsavelExcecao?: boolean;
  responsavelExcecaoMotivo?: string | null;
  responsavelExcecaoEm?: string | null;
  /** Preferência de recebimento das entregas (calendário preventivo) */
  preferenciaEntregaTipo?: PreferenciaEntrega | null;
  preferenciaEntregaValor?: number | null;
  preferenciaEntregaObservacao?: string | null;
  preferenciaAtualizadaEm?: string | null;
  /** 8.4 — e-mails de contato (só vem na ficha; ausente = não carregado) */
  emailsContato?: string[];
  /** D263 — pedir documentos ao cliente pelo portal (padrão: ligado) */
  pedirDocumentosPortal?: boolean;
  _count?: { vinculos: number };
  /** D328 — só na lista (comSituacao): as rotinas em aberto e o total de rotinas da empresa */
  situacao?: { total: number; rotinas: LinhaPainel[]; semMovimento: { meses: number } | null };
}

export interface ResumoGrupo {
  id: string;
  nome: string;
  /** D314 — "G54" */
  numero: number | null;
  responsavelFiscal: { id: string; nome: string } | null;
  empresas: number;
  responsaveis: { id: string | null; nome: string; empresas: number }[];
  dividido: boolean;
  excecoes: number;
}

export function useGrupos() {
  return useQuery({ queryKey: ['interno', 'grupos'], queryFn: () => api.get<ResumoGrupo[]>('/interno/grupos'), staleTime: 60_000 });
}

/** Grupo que aparece na página da lista agrupada, com o total de empresas do filtro nele. */
interface GrupoDaLista {
  id: string | null;
  nome: string;
  numero: number | null;
  total: number;
}

const CHAVE_AGRUPAR = 'gcf:empresas:agrupar';
/** Item 4 — painel "Filtros" aberto ou fechado (começa fechado; a escolha fica salva neste navegador) */
const CHAVE_FILTROS = 'gcf:empresas:filtros';
const SEM_GRUPO = 'SEM_GRUPO';

/**
 * Tributação vinda da URL: só os valores conhecidos (um link com valor estranho abre sem o filtro, em vez de dar erro).
 * D560 — o link antigo com `?regime=MEI` continua valendo; a opção só aparece no filtro enquanto ele estiver em uso.
 */
export function regimeDaUrl(valor: string | null): Regime | '' {
  return valor && (REGIMES as readonly string[]).includes(valor) ? (valor as Regime) : '';
}

const ORDENS = { numero: 'número da empresa', urgencia: 'mais urgente primeiro', empresa: 'nome da empresa' } as const;
/** D562 — filtro "Tem parcelamento": o valor da URL (?parcelamento=) e o nome na lista. */
const OPCOES_PARCELAMENTO = [
  ['', 'Com ou sem parcelamento'],
  ['sim', 'Sim'],
  ['nao', 'Não'],
] as const;
const ehOrdem = (v: string | null): v is keyof typeof ORDENS => !!v && v in ORDENS;

export function Empresas() {
  const { tem, sessao } = useAuth();
  const veTudo = tem('carteira.visualizarTudo');
  // Item 4 — os filtros moram na URL (?regime=, ?grupoId=, ?semGrupo=, ?ativa=, ?responsavelId=, ?minhaCarteira=): um link abre a lista
  // já filtrada. D261 — "Grupo": '' = todos; SEM_GRUPO = só as sem grupo; senão, o id do grupo.
  // Situação: sem parâmetro = só as ativas (o padrão); ?ativa=false = inativas; ?ativa=todas = ativas e inativas.
  const [sp, setSp] = useSearchParams();
  const regime = regimeDaUrl(sp.get('regime'));
  const grupo = sp.get('semGrupo') === 'true' ? SEM_GRUPO : (sp.get('grupoId') ?? '');
  const ativaUrl = sp.get('ativa');
  const ativa = ativaUrl === 'false' ? 'false' : ativaUrl === 'todas' || ativaUrl === '' ? 'todas' : 'true';
  // D252: o Fiscal já vê só a carteira dele; o Gestor e o Administrador não têm carteira própria (D324, D607): o filtro é do Supervisor
  const temCarteira = veTudo && tem('rotina.alterarStatus') && sessao?.usuario.perfilInterno !== 'ADMIN';
  const minhaCarteira = temCarteira && sp.get('minhaCarteira') === 'true';
  // D317 — um responsável ou "sem" (empresas sem responsável fiscal)
  const responsavelId = veTudo ? (sp.get('responsavelId') ?? '') : '';
  // D562 — "Tem parcelamento": ?parcelamento=sim ou =nao (sem o parâmetro, tanto faz)
  const parcelamentoUrl = sp.get('parcelamento');
  const parcelamento = parcelamentoUrl === 'sim' || parcelamentoUrl === 'nao' ? parcelamentoUrl : '';
  // A busca filtra a cada tecla; na gestão ela também fica na URL (D302)
  const gestao = useGestao();
  const celular = useCelularDaEquipe();
  const [busca, setBusca] = useBuscaNaUrl(gestao);
  // "Agrupar por grupo" vem ligado; a escolha fica salva neste navegador
  const [agrupar, setAgrupar] = useState(() => localStorage.getItem(CHAVE_AGRUPAR) !== 'nao');
  // D313 — a consulta espera a pessoa parar de digitar
  const buscaFeita = useAtraso(busca);
  // D550 — sem escolha, quem vê todas as empresas segue o número; o Fiscal, o mais urgente (D328)
  const ordemPadrao = ordemPadraoDasEmpresas(veTudo);
  const ordenarUrl = sp.get('ordenar');
  const ordenar = ehOrdem(ordenarUrl) ? ordenarUrl : ordemPadrao;
  const naUrl = (ordem: string) => (ordem === ordemPadrao ? '' : ordem);
  const f = { busca: buscaFeita, regime, ativa, grupo, responsavelId, minhaCarteira, parcelamento, agrupar, ordenar };
  const [pagina, setPagina] = useState(1);
  const [nova, setNova] = useState(false);
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [redistribuir, setRedistribuir] = useState(false);
  // D533 — o Supervisor distribui pela tela "Distribuição"; aqui, a seleção continua só para o Administrador
  const podeRedistribuir = tem('carteira.redistribuir') && tem('empresa.gerenciar');
  const [selecionando, setSelecionando] = useState(false);
  const grupos = useGrupos();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'empresas', f, pagina],
    queryFn: () =>
      api.get<Paginado<EmpresaInterna> & { grupos?: GrupoDaLista[] }>(
        `/interno/empresas${qs({
          busca: buscaFeita,
          regime,
          responsavelId,
          ativa: ativa === 'todas' ? '' : ativa,
          grupoId: grupo && grupo !== SEM_GRUPO ? grupo : '',
          semGrupo: grupo === SEM_GRUPO ? 'true' : '',
          minhaCarteira,
          temParcelamento: parcelamento,
          agrupar,
          ordenar,
          comSituacao: true,
          pagina,
          porPagina: 25,
        })}`,
      ),
  });
  const agrupada = agrupar && !!data?.grupos;
  /** Grava os filtros na URL (vazio = tira o parâmetro) e volta à primeira página. */
  const definir = (mudancas: Record<string, string>) => {
    const novo = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(mudancas)) {
      if (v) novo.set(k, v);
      else novo.delete(k);
    }
    setSp(novo, { replace: true });
    setPagina(1);
  };
  const escolherGrupo = (g: string) => definir({ grupoId: g && g !== SEM_GRUPO ? g : '', semGrupo: g === SEM_GRUPO ? 'true' : '' });
  const escolherSituacao = (s: string) => definir({ ativa: s === 'true' ? '' : s });
  const mudarBusca = (valor: string) => {
    setBusca(valor);
    setPagina(1);
  };
  const grupoEscolhido = (grupos.data ?? []).find((g) => g.id === grupo);
  const nomeGrupo = grupoEscolhido ? siglaGrupo(grupoEscolhido) : 'o escolhido';
  const filtroAtiva = ativa === 'todas' ? '' : ativa;
  const porResponsavel = useEmpresasPorResponsavel(filtroAtiva, veTudo);
  // Filtros em uso (a quantidade vai no botão "Filtros"); a Situação "Ativas" é o padrão e não conta
  const filtrosEmUso: FiltroEmUso[] = [
    ...(busca ? [{ chave: 'busca', rotulo: `Busca: "${busca}"`, limpar: () => mudarBusca('') }] : []),
    ...(grupo ? [{ chave: 'grupo', rotulo: grupo === SEM_GRUPO ? 'Sem grupo' : `Grupo: ${nomeGrupo}`, limpar: () => escolherGrupo('') }] : []),
    ...(regime ? [{ chave: 'regime', rotulo: `Tributação: ${ROTULO_REGIME[regime]}`, limpar: () => definir({ regime: '' }) }] : []),
    ...(ativa !== 'true' ? [{ chave: 'ativa', rotulo: ativa === 'false' ? 'Situação: inativas' : 'Situação: ativas e inativas', limpar: () => escolherSituacao('true') }] : []),
    ...(responsavelId ? [{ chave: 'responsavelId', rotulo: `Responsável: ${nomeDoResponsavel(porResponsavel.data, responsavelId)}`, limpar: () => definir({ responsavelId: '' }) }] : []),
    ...(minhaCarteira ? [{ chave: 'minhaCarteira', rotulo: 'Somente minha carteira', limpar: () => definir({ minhaCarteira: '' }) }] : []),
    ...(parcelamento ? [{ chave: 'parcelamento', rotulo: `Tem parcelamento: ${parcelamento === 'sim' ? 'sim' : 'não'}`, limpar: () => definir({ parcelamento: '' }) }] : []),
  ];
  const limparFiltros = () => {
    mudarBusca('');
    definir({ busca: '', regime: '', grupoId: '', semGrupo: '', ativa: '', responsavelId: '', minhaCarteira: '', parcelamento: '' });
  };
  const alternar = (id: string) =>
    setSelecionadas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const todasDaPagina = (data?.itens ?? []).every((e) => selecionadas.has(e.id)) && (data?.itens.length ?? 0) > 0;
  const alternarPagina = () =>
    setSelecionadas((s) => {
      const n = new Set(s);
      for (const e of data!.itens) {
        if (todasDaPagina) n.delete(e.id);
        else n.add(e.id);
      }
      return n;
    });

  const seletorGrupo = (
    <CampoSelect aria-label="Grupo" value={grupo} onChange={(e) => escolherGrupo(e.target.value)}>
      <option value="">Todos os grupos</option>
      {(grupos.data ?? []).map((g) => (
        <option key={g.id} value={g.id} title={g.nome}>
          {siglaGrupo(g)}
        </option>
      ))}
      <option value={SEM_GRUPO}>Sem grupo</option>
    </CampoSelect>
  );
  // Na tela o filtro se chama "Tributação"; o parâmetro continua `regime` (links antigos valem)
  const seletorTributacao = (
    <CampoSelect aria-label="Tributação" value={regime} onChange={(e) => definir({ regime: e.target.value })}>
      <option value="">Todas as tributações</option>
      {regimesParaEscolher(regime).map((r) => (
        <option key={r} value={r}>
          {ROTULO_REGIME[r]}
        </option>
      ))}
    </CampoSelect>
  );
  const mudarAgrupar = (sim: boolean) => {
    localStorage.setItem(CHAVE_AGRUPAR, sim ? 'sim' : 'nao');
    setAgrupar(sim);
    setPagina(1);
  };
  const caixaAgrupar = <Checkbox rotulo="Agrupar por grupo" checked={agrupar} onChange={(e) => mudarAgrupar(e.target.checked)} className={gestao ? undefined : 'sm:ml-2'} data-testid="agrupar-por-grupo" />;
  const buscaEmpresas = (largura: string) => (
    <BuscaEmpresas
      className={largura}
      placeholder={celular ? 'Nome, CNPJ ou nº' : 'Nome, CNPJ, nº ou grupo (G54)'}
      valor={busca}
      aoMudar={mudarBusca}
      // Aqui o grupo tem filtro próprio: a sugestão "G54" escolhe o filtro em vez de virar texto
      aoEscolherGrupo={(id) => {
        setBusca('');
        definir({ busca: '', grupoId: id, semGrupo: '' });
      }}
    />
  );

  // D337 — celular da gestão: a busca e "Filtros (n)" na mesma linha; o resto numa folha que só vale no "Aplicar"
  const valoresDaFolha = { grupo, regime, responsavelId, ativa, ordenar, minhaCarteira: minhaCarteira ? 'true' : '', parcelamento, agrupar: agrupar ? 'sim' : 'nao' };
  const folha = (
    <FiltrosEmFolha
      valores={valoresDaFolha}
      vazio={{ grupo: '', regime: '', responsavelId: '', ativa: 'true', ordenar: ordemPadrao, minhaCarteira: '', parcelamento: '', agrupar: valoresDaFolha.agrupar }}
      ativos={filtrosEmUso.filter((x) => x.chave !== 'busca').length}
      aoAplicar={(v) => {
        if ((v.agrupar === 'sim') !== agrupar) mudarAgrupar(v.agrupar === 'sim');
        definir({
          grupoId: v.grupo && v.grupo !== SEM_GRUPO ? v.grupo : '',
          semGrupo: v.grupo === SEM_GRUPO ? 'true' : '',
          regime: v.regime,
          responsavelId: v.responsavelId,
          ativa: v.ativa === 'true' ? '' : v.ativa,
          ordenar: naUrl(v.ordenar),
          minhaCarteira: v.minhaCarteira,
          parcelamento: v.parcelamento,
        });
      }}
      aoLado={buscaEmpresas('w-full')}
    >
      {(v, mudar) => (
        <>
          <ItemDaFolha rotulo="Grupo">
            <select className="campo-input" value={v.grupo} onChange={(e) => mudar({ grupo: e.target.value })}>
              <option value="">Todos os grupos</option>
              {(grupos.data ?? []).map((g) => (
                <option key={g.id} value={g.id}>
                  {siglaGrupo(g)}
                  {g.numero ? ` · ${g.nome}` : ''}
                </option>
              ))}
              <option value={SEM_GRUPO}>Sem grupo</option>
            </select>
          </ItemDaFolha>
          <ItemDaFolha rotulo="Tributação">
            <select className="campo-input" value={v.regime} onChange={(e) => mudar({ regime: e.target.value })}>
              <option value="">Todas as tributações</option>
              {regimesParaEscolher(regime).map((r) => (
                <option key={r} value={r}>
                  {ROTULO_REGIME[r]}
                </option>
              ))}
            </select>
          </ItemDaFolha>
          {veTudo && (
            <ItemDaFolha rotulo="Responsável">
              <FiltroResponsavel valor={v.responsavelId} aoMudar={(id) => mudar({ responsavelId: id })} ativa={filtroAtiva} comSem />
            </ItemDaFolha>
          )}
          <ItemDaFolha rotulo="Situação">
            <select className="campo-input" value={v.ativa} onChange={(e) => mudar({ ativa: e.target.value })}>
              <option value="true">Empresas ativas</option>
              <option value="false">Empresas inativas</option>
              <option value="todas">Ativas e inativas</option>
            </select>
          </ItemDaFolha>
          <ItemDaFolha rotulo="Tem parcelamento">
            <select className="campo-input" value={v.parcelamento} onChange={(e) => mudar({ parcelamento: e.target.value })}>
              {OPCOES_PARCELAMENTO.map(([valor, nome]) => (
                <option key={valor} value={valor}>
                  {nome}
                </option>
              ))}
            </select>
          </ItemDaFolha>
          <ItemDaFolha rotulo="Ordenar por">
            <select className="campo-input" value={v.ordenar} onChange={(e) => mudar({ ordenar: e.target.value })}>
              {Object.entries(ORDENS).map(([valor, nome]) => (
                <option key={valor} value={valor}>
                  {nome[0].toUpperCase() + nome.slice(1)}
                </option>
              ))}
            </select>
          </ItemDaFolha>
          <div className="flex flex-col border-t border-borda pt-1">
            {temCarteira && <Checkbox rotulo="Somente minha carteira" checked={v.minhaCarteira === 'true'} onChange={(e) => mudar({ minhaCarteira: e.target.checked ? 'true' : '' })} />}
            <Checkbox rotulo="Agrupar por grupo" checked={v.agrupar === 'sim'} onChange={(e) => mudar({ agrupar: e.target.checked ? 'sim' : 'nao' })} data-testid="agrupar-por-grupo" />
          </div>
        </>
      )}
    </FiltrosEmFolha>
  );

  return (
    <>
      <CabecalhoPagina
        titulo="Empresas"
        subtitulo={data && !gestao ? `${data.total} empresa(s)` : undefined}
        acoes={
          <>
            {/* Ações secundárias: no celular, agrupadas em "Mais ações" */}
            <MenuMaisAcoes
              soNoCelular
              acoes={[
                { rotulo: 'Grupos empresariais', icone: <Users2 className="h-4 w-4" />, para: '/interno/grupos' },
              ]}
            />
            {tem('empresa.gerenciar') && (
              <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setNova(true)}>
                Nova empresa
              </Botao>
            )}
          </>
        }
      />
      {podeRedistribuir && selecionadas.size > 0 && (
        // D338 — no celular, a barra acompanha a rolagem logo abaixo do topo, enquanto se marcam as empresas
        <div className={cx('mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-destaque/40 bg-destaque-suave px-4 py-2 text-sm', celular && 'barra-selecao sticky z-20')} data-testid="barra-selecao">
          <span className="font-medium text-destaque">{selecionadas.size} empresa(s) selecionada(s)</span>
          <Botao tamanho="sm" onClick={() => setRedistribuir(true)}>
            Redistribuir responsável
          </Botao>
          <Botao tamanho="sm" variante="fantasma" onClick={() => setSelecionadas(new Set())}>
            Limpar seleção
          </Botao>
        </div>
      )}
      {/* Item 4 — como no Painel (D266): "Filtros" (com a quantidade em uso) mostra e esconde Grupo, Tributação, Situação
          e "Somente minha carteira"; começa escondido e a escolha fica salva. A busca e "Agrupar por grupo" ficam à mostra. */}
      {celular ? folha : (
      <PainelFiltros
        ativos={(gestao ? filtrosEmUso.filter((x) => !['busca', 'grupo', 'regime', 'responsavelId'].includes(x.chave)) : filtrosEmUso).length}
        className="mb-3"
        sempreRecolhivel
        chaveArmazenamento={CHAVE_FILTROS}
        rotulo={gestao ? 'Mais filtros' : undefined}
        botaoDepois={gestao}
        aoLadoDoBotao={
          <>
            {buscaEmpresas(cx('w-full', gestao ? 'sm:w-72' : 'sm:w-96'))}
            {gestao ? (
              <>
                <div className="min-w-32 flex-1 sm:max-w-44">{seletorGrupo}</div>
                <div className="min-w-32 flex-1 sm:max-w-52">{seletorTributacao}</div>
                <div className="w-full sm:w-56">
                  <FiltroResponsavel valor={responsavelId} aoMudar={(id) => definir({ responsavelId: id })} ativa={filtroAtiva} comSem />
                </div>
              </>
            ) : (
              caixaAgrupar
            )}
          </>
        }
      >
        <div className="mb-3 grid gap-2 sm:grid-cols-3 lg:max-w-4xl">
          {!gestao && seletorGrupo}
          {!gestao && seletorTributacao}
          <CampoSelect aria-label="Situação" value={ativa} onChange={(e) => escolherSituacao(e.target.value)}>
            <option value="true">Empresas ativas</option>
            <option value="false">Empresas inativas</option>
            <option value="todas">Ativas e inativas</option>
          </CampoSelect>
          {/* D562 — com rotina de parcelamento ativa (sim) ou sem (não) */}
          <CampoSelect aria-label="Tem parcelamento" value={parcelamento} onChange={(e) => definir({ parcelamento: e.target.value })}>
            {OPCOES_PARCELAMENTO.map(([valor, nome]) => (
              <option key={valor} value={valor}>
                {valor ? `Tem parcelamento: ${nome.toLowerCase()}` : nome}
              </option>
            ))}
          </CampoSelect>
          <CampoSelect aria-label="Ordenar por" value={ordenar} onChange={(e) => definir({ ordenar: naUrl(e.target.value) })}>
            {Object.entries(ORDENS).map(([valor, nome]) => (
              <option key={valor} value={valor}>
                Ordem: {nome}
              </option>
            ))}
          </CampoSelect>
        </div>
        {/* D252/D324: o Fiscal já vê só a carteira dele, e o Gestor não tem carteira; o filtro é do Administrador */}
        {temCarteira && (
          <div className="mb-3">
            <Checkbox rotulo="Somente minha carteira" checked={minhaCarteira} onChange={(e) => definir({ minhaCarteira: e.target.checked ? 'true' : '' })} />
          </div>
        )}
      </PainelFiltros>
      )}
      <FiltrosEmUso filtros={filtrosEmUso} limparTodos={limparFiltros} />
      {gestao && !celular && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          {caixaAgrupar}
        </div>
      )}
      <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : data!.itens.length === 0 ? (
          filtrosEmUso.length > 0 ? (
            <EstadoVazio icone={<Building2 className="h-10 w-10" />} titulo="Nenhuma empresa com estes filtros" descricao={'Nada por aqui — tire um filtro em "Filtros em uso" ou mude a busca.'} />
          ) : (
            <EstadoVazio
              icone={<Building2 className="h-10 w-10" />}
              titulo="Nenhuma empresa encontrada"
              descricao={tem('empresa.gerenciar') ? 'Cadastre empresas individualmente ou importe uma planilha com a carteira.' : 'Nenhuma empresa na sua carteira por enquanto.'}
            />
          )
        ) : (
          <>
            <ListaEmpresas
              empresas={data!.itens.map(paraLista)}
              mostrarResponsavel
              linkFicha
              mostrarCompetencia
              titulo={gestao ? <span className="text-sm text-texto-secundario">{data!.total} empresa(s)</span> : undefined}
              acoes={
                podeRedistribuir &&
                (!celular ? (
                  <Checkbox rotulo="Selecionar todas desta página" checked={todasDaPagina} onChange={alternarPagina} />
                ) : selecionando ? (
                  // D338 — celular: a caixa de cada empresa só aparece no modo de seleção, para não apertar o cartão
                  <>
                    <Checkbox rotulo="Todas desta página" checked={todasDaPagina} onChange={alternarPagina} />
                    <Botao
                      tamanho="sm"
                      variante="secundario"
                      onClick={() => {
                        setSelecionando(false);
                        setSelecionadas(new Set());
                      }}
                      data-testid="cancelar-selecao"
                    >
                      Cancelar
                    </Botao>
                  </>
                ) : (
                  <Botao tamanho="sm" variante="fantasma" onClick={() => setSelecionando(true)} data-testid="selecionar-empresas">
                    Selecionar
                  </Botao>
                ))
              }
              selecaoEmpresas={podeRedistribuir && (!celular || selecionando) ? { selecionadas, alternar } : null}
              cabecalhoAntes={
                agrupada
                  ? (i) => {
                      if (i > 0 && data!.itens[i - 1].grupoId === data!.itens[i].grupoId) return null;
                      const doGrupo = data!.grupos!.find((g) => g.id === data!.itens[i].grupoId);
                      return doGrupo && <CabecalhoGrupo grupo={doGrupo} continuacao={i === 0 && pagina > 1} />;
                    }
                  : undefined
              }
            />
            <Paginacao pagina={pagina} porPagina={25} total={data!.total} aoMudar={setPagina} />
          </>
        )}
      </div>
      {nova && <FormEmpresa aoFechar={() => setNova(false)} />}
      {redistribuir && (
        <ModalRedistribuir
          empresaIds={[...selecionadas]}
          aoFechar={() => setRedistribuir(false)}
          aoConcluir={() => {
            setSelecionadas(new Set());
            setSelecionando(false);
            setRedistribuir(false);
          }}
        />
      )}
    </>
  );
}

/**
 * D328 — a empresa no formato da lista única. Nome fantasia, inscrições, local, telefone e quantidade de usuários ficam
 * junto das rotinas, ao abrir a linha (D302).
 */
function paraLista(e: EmpresaInterna): EmpresaDaLista {
  return {
    id: e.id,
    numero: e.numero,
    razaoSocial: e.razaoSocial,
    cnpj: e.cnpj,
    regime: e.regime,
    grupo: e.grupo,
    inativa: !e.ativa,
    responsaveis: e.responsavelFiscal ? [e.responsavelFiscal.nome] : [],
    excecao: e.responsavelExcecao ? { motivo: e.responsavelExcecaoMotivo ?? null } : null,
    rotinas: e.situacao?.rotinas ?? [],
    totalRotinas: e.situacao?.total ?? 0,
    semMovimento: e.situacao?.semMovimento,
    dados: (
      <dl className="dados-empresa">
        {e.nomeFantasia && <Detalhe rotulo="Nome fantasia">{e.nomeFantasia}</Detalhe>}
        <Detalhe rotulo="Inscrição estadual" testid="ie-empresa">
          {e.inscricaoEstadual ?? '—'}
        </Detalhe>
        <Detalhe rotulo="Inscrição municipal" testid="im-empresa">
          {e.inscricaoMunicipal ?? '—'}
        </Detalhe>
        <Detalhe rotulo="Local">
          {e.municipio}/{e.uf}
        </Detalhe>
        <Detalhe rotulo="Telefone">{formatarTelefone(e.telefone)}</Detalhe>
        <Detalhe rotulo="Usuários">{e._count?.vinculos ?? 0}</Detalhe>
      </dl>
    ),
  };
}

function Detalhe({ rotulo, children, testid }: { rotulo: string; children: ReactNode; testid?: string }) {
  return (
    <div>
      <dt className="text-xs text-texto-secundario">{rotulo}</dt>
      <dd className="text-texto" data-testid={testid}>
        {children}
      </dd>
    </div>
  );
}

/** Título do grupo na lista agrupada: sigla (ou nome) e quantidade de empresas do filtro atual. */
function CabecalhoGrupo({ grupo, continuacao }: { grupo: GrupoDaLista; continuacao: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm text-texto">
      <Users2 className="h-4 w-4 text-texto-secundario" aria-hidden />
      {grupo.id ? (
        <SiglaGrupo grupo={grupo} para={`/interno/grupos/${grupo.id}`} className="inline-flex items-center font-semibold" testid="nome-grupo" />
      ) : (
        <span className="font-semibold" data-testid="nome-grupo">
          {grupo.nome}
        </span>
      )}
      <span className="font-normal text-texto-secundario">
        · {grupo.total} {grupo.total === 1 ? 'empresa' : 'empresas'}
        {continuacao && ' (continuação)'}
      </span>
    </span>
  );
}

function ModalRedistribuir({ empresaIds, aoFechar, aoConcluir }: { empresaIds: string[]; aoFechar: () => void; aoConcluir: () => void }) {
  const equipe = useEquipe();
  const [responsavelId, setResponsavelId] = useState('');
  const [conflito, setConflito] = useState<DadosConflito | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: (resolucao?: ResolucaoConflito) =>
      api.post<{ atualizadas: number; divisoesAutorizadas: number; mantidas: number; gruposReorganizados: number }>('/interno/carteira/redistribuir', {
        empresaIds,
        responsavelId: responsavelId || null,
        ...corpoResolucao(resolucao),
      }),
    onSuccess: (r) => {
      const extras = [
        r.divisoesAutorizadas ? `${r.divisoesAutorizadas} exceção(ões) autorizada(s)` : '',
        r.mantidas ? `${r.mantidas} mantida(s) com o fiscal do grupo` : '',
        r.gruposReorganizados ? `${r.gruposReorganizados} grupo(s) reorganizado(s)` : '',
      ].filter(Boolean);
      toast('sucesso', `${r.atualizadas} empresa(s) redistribuída(s)${extras.length ? ` (${extras.join('; ')})` : ''}.`);
      qc.invalidateQueries({ queryKey: ['interno'] });
      aoConcluir();
    },
    onError: (e) => setConflito((atual) => extrairConflito(e) ?? atual),
  });
  if (conflito) {
    return (
      <ModalConflitoResponsabilidade
        conflito={conflito}
        carregando={m.isPending}
        erro={m.error && !extrairConflito(m.error) ? mensagemErro(m.error) : null}
        complementoManter="As demais empresas selecionadas são redistribuídas normalmente."
        aoVoltar={() => setConflito(null)}
        aoResolver={(r) => m.mutate(r)}
      />
    );
  }
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Redistribuir responsável fiscal" rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao carregando={m.isPending} onClick={() => m.mutate(undefined)}>Aplicar a {empresaIds.length} empresa(s)</Botao></>}>
      <div className="space-y-3">
        {m.error && !extrairConflito(m.error) && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <CampoSelect rotulo="Novo responsável fiscal" value={responsavelId} onChange={(e) => setResponsavelId(e.target.value)}>
          <option value="">— Sem responsável —</option>
          <OpcoesEquipe equipe={equipe.data} />
        </CampoSelect>
        <p className="text-xs text-texto-secundario">
          Altera o responsável fiscal das empresas. Rotinas com responsável próprio mantêm o responsável definido na rotina. Se alguma empresa for de grupo com outro responsável, você escolhe entre manter o grupo com o fiscal atual, reorganizar o grupo inteiro ou continuar mesmo assim (exceção autorizada pelo Administrador).
        </p>
      </div>
    </Modal>
  );
}

/** D354 — as três opções do campo "Grupo". */
type OpcaoGrupo = 'EXISTENTE' | 'NOVO' | 'SOLITARIA';
const OPCOES_GRUPO: { valor: OpcaoGrupo; rotulo: string }[] = [
  { valor: 'EXISTENTE', rotulo: 'Grupo existente' },
  { valor: 'NOVO', rotulo: 'Novo grupo' },
  { valor: 'SOLITARIA', rotulo: 'Empresa solitária (sem grupo)' },
];

interface RespostaDoCadastro {
  rotinasAjustadas?: { rotinas: number; documentos: number } | null;
  /** D409 — só no cadastro de empresa nova */
  rotinasCriadas?: string[];
}

export function FormEmpresa({ empresa, aoFechar }: { empresa?: EmpresaInterna; aoFechar: () => void }) {
  const [f, setF] = useState({
    numero: empresa?.numero ?? '',
    razaoSocial: empresa?.razaoSocial ?? '',
    nomeFantasia: empresa?.nomeFantasia ?? '',
    cnpj: empresa ? formatarCnpj(empresa.cnpj) : '',
    regime: (empresa?.regime ?? 'SIMPLES_NACIONAL') as Regime,
    uf: empresa?.uf ?? 'MA',
    municipio: empresa?.municipio ?? 'São Luís',
    inscricaoEstadual: empresa?.inscricaoEstadual ?? '',
    inscricaoMunicipal: empresa?.inscricaoMunicipal ?? '',
    telefone: empresa?.telefone ? formatarTelefone(empresa.telefone) : '',
    ativa: empresa?.ativa ?? true,
    responsavelFiscalId: empresa?.responsavelFiscalId ?? '',
    grupoId: empresa?.grupoId ?? '',
    preferenciaEntregaTipo: (empresa?.preferenciaEntregaTipo ?? '') as PreferenciaEntrega | '',
    preferenciaEntregaValor: empresa?.preferenciaEntregaValor ? String(empresa.preferenciaEntregaValor) : '',
    preferenciaEntregaObservacao: empresa?.preferenciaEntregaObservacao ?? '',
    emailsContato: (empresa?.emailsContato ?? []).join('\n'),
    // D263 — pedir documentos ao cliente pelo portal (padrão: ligado)
    pedirDocumentosPortal: empresa?.pedirDocumentosPortal ?? true,
  });
  // D265 — mudou a opção numa empresa já cadastrada: vale para as próximas competências; a pergunta decide as rotinas em aberto
  const mudouPedido = !!empresa && f.pedirDocumentosPortal !== (empresa.pedirDocumentosPortal ?? true);
  // D353 (DN2) — "Aplicar nas rotinas abertas" muda a etapa das rotinas: a pergunta só aparece para quem mexe nelas. Hoje
  // quem edita o cadastro é só o Administrador (D601), que tem as duas permissões
  const podeAplicarAbertas = useAuth().tem('empresa.configurarRotinas');
  const perguntaAbertas = mudouPedido && podeAplicarAbertas;
  const [aplicarAbertas, setAplicarAbertas] = useState<'nao' | 'sim' | ''>('');
  // 8.4 — a lista só é enviada quando foi carregada (ficha) ou na empresa nova: editar pela lista não apaga os contatos
  const editaContatos = !empresa || Array.isArray(empresa.emailsContato);
  const equipe = useEquipe();
  const grupos = useGrupos();
  const [opcaoGrupo, setOpcaoGrupo] = useState<OpcaoGrupo>(empresa?.grupoId ? 'EXISTENTE' : 'SOLITARIA');
  const [novoGrupo, setNovoGrupo] = useState({ numero: '', nome: '' });
  // D409 — empresa nova já nasce com as rotinas da tributação; aqui se marca o que só quem cadastra sabe
  const [tributacao, setTributacao] = useState<OpcoesDaTributacao>({});
  const grupoId = opcaoGrupo === 'EXISTENTE' ? f.grupoId : '';
  const [conflito, setConflito] = useState<DadosConflito | null>(null);
  // D354 — quem passará a ver a empresa pelo grupo; guarda a saída já escolhida no conflito, para as duas irem juntas
  const [acesso, setAcesso] = useState<{ lista: AcessoPorGrupo[]; resolucao?: ResolucaoConflito } | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: ({ resolucao, confirmarAcesso }: { resolucao?: ResolucaoConflito; confirmarAcesso?: boolean }) => {
      const corpo = {
        ...f,
        numero: normalizarNumeroEmpresa(f.numero),
        nomeFantasia: f.nomeFantasia || null,
        inscricaoEstadual: f.inscricaoEstadual || null,
        inscricaoMunicipal: f.inscricaoMunicipal || null,
        telefone: normalizarTelefone(f.telefone),
        responsavelFiscalId: f.responsavelFiscalId || null,
        // D354 — "Novo grupo" manda o grupo a criar no lugar do id
        grupoId: opcaoGrupo === 'NOVO' ? undefined : grupoId || null,
        ...(opcaoGrupo === 'NOVO' ? { novoGrupo: { nome: novoGrupo.nome.trim(), numero: novoGrupo.numero ? Number(novoGrupo.numero) : null } } : {}),
        ...(confirmarAcesso ? { confirmarAcessoGrupo: true } : {}),
        preferenciaEntregaTipo: f.preferenciaEntregaTipo || null,
        preferenciaEntregaValor: f.preferenciaEntregaTipo && f.preferenciaEntregaTipo !== 'PRIMEIRO_DIA_UTIL' && f.preferenciaEntregaValor ? Number(f.preferenciaEntregaValor) : null,
        preferenciaEntregaObservacao: f.preferenciaEntregaObservacao.trim() || null,
        emailsContato: editaContatos ? f.emailsContato.split(/[;,\s]+/).filter(Boolean) : undefined,
        ...(perguntaAbertas ? { aplicarRotinasAbertas: aplicarAbertas === 'sim' } : {}),
        ...(empresa ? {} : { rotinasDaTributacao: tributacao }),
        ...corpoResolucao(resolucao),
      };
      return empresa
        ? api.patch<RespostaDoCadastro>(`/interno/empresas/${empresa.id}`, corpo)
        : api.post<RespostaDoCadastro>('/interno/empresas', corpo);
    },
    onSuccess: (r, { resolucao }) => {
      const base = empresa ? 'Empresa atualizada.' : 'Empresa cadastrada.';
      const complemento =
        resolucao?.tipo === 'MANTER'
          ? empresa
            ? ' A troca foi cancelada: o grupo continua com o fiscal atual.'
            : ' Ela segue o fiscal atual do grupo.'
          : resolucao?.tipo === 'REORGANIZAR'
            ? ' O grupo inteiro passou para o novo fiscal.'
            : resolucao?.tipo === 'EXCECAO'
              ? ' Exceção autorizada registrada.'
              : '';
      const ajuste = r?.rotinasAjustadas;
      const documentos = ajuste
        ? ajuste.documentos
          ? ` ${ajuste.documentos} documento(s) em ${ajuste.rotinas} rotina(s) em aberto ${f.pedirDocumentosPortal ? 'voltaram a ser pedidos ao cliente' : 'ficaram como "recebido fora do portal"'}.`
          : ' Nenhuma rotina em aberto precisou de ajuste.'
        : '';
      const rotinas = r?.rotinasCriadas?.length ? ` Rotinas criadas: ${r.rotinasCriadas.join(', ')}.` : empresa && empresa.regime !== f.regime ? ' A tributação mudou: confira as rotinas na aba "Rotinas e documentos".' : '';
      toast('sucesso', base + complemento + documentos + rotinas);
      qc.invalidateQueries({ queryKey: ['interno'] });
      aoFechar();
    },
    onError: (e, { resolucao }) => {
      const lista = extrairAcessoGrupo(e);
      if (lista) {
        setConflito(null);
        setAcesso({ lista, resolucao });
      } else setConflito((atual) => extrairConflito(e) ?? atual);
    },
  });
  const erroDoFormulario = m.error && !extrairConflito(m.error) && !extrairAcessoGrupo(m.error) ? mensagemErro(m.error) : null;
  const s = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: k === 'cnpj' ? mascararCnpj(e.target.value) : k === 'telefone' ? mascararTelefone(e.target.value) : e.target.value });
  const cnpjOk = cnpjValido(f.cnpj);
  const numeroNormalizado = normalizarNumeroEmpresa(f.numero);
  const numeroOk = !numeroNormalizado || REGEX_NUMERO_EMPRESA.test(numeroNormalizado);
  const telefone = normalizarTelefone(f.telefone);
  const telefoneOk = !telefone || telefoneValido(telefone);
  // O aviso só aparece com o número completo ou ao sair do campo, para não reclamar de quem ainda está digitando
  const [saiuDoTelefone, setSaiuDoTelefone] = useState(false);
  const valorPref = Number(f.preferenciaEntregaValor);
  const maxPref = f.preferenciaEntregaTipo === 'ATE_DIA' ? 31 : 60;
  const precisaValor = f.preferenciaEntregaTipo === 'ATE_DIA' || f.preferenciaEntregaTipo === 'DIAS_ANTES';
  const prefOk = !precisaValor || (Number.isInteger(valorPref) && valorPref >= 1 && valorPref <= maxPref);
  const grupoSel = (grupos.data ?? []).find((g) => g.id === grupoId);
  const respGrupo = grupoSel?.responsavelFiscal ?? null;
  const numeroGrupoOk = !novoGrupo.numero || Number(novoGrupo.numero) >= 1;
  const grupoOk = opcaoGrupo === 'SOLITARIA' || (opcaoGrupo === 'EXISTENTE' ? !!f.grupoId : novoGrupo.nome.trim().length >= 2 && numeroGrupoOk);
  const jaAutorizada = !!empresa?.responsavelExcecao && f.responsavelFiscalId === (empresa.responsavelFiscalId ?? '') && grupoId === (empresa.grupoId ?? '');
  const divergeDoGrupo = !!respGrupo && f.responsavelFiscalId !== respGrupo.id && !jaAutorizada;

  if (acesso) {
    return (
      <ModalAcessoGrupo
        acessos={acesso.lista}
        carregando={m.isPending}
        erro={erroDoFormulario}
        aoVoltar={() => {
          setAcesso(null);
          m.reset();
        }}
        aoConfirmar={() => m.mutate({ resolucao: acesso.resolucao, confirmarAcesso: true })}
      />
    );
  }
  if (conflito) {
    return (
      <ModalConflitoResponsabilidade
        conflito={conflito}
        carregando={m.isPending}
        erro={erroDoFormulario}
        complementoManter={empresa ? 'As demais alterações da ficha são salvas.' : 'A empresa nova é cadastrada com o fiscal atual do grupo.'}
        aoVoltar={() => setConflito(null)}
        aoResolver={(r) => m.mutate({ resolucao: r })}
      />
    );
  }

  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={empresa ? 'Editar empresa' : 'Nova empresa'}
      largura="lg"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={m.isPending} disabled={!cnpjOk || !f.razaoSocial || !f.municipio || !prefOk || !numeroOk || !telefoneOk || !grupoOk || (perguntaAbertas && !aplicarAbertas)} onClick={() => m.mutate({})}>
            Salvar
          </Botao>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {erroDoFormulario && <Alerta tipo="erro" className="sm:col-span-2">{erroDoFormulario}</Alerta>}
        <Campo
          rotulo="Número da empresa"
          value={f.numero}
          onChange={s('numero')}
          maxLength={20}
          inputMode="text"
          ajuda="Opcional. O número interno do escritório (ex.: 474). Não pode repetir."
          erro={!numeroOk ? MENSAGEM_NUMERO_EMPRESA : null}
          data-testid="campo-numero-empresa"
        />
        <Campo rotulo="Razão social" value={f.razaoSocial} onChange={s('razaoSocial')} obrigatorio />
        <Campo rotulo="Nome fantasia" value={f.nomeFantasia} onChange={s('nomeFantasia')} />
        <Campo rotulo="CNPJ" value={f.cnpj} onChange={s('cnpj')} erro={f.cnpj.length >= 18 && !cnpjOk ? 'CNPJ inválido' : null} obrigatorio />
        <CampoSelect
          rotulo="Regime tributário"
          value={f.regime}
          onChange={(e) => {
            s('regime')(e);
            setTributacao({});
          }}
        >
          {/* D560 — o MEI só aparece na ficha da empresa que já é MEI */}
          {regimesParaEscolher(empresa?.regime).map((r) => (
            <option key={r} value={r}>
              {ROTULO_REGIME[r]}
            </option>
          ))}
        </CampoSelect>
        <div className="grid grid-cols-3 gap-3">
          <CampoSelect rotulo="UF" value={f.uf} onChange={s('uf')}>
            {UFS.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </CampoSelect>
          <Campo rotulo="Município" value={f.municipio} onChange={s('municipio')} className="col-span-2" obrigatorio />
        </div>
        <Campo rotulo="Inscrição estadual" value={f.inscricaoEstadual} onChange={s('inscricaoEstadual')} />
        <Campo rotulo="Inscrição municipal" value={f.inscricaoMunicipal} onChange={s('inscricaoMunicipal')} />
        <Campo
          rotulo="Telefone"
          value={f.telefone}
          onChange={s('telefone')}
          onBlur={() => setSaiuDoTelefone(true)}
          type="tel"
          inputMode="tel"
          autoComplete="off"
          placeholder="(98) 98888-0000"
          ajuda="Opcional. Fixo ou celular, com DDD. Só a equipe vê."
          erro={!telefoneOk && (saiuDoTelefone || (telefone ?? '').length >= 11) ? MENSAGEM_TELEFONE : null}
          data-testid="campo-telefone-empresa"
        />
        <CampoSelect rotulo="Responsável fiscal" value={f.responsavelFiscalId} onChange={s('responsavelFiscalId')}>
          <option value="">— Sem responsável —</option>
          <OpcoesEquipe equipe={equipe.data} atual={empresa?.responsavelFiscal} />
        </CampoSelect>
        <Checkbox rotulo="Empresa ativa" checked={f.ativa} onChange={(e) => setF({ ...f, ativa: e.target.checked })} className="self-end pb-2" />
        <fieldset className="rounded-lg border border-borda p-3 sm:col-span-2" data-testid="campo-grupo">
          <legend className="px-1 text-sm font-medium text-texto">Grupo</legend>
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:gap-x-5">
            {OPCOES_GRUPO.map((o) => (
              <label key={o.valor} className="inline-flex min-h-11 items-center gap-2 text-sm text-texto">
                <input type="radio" name="opcao-grupo" checked={opcaoGrupo === o.valor} onChange={() => setOpcaoGrupo(o.valor)} />
                {o.rotulo}
              </label>
            ))}
          </div>
          {opcaoGrupo === 'EXISTENTE' && (
            <CampoSelect
              rotulo="Grupo empresarial"
              value={f.grupoId}
              onChange={(e) => {
                const g = (grupos.data ?? []).find((x) => x.id === e.target.value);
                // Empresa sem responsável que entra num grupo com responsável: sugere o responsável do grupo
                setF({ ...f, grupoId: e.target.value, responsavelFiscalId: !f.responsavelFiscalId && g?.responsavelFiscal ? g.responsavelFiscal.id : f.responsavelFiscalId });
              }}
              ajuda={respGrupo ? `Responsável do grupo: ${respGrupo.nome}` : undefined}
              className="mt-1"
            >
              <option value="">Escolha o grupo</option>
              {(grupos.data ?? []).map((g) => (
                <option key={g.id} value={g.id}>
                  {grupoPorExtenso(g)}
                </option>
              ))}
            </CampoSelect>
          )}
          {opcaoGrupo === 'NOVO' && (
            <div className="mt-1 grid gap-3 sm:grid-cols-3">
              <Campo
                rotulo="Número do grupo"
                value={novoGrupo.numero}
                onChange={(e) => setNovoGrupo({ ...novoGrupo, numero: e.target.value.replace(/\D/g, '') })}
                inputMode="numeric"
                maxLength={5}
                ajuda={novoGrupo.numero && numeroGrupoOk ? `Aparece como G${Number(novoGrupo.numero)}.` : 'Opcional. O 54 aparece como G54.'}
                erro={numeroGrupoOk ? null : MENSAGEM_NUMERO_GRUPO}
              />
              <Campo rotulo="Nome do grupo" value={novoGrupo.nome} onChange={(e) => setNovoGrupo({ ...novoGrupo, nome: e.target.value })} maxLength={120} className="sm:col-span-2" obrigatorio />
            </div>
          )}
        </fieldset>
        {!empresa && (
          <fieldset className="rounded-lg border border-borda p-3 sm:col-span-2">
            <legend className="px-1 text-sm font-medium text-texto">Rotinas da tributação</legend>
            <EscolhaDaTributacao regime={f.regime} valor={tributacao} aoMudar={setTributacao} />
          </fieldset>
        )}
        <fieldset className="rounded-lg border border-borda p-3 sm:col-span-2" data-testid="pedir-documentos-portal">
          <legend className="px-1 text-sm font-medium text-texto">Documentos do cliente</legend>
          <Checkbox
            rotulo="Pedir documentos ao cliente pelo portal"
            checked={f.pedirDocumentosPortal}
            onChange={(e) => {
              setF({ ...f, pedirDocumentosPortal: e.target.checked });
              setAplicarAbertas('');
            }}
          />
          <p className="mt-1 text-xs text-texto-secundario">
            {f.pedirDocumentosPortal
              ? 'Ligado: na abertura da competência, o cliente recebe os pedidos dos documentos exigidos e envia pelo portal.'
              : 'Desligado: as rotinas não geram pedidos ao cliente. Os documentos exigidos ficam como "recebido fora do portal" e o cliente vê direto "Escritório trabalhando". A equipe ainda pode fazer um pedido avulso.'}
          </p>
          {mudouPedido && !podeAplicarAbertas && (
            <p className="mt-2 text-xs text-texto-secundario" data-testid="aplicar-so-administrador">
              A mudança vale para as próximas competências. Aplicar nas rotinas em aberto é com o Administrador.
            </p>
          )}
          {perguntaAbertas && (
            <div className="mt-3 rounded-lg border border-atencao-borda bg-atencao-fundo p-3" role="group" aria-labelledby="pergunta-rotinas-abertas" data-testid="pergunta-rotinas-abertas">
              <p id="pergunta-rotinas-abertas" className="text-sm font-medium text-texto">
                A mudança vale para as próximas competências. E nas rotinas desta empresa que ainda não têm guia disponível?
              </p>
              <div className="mt-2 flex flex-col gap-1.5">
                <label className="inline-flex min-h-11 items-center gap-2 text-sm text-texto">
                  <input type="radio" name="aplicar-rotinas-abertas" checked={aplicarAbertas === 'sim'} onChange={() => setAplicarAbertas('sim')} />
                  {f.pedirDocumentosPortal ? 'Aplicar também nelas (o cliente volta a receber os pedidos)' : 'Aplicar também nelas (os pedidos pendentes ficam como "recebido fora do portal")'}
                </label>
                <label className="inline-flex min-h-11 items-center gap-2 text-sm text-texto">
                  <input type="radio" name="aplicar-rotinas-abertas" checked={aplicarAbertas === 'nao'} onChange={() => setAplicarAbertas('nao')} />
                  Só nas próximas competências
                </label>
              </div>
            </div>
          )}
        </fieldset>
        <fieldset className="rounded-lg border border-borda p-3 sm:col-span-2" data-testid="preferencia-entrega">
          <legend className="px-1 text-sm font-medium text-texto">Preferência de recebimento das entregas</legend>
          <p className="mb-2 text-xs text-texto-secundario">
            Uso interno: a data recomendada de entrega é a mais cedo entre a regra geral do escritório e esta preferência (a preferência pode antecipar, nunca atrasar). O cliente não vê esta data.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <CampoSelect rotulo="Preferência" value={f.preferenciaEntregaTipo} onChange={s('preferenciaEntregaTipo')}>
              <option value="">Sem preferência (regra geral)</option>
              {PREFERENCIAS_ENTREGA.map((p) => (
                <option key={p} value={p}>
                  {ROTULO_PREFERENCIA_ENTREGA[p]}
                </option>
              ))}
            </CampoSelect>
            {precisaValor && (
              <Campo
                rotulo={f.preferenciaEntregaTipo === 'ATE_DIA' ? 'Dia do mês (1 a 31)' : 'Dias antes do vencimento (1 a 60)'}
                type="number"
                min={1}
                max={maxPref}
                value={f.preferenciaEntregaValor}
                onChange={s('preferenciaEntregaValor')}
                erro={f.preferenciaEntregaValor && !prefOk ? `Informe um número de 1 a ${maxPref}.` : null}
                obrigatorio
              />
            )}
            <CampoTexto
              rotulo="Observação"
              rows={2}
              maxLength={500}
              value={f.preferenciaEntregaObservacao}
              onChange={s('preferenciaEntregaObservacao')}
              className={precisaValor ? '' : 'sm:col-span-2'}
            />
          </div>
        </fieldset>
        {editaContatos && (
          <CampoTexto
            rotulo="E-mails de contato"
            rows={2}
            value={f.emailsContato}
            onChange={s('emailsContato')}
            className="sm:col-span-2"
            data-testid="campo-emails-contato"
            placeholder="contato@empresa.com.br"
            ajuda="E-mails que a empresa usa com o escritório (um por linha ou separados por vírgula). Servem só para reconhecer o pedido de acesso do cliente: não recebem nada do portal."
          />
        )}
        {divergeDoGrupo && (
          <Alerta tipo="aviso" className="sm:col-span-2">
            O responsável escolhido é diferente do responsável do grupo ({respGrupo!.nome}). Ao salvar, você escolhe: manter o grupo com {respGrupo!.nome}, reorganizar o grupo inteiro para o novo fiscal ou continuar mesmo assim (exceção, só o Administrador).
          </Alerta>
        )}
      </div>
    </Modal>
  );
}
