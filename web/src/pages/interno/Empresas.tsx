import { Fragment, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, ChevronDown, FileUp, Plus, Users2, X } from 'lucide-react';
import { api, mensagemErro, qs } from '../../lib/api';
import { useBuscaNaUrl } from '../../lib/buscaNaUrl';
import { useAuth } from '../../auth/AuthContext';
import { cnpjValido, formatarCnpj, formatarTelefone, mascararCnpj, mascararTelefone } from '../../lib/formato';
import { useAtraso } from '../../lib/useAtraso';
import { MENSAGEM_TELEFONE, normalizarTelefone, telefoneValido } from '@shared/telefone';
import { grupoPorExtenso, siglaGrupo } from '@shared/grupo';
import { MENSAGEM_NUMERO_EMPRESA, PREFERENCIAS_ENTREGA, REGEX_NUMERO_EMPRESA, REGIMES, ROTULO_PREFERENCIA_ENTREGA, ROTULO_REGIME, UFS, normalizarNumeroEmpresa, type PreferenciaEntrega, type Regime } from '@shared/dominio';
import type { Paginado } from '../../lib/tipos';
import { Alerta, Badge, Botao, cx, CabecalhoPagina, Campo, CampoSelect, CampoTexto, Carregando, Checkbox, EstadoErro, EstadoVazio, MenuMaisAcoes, Modal, Paginacao, PainelFiltros, TabelaResponsiva, useToast } from '../../components/ui';
import { OpcoesEquipe } from '../../components/opcoesEquipe';
import { useGestao, usePerfilGestor } from '../../components/verMais';
import { BuscaEmpresas } from '../../components/busca';
import { SiglaGrupo } from '../../components/grupo';
import { FiltroResponsavel, nomeDoResponsavel, useEmpresasPorResponsavel } from '../../components/filtroResponsavel';
import { corpoResolucao, extrairConflito, ModalConflitoResponsabilidade, type DadosConflito, type ResolucaoConflito } from '../../components/responsabilidade';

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

export interface MembroEquipe {
  id: string;
  nome: string;
  email: string;
  perfilInterno: string;
}

export function useEquipe() {
  return useQuery({ queryKey: ['interno', 'equipe'], queryFn: () => api.get<MembroEquipe[]>('/interno/equipe'), staleTime: 300_000 });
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

/** Um filtro em uso: o texto do chip e como tirá-lo. */
export interface FiltroEmUso {
  chave: string;
  rotulo: string;
  limpar: () => void;
}

/**
 * "Filtros em uso" (o mesmo desenho do Painel, D268): cada filtro com ✕ e, no fim, "Limpar filtros".
 * Item 4 — usado em Empresas e na Análise de documentos.
 */
export function FiltrosEmUso({ filtros, limparTodos }: { filtros: FiltroEmUso[]; limparTodos: () => void }) {
  if (filtros.length === 0) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2" data-testid="filtros-em-uso">
      <span className="text-xs text-texto-secundario">Filtros em uso:</span>
      {filtros.map((x) => (
        <span key={x.chave} className="inline-flex items-center gap-1 rounded-md border border-borda-forte bg-superficie py-0.5 pr-0.5 pl-2.5 text-xs text-texto" data-testid="filtro-em-uso">
          {x.rotulo}
          <button type="button" className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-texto-secundario hover:bg-borda hover:text-texto" aria-label={`Remover filtro: ${x.rotulo}`} onClick={x.limpar}>
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </span>
      ))}
      <Botao tamanho="sm" variante="fantasma" onClick={limparTodos} data-testid="limpar-filtros">
        Limpar filtros
      </Botao>
    </div>
  );
}

/** Tributação vinda da URL: só os valores conhecidos (um link com valor estranho abre sem o filtro, em vez de dar erro). */
export function regimeDaUrl(valor: string | null): Regime | '' {
  return valor && (REGIMES as readonly string[]).includes(valor) ? (valor as Regime) : '';
}

