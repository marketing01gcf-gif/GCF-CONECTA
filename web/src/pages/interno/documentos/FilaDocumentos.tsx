import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, ClipboardCheck, Download, Eye, MessageSquareWarning } from 'lucide-react';
import { ROTULO_REGIME, regimesParaEscolher } from '@shared/dominio';
import { grupoPorExtenso, siglaGrupo, type GrupoComNumero } from '@shared/grupo';
import { MOTIVOS } from '@shared/motivos';
import { api, documentoJaAnalisado, mensagemErro, qs } from '../../../lib/api';
import { useBuscaNaUrl } from '../../../lib/buscaNaUrl';
import { useAtraso } from '../../../lib/useAtraso';
import { BuscaEmpresas } from '../../../components/busca';
import { formatarCnpj, formatarDataHora, formatarHaQuanto, formatarTamanho } from '../../../lib/formato';
import type { Paginado } from '../../../lib/tipos';
import { competenciaDaUrl, rotuloDeChave, useCompetencias } from '../../../lib/competencias';
import { CampoMotivo } from '../../../components/motivo';
import { Alerta, Badge, Botao, CabecalhoPagina, Carregando, Checkbox, classeBotao, cx, EstadoErro, EstadoVazio, Modal, Paginacao, PainelFiltros, useToast } from '../../../components/ui';
import { OpcoesCompetencia } from '../../../components/situacaoCompetencia';
import { AcoesArquivo, type ArquivoInfo } from '../../../components/arquivos';
import { useGestao } from '../../../components/verMais';
import { useAuth } from '../../../auth/AuthContext';
import { regimeDaUrl } from '../Empresas';
import { FiltrosEmFolha, FiltrosEmUso, ItemDaFolha, type FiltroEmUso } from '../../../components/filtros';
import { useCelularDaEquipe } from '../../../lib/celularDaEquipe';

interface ItemFila {
  id: string;
  titulo: string;
  tipoDocumento: string | null;
  instrucoes: string | null;
  obrigatorio: boolean;
  avulsa: boolean;
  origem: string;
  ultimoEnvioEm: string;
  /** D340 — o cliente reenviou depois de um pedido de complemento (o motivo daquele pedido) */
  motivoComplemento: string | null;
  empresa: { id: string; numero: string | null; razaoSocial: string; cnpj: string; regime: string; grupo: (GrupoComNumero & { id: string }) | null };
  rotina: { id: string; nome: string; status: string; prazoInterno: string | null };
  competencia: string;
  responsavel: string | null;
  arquivos: (ArquivoInfo & { mime: string; substituido: boolean })[];
}

const PREVIA = /\.(pdf|png|jpe?g|gif|webp)$/i;
/** Item 4 — painel "Filtros" da fila aberto ou fechado (começa fechado; a escolha fica salva neste navegador) */
const CHAVE_FILTROS = 'gcf:documentos:filtros';
/** Por página, em empresas: cada uma vem com todos os documentos dela (D530) */
const POR_PAGINA = 20;

const urlArquivo = (id: string) => `/api/interno/arquivos/${id}`;

/** "474 · Empresa Alfa Comércio Ltda" (sem número cadastrado, só o nome). */
function empresaComNumero(e: ItemFila['empresa']) {
  return e.numero ? `${e.numero} · ${e.razaoSocial}` : e.razaoSocial;
}

const temNovaVersao = (i: ItemFila) => i.arquivos.some((a) => a.substituido);

/**
 * D340 — etiquetas pequenas ao lado do nome do documento, só quando houver. O envio avulso do cliente já é opcional:
 * "opcional" fica só para os pedidos do escritório que não são obrigatórios.
 */
function etiquetasDoItem(i: ItemFila) {
  const lista: { texto: string; cor: 'contorno' | 'marca' }[] = [];
  if (i.avulsa) lista.push({ texto: 'avulso', cor: 'contorno' });
  else if (!i.obrigatorio) lista.push({ texto: 'opcional', cor: 'contorno' });
  if (temNovaVersao(i)) lista.push({ texto: 'nova versão', cor: 'marca' });
  if (i.motivoComplemento) lista.push({ texto: 'complemento', cor: 'marca' });
  return lista;
}

