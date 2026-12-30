import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Users2 } from 'lucide-react';
import type { EmpresaDaDistribuicao, RespostaDistribuicao } from '@shared/distribuicao';
import { numeroDoGrupoNaBusca, siglaGrupo } from '@shared/grupo';
import { compararEmpresas, compararGrupos } from '@shared/ordem';
import { SiglaGrupo } from '../../components/grupo';
import { ModalConflitoResponsabilidade, corpoResolucao, extrairConflito, type DadosConflito, type ResolucaoConflito } from '../../components/responsabilidade';
import { Botao, CabecalhoPagina, CampoSelect, Carregando, cx, EstadoErro, EstadoVazio, useToast } from '../../components/ui';
import { api, mensagemErro } from '../../lib/api';
import { formatarCnpj } from '../../lib/formato';

type Grupo = RespostaDistribuicao['grupos'][number];
/** Um bloco da lista: um grupo, com as empresas que passaram no filtro, ou uma empresa sem grupo */
type Bloco = { chave: string; grupo: Grupo | null; empresas: EmpresaDaDistribuicao[] };

const SEM_FISCAL = 'sem';
const quantas = (n: number) => `${n} ${n === 1 ? 'empresa' : 'empresas'}`;
const simples = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Nome, CNPJ, número da empresa ou grupo ("G54" ou o nome dele). */
function passaNaBusca(busca: string, e: EmpresaDaDistribuicao, g: Grupo | undefined): boolean {
  const texto = simples(busca.trim());
  if (!texto) return true;
  const numeroGrupo = numeroDoGrupoNaBusca(busca);
  if (numeroGrupo && g && String(g.numero) === numeroGrupo) return true;
  const digitos = /^[\d./-]+$/.test(texto) ? texto.replace(/\D/g, '') : '';
  return simples(e.razaoSocial).includes(texto) || e.numero === texto || (digitos.length >= 3 && e.cnpj.includes(digitos)) || (!!g && simples(g.nome).includes(texto));
}

/**
 * D533 — o Supervisor do fiscal distribui as empresas e os grupos entre os fiscais: marca, escolhe o fiscal e atribui.
 * O Administrador também pode (pelo endereço), mas a tela não está no menu dele.
 */
