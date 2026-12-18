import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, ChevronDown, ClipboardCheck, Download, FileQuestion, MessageSquareWarning } from 'lucide-react';
import { REGIMES, ROTULO_REGIME, type Regime } from '@shared/dominio';
import { api, documentoJaAnalisado, mensagemErro, qs } from '../../../lib/api';
import { useBuscaNaUrl } from '../../../lib/buscaNaUrl';
import { useAtraso } from '../../../lib/useAtraso';
import { BuscaEmpresas } from '../../../components/busca';
import { formatarCnpj, formatarData, formatarDataHora, formatarHaQuanto, formatarTamanho } from '../../../lib/formato';
import type { Paginado } from '../../../lib/tipos';
import { rotuloDeChave, useCompetencias } from '../../../lib/competencias';
import { Abas, Alerta, Badge, Botao, CabecalhoPagina, CampoTexto, Carregando, Checkbox, classeBotao, cx, EstadoErro, EstadoVazio, Modal, Paginacao, PainelFiltros, useFocoPreso, useToast } from '../../../components/ui';
import { OpcoesCompetencia } from '../../../components/situacaoCompetencia';
import { AcoesArquivo, type ArquivoInfo } from '../../../components/arquivos';
import { useGestao } from '../../../components/verMais';
import { useAuth } from '../../../auth/AuthContext';
import { regimeDaUrl } from '../Empresas';
import { FiltrosEmFolha, FiltrosEmUso, ItemDaFolha, type FiltroEmUso } from '../../../components/filtros';
import { useCelularDaEquipe } from '../../../lib/celularDaEquipe';
import { competenciaDaUrl, DocumentosPorTributacao } from './DocumentosPorTributacao';

interface ItemFila {
  id: string;
  titulo: string;
  instrucoes: string | null;
  obrigatorio: boolean;
  avulsa: boolean;
  origem: string;
  ultimoEnvioEm: string;
  /** D340 — o cliente reenviou depois de um pedido de complemento (o motivo daquele pedido) */
  motivoComplemento: string | null;
  empresa: { id: string; numero: string | null; razaoSocial: string; cnpj: string; regime: string };
  rotina: { id: string; nome: string; status: string; prazoInterno: string | null };
  competencia: string;
  responsavel: string | null;
  arquivos: (ArquivoInfo & { mime: string; substituido: boolean })[];
}

const PREVIA = /\.(pdf|png|jpe?g|gif|webp)$/i;
/** Item 4 — painel "Filtros" da fila aberto ou fechado (começa fechado; a escolha fica salva neste navegador) */
const CHAVE_FILTROS = 'gcf:documentos:filtros';
const POR_PAGINA = 20;
type AbaAnalise = 'fila' | 'tributacao';