function Etiquetas({ item }: { item: ItemFila }) {
  const lista = etiquetasDoItem(item);
  if (!lista.length) return null;
  return (
    <>
      {lista.map((e) => (
        <Badge key={e.texto} cor={e.cor}>
          {e.texto}
        </Badge>
      ))}
    </>
  );
}

/**
 * Análise de documentos (equipe: Fiscal e Administrador): só a fila "Aguardando análise (N)", os pedidos com arquivo do
 * cliente esperando a validação da equipe. D358 — a visão "Por tributação" foi para a Gestão do escritório; o link antigo
 * (?aba=tributacao) abre a fila.
 * Item 4 — os filtros da fila ficam na URL (?regime=, ?competencia=, ?minhaCarteira=) e dentro de "Filtros", como no
 * Painel; a busca fica sempre à mostra. A carteira do Fiscal continua valendo (o servidor garante).
 * D530 — agrupada por empresa: cada empresa é um bloco que abre e fecha (o primeiro já vem aberto), na ordem de quem espera
 * há mais tempo. O documento abre ali mesmo, com os dados e as ações; é igual no computador e no celular.
 */
export function FilaDocumentos() {
  const veTudo = useAuth().tem('carteira.visualizarTudo');
  const [sp, setSp] = useSearchParams();
  // D358 — link antigo da aba "Por tributação": abre a fila, e o parâmetro sai da URL sem criar entrada no histórico
  const abaAntiga = sp.has('aba');
  useEffect(() => {
    if (!abaAntiga) return;
    setSp(
      (atual) => {
        const novo = new URLSearchParams(atual);
        novo.delete('aba');
        return novo;
      },
      { replace: true },
    );
  }, [abaAntiga, setSp]);
  const regime = regimeDaUrl(sp.get('regime'));
  const competencia = competenciaDaUrl(sp.get('competencia'));
  // D252: o Fiscal já vê só a carteira dele; o filtro é de Gestor e Administrador
  const minha = veTudo && sp.get('minhaCarteira') === 'true';
  // D303 — na gestão: busca na URL e filtros principais à vista
  const gestao = useGestao();
  const [busca, setBusca] = useBuscaNaUrl(gestao);
  const buscaFeita = useAtraso(busca);
  const celular = useCelularDaEquipe();
  const [pagina, setPagina] = useState(1);
  const [abertas, setAbertas] = useState<Record<string, boolean>>({});
  const [aberto, setAberto] = useState<string | null>(null);
  const competencias = useCompetencias();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'fila', buscaFeita, regime, competencia, minha, pagina],
    queryFn: () => api.get<Paginado<ItemFila> & { totalEmpresas: number }>(`/interno/documentos/fila${qs({ busca: buscaFeita, regime, competencia, minhaCarteira: minha, porEmpresa: true, pagina, porPagina: POR_PAGINA })}`),
    placeholderData: (anterior) => anterior,
  });
  const itens = data?.itens ?? [];
  const empresas = [...new Set(itens.map((i) => i.empresa.id))].map((id) => itens.filter((i) => i.empresa.id === id));
  // Aceitou o último documento da última página: volta uma
  const paginas = data ? Math.max(1, Math.ceil(data.totalEmpresas / POR_PAGINA)) : pagina;
  useEffect(() => {
    if (pagina > paginas) setPagina(paginas);
  }, [pagina, paginas]);

  /** A empresa em que se está trabalhando continua aberta, mesmo se perder o primeiro lugar depois de um "Aceitar" */
  const abrirDocumento = (empresaId: string) => (id: string | null) => {
    setAberto(id);
    setAbertas((atual) => ({ ...atual, [empresaId]: true }));
  };

  /** Grava na URL (vazio = tira o parâmetro); filtro novo volta à primeira página. */
  const definir = (mudancas: Record<string, string>) => {
    const novo = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(mudancas)) {
      if (v) novo.set(k, v);
      else novo.delete(k);
    }
    setSp(novo, { replace: true });
    setPagina(1);
  };
  const mudarBusca = (valor: string) => {
    setBusca(valor);
    setPagina(1);
  };
  const filtrosEmUso: FiltroEmUso[] = [
    ...(busca ? [{ chave: 'busca', rotulo: `Busca: "${busca}"`, limpar: () => mudarBusca('') }] : []),
    ...(regime ? [{ chave: 'regime', rotulo: `Tributação: ${ROTULO_REGIME[regime]}`, limpar: () => definir({ regime: '' }) }] : []),
    ...(competencia ? [{ chave: 'competencia', rotulo: `Competência: ${rotuloDeChave(competencia)}`, limpar: () => definir({ competencia: '' }) }] : []),
    ...(minha ? [{ chave: 'minhaCarteira', rotulo: 'Somente minha carteira', limpar: () => definir({ minhaCarteira: '' }) }] : []),
  ];
  const limparFiltros = () => {
    mudarBusca('');
    definir({ regime: '', competencia: '', minhaCarteira: '' });
  };

  // Na tela o filtro se chama "Tributação"; o parâmetro continua `regime` (como no Painel e em Empresas)
  const seletorTributacao = (
    <select className="campo-input" aria-label="Tributação" value={regime} onChange={(e) => definir({ regime: e.target.value })}>
      <option value="">Todas as tributações</option>
      {regimesParaEscolher(regime).map((r) => (
        <option key={r} value={r}>
          {ROTULO_REGIME[r]}
        </option>
      ))}
    </select>
  );
  const seletorCompetencia = (
    <select className="campo-input" aria-label="Competência" value={competencia} onChange={(e) => definir({ competencia: e.target.value })}>
      <option value="">Todas as competências</option>
      <OpcoesCompetencia lista={competencias.data} />
    </select>
  );
  return (
    <>
      <CabecalhoPagina titulo="Análise de documentos" subtitulo={<span data-testid="total-fila">Aguardando análise{data ? ` (${data.total})` : ''}</span>} />
      {/* D342 — celular da equipe: a busca e "Filtros (n)" na mesma linha; tributação, competência e "Somente minha
          carteira" numa folha que só vale no "Aplicar" */}
      {celular ? (
        <FiltrosEmFolha
          valores={{ regime, competencia, minhaCarteira: minha ? 'true' : '' }}
          vazio={{ regime: '', competencia: '', minhaCarteira: '' }}
          ativos={filtrosEmUso.filter((x) => x.chave !== 'busca').length}
          aoAplicar={(v) => definir({ regime: v.regime, competencia: v.competencia, minhaCarteira: veTudo ? v.minhaCarteira : '' })}
          aoLado={<BuscaEmpresas className="w-full" placeholder="Nome, CNPJ ou nº" valor={busca} aoMudar={mudarBusca} />}
        >
          {(v, mudar) => (
            <>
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
              <ItemDaFolha rotulo="Competência">
                <select className="campo-input" value={v.competencia} onChange={(e) => mudar({ competencia: e.target.value })}>
                  <option value="">Todas as competências</option>
                  <OpcoesCompetencia lista={competencias.data} />
                </select>
              </ItemDaFolha>
              {veTudo && (
                <div className="border-t border-borda pt-1">
                  <Checkbox rotulo="Somente minha carteira" checked={v.minhaCarteira === 'true'} onChange={(e) => mudar({ minhaCarteira: e.target.checked ? 'true' : '' })} />
                </div>
              )}
            </>
          )}
        </FiltrosEmFolha>
      ) : (
      <PainelFiltros
        ativos={(gestao ? filtrosEmUso.filter((x) => x.chave === 'minhaCarteira') : filtrosEmUso).length}
        className="mb-3"
        sempreRecolhivel
        chaveArmazenamento={CHAVE_FILTROS}
        rotulo={gestao ? 'Mais filtros' : undefined}
        botaoDepois={gestao}
        aoLadoDoBotao={
          <>
            <BuscaEmpresas className="w-full sm:w-80" placeholder="Nome, CNPJ, número ou grupo (G54)" valor={busca} aoMudar={mudarBusca} />
            {gestao && <div className="min-w-32 flex-1 sm:max-w-56">{seletorTributacao}</div>}
            {gestao && <div className="min-w-32 flex-1 sm:max-w-56">{seletorCompetencia}</div>}
          </>
        }
      >
        {!gestao && (
          <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:max-w-2xl">
            {seletorTributacao}
            {seletorCompetencia}
          </div>
        )}
        {veTudo && (
          <div className="mb-3">
            <Checkbox rotulo="Somente minha carteira" checked={minha} onChange={(e) => definir({ minhaCarteira: e.target.checked ? 'true' : '' })} />
          </div>
        )}
      </PainelFiltros>
      )}
      <FiltrosEmUso filtros={filtrosEmUso} limparTodos={limparFiltros} />
      {isLoading ? (
        <Carregando />
      ) : error ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : itens.length === 0 ? (
        <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
          {filtrosEmUso.length > 0 ? (
            <EstadoVazio icone={<ClipboardCheck className="h-10 w-10" />} titulo="Nenhum documento com estes filtros" descricao={'Nada por aqui — tire um filtro em "Filtros em uso" ou mude a busca.'} />
          ) : (
            <EstadoVazio icone={<ClipboardCheck className="h-10 w-10" />} titulo="Nenhum documento aguardando análise" descricao="Quando um cliente enviar arquivos, eles aparecerão aqui." />
          )}
        </div>
      ) : (
        <>
          {/* O total já está no título da tela (D298: cada número num lugar só) */}
          <p className="mb-2 text-xs text-texto-secundario" data-testid="ordem-fila">
            Quem espera há mais tempo primeiro
          </p>
          <ul className="space-y-3" aria-label="Empresas com documentos aguardando análise" data-testid="lista-fila">
            {empresas.map((docs, n) => {
              const id = docs[0].empresa.id;
              return (
                <EmpresaDaFila key={id} documentos={docs} aberta={abertas[id] ?? n === 0} aoAlternar={(aberta) => setAbertas({ ...abertas, [id]: aberta })} aberto={aberto} aoAbrir={abrirDocumento(id)} />
              );
            })}
          </ul>
          <div className="mt-2">
            <Paginacao pagina={pagina} porPagina={POR_PAGINA} total={data!.totalEmpresas} aoMudar={setPagina} />
          </div>
        </>
      )}
    </>
  );
}