export function Distribuicao() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['interno', 'distribuicao'], queryFn: () => api.get<RespostaDistribuicao>('/interno/carteira/distribuicao') });
  const [busca, setBusca] = useState('');
  const [mostrar, setMostrar] = useState('');
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [fiscalId, setFiscalId] = useState('');
  const [conflito, setConflito] = useState<DadosConflito | null>(null);
  const cache = useQueryClient();
  const toast = useToast();

  const grupos = useMemo(() => new Map((data?.grupos ?? []).map((g) => [g.id, g])), [data]);
  const doGrupo = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const e of data?.empresas ?? []) if (e.grupoId) m.set(e.grupoId, [...(m.get(e.grupoId) ?? []), e.id]);
    return m;
  }, [data]);
  const blocos = useMemo(() => {
    const m = new Map<string, Bloco>();
    for (const e of data?.empresas ?? []) {
      const grupo = e.grupoId ? grupos.get(e.grupoId) : undefined;
      if (mostrar && (mostrar === SEM_FISCAL ? !!e.responsavel : e.responsavel?.id !== mostrar)) continue;
      if (!passaNaBusca(busca, e, grupo)) continue;
      const chave = grupo?.id ?? e.id;
      const bloco = m.get(chave) ?? { chave, grupo: grupo ?? null, empresas: [] };
      bloco.empresas.push(e);
      m.set(chave, bloco);
    }
    // D550 — os grupos primeiro e depois as empresas sem grupo, sempre na ordem do número
    return [...m.values()].sort((a, b) => (a.grupo && b.grupo ? compararGrupos(a.grupo, b.grupo) : Number(!a.grupo) - Number(!b.grupo) || compararEmpresas(a.empresas[0], b.empresas[0])));
  }, [data, grupos, busca, mostrar]);

  const marcar = (ids: string[], sim: boolean) =>
    setMarcadas((atual) => {
      const n = new Set(atual);
      for (const id of ids) if (sim) n.add(id);
      else n.delete(id);
      return n;
    });
  const abrir = (id: string) =>
    setAbertos((atual) => {
      const n = new Set(atual);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  // Com todas as empresas do grupo marcadas, vai o grupo: o responsável dele muda junto
  const gruposInteiros = [...doGrupo].filter(([, ids]) => ids.every((id) => marcadas.has(id))).map(([id]) => id);
  const atribuir = useMutation({
    mutationFn: (resolucao?: ResolucaoConflito) => {
      const nosGrupos = new Set(gruposInteiros.flatMap((id) => doGrupo.get(id)!));
      return api.post<{ empresas: number; grupos: number; mantidas: number }>('/interno/carteira/distribuir', {
        responsavelId: fiscalId,
        grupoIds: gruposInteiros,
        empresaIds: [...marcadas].filter((id) => !nosGrupos.has(id)),
        ...corpoResolucao(resolucao),
      });
    },
    onSuccess: (r) => {
      const nome = data?.fiscais.find((f) => f.id === fiscalId)?.nome ?? 'o fiscal';
      toast('sucesso', `${quantas(r.empresas)} com ${nome}.${r.mantidas ? ` ${quantas(r.mantidas)} ${r.mantidas === 1 ? 'continuou' : 'continuaram'} com o fiscal do grupo.` : ''}`);
      setMarcadas(new Set());
      setConflito(null);
      cache.invalidateQueries({ queryKey: ['interno'] });
    },
    onError: (e) => {
      const c = extrairConflito(e);
      if (c) setConflito(c);
      else if (!conflito) toast('erro', mensagemErro(e));
    },
  });

  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const semFiscal = data.empresas.filter((e) => !e.responsavel).length;
  // Além dos fiscais, quem mais responde por alguma empresa hoje (um Supervisor, por exemplo) também pode ser filtrado
  const outros = [...new Map(data.empresas.flatMap((e) => (e.responsavel && !data.fiscais.some((f) => f.id === e.responsavel!.id) ? [[e.responsavel.id, e.responsavel] as const] : []))).values()];
  const visiveis = blocos.flatMap((b) => b.empresas.map((e) => e.id));
  const marcadasNaLista = visiveis.filter((id) => marcadas.has(id)).length;
  const todasMarcadas = visiveis.length > 0 && marcadasNaLista === visiveis.length;
  return (
    <>
      <CabecalhoPagina titulo="Distribuição" subtitulo="Marque as empresas ou os grupos, escolha o fiscal e atribua. As rotinas em aberto vão junto." />
      <div className="sombra-suave sticky top-[calc(3.5rem+env(safe-area-inset-top,0px)+0.5rem)] z-20 mb-3 grid gap-2 rounded-2xl border border-borda bg-bloco p-3 sm:grid-cols-[1fr_auto] sm:items-end" data-testid="barra-distribuir">
        <CampoSelect rotulo="Fiscal" value={fiscalId} onChange={(e) => setFiscalId(e.target.value)} className="min-w-0">
          <option value="">Escolha o fiscal...</option>
          {data.fiscais.map((f) => (
            <option key={f.id} value={f.id}>
              {f.nome} ({quantas(f.empresas)})
            </option>
          ))}
        </CampoSelect>
        <Botao className="min-h-11 w-full sm:w-auto" disabled={!fiscalId || marcadas.size === 0} carregando={atribuir.isPending} onClick={() => atribuir.mutate(undefined)}>
          {marcadas.size === 0 ? 'Atribuir' : `Atribuir ${quantas(marcadas.size)}`}
        </Botao>
      </div>
      {data.fiscais.length === 0 && <p className="mb-3 text-sm text-atencao">Nenhum fiscal ativo. Adicione em Usuários.</p>}
      <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_16rem]">
        <input type="search" className="campo-input" aria-label="Buscar empresa ou grupo" placeholder="Nome, CNPJ, nº ou grupo (G54)" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <CampoSelect aria-label="Mostrar" value={mostrar} onChange={(e) => setMostrar(e.target.value)}>
          <option value="">Todas ({data.empresas.length})</option>
          <option value={SEM_FISCAL}>Sem fiscal ({semFiscal})</option>
          {data.fiscais.map((f) => (
            <option key={f.id} value={f.id}>
              {f.nome} ({f.empresas})
            </option>
          ))}
          {outros.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </CampoSelect>
      </div>
      <div className="sombra-suave overflow-hidden rounded-2xl border border-borda bg-bloco">
        {blocos.length === 0 ? (
          <EstadoVazio titulo="Nenhuma empresa encontrada" />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-borda px-4">
              <Marcar rotulo={`Marcar todas (${visiveis.length})`} marcada={todasMarcadas} parcial={!todasMarcadas && marcadasNaLista > 0} aoMudar={(sim) => marcar(visiveis, sim)}>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-texto">
                  Marcar todas ({visiveis.length})
                  <ParteMarcada marcadas={marcadasNaLista} total={visiveis.length} />
                </span>
              </Marcar>
              {marcadas.size > 0 && (
                <Botao tamanho="sm" variante="fantasma" className="min-h-11" onClick={() => setMarcadas(new Set())}>
                  Limpar ({marcadas.size})
                </Botao>
              )}
            </div>
            <ul className="divide-y divide-borda">
              {blocos.map((b) =>
                b.grupo ? (
                  <BlocoDoGrupo key={b.chave} grupo={b.grupo} empresas={b.empresas} idsDoGrupo={doGrupo.get(b.grupo.id)!} marcadas={marcadas} marcar={marcar} aberto={abertos.has(b.chave)} aoAbrir={() => abrir(b.chave)} />
                ) : (
                  <LinhaEmpresa key={b.chave} empresa={b.empresas[0]} marcada={marcadas.has(b.chave)} marcar={marcar} />
                ),
              )}
            </ul>
          </>
        )}
      </div>
      {conflito && (
        <ModalConflitoResponsabilidade
          conflito={conflito}
          carregando={atribuir.isPending}
          erro={atribuir.error && !extrairConflito(atribuir.error) ? mensagemErro(atribuir.error) : null}
          complementoManter="As outras empresas marcadas são atribuídas normalmente."
          aoVoltar={() => setConflito(null)}
          aoResolver={(r) => atribuir.mutate(r)}
        />
      )}
    </>
  );
}

/** Caixa com a linha inteira clicável (44 px); "parcial" = só uma parte do grupo está marcada. */
function Marcar({ rotulo, marcada, parcial = false, aoMudar, children, className }: { rotulo: string; marcada: boolean; parcial?: boolean; aoMudar: (sim: boolean) => void; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = parcial;
  }, [parcial]);
  return (
    <label className={cx('flex min-h-11 cursor-pointer items-center gap-3 py-2', className)}>
      <input ref={ref} type="checkbox" className="shrink-0" aria-label={rotulo} checked={marcada} onChange={(e) => aoMudar(e.target.checked)} />
      {children}
    </label>
  );
}

