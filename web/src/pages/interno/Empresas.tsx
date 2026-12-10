import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, FileUp, Plus, Search, Users2 } from 'lucide-react';
import { api, mensagemErro, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { cnpjValido, formatarCnpj, mascararCnpj } from '../../lib/formato';
import { MENSAGEM_NUMERO_EMPRESA, PREFERENCIAS_ENTREGA, REGEX_NUMERO_EMPRESA, REGIMES, ROTULO_PREFERENCIA_ENTREGA, ROTULO_REGIME, UFS, normalizarNumeroEmpresa, type PreferenciaEntrega, type Regime } from '@shared/dominio';
import type { Paginado } from '../../lib/tipos';
import { Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, CampoTexto, Carregando, Checkbox, EstadoErro, EstadoVazio, MenuMaisAcoes, Modal, Paginacao, TabelaResponsiva, useToast } from '../../components/ui';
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
  ativa: boolean;
  grupoId: string | null;
  responsavelFiscalId: string | null;
  grupo: { id: string; nome: string; responsavelFiscal?: { id: string; nome: string } | null } | null;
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
  total: number;
}

const CHAVE_AGRUPAR = 'gcf:empresas:agrupar';
const SEM_GRUPO = 'SEM_GRUPO';

export function Empresas() {
  const { tem } = useAuth();
  // "Agrupar por grupo" vem ligado; a escolha fica salva neste navegador
  // D261 — filtro "Grupo": '' = todos; SEM_GRUPO = só as sem grupo; senão, o id do grupo
  const [f, setF] = useState(() => ({ busca: '', regime: '', ativa: 'true', grupo: '', minhaCarteira: false, agrupar: localStorage.getItem(CHAVE_AGRUPAR) !== 'nao' }));
  const [pagina, setPagina] = useState(1);
  const [nova, setNova] = useState(false);
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [redistribuir, setRedistribuir] = useState(false);
  const podeRedistribuir = tem('carteira.redistribuir');
  const grupos = useGrupos();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'empresas', f, pagina],
    queryFn: () => {
      const { grupo, ...resto } = f;
      return api.get<Paginado<EmpresaInterna> & { grupos?: GrupoDaLista[] }>(
        `/interno/empresas${qs({ ...resto, grupoId: grupo && grupo !== SEM_GRUPO ? grupo : '', semGrupo: grupo === SEM_GRUPO ? 'true' : '', pagina, porPagina: 25 })}`,
      );
    },
  });
  const agrupada = f.agrupar && !!data?.grupos;
  // Colunas da tabela (para o cabeçalho do grupo ocupar a linha inteira)
  const colunas = (podeRedistribuir ? 1 : 0) + (agrupada ? 9 : 10);
  const set = (k: keyof typeof f, v: string | boolean) => {
    setF({ ...f, [k]: v });
    setPagina(1);
  };
  const alternar = (id: string) =>
    setSelecionadas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const todasDaPagina = (data?.itens ?? []).every((e) => selecionadas.has(e.id)) && (data?.itens.length ?? 0) > 0;

  return (
    <>
      <CabecalhoPagina
        titulo="Empresas"
        subtitulo={data ? `${data.total} empresa(s)` : undefined}
        acoes={
          <>
            {/* Ações secundárias: no celular, agrupadas em "Mais ações" */}
            <MenuMaisAcoes
              soNoCelular
              acoes={[
                { rotulo: 'Grupos empresariais', icone: <Users2 className="h-4 w-4" />, para: '/interno/grupos' },
                ...(tem('empresa.gerenciar') && tem('empresa.importar') ? [{ rotulo: 'Importar planilha', icone: <FileUp className="h-4 w-4" />, para: '/interno/importar?aba=empresas' }] : []),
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
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-texto-terciario" />
          <input className="campo-input pl-9" placeholder="Número, razão social, fantasia ou CNPJ" aria-label="Buscar empresa" value={f.busca} onChange={(e) => set('busca', e.target.value)} />
        </div>
        <CampoSelect aria-label="Grupo" value={f.grupo} onChange={(e) => set('grupo', e.target.value)} className="w-56">
          <option value="">Todos os grupos</option>
          {(grupos.data ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {g.nome}
            </option>
          ))}
          <option value={SEM_GRUPO}>Sem grupo</option>
        </CampoSelect>
        <CampoSelect aria-label="Regime" value={f.regime} onChange={(e) => set('regime', e.target.value)} className="w-48">
          <option value="">Todos os regimes</option>
          {REGIMES.map((r) => (
            <option key={r} value={r}>
              {ROTULO_REGIME[r]}
            </option>
          ))}
        </CampoSelect>
        <CampoSelect aria-label="Situação" value={f.ativa} onChange={(e) => set('ativa', e.target.value)} className="w-36">
          <option value="true">Ativas</option>
          <option value="false">Inativas</option>
          <option value="">Todas</option>
        </CampoSelect>
        {/* D252: o Fiscal já vê só a carteira dele; o filtro é de Gestor e Administrador */}
        {tem('carteira.visualizarTudo') && <Checkbox rotulo="Somente minha carteira" checked={f.minhaCarteira} onChange={(e) => set('minhaCarteira', e.target.checked)} className="pb-2" />}
        <Checkbox
          rotulo="Agrupar por grupo"
          checked={f.agrupar}
          onChange={(e) => {
            localStorage.setItem(CHAVE_AGRUPAR, e.target.checked ? 'sim' : 'nao');
            set('agrupar', e.target.checked);
          }}
          className="pb-2"
          data-testid="agrupar-por-grupo"
        />
      </div>
      <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : data!.itens.length === 0 ? (
          <EstadoVazio icone={<Building2 className="h-10 w-10" />} titulo="Nenhuma empresa encontrada" descricao="Cadastre empresas individualmente ou importe uma planilha com a carteira." />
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
                          onChange={() =>
                            setSelecionadas((s) => {
                              const n = new Set(s);
                              for (const e of data!.itens) {
                                if (todasDaPagina) n.delete(e.id);
                                else n.add(e.id);
                              }
                              return n;
                            })
                          }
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
                          {!agrupada && <td>{e.grupo?.nome ?? <span className="text-texto-terciario">—</span>}</td>}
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
            <Link to={`/interno/grupos/${grupo.id}`} className="link" data-testid="nome-grupo">
              {grupo.nome}
            </Link>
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
          {(equipe.data ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.nome}
            </option>
          ))}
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
  const s = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: k === 'cnpj' ? mascararCnpj(e.target.value) : e.target.value });
  const cnpjOk = cnpjValido(f.cnpj);
  const numeroNormalizado = normalizarNumeroEmpresa(f.numero);
  const numeroOk = !numeroNormalizado || REGEX_NUMERO_EMPRESA.test(numeroNormalizado);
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
          <Botao carregando={m.isPending} disabled={!cnpjOk || !f.razaoSocial || !f.municipio || !prefOk || !numeroOk || (mudouPedido && !aplicarAbertas)} onClick={() => m.mutate(undefined)}>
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
        <CampoSelect rotulo="Responsável fiscal" value={f.responsavelFiscalId} onChange={s('responsavelFiscalId')}>
          <option value="">— Sem responsável —</option>
          {(equipe.data ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.nome}
            </option>
          ))}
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
              {g.nome}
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