/** D530 — uma empresa da fila: o cabeçalho abre e fecha os documentos dela; um documento aberto de cada vez. */
function EmpresaDaFila({ documentos, aberta, aoAlternar, aberto, aoAbrir }: { documentos: ItemFila[]; aberta: boolean; aoAlternar: (aberta: boolean) => void; aberto: string | null; aoAbrir: (id: string | null) => void }) {
  const idLista = useId();
  const { empresa } = documentos[0];
  return (
    <li className="sombra-suave overflow-hidden rounded-2xl border border-borda bg-bloco" data-testid="empresa-fila" data-id={empresa.id}>
      <h2>
        <button type="button" onClick={() => aoAlternar(!aberta)} aria-expanded={aberta} aria-controls={aberta ? idLista : undefined} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left" data-testid="abrir-empresa-fila">
          <ChevronDown className={cx('h-5 w-5 shrink-0 text-texto-secundario transition-transform duration-150', aberta && 'rotate-180')} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold break-words text-texto" data-testid="nome-empresa-fila">
              {empresaComNumero(empresa)}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-normal text-texto-secundario">
              {empresa.grupo && (
                <span title={empresa.grupo.nome} data-testid="grupo-empresa-fila">
                  <Badge cor="contorno">{siglaGrupo(empresa.grupo)}</Badge>
                </span>
              )}
              <span className="whitespace-nowrap">{formatarCnpj(empresa.cnpj)}</span>
            </span>
          </span>
          <span className="shrink-0 text-sm font-medium text-texto-secundario" data-testid="quantos-empresa-fila">
            {documentos.length} {documentos.length === 1 ? 'documento' : 'documentos'}
          </span>
        </button>
      </h2>
      {aberta && (
        <ul id={idLista} className="divide-y divide-borda border-t border-borda" aria-label={`Documentos de ${empresa.razaoSocial}`}>
          {documentos.map((d) => (
            <DocumentoDaFila key={d.id} item={d} aberto={aberto === d.id} aoAlternar={() => aoAbrir(aberto === d.id ? null : d.id)} />
          ))}
        </ul>
      )}
    </li>
  );
}