/**
 * D617 — "1 de 10 marcadas", ao lado da caixa com o tracinho: só uma parte está marcada. Sem o texto, o tracinho parecia
 * marcado. Com nenhuma ou com todas, não aparece.
 */
function ParteMarcada({ marcadas, total }: { marcadas: number; total: number }) {
  if (marcadas === 0 || marcadas >= total) return null;
  return (
    <span className="rounded-full bg-destaque-suave px-2 py-0.5 text-xs font-medium whitespace-nowrap text-destaque" data-testid="parte-marcada">
      {marcadas} de {total} marcadas
    </span>
  );
}

function Fiscal({ pessoa }: { pessoa: { nome: string } | null }) {
  return <span className={cx('text-sm', pessoa ? 'text-texto-secundario' : 'text-atencao')}>{pessoa?.nome ?? 'Sem fiscal'}</span>;
}

function LinhaEmpresa({ empresa: e, marcada, marcar, noGrupo }: { empresa: EmpresaDaDistribuicao; marcada: boolean; marcar: (ids: string[], sim: boolean) => void; noGrupo?: boolean }) {
  return (
    <li className={cx('px-4 hover:bg-superficie', noGrupo && 'pl-10')} data-testid="empresa-distribuicao">
      <Marcar rotulo={`Marcar ${e.razaoSocial}`} marcada={marcada} aoMudar={(sim) => marcar([e.id], sim)}>
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-0.5">
          <span className="min-w-0">
            <span className="block text-sm font-medium break-words text-texto">
              {e.numero && <span className="mr-2 text-texto-secundario tabular-nums">{e.numero}</span>}
              {e.razaoSocial}
            </span>
            <span className="text-xs whitespace-nowrap text-texto-secundario">{formatarCnpj(e.cnpj)}</span>
          </span>
          <Fiscal pessoa={e.responsavel} />
        </span>
      </Marcar>
    </li>
  );
}

