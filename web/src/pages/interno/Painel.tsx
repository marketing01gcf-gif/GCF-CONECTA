import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlarmClock, Building2, CheckCircle2, ClipboardCheck, FileSearch, FileUp, FolderInput, Hourglass, PackageCheck, Scale, Search, Send, X } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { DESCRICAO_RECONCILIACAO, FILTROS_RECONCILIACAO, REGIMES, ROTULO_RECONCILIACAO, ROTULO_REGIME, ROTULO_STATUS_ROTINA, type FiltroReconciliacao, type Regime, type StatusRotina } from '@shared/dominio';
import type { LinhaPainel, TipoRotina } from '../../lib/tiposRotinas';
import { useCompetencias, chave } from '../../lib/competencias';
import { Botao, CabecalhoPagina, Carregando, Checkbox, EstadoErro, EstadoVazio, Paginacao, TabelaResponsiva, Dica, PainelFiltros } from '../../components/ui';
import { ModalDisponibilizarLote } from '../../components/entregas';
import { CelulasRotinaSimples, ListaPorEmpresa } from '../../components/listaPorEmpresa';
import { CartaoResumo } from '../cliente/Dashboard';
import { useEquipe } from './Empresas';

interface RespostaPainel {
  competencia: { id: string; ano: number; mes: number; rotulo: string } | null;
  resumo: { empresas: number; rotinas: number; porStatus: Record<string, number>; atrasadasCliente: number; atrasadasInterno: number; novosArquivos: number; prontosParaEnvio: number; documentoNaoLocalizado: number; comDivergencia: number; proximasDaRecomendada: number; semMovimento?: number; mesesSemMovimento?: number } | null;
  itens: LinhaPainel[];
  total: number;
  /** Só no painel agrupado */
  totalEmpresas?: number;
}

const CHAVE_AGRUPAR = 'gcf:painel:agrupar';
/** D266 — painel de filtros aberto ou fechado (começa fechado) */
const CHAVE_FILTROS = 'gcf:painel:filtros';

const PARAMS = ['competencia', 'tipoRotinaId', 'status', 'responsavelId', 'regime', 'minhaCarteira', 'novosArquivos', 'prazoDias', 'atrasadas', 'aguardandoCliente', 'prontoParaEnvio', 'documentoNaoLocalizado', 'comDivergencia', 'proximasDaRecomendada', 'reconciliacao', 'semMovimento', 'busca', 'ordenar'] as const;