function DocumentoDaFila({ item, aberto, aoAlternar }: { item: ItemFila; aberto: boolean; aoAlternar: () => void }) {
  const id = useId();
  return (
    <li>
      <button type="button" onClick={aoAlternar} aria-expanded={aberto} aria-controls={aberto ? id : undefined} className={cx('flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-destaque-suave', aberto && 'bg-destaque-suave')} data-testid="item-fila" data-id={item.id}>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="font-medium text-texto [overflow-wrap:anywhere]" data-testid="titulo-item-fila">
              {item.titulo}
            </span>
            <Etiquetas item={item} />
          </span>
          <span className="mt-0.5 block text-xs text-texto-secundario">
            {item.rotina.nome} {item.competencia} ·{' '}
            <time dateTime={item.ultimoEnvioEm} title={`Enviado em ${formatarDataHora(item.ultimoEnvioEm)}`} data-testid="envio-item-fila">
              enviado {formatarHaQuanto(item.ultimoEnvioEm)}
            </time>
          </span>
        </span>
        <ChevronDown className={cx('h-4 w-4 shrink-0 text-texto-secundario transition-transform duration-150', aberto && 'rotate-180')} aria-hidden />
      </button>
      {aberto && <DetalheDoDocumento id={id} item={item} />}
    </li>
  );
}