/** D340 — lista e detalhe lado a lado só do computador em diante; abaixo disso o detalhe abre em tela cheia. */
const TELA_LARGA = '(min-width: 1024px)';
function useTelaLarga() {
  const [larga, setLarga] = useState(() => window.matchMedia(TELA_LARGA).matches);
  useEffect(() => {
    const mq = window.matchMedia(TELA_LARGA);
    const f = () => setLarga(mq.matches);
    f();
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  return larga;
}

/** "474 · Empresa Alfa Comércio Ltda" (sem número cadastrado, só o nome). */
function empresaComNumero(e: ItemFila['empresa']) {
  return e.numero ? `${e.numero} · ${e.razaoSocial}` : e.razaoSocial;
}

const temNovaVersao = (i: ItemFila) => i.arquivos.some((a) => a.substituido);

/**
 * D340 — etiquetas pequenas ao lado do nome do documento, só quando houver. O envio avulso do cliente já é opcional:
 * "opcional" fica só para os pedidos do escritório que não são obrigatórios.
 */
function etiquetasDoItem(i: ItemFila, comNovaVersao = true) {
  const lista: { texto: string; cor: 'contorno' | 'marca' }[] = [];
  if (i.avulsa) lista.push({ texto: 'avulso', cor: 'contorno' });
  else if (!i.obrigatorio) lista.push({ texto: 'opcional', cor: 'contorno' });
  if (comNovaVersao && temNovaVersao(i)) lista.push({ texto: 'nova versão', cor: 'marca' });
  if (i.motivoComplemento) lista.push({ texto: 'complemento', cor: 'marca' });
  return lista;
}

function Etiquetas({ item, comNovaVersao }: { item: ItemFila; comNovaVersao?: boolean }) {
  const lista = etiquetasDoItem(item, comNovaVersao);
  if (!lista.length) return null;
  return (
    <>
      {lista.map((e) => (
        <Badge key={e.texto} cor={e.cor} redondo>
          {e.texto}
        </Badge>
      ))}
    </>
  );
}

/**
 * Análise de documentos (equipe: Fiscal e Administrador), em duas abas — sem item novo no menu:
 * - "Aguardando análise (N)": a fila (pedidos com arquivo do cliente esperando a validação da equipe);
 * - "Por tributação" (?aba=tributacao): o que está configurado nas empresas de cada tributação, com as contagens.
 * Item 4 — os filtros da fila ficam na URL (?regime=, ?competencia=, ?minhaCarteira=) e dentro de "Filtros", como no
 * Painel; a busca fica sempre à mostra. A carteira do Fiscal continua valendo (o servidor garante).
 * D340 — redesenho: cada documento é um cartão compacto (o documento em destaque, a empresa e há quanto tempo espera),
 * na ordem de quem espera há mais tempo; o detalhe tem as ações sempre à vista (no alto; no celular, embaixo, em tela
 * cheia). No celular, o documento aberto fica na URL (?doc=): o "voltar" do aparelho fecha o detalhe.
 */
export function FilaDocumentos() {
  const veTudo = useAuth().tem('carteira.visualizarTudo');
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const aba: AbaAnalise = sp.get('aba') === 'tributacao' ? 'tributacao' : 'fila';
  const regime = regimeDaUrl(sp.get('regime'));
  const competencia = competenciaDaUrl(sp.get('competencia'));
  // D252: o Fiscal já vê só a carteira dele; o filtro é de Gestor e Administrador
  const minha = veTudo && sp.get('minhaCarteira') === 'true';
  // D303 — na gestão: busca na URL e filtros principais à vista
  const gestao = useGestao();
  const [busca, setBusca] = useBuscaNaUrl(gestao);
  const buscaFeita = useAtraso(busca);
  const telaLarga = useTelaLarga();
  const celular = useCelularDaEquipe();
  const docNaUrl = sp.get('doc');
  const [pagina, setPagina] = useState(1);
  const [selecionado, setSelecionado] = useState<string | null>(docNaUrl);
  /** O detalhe foi aberto por um toque nesta tela (entrada nova no histórico): fechar = voltar. */
  const empurrou = useRef(false);
  const competencias = useCompetencias();
  // A fila carrega também na outra aba: o número dela fica no nome da aba
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'fila', buscaFeita, regime, competencia, minha, pagina],
    queryFn: () => api.get<Paginado<ItemFila>>(`/interno/documentos/fila${qs({ busca: buscaFeita, regime, competencia, minhaCarteira: minha, pagina, porPagina: POR_PAGINA })}`),
    placeholderData: (anterior) => anterior,
  });
  const itens = data?.itens ?? [];
  const atual = itens.find((i) => i.id === selecionado) ?? itens[0] ?? null;
  const aberto = !telaLarga && !!docNaUrl && atual?.id === docNaUrl;

  useEffect(() => {
    if (itens.length && !itens.some((i) => i.id === selecionado)) setSelecionado(itens[0].id);
  }, [itens, selecionado]);
  // Voltar/avançar do navegador: o documento da URL passa a ser o escolhido
  useEffect(() => {
    if (docNaUrl) setSelecionado(docNaUrl);
    else empurrou.current = false;
  }, [docNaUrl]);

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
      {REGIMES.map((r) => (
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
  /** No computador, escolher mostra o detalhe ao lado; abaixo disso, abre o detalhe em tela cheia (com entrada no histórico). */
  const escolher = (id: string) => {
    setSelecionado(id);
    if (telaLarga) return;
    const novo = new URLSearchParams(sp);
    novo.set('doc', id);
    setSp(novo);
    empurrou.current = true;
  };
  const fechar = () => {
    if (empurrou.current) {
      empurrou.current = false;
      navigate(-1);
      return;
    }
    const novo = new URLSearchParams(sp);
    novo.delete('doc');
    setSp(novo, { replace: true });
  };

  return (
    <>
      <CabecalhoPagina titulo="Análise de documentos" />
      <Abas<AbaAnalise>
        rotulo="Visões da análise de documentos"
        abas={[
          { id: 'fila', rotulo: `Aguardando análise${data ? ` (${data.total})` : ''}`, testid: 'aba-documentos-fila' },
          { id: 'tributacao', rotulo: 'Por tributação', testid: 'aba-documentos-tributacao' },
        ]}
        ativa={aba}
        aoMudar={(nova) => definir({ aba: nova === 'fila' ? '' : nova, doc: '' })}
      />
      {aba === 'tributacao' ? (
        // "Ver na fila" leva a tributação e a competência; a busca digitada antes sai, para a fila mostrar o mesmo N
        <DocumentosPorTributacao aoAbrirFila={() => mudarBusca('')} />
      ) : (
        <>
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
                      {REGIMES.map((r) => (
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
            // A coluna do detalhe tem a altura da lista: só assim o painel (sticky) acompanha a rolagem
            <div className="grid gap-4 lg:grid-cols-5">
              <div className="min-w-0 lg:col-span-2">
                <p className="mb-2 text-xs text-texto-secundario" data-testid="ordem-fila">
                  {data!.total} {data!.total === 1 ? 'documento' : 'documentos'} · quem espera há mais tempo primeiro
                </p>
                <ul className="space-y-2" aria-label="Documentos aguardando análise" data-testid="lista-fila">
                  {itens.map((i) => (
                    <li key={i.id}>
                      <button type="button" onClick={() => escolher(i.id)} aria-current={atual?.id === i.id && (telaLarga || aberto) ? 'true' : undefined} className="cartao-fila" data-testid="item-fila" data-id={i.id}>
                        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                          <span className="font-bold text-texto" data-testid="titulo-item-fila">
                            {i.titulo}
                          </span>
                          <Etiquetas item={i} />
                        </span>
                        <span className="mt-0.5 block truncate text-sm text-texto" data-testid="empresa-item-fila">
                          {empresaComNumero(i.empresa)}
                        </span>
                        <span className="mt-0.5 block text-xs text-texto-secundario">
                          {i.rotina.nome} {i.competencia} ·{' '}
                          <time dateTime={i.ultimoEnvioEm} title={`Enviado em ${formatarDataHora(i.ultimoEnvioEm)}`} data-testid="envio-item-fila">
                            enviado {formatarHaQuanto(i.ultimoEnvioEm)}
                          </time>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="mt-2">
                  <Paginacao pagina={pagina} porPagina={POR_PAGINA} total={data!.total} aoMudar={setPagina} />
                </div>
              </div>
              {telaLarga ? (
                <div className="min-w-0 lg:col-span-3">{atual && <PainelAnalise key={atual.id} item={atual} telaCheia={false} aoFechar={fechar} />}</div>
              ) : (
                aberto && atual && <PainelAnalise key={atual.id} item={atual} telaCheia aoFechar={fechar} />
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}

function PainelAnalise({ item, telaCheia, aoFechar }: { item: ItemFila; telaCheia: boolean; aoFechar: () => void }) {
  const atuais = item.arquivos.filter((a) => !a.substituido && !a.removido);
  const anteriores = item.arquivos.filter((a) => a.substituido && !a.removido);
  const [previa, setPrevia] = useState<string | null>(atuais[0]?.id ?? null);
  const [complemento, setComplemento] = useState(false);
  const [detalhes, setDetalhes] = useState(false);
  const [versoes, setVersoes] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const idTitulo = useId();
  const idDetalhes = useId();
  const idVersoes = useId();
  // Em tela cheia é uma janela: foco preso, Esc fecha (menos com o pedido de complemento aberto por cima)
  useFocoPreso(ref, telaCheia && !complemento, aoFechar);
  const qc = useQueryClient();
  const toast = useToast();
  const aceitar = useMutation({
    mutationFn: () => api.post(`/interno/solicitacoes/${item.id}/aceitar`),
    onSuccess: () => {
      toast('sucesso', `"${item.titulo}" aceito.`);
      // No celular o documento sai da fila: volta para a lista
      if (telaCheia) aoFechar();
      qc.invalidateQueries({ queryKey: ['interno'] });
    },
    onError: (e) => {
      toast('erro', mensagemErro(e));
      if (!documentoJaAnalisado(e)) return;
      if (telaCheia) aoFechar();
      qc.invalidateQueries({ queryKey: ['interno'] });
    },
  });
  const arquivoPrevia = atuais.find((a) => a.id === previa) ?? null;
  const temPrevia = !!arquivoPrevia && PREVIA.test(arquivoPrevia.nome);
  const novaVersao = temNovaVersao(item);
  const urlArquivo = (id: string) => `/api/interno/arquivos/${id}`;

  const acoes = (
    // Em tela cheia: "Pedir complemento" e "Baixar" (só a largura dele) numa linha e, embaixo, "Aceitar" na largura toda
    <div className={cx('gap-2', telaCheia ? 'grid grid-cols-[minmax(0,1fr)_auto]' : 'mt-3 flex flex-wrap items-center')} data-testid="acoes-documento">
      <Botao variante="primario" icone={<Check className="h-4 w-4" />} carregando={aceitar.isPending} onClick={() => aceitar.mutate()} className={cx(telaCheia && 'order-last col-span-2 min-h-11')}>
        Aceitar
      </Botao>
      <Botao variante="secundario" icone={<MessageSquareWarning className="h-4 w-4" />} onClick={() => setComplemento(true)} className={cx(telaCheia && 'min-h-11')}>
        Pedir complemento
      </Botao>
      {arquivoPrevia ? (
        <a href={urlArquivo(arquivoPrevia.id)} download className={classeBotao('secundario', 'md', telaCheia ? 'min-h-11' : undefined)} title={`Baixar ${arquivoPrevia.nome}`} data-testid="baixar-documento">
          <Download className="h-4 w-4" /> Baixar
        </a>
      ) : (
        <Botao variante="secundario" icone={<Download className="h-4 w-4" />} disabled className={cx(telaCheia && 'min-h-11')}>
          Baixar
        </Botao>
      )}
    </div>
  );

  return (
    <section
      ref={ref}
      role={telaCheia ? 'dialog' : undefined}
      aria-modal={telaCheia || undefined}
      aria-labelledby={idTitulo}
      className="detalhe-documento sombra-suave flex flex-col rounded-2xl border border-borda"
      data-testid="detalhe-documento"
    >
      <header className="shrink-0 border-b border-borda px-4 py-3">
        {telaCheia && (
          <button type="button" onClick={aoFechar} className="-ml-2 mb-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-destaque hover:bg-destaque-suave" data-testid="voltar-fila">
            <ArrowLeft className="h-4 w-4" aria-hidden /> Voltar à fila
          </button>
        )}
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <h2 id={idTitulo} className="min-w-0 text-lg leading-snug font-bold break-words text-texto">
            {item.titulo}
          </h2>
          <span className="flex flex-wrap items-center gap-1.5">
            {/* A situação do DOCUMENTO (não a da rotina) */}
            <span data-testid="situacao-documento">
              <Badge cor={novaVersao ? 'azul' : 'indigo'} redondo>
                {novaVersao ? 'Nova versão' : 'Em análise'}
              </Badge>
            </span>
            <Etiquetas item={item} comNovaVersao={false} />
          </span>
        </div>
        <p className="dado-empresa mt-0.5 break-words" data-testid="dado-empresa-detalhe">
          <Link to={`/interno/empresas/${item.empresa.id}`} className="link">
            {empresaComNumero(item.empresa)}
          </Link>{' '}
          · {formatarCnpj(item.empresa.cnpj)} · {ROTULO_REGIME[item.empresa.regime as Regime] ?? item.empresa.regime}
        </p>
        {!telaCheia && acoes}
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {/* Rotina, responsável, prazo e instruções: numa linha que abre */}
        <div className="rounded-xl border border-borda bg-superficie">
          <button type="button" onClick={() => setDetalhes(!detalhes)} aria-expanded={detalhes} aria-controls={detalhes ? idDetalhes : undefined} className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm" data-testid="detalhes-documento">
            <ChevronDown className={cx('h-4 w-4 shrink-0 text-texto-secundario transition-transform duration-150', detalhes && 'rotate-180')} aria-hidden />
            <span className="font-medium text-texto">Detalhes</span>
            <span className="min-w-0 truncate text-texto-secundario">
              · {item.rotina.nome} {item.competencia}
            </span>
          </button>
          {detalhes && (
            <div id={idDetalhes} className="space-y-1.5 border-t border-borda px-3 py-2 text-sm text-texto" data-testid="detalhes-documento-conteudo">
              <p>
                <span className="text-texto-secundario">Rotina:</span>{' '}
                <Link to={`/interno/rotinas/${item.rotina.id}`} className="link">
                  {item.rotina.nome} {item.competencia}
                </Link>{' '}
                · <span className="text-texto-secundario">Responsável:</span> {item.responsavel ?? '—'} · <span className="text-texto-secundario">Prazo interno:</span> {formatarData(item.rotina.prazoInterno)}
              </p>
              {item.instrucoes && (
                <p>
                  <span className="text-texto-secundario">Instruções ao cliente:</span> {item.instrucoes}
                </p>
              )}
              {item.motivoComplemento && (
                <p>
                  <span className="text-texto-secundario">Complemento pedido antes:</span> {item.motivoComplemento}
                </p>
              )}
            </div>
          )}
        </div>

        <div>
          <h3 className="rotulo mb-1">{atuais.length === 1 ? 'Arquivo enviado' : 'Arquivos enviados'}</h3>
          <ul className="space-y-1" data-testid="arquivos-documento">
            {atuais.map((a) => (
              <li key={a.id} className={cx('flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-sm', a.id === previa ? 'border-borda-forte bg-destaque-suave' : 'border-borda bg-superficie')}>
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setPrevia(a.id)} aria-pressed={a.id === previa}>
                  <span className="block truncate font-medium text-texto">{a.nome}</span>
                  <span className="block text-xs text-texto-secundario">
                    {formatarTamanho(a.tamanho)} · {a.enviadoPor ?? '—'} · {formatarDataHora(a.criadoEm)}
                  </span>
                </button>
                <AcoesArquivo url={urlArquivo(a.id)} nome={a.nome} compacto />
              </li>
            ))}
          </ul>
          {anteriores.length > 0 && (
            <div className="mt-1">
              <button type="button" onClick={() => setVersoes(!versoes)} aria-expanded={versoes} aria-controls={versoes ? idVersoes : undefined} className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-medium text-destaque hover:bg-destaque-suave" data-testid="versoes-anteriores">
                <ChevronDown className={cx('h-4 w-4 transition-transform duration-150', versoes && 'rotate-180')} aria-hidden />
                Versões anteriores ({anteriores.length})
              </button>
              {versoes && (
                <ul id={idVersoes} className="space-y-1" data-testid="versoes-anteriores-lista">
                  {anteriores.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-borda px-3 py-1.5 text-sm">
                      <span className="min-w-0">
                        <span className="block truncate text-texto-secundario">{a.nome}</span>
                        <span className="block text-xs text-texto-secundario">
                          {formatarTamanho(a.tamanho)} · {a.enviadoPor ?? '—'} · {formatarDataHora(a.criadoEm)}
                        </span>
                      </span>
                      <AcoesArquivo url={urlArquivo(a.id)} nome={a.nome} compacto />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Moldura clara do tema; o PDF na largura do painel e com altura que cabe na tela */}
        <div className={cx('moldura-previa', temPrevia && 'h-[max(20rem,calc(100dvh-24rem))]')} data-testid="previa-documento">
          {arquivoPrevia && temPrevia ? (
            /\.pdf$/i.test(arquivoPrevia.nome) ? (
              <iframe title={`Pré-visualização de ${arquivoPrevia.nome}`} src={`${urlArquivo(arquivoPrevia.id)}?inline=1#view=FitH`} className="h-full w-full" />
            ) : (
              <img src={`${urlArquivo(arquivoPrevia.id)}?inline=1`} alt={arquivoPrevia.nome} className="h-full w-full object-contain" />
            )
          ) : (
            <EstadoVazio icone={<FileQuestion className="h-10 w-10" />} titulo="Pré-visualização indisponível" descricao="Este tipo de arquivo (XML, planilha, OFX, ZIP...) precisa ser baixado para conferência." />
          )}
        </div>
      </div>

      {telaCheia && <footer className="acoes-documento shrink-0 border-t border-borda bg-barra px-4 pt-3">{acoes}</footer>}
      {complemento && <ModalComplemento solicitacaoId={item.id} titulo={item.titulo} aoFechar={() => setComplemento(false)} />}
    </section>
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
        <CampoTexto rotulo="Motivo (o cliente verá este texto)" rows={4} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="ex.: Falta o extrato da conta poupança de outubro." obrigatorio />
        <p className="text-xs text-texto-secundario">Se o documento for obrigatório, a rotina volta para “Aguardando cliente”.</p>
      </div>
    </Modal>
  );
}