export function Painel() {
  const [sp, setSp] = useSearchParams();
  const [pagina, setPagina] = useState(1);
  const { tem, sessao } = useAuth();
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [disponibilizar, setDisponibilizar] = useState(false);
  const podeDisponibilizar = tem('entrega.publicar');
  const f = Object.fromEntries(PARAMS.map((k) => [k, sp.get(k) ?? ''])) as Record<(typeof PARAMS)[number], string>;
  // D252: o Fiscal vê SÓ a própria carteira (o servidor garante) e não tem os filtros "Responsável" nem "Minha carteira".
  // Administrador e Gestor veem tudo e podem restringir à carteira deles.
  const veTudo = tem('carteira.visualizarTudo');
  const minhaCarteira = veTudo && f.minhaCarteira === 'true';
  const competencias = useCompetencias();
  const equipe = useEquipe();
  const tipos = useQuery({ queryKey: ['interno', 'tipos-rotina'], queryFn: () => api.get<TipoRotina[]>('/interno/tipos-rotina'), staleTime: 300_000 });

  // Agrupar por empresa (ligado por padrão; a escolha fica salva neste navegador). Agrupado, a página conta empresas.
  const [agrupar, setAgrupar] = useState(() => localStorage.getItem(CHAVE_AGRUPAR) !== 'nao');
  const porPagina = agrupar ? 20 : 30;
  // O Fiscal não vê a coluna "Responsável" (a carteira é dele); Gestor e Administrador continuam vendo
  const mostrarResponsavel = sessao?.usuario.perfilInterno !== 'FISCAL';

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['interno', 'painel', f, minhaCarteira, pagina, agrupar],
    queryFn: () => api.get<RespostaPainel>(`/interno/painel${qs({ ...f, minhaCarteira: minhaCarteira ? 'true' : '', agrupar: agrupar ? 'true' : '', pagina, porPagina })}`),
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
  const caixaSelecionarPagina = (
    <input
      type="checkbox"
      aria-label="Selecionar as rotinas desta página com documento pronto"
      checked={prontas.length > 0 && prontas.every((l) => selecionadas.has(l.id))}
      onChange={(e) =>
        setSelecionadas((atual) => {
          const n = new Set(atual);
          for (const l of prontas) {
            if (e.target.checked) n.add(l.id);
            else n.delete(l.id);
          }
          return n;
        })
      }
    />
  );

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

  // D268 — filtros em uso: a contagem do botão "Filtros" e a linha "Filtros em uso" (cada um removível). Vale também
  // para os parâmetros de links antigos que não têm mais controle no painel (ex.: ?aguardandoCliente=true, ?status=...).
  // A reconciliação tem a faixa própria (abaixo).
  type Param = (typeof PARAMS)[number];
  const nomeRotina = (tipos.data ?? []).find((t) => t.id === f.tipoRotinaId)?.nome ?? 'a escolhida';
  const nomeResponsavel = (equipe.data ?? []).find((u) => u.id === f.responsavelId)?.nome ?? 'o escolhido';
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
    ...ligado('comDivergencia', 'Com divergência'),
    ...ligado('proximasDaRecomendada', 'Perto da data recomendada'),
    ...ligado('semMovimento', 'Sem movimento'),
    ...comValor('prazoDias', `Prazo nos próximos ${f.prazoDias} dia(s)`),
  ];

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

      {/* D267 — 10 cartões = os atalhos de situação (cada status tem o seu; o filtro "Status" saiu por repetir os cartões).
          2 por linha no celular, 3 no tablet/notebook pequeno, 5 do notebook em diante. */}
      {r && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" data-testid="cartoes-painel">
          <CartaoResumo rotulo="Empresas" valor={r.empresas} icone={<Building2 />} cor="marca" ativo={!f.status && !f.atrasadas && !f.aguardandoCliente && !f.novosArquivos && !f.prontoParaEnvio && !f.reconciliacao} aoClicar={() => filtroRapido({})} ajuda="Total de empresas com rotinas na competência (limpa os filtros de situação)" />
          <CartaoResumo rotulo="Docs pendentes" valor={ps.AGUARDANDO_CLIENTE ?? 0} icone={<FileUp />} cor="ambar" ativo={ativo({ status: 'AGUARDANDO_CLIENTE' }) || f.aguardandoCliente === 'true'} aoClicar={() => filtroRapido({ status: 'AGUARDANDO_CLIENTE' })} ajuda="Aguardando documentos do cliente" />
          <CartaoResumo rotulo="Novos arquivos" valor={r.novosArquivos} icone={<FileSearch />} cor="azul" ativo={ativo({ novosArquivos: 'true' })} aoClicar={() => filtroRapido({ novosArquivos: 'true' })} ajuda="Arquivo do cliente esperando a análise da equipe" />
          <CartaoResumo rotulo="Docs em análise" valor={ps.DOCUMENTOS_EM_ANALISE ?? 0} icone={<ClipboardCheck />} cor="azul" ativo={ativo({ status: 'DOCUMENTOS_EM_ANALISE' })} aoClicar={() => filtroRapido({ status: 'DOCUMENTOS_EM_ANALISE' })} />
          <CartaoResumo rotulo="Em apuração" valor={ps.EM_ANDAMENTO ?? 0} icone={<Hourglass />} cor="indigo" ativo={ativo({ status: 'EM_ANDAMENTO' })} aoClicar={() => filtroRapido({ status: 'EM_ANDAMENTO' })} />
          <CartaoResumo rotulo="Programadas" valor={ps.PROGRAMADO ?? 0} icone={<FolderInput />} cor="cinza" ativo={ativo({ status: 'PROGRAMADO' })} aoClicar={() => filtroRapido({ status: 'PROGRAMADO' })} />
          <CartaoResumo rotulo="Prontos para envio" valor={r.prontosParaEnvio} icone={<Send />} cor="marca" ativo={ativo({ prontoParaEnvio: 'true' })} aoClicar={() => filtroRapido({ prontoParaEnvio: 'true' })} ajuda="Documento preparado pela equipe, ainda não visível ao cliente (as guias importadas aguardando conferência ficam em Conferência)" />
          <CartaoResumo rotulo="Disponíveis" valor={ps.DISPONIVEL ?? 0} icone={<PackageCheck />} cor="verde" ativo={ativo({ status: 'DISPONIVEL' })} aoClicar={() => filtroRapido({ status: 'DISPONIVEL' })} />
          <CartaoResumo rotulo="Confirmadas" valor={ps.RECEBIMENTO_CONFIRMADO ?? 0} icone={<CheckCircle2 />} cor="verde" ativo={ativo({ status: 'RECEBIMENTO_CONFIRMADO' })} aoClicar={() => filtroRapido({ status: 'RECEBIMENTO_CONFIRMADO' })} ajuda="Recebimento confirmado pelo cliente" />
          <CartaoResumo rotulo={`Atrasadas (${r.atrasadasCliente} cliente)`} valor={r.atrasadasCliente + r.atrasadasInterno} icone={<AlarmClock />} cor="vermelho" ativo={!!f.atrasadas} aoClicar={() => filtroRapido({ atrasadas: 'TODAS' })} />
        </div>
      )}

      {/* D266 — "Filtros" (com a quantidade em uso) mostra e esconde o painel; começa escondido e a escolha fica salva.
          A busca fica sempre à mostra, ao lado do botão. */}
      <PainelFiltros
        ativos={filtrosEmUso.length}
        className="mb-3"
        sempreRecolhivel
        chaveArmazenamento={CHAVE_FILTROS}
        aoLadoDoBotao={
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-texto-terciario" />
            <input
              key={f.busca}
              className="campo-input pl-9"
              placeholder="Número, razão social ou CNPJ"
              aria-label="Buscar empresa"
              defaultValue={f.busca}
              onKeyDown={(e) => e.key === 'Enter' && definir({ busca: (e.target as HTMLInputElement).value })}
              onBlur={(e) => e.target.value !== f.busca && definir({ busca: e.target.value })}
            />
          </div>
        }
      >
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <select className="campo-input" aria-label="Rotina" value={f.tipoRotinaId} onChange={(e) => definir({ tipoRotinaId: e.target.value })}>
            <option value="">Todas as rotinas</option>
            {(tipos.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome}
              </option>
            ))}
          </select>
          {veTudo && (
            <select className="campo-input" aria-label="Responsável" value={f.responsavelId} onChange={(e) => definir({ responsavelId: e.target.value })}>
              <option value="">Todos os responsáveis</option>
              {(equipe.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nome}
                </option>
              ))}
            </select>
          )}
          {/* Item 4: na tela o filtro se chama "Tributação"; o parâmetro continua `regime` (links antigos valem) */}
          <select className="campo-input" aria-label="Tributação" value={f.regime} onChange={(e) => definir({ regime: e.target.value })}>
            <option value="">Todas as tributações</option>
            {REGIMES.map((g) => (
              <option key={g} value={g}>
                {ROTULO_REGIME[g]}
              </option>
            ))}
          </select>
          {/* D267 — "Todas as atrasadas" é o cartão; aqui ficam só os dois recortes */}
          <select className="campo-input" aria-label="Atrasadas por" value={f.atrasadas === 'CLIENTE' || f.atrasadas === 'INTERNO' ? f.atrasadas : ''} onChange={(e) => definir({ atrasadas: e.target.value })}>
            <option value="">Atrasadas: qualquer motivo</option>
            <option value="CLIENTE">Atrasadas por documentação do cliente</option>
            <option value="INTERNO">Atrasadas internamente</option>
          </select>
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
          {veTudo && <Checkbox rotulo="Somente minha carteira" checked={minhaCarteira} onChange={(e) => definir({ minhaCarteira: e.target.checked ? 'true' : 'false' })} />}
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

      {/* D268 — filtros em uso sempre à mostra (inclusive os de links antigos, sem controle no painel), cada um com ✕ */}
      {filtrosEmUso.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2" data-testid="filtros-em-uso">
          <span className="text-xs text-texto-secundario">Filtros em uso:</span>
          {filtrosEmUso.map((x) => (
            <span key={x.chave} className="inline-flex items-center gap-1 rounded-full border border-borda-forte bg-superficie-elevada py-0.5 pr-0.5 pl-2.5 text-xs text-texto" data-testid="filtro-em-uso">
              {x.rotulo}
              <button type="button" className="inline-flex h-7 w-7 items-center justify-center rounded-full text-texto-secundario hover:bg-borda hover:text-texto" aria-label={`Remover filtro: ${x.rotulo}`} onClick={() => definir(x.limpar)}>
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </span>
          ))}
          <Botao tamanho="sm" variante="fantasma" onClick={() => definir(Object.assign({}, ...filtrosEmUso.map((x) => x.limpar)))} data-testid="limpar-filtros">
            Limpar filtros
          </Botao>
        </div>
      )}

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
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <Checkbox
          rotulo="Agrupar por empresa"
          checked={agrupar}
          onChange={(e) => {
            localStorage.setItem(CHAVE_AGRUPAR, e.target.checked ? 'sim' : 'nao');
            setAgrupar(e.target.checked);
            setPagina(1);
          }}
          data-testid="agrupar-por-empresa"
        />
        {data && (
          <span className="text-xs text-texto-secundario">
            {agrupar ? `${data.totalEmpresas ?? 0} empresa(s) · ` : ''}
            {data.total} rotina(s)
          </span>
        )}
      </div>
      <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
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
          <EstadoVazio icone={<CheckCircle2 className="h-10 w-10" />} titulo="Nenhuma rotina com estes filtros" descricao={"Nada por aqui — tire um filtro em \"Filtros em uso\", toque em outro cartão ou escolha outra competência."} />
        ) : (
          <>
            {agrupar ? (
              <ListaPorEmpresa
                key={`${sp.toString()}|${pagina}`}
                itens={data.itens}
                mostrarResponsavel={mostrarResponsavel}
                selecao={podeDisponibilizar ? { selecionadas, alternar: alternarSelecao } : undefined}
                cabecalhoSelecao={caixaSelecionarPagina}
              />
            ) : (
              <TabelaResponsiva cabecalhoFixo>
                <table className="tabela">
                  <thead>
                    <tr>
                      {podeDisponibilizar && <th className="w-8">{caixaSelecionarPagina}</th>}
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
                        <CelulasRotinaSimples l={l} mostrarResponsavel={mostrarResponsavel} />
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