function DetalheDoDocumento({ id, item }: { id: string; item: ItemFila }) {
  const atuais = item.arquivos.filter((a) => !a.substituido && !a.removido);
  const anteriores = item.arquivos.filter((a) => a.substituido && !a.removido);
  const [complemento, setComplemento] = useState(false);
  const [versoes, setVersoes] = useState(false);
  const idVersoes = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const aceitar = useMutation({
    mutationFn: () => api.post(`/interno/solicitacoes/${item.id}/aceitar`),
    onSuccess: () => {
      toast('sucesso', `"${item.titulo}" aceito.`);
      qc.invalidateQueries({ queryKey: ['interno'] });
    },
    onError: (e) => {
      toast('erro', mensagemErro(e));
      if (documentoJaAnalisado(e)) qc.invalidateQueries({ queryKey: ['interno'] });
    },
  });
  const { empresa, rotina } = item;
  const dados: [string, ReactNode][] = [
    ['Tipo do documento', item.tipoDocumento ?? item.titulo],
    [
      'Empresa',
      <Link to={`/interno/empresas/${empresa.id}`} className="link">
        {empresaComNumero(empresa)}
      </Link>,
    ],
    ['Grupo', empresa.grupo ? grupoPorExtenso(empresa.grupo) : 'Sem grupo'],
    ['CNPJ', formatarCnpj(empresa.cnpj)],
    ['Enviado em', formatarDataHora(item.ultimoEnvioEm)],
    [
      'Rotina',
      <Link to={`/interno/rotinas/${rotina.id}?aba=pedir`} className="link">
        {rotina.nome} {item.competencia}
      </Link>,
    ],
    ...(item.instrucoes ? [['Instruções ao cliente', item.instrucoes] as [string, ReactNode]] : []),
    ...(item.motivoComplemento ? [['Complemento pedido antes', item.motivoComplemento] as [string, ReactNode]] : []),
  ];

  return (
    <div id={id} className="space-y-4 border-t border-borda px-4 py-4" data-testid="detalhe-documento">
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3" data-testid="dados-documento">
        {dados.map(([rotulo, valor]) => (
          <div key={rotulo} className="min-w-0">
            <dt className="text-xs text-texto-secundario">{rotulo}</dt>
            <dd className="text-texto [overflow-wrap:anywhere]">{valor}</dd>
          </div>
        ))}
      </dl>

      <ul className="space-y-2" data-testid="arquivos-documento" aria-label={atuais.length === 1 ? 'Arquivo enviado' : 'Arquivos enviados'}>
        {atuais.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-borda bg-superficie px-3 py-2 text-sm">
            <DadosDoArquivo arquivo={a} />
            <span className="flex w-full flex-wrap gap-2 sm:w-auto [&>a]:flex-1 sm:[&>a]:flex-none">
              {PREVIA.test(a.nome) && (
                <a href={`${urlArquivo(a.id)}?inline=1`} target="_blank" rel="noopener noreferrer" className={classeBotao('secundario', 'md', 'min-h-11')} title={`Abrir ${a.nome} em outra aba`} data-testid="abrir-documento">
                  <Eye className="h-4 w-4" aria-hidden /> Abrir documento
                </a>
              )}
              <a href={urlArquivo(a.id)} download className={classeBotao('secundario', 'md', 'min-h-11')} title={`Baixar ${a.nome}`} data-testid="baixar-documento">
                <Download className="h-4 w-4" aria-hidden /> Baixar
              </a>
            </span>
          </li>
        ))}
      </ul>

      {anteriores.length > 0 && (
        <div>
          <button type="button" onClick={() => setVersoes(!versoes)} aria-expanded={versoes} aria-controls={versoes ? idVersoes : undefined} className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-medium text-destaque hover:bg-destaque-suave" data-testid="versoes-anteriores">
            <ChevronDown className={cx('h-4 w-4 transition-transform duration-150', versoes && 'rotate-180')} aria-hidden />
            Versões anteriores ({anteriores.length})
          </button>
          {versoes && (
            <ul id={idVersoes} className="space-y-1" data-testid="versoes-anteriores-lista">
              {anteriores.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-borda px-3 py-1.5 text-sm [&_a]:min-h-11 [&_a]:min-w-11 [&_a]:justify-center">
                  <DadosDoArquivo arquivo={a} />
                  <AcoesArquivo url={urlArquivo(a.id)} nome={a.nome} compacto />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2 [&>button]:min-h-11 [&>button]:flex-1 sm:[&>button]:flex-none" data-testid="acoes-documento">
        <Botao variante="primario" icone={<Check className="h-4 w-4" />} carregando={aceitar.isPending} onClick={() => aceitar.mutate()}>
          Aceitar
        </Botao>
        <Botao variante="secundario" icone={<MessageSquareWarning className="h-4 w-4" />} onClick={() => setComplemento(true)}>
          Pedir complemento
        </Botao>
      </div>
      {complemento && <ModalComplemento solicitacaoId={item.id} titulo={item.titulo} aoFechar={() => setComplemento(false)} />}
    </div>
  );
}

function DadosDoArquivo({ arquivo: a }: { arquivo: ItemFila['arquivos'][number] }) {
  return (
    <span className="min-w-0">
      <span className="block font-medium break-all text-texto">{a.nome}</span>
      <span className="block text-xs text-texto-secundario">
        {formatarTamanho(a.tamanho)} · {a.enviadoPor ?? '—'} · {formatarDataHora(a.criadoEm)}
      </span>
    </span>
  );
}

/** `documentoAceito`: a tela mostrava o documento já aceito, e o complemento é pedido mesmo assim (D352). */
export function ModalComplemento({ solicitacaoId, titulo, documentoAceito = false, aoFechar }: { solicitacaoId: string; titulo: string; documentoAceito?: boolean; aoFechar: () => void }) {
  const [motivo, setMotivo] = useState('');
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post(`/interno/solicitacoes/${solicitacaoId}/complemento`, { motivo, documentoAceito }),
    onSuccess: () => {
      toast('sucesso', 'Complemento solicitado. O cliente foi avisado.');
      qc.invalidateQueries({ queryKey: ['interno'] });
      aoFechar();
    },
    // D352 — outra pessoa já analisou: nada foi pedido ao cliente; fecha e mostra a situação atual
    onError: (e) => {
      if (!documentoJaAnalisado(e)) return;
      toast('erro', mensagemErro(e));
      qc.invalidateQueries({ queryKey: ['interno'] });
      aoFechar();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={`Pedir complemento — ${titulo}`}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao variante="perigo" carregando={m.isPending} disabled={motivo.trim().length < 5} onClick={() => m.mutate()}>
            Enviar ao cliente
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <CampoMotivo opcoes={MOTIVOS.PEDIR_COMPLEMENTO} valor={motivo} aoMudar={setMotivo} ajuda="O cliente verá este motivo." exemplo="Ex.: falta o extrato da conta poupança de outubro" maxLength={1000} />
        <p className="text-xs text-texto-secundario">Se o documento for obrigatório, a rotina volta para “Aguardando cliente”.</p>
      </div>
    </Modal>
  );
}