function BlocoDoGrupo({ grupo, empresas, idsDoGrupo, marcadas, marcar, aberto, aoAbrir }: { grupo: Grupo; empresas: EmpresaDaDistribuicao[]; idsDoGrupo: string[]; marcadas: Set<string>; marcar: (ids: string[], sim: boolean) => void; aberto: boolean; aoAbrir: () => void }) {
  const ids = empresas.map((e) => e.id);
  const todas = ids.every((id) => marcadas.has(id));
  const total = idsDoGrupo.length;
  // Conta o grupo inteiro: com o filtro escondendo uma parte dele, marcar tudo o que aparece ainda não é o grupo todo
  const marcadasNoGrupo = idsDoGrupo.filter((id) => marcadas.has(id)).length;
  const donos = [...new Map(empresas.map((e) => [e.responsavel?.id ?? '', e.responsavel])).values()];
  return (
    <li data-testid="grupo-distribuicao">
      <div className="flex items-center gap-2 px-4 hover:bg-superficie">
        <Marcar className="min-w-0 flex-1" rotulo={`Marcar o grupo ${siglaGrupo(grupo)}`} marcada={todas} parcial={!todas && ids.some((id) => marcadas.has(id))} aoMudar={(sim) => marcar(ids, sim)}>
          <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-0.5">
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-texto">
              <Users2 className="h-4 w-4 shrink-0 text-texto-secundario" aria-hidden />
              <SiglaGrupo grupo={grupo} className="font-semibold" />
              <span className="text-texto-secundario">{empresas.length < total ? `${empresas.length} de ${quantas(total)}` : quantas(total)}</span>
              <ParteMarcada marcadas={marcadasNoGrupo} total={total} />
            </span>
            {donos.length === 1 ? <Fiscal pessoa={donos[0]} /> : <span className="text-sm text-texto-secundario">Dividido</span>}
          </span>
        </Marcar>
        <button type="button" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-texto-secundario hover:text-texto" aria-expanded={aberto} aria-label={`${aberto ? 'Fechar' : 'Abrir'} o grupo ${siglaGrupo(grupo)}`} onClick={aoAbrir} data-testid="abrir-grupo-distribuicao">
          <ChevronDown className={cx('h-4 w-4 transition-transform', aberto && 'rotate-180')} aria-hidden />
        </button>
      </div>
      {aberto && (
        <ul className="divide-y divide-borda border-t border-borda">
          {empresas.map((e) => (
            <LinhaEmpresa key={e.id} empresa={e} marcada={marcadas.has(e.id)} marcar={marcar} noGrupo />
          ))}
        </ul>
      )}
    </li>
  );
}