export function Empresas() {
  const { tem } = useAuth();
  const veTudo = tem('carteira.visualizarTudo');
  // Item 4 — os filtros moram na URL (?regime=, ?grupoId=, ?semGrupo=, ?ativa=, ?responsavelId=, ?minhaCarteira=): um link abre a lista
  // já filtrada. D261 — "Grupo": '' = todos; SEM_GRUPO = só as sem grupo; senão, o id do grupo.
  // Situação: sem parâmetro = só as ativas (o padrão); ?ativa=false = inativas; ?ativa=todas = ativas e inativas.
  const [sp, setSp] = useSearchParams();
  const regime = regimeDaUrl(sp.get('regime'));
  const grupo = sp.get('semGrupo') === 'true' ? SEM_GRUPO : (sp.get('grupoId') ?? '');
  const ativaUrl = sp.get('ativa');
  const ativa = ativaUrl === 'false' ? 'false' : ativaUrl === 'todas' || ativaUrl === '' ? 'todas' : 'true';
  // D252: o Fiscal já vê só a carteira dele; o Gestor não tem carteira própria (D324): o filtro é do Administrador
  const temCarteira = veTudo && tem('rotina.alterarStatus');
  const minhaCarteira = temCarteira && sp.get('minhaCarteira') === 'true';
  // D317 — um responsável ou "sem" (empresas sem responsável fiscal)
  const responsavelId = veTudo ? (sp.get('responsavelId') ?? '') : '';
  // A busca filtra a cada tecla; na gestão ela também fica na URL (D302)
  const gestao = useGestao();
  const gestor = usePerfilGestor();
  const [busca, setBusca] = useBuscaNaUrl(gestao);
  // "Agrupar por grupo" vem ligado; a escolha fica salva neste navegador
  const [agrupar, setAgrupar] = useState(() => localStorage.getItem(CHAVE_AGRUPAR) !== 'nao');
  // D313 — a consulta espera a pessoa parar de digitar
  const buscaFeita = useAtraso(busca);
  const f = { busca: buscaFeita, regime, ativa, grupo, responsavelId, minhaCarteira, agrupar };
  const [pagina, setPagina] = useState(1);
  const [nova, setNova] = useState(false);
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [redistribuir, setRedistribuir] = useState(false);
  const podeRedistribuir = tem('carteira.redistribuir');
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
          agrupar,
          pagina,
          porPagina: 25,
        })}`,
      ),
  });
  const agrupada = agrupar && !!data?.grupos;
  // Colunas da tabela (para o cabeçalho do grupo ocupar a linha inteira)
  const colunas = (podeRedistribuir ? 1 : 0) + (agrupada ? 9 : 10);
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
  ];
  const limparFiltros = () => {
    mudarBusca('');
    definir({ busca: '', regime: '', grupoId: '', semGrupo: '', ativa: '', responsavelId: '', minhaCarteira: '' });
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
      {REGIMES.map((r) => (
        <option key={r} value={r}>
          {ROTULO_REGIME[r]}
        </option>
      ))}
    </CampoSelect>
  );
  const caixaAgrupar = (
    <Checkbox
      rotulo="Agrupar por grupo"
      checked={agrupar}
      onChange={(e) => {
        localStorage.setItem(CHAVE_AGRUPAR, e.target.checked ? 'sim' : 'nao');
        setAgrupar(e.target.checked);
        setPagina(1);
      }}
      className={gestao ? undefined : 'sm:ml-2'}
      data-testid="agrupar-por-grupo"
    />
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
                // D302 — para o Administrador, "Importar planilha" já está em Importar › Empresas; o Gestor não tem esse menu (D323)
                ...((!gestao || gestor) && tem('empresa.gerenciar') && tem('empresa.importar') ? [{ rotulo: 'Importar planilha', icone: <FileUp className="h-4 w-4" />, para: '/interno/importar?aba=empresas' }] : []),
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
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-destaque/40 bg-destaque-suave px-4 py-2 text-sm">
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
      <PainelFiltros
        ativos={(gestao ? filtrosEmUso.filter((x) => !['busca', 'grupo', 'regime', 'responsavelId'].includes(x.chave)) : filtrosEmUso).length}
        className="mb-3"
        sempreRecolhivel
        chaveArmazenamento={CHAVE_FILTROS}
        rotulo={gestao ? 'Mais filtros' : undefined}
        botaoDepois={gestao}
        aoLadoDoBotao={
          <>
            <BuscaEmpresas
              className={cx('w-full', gestao ? 'sm:w-72' : 'sm:w-96')}
              placeholder="Nome, CNPJ, nº ou grupo (G54)"
              valor={busca}
              aoMudar={mudarBusca}
              // Aqui o grupo tem filtro próprio: a sugestão "G54" escolhe o filtro em vez de virar texto
              aoEscolherGrupo={(id) => {
                setBusca('');
                definir({ busca: '', grupoId: id, semGrupo: '' });
              }}
            />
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
        </div>
        {/* D252/D324: o Fiscal já vê só a carteira dele, e o Gestor não tem carteira; o filtro é do Administrador */}
        {temCarteira && (
          <div className="mb-3">
            <Checkbox rotulo="Somente minha carteira" checked={minhaCarteira} onChange={(e) => definir({ minhaCarteira: e.target.checked ? 'true' : '' })} />
          </div>
        )}
      </PainelFiltros>
      <FiltrosEmUso filtros={filtrosEmUso} limparTodos={limparFiltros} />
      {gestao && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          {caixaAgrupar}
          {data && <span className="text-sm text-texto-secundario">{data.total} empresa(s)</span>}
        </div>
      )}
      <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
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
        ) : gestao ? (
          <>
            <TabelaGestao
              itens={data!.itens}
              grupos={agrupada ? data!.grupos! : null}
              continuacao={pagina > 1}
              selecao={podeRedistribuir ? { selecionadas, alternar, todasDaPagina, alternarTodas: alternarPagina } : null}
            />
            <Paginacao pagina={pagina} porPagina={25} total={data!.total} aoMudar={setPagina} />
          </>
        ) : (
          <>
            <TabelaResponsiva cabecalhoFixo>
              <table className="tabela">
                <thead>
                  <tr>
                    {podeRedistribuir && (
                      <th className="w-8">
                        <input
                          type="checkbox"
                          aria-label="Selecionar todas desta página"
                          checked={todasDaPagina}
                          onChange={alternarPagina}
                        />
                      </th>
                    )}
                    <th data-rotulo="Número">Nº</th>
                    <th>Empresa</th>
                    <th>CNPJ</th>
                    <th>Regime</th>
                    <th data-rotulo="Inscrição estadual">Insc. estadual</th>
                    <th data-rotulo="Inscrição municipal">Insc. municipal</th>
                    <th>Local</th>
                    <th>Responsável</th>
                    {!agrupada && <th>Grupo</th>}
                    <th>Usuários</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {data!.itens.map((e, i) => {
                    const anterior = data!.itens[i - 1];
                    const grupo = agrupada && (i === 0 || anterior.grupoId !== e.grupoId) ? data!.grupos!.find((g) => g.id === e.grupoId) : undefined;
                    return (
                      <Fragment key={e.id}>
                        {grupo && <CabecalhoGrupo grupo={grupo} colunas={colunas} continuacao={i === 0 && pagina > 1} />}
                        <tr>
                          {podeRedistribuir && (
                            <td>
                              <input type="checkbox" aria-label={`Selecionar ${e.razaoSocial}`} checked={selecionadas.has(e.id)} onChange={() => alternar(e.id)} />
                            </td>
                          )}
                          <td className="font-mono text-xs whitespace-nowrap" data-testid="numero-empresa">
                            {e.numero ?? <span className="font-sans text-texto-terciario">—</span>}
                          </td>
                          <td>
                            <Link to={`/interno/empresas/${e.id}`} className="link">
                              {e.razaoSocial}
                            </Link>
                            {e.nomeFantasia && <p className="text-xs text-texto-secundario">{e.nomeFantasia}</p>}
                            {/* Celular: IE e IM numa segunda linha, embaixo da razão social (sem rolagem lateral) */}
                            <p className="text-xs sm:hidden" data-testid="inscricoes-empresa-celular">
                              <Inscricao sigla="IE" titulo="Inscrição estadual" valor={e.inscricaoEstadual} /> · <Inscricao sigla="IM" titulo="Inscrição municipal" valor={e.inscricaoMunicipal} />
                            </p>
                            {!e.ativa && <Badge cor="cinza">Inativa</Badge>}
                          </td>
                          <td className="dado-empresa whitespace-nowrap">{formatarCnpj(e.cnpj)}</td>
                          <td className="dado-empresa whitespace-nowrap">{ROTULO_REGIME[e.regime] ?? e.regime}</td>
                          <td className="so-tabela font-mono text-xs whitespace-nowrap" data-testid="ie-empresa">
                            {e.inscricaoEstadual ?? <span className="font-sans text-texto-terciario">—</span>}
                          </td>
                          <td className="so-tabela font-mono text-xs whitespace-nowrap" data-testid="im-empresa">
                            {e.inscricaoMunicipal ?? <span className="font-sans text-texto-terciario">—</span>}
                          </td>
                          <td className="whitespace-nowrap">
                            {e.municipio}/{e.uf}
                          </td>
                          <td>
                            {e.responsavelFiscal?.nome ?? <span className="text-texto-terciario">—</span>}
                            {e.responsavelExcecao && (
                              <Badge cor="ambar" className="ml-1" titulo={e.responsavelExcecaoMotivo ?? undefined}>
                                Exceção
                              </Badge>
                            )}
                          </td>
                          {!agrupada && <td>{e.grupo ? <SiglaGrupo grupo={e.grupo} /> : <span className="text-texto-terciario">—</span>}</td>}
                          <td className="text-center">{e._count?.vinculos ?? 0}</td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </TabelaResponsiva>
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
            setRedistribuir(false);
          }}
        />
      )}
    </>
  );
}

interface SelecaoEmpresas {
  selecionadas: Set<string>;
  alternar: (id: string) => void;
  todasDaPagina: boolean;
  alternarTodas: () => void;
}

/**
 * D302 — lista de empresas da gestão: só Nº, Empresa (com o CNPJ embaixo), Tributação, Responsável e, sem agrupar, Grupo.
 * Inscrições, local, nome fantasia e quantidade de usuários ficam no detalhe da linha ("Mais dados"). No celular, cada
 * empresa é um cartão curto.
 */
function TabelaGestao({ itens, grupos, continuacao, selecao }: { itens: EmpresaInterna[]; grupos: GrupoDaLista[] | null; continuacao: boolean; selecao: SelecaoEmpresas | null }) {
  const [detalhes, setDetalhes] = useState<Set<string>>(new Set());
  const colunas = 5 + (selecao ? 1 : 0) + (grupos ? 0 : 1);
  const alternarDetalhe = (id: string) =>
    setDetalhes((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  return (
    <TabelaResponsiva cabecalhoFixo>
      <table className="tabela" data-testid="tabela-empresas">
        <thead>
          <tr>
            {selecao && (
              <th className="w-8">
                <input type="checkbox" aria-label="Selecionar todas desta página" checked={selecao.todasDaPagina} onChange={selecao.alternarTodas} />
              </th>
            )}
            <th data-rotulo="">Nº</th>
            <th data-rotulo="">Empresa</th>
            <th>Tributação</th>
            <th>Responsável</th>
            {!grupos && <th>Grupo</th>}
            <th data-rotulo="" className="w-20 text-center">
              Detalhe
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {itens.map((e, i) => {
            const grupo = grupos && (i === 0 || itens[i - 1].grupoId !== e.grupoId) ? grupos.find((g) => g.id === e.grupoId) : undefined;
            const aberto = detalhes.has(e.id);
            return (
              <Fragment key={e.id}>
                {grupo && <CabecalhoGrupo grupo={grupo} colunas={colunas} continuacao={i === 0 && continuacao} />}
                <tr className="linha-compacta">
                  {selecao && (
                    <td>
                      <input type="checkbox" aria-label={`Selecionar ${e.razaoSocial}`} checked={selecao.selecionadas.has(e.id)} onChange={() => selecao.alternar(e.id)} />
                    </td>
                  )}
                  <td className="font-mono text-xs whitespace-nowrap" data-testid="numero-empresa">
                    {e.numero ?? <span className="font-sans text-texto-terciario">—</span>}
                  </td>
                  <td className="linha-compacta-nome">
                    <Link to={`/interno/empresas/${e.id}`} className="link">
                      {e.razaoSocial}
                    </Link>
                    {!e.ativa && (
                      <Badge cor="cinza" className="ml-2">
                        Inativa
                      </Badge>
                    )}
                    <p className="dado-empresa text-xs whitespace-nowrap">{formatarCnpj(e.cnpj)}</p>
                  </td>
                  <td className="whitespace-nowrap">{ROTULO_REGIME[e.regime] ?? e.regime}</td>
                  <td>
                    {e.responsavelFiscal?.nome ?? <span className="text-texto-terciario">Sem responsável</span>}
                    {e.responsavelExcecao && (
                      <Badge cor="ambar" className="ml-1" titulo={e.responsavelExcecaoMotivo ?? undefined}>
                        Exceção
                      </Badge>
                    )}
                  </td>
                  {!grupos && <td>{e.grupo ? <SiglaGrupo grupo={e.grupo} /> : <span className="text-texto-terciario">Sem grupo</span>}</td>}
                  <td className="linha-compacta-acao text-center">
                    <button
                      type="button"
                      onClick={() => alternarDetalhe(e.id)}
                      aria-expanded={aberto}
                      aria-label={`Mais dados de ${e.razaoSocial}`}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-medium whitespace-nowrap text-destaque hover:bg-destaque-suave sm:min-h-9"
                      data-testid="mais-dados-empresa"
                    >
                      <span className="sm:hidden">Mais dados</span>
                      <ChevronDown className={cx('h-4 w-4 transition-transform duration-150', aberto && 'rotate-180')} aria-hidden />
                    </button>
                  </td>
                </tr>
                {aberto && (
                  <tr className="bg-superficie-elevada hover:bg-superficie-elevada" data-testid="detalhe-empresa">
                    <td colSpan={colunas}>
                      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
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
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </TabelaResponsiva>
  );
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

/** "IE 123.456.789" — "—" quando a inscrição não foi informada. */
function Inscricao({ sigla, titulo, valor }: { sigla: string; titulo: string; valor: string | null }) {
  return (
    <span className="whitespace-nowrap">
      <abbr title={titulo} className="text-texto-secundario no-underline">
        {sigla}
      </abbr>{' '}
      {valor ? <span className="font-mono text-texto">{valor}</span> : <span className="text-texto-terciario">—</span>}
    </span>
  );
}

/** Linha de cabeçalho do grupo na lista agrupada: nome e quantidade de empresas (do filtro atual). */
function CabecalhoGrupo({ grupo, colunas, continuacao }: { grupo: GrupoDaLista; colunas: number; continuacao: boolean }) {
  return (
    <tr className="bg-superficie-elevada hover:bg-superficie-elevada" data-testid="cabecalho-grupo">
      <td colSpan={colunas}>
        <span className="flex flex-wrap items-center gap-2 text-sm text-texto">
          <Users2 className="h-4 w-4 text-texto-secundario" aria-hidden />
          {grupo.id ? (
            <SiglaGrupo grupo={grupo} para={`/interno/grupos/${grupo.id}`} className="font-semibold" testid="nome-grupo" />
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
      </td>
    </tr>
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
  const [aplicarAbertas, setAplicarAbertas] = useState<'nao' | 'sim' | ''>('');
  // 8.4 — a lista só é enviada quando foi carregada (ficha) ou na empresa nova: editar pela lista não apaga os contatos
  const editaContatos = !empresa || Array.isArray(empresa.emailsContato);
  const equipe = useEquipe();
  const grupos = useGrupos();
  const [conflito, setConflito] = useState<DadosConflito | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: (resolucao?: ResolucaoConflito) => {
      const corpo = {
        ...f,
        numero: normalizarNumeroEmpresa(f.numero),
        nomeFantasia: f.nomeFantasia || null,
        inscricaoEstadual: f.inscricaoEstadual || null,
        inscricaoMunicipal: f.inscricaoMunicipal || null,
        telefone: normalizarTelefone(f.telefone),
        responsavelFiscalId: f.responsavelFiscalId || null,
        grupoId: f.grupoId || null,
        preferenciaEntregaTipo: f.preferenciaEntregaTipo || null,
        preferenciaEntregaValor: f.preferenciaEntregaTipo && f.preferenciaEntregaTipo !== 'PRIMEIRO_DIA_UTIL' && f.preferenciaEntregaValor ? Number(f.preferenciaEntregaValor) : null,
        preferenciaEntregaObservacao: f.preferenciaEntregaObservacao.trim() || null,
        emailsContato: editaContatos ? f.emailsContato.split(/[;,\s]+/).filter(Boolean) : undefined,
        ...(mudouPedido ? { aplicarRotinasAbertas: aplicarAbertas === 'sim' } : {}),
        ...corpoResolucao(resolucao),
      };
      return empresa
        ? api.patch<{ rotinasAjustadas?: { rotinas: number; documentos: number } | null }>(`/interno/empresas/${empresa.id}`, corpo)
        : api.post<{ rotinasAjustadas?: { rotinas: number; documentos: number } | null }>('/interno/empresas', corpo);
    },
    onSuccess: (r, resolucao) => {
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
      toast('sucesso', base + complemento + documentos);
      qc.invalidateQueries({ queryKey: ['interno'] });
      aoFechar();
    },
    onError: (e) => setConflito((atual) => extrairConflito(e) ?? atual),
  });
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
  const grupoSel = (grupos.data ?? []).find((g) => g.id === f.grupoId);
  const respGrupo = grupoSel?.responsavelFiscal ?? null;
  const jaAutorizada = !!empresa?.responsavelExcecao && f.responsavelFiscalId === (empresa.responsavelFiscalId ?? '') && f.grupoId === (empresa.grupoId ?? '');
  const divergeDoGrupo = !!respGrupo && f.responsavelFiscalId !== respGrupo.id && !jaAutorizada;

  if (conflito) {
    return (
      <ModalConflitoResponsabilidade
        conflito={conflito}
        carregando={m.isPending}
        erro={m.error && !extrairConflito(m.error) ? mensagemErro(m.error) : null}
        complementoManter={empresa ? 'As demais alterações da ficha são salvas.' : 'A empresa nova é cadastrada com o fiscal atual do grupo.'}
        aoVoltar={() => setConflito(null)}
        aoResolver={(r) => m.mutate(r)}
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
          <Botao carregando={m.isPending} disabled={!cnpjOk || !f.razaoSocial || !f.municipio || !prefOk || !numeroOk || !telefoneOk || (mudouPedido && !aplicarAbertas)} onClick={() => m.mutate(undefined)}>
            Salvar
          </Botao>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {m.error && !extrairConflito(m.error) && <Alerta tipo="erro" className="sm:col-span-2">{mensagemErro(m.error)}</Alerta>}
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
        <CampoSelect rotulo="Regime tributário" value={f.regime} onChange={s('regime')}>
          {REGIMES.map((r) => (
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
        <CampoSelect
          rotulo="Grupo empresarial"
          value={f.grupoId}
          onChange={(e) => {
            const g = (grupos.data ?? []).find((x) => x.id === e.target.value);
            // Empresa sem responsável que entra num grupo com responsável: sugere o responsável do grupo
            setF({ ...f, grupoId: e.target.value, responsavelFiscalId: !f.responsavelFiscalId && g?.responsavelFiscal ? g.responsavelFiscal.id : f.responsavelFiscalId });
          }}
          ajuda={respGrupo ? `Responsável do grupo: ${respGrupo.nome}` : undefined}
        >
          <option value="">— Nenhum —</option>
          {(grupos.data ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {grupoPorExtenso(g)}
            </option>
          ))}
        </CampoSelect>
        <Checkbox rotulo="Empresa ativa" checked={f.ativa} onChange={(e) => setF({ ...f, ativa: e.target.checked })} />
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
          {mudouPedido && (
            <div className="mt-3 rounded-lg border border-atencao-borda bg-atencao-fundo p-3" role="group" aria-labelledby="pergunta-rotinas-abertas" data-testid="pergunta-rotinas-abertas">
              <p id="pergunta-rotinas-abertas" className="text-sm font-medium text-texto">
                A mudança vale para as próximas competências. E nas rotinas desta empresa que ainda não foram concluídas?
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
