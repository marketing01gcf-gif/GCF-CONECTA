import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardCheck, FileQuestion, MessageSquareWarning } from 'lucide-react';
import { REGIMES, ROTULO_REGIME, type Regime } from '@shared/dominio';
import { api, mensagemErro, qs } from '../../../lib/api';
import { useBuscaNaUrl } from '../../../lib/buscaNaUrl';
import { useAtraso } from '../../../lib/useAtraso';
import { BuscaEmpresas } from '../../../components/busca';
import { formatarCnpj, formatarData, formatarDataHora, formatarTamanho } from '../../../lib/formato';
import type { Paginado } from '../../../lib/tipos';
import { chave, rotuloDeChave, useCompetencias } from '../../../lib/competencias';
import { Abas, Alerta, Badge, Botao, CabecalhoPagina, CampoTexto, Carregando, Checkbox, cx, EstadoErro, EstadoVazio, Modal, Paginacao, PainelFiltros, useToast } from '../../../components/ui';
import { OpcoesCompetencia } from '../../../components/situacaoCompetencia';
import { BadgeStatusRotina } from '../../../components/status';
import { AcoesArquivo, type ArquivoInfo } from '../../../components/arquivos';
import { useGestao } from '../../../components/verMais';
import { useAuth } from '../../../auth/AuthContext';
import { regimeDaUrl } from '../Empresas';
import { FiltrosEmUso, type FiltroEmUso } from '../../../components/filtros';
import { competenciaDaUrl, DocumentosPorTributacao } from './DocumentosPorTributacao';

interface ItemFila {
  id: string;
  titulo: string;
  instrucoes: string | null;
  obrigatorio: boolean;
  avulsa: boolean;
  origem: string;
  ultimoEnvioEm: string;
  empresa: { id: string; razaoSocial: string; cnpj: string; regime: string };
  rotina: { id: string; nome: string; status: string; prazoInterno: string | null };
  competencia: string;
  responsavel: string | null;
  arquivos: (ArquivoInfo & { mime: string; substituido: boolean })[];
}

const PREVIA = /\.(pdf|png|jpe?g|gif|webp)$/i;
/** Item 4 — painel "Filtros" da fila aberto ou fechado (começa fechado; a escolha fica salva neste navegador) */
const CHAVE_FILTROS = 'gcf:documentos:filtros';
type AbaAnalise = 'fila' | 'tributacao';

/** "CNPJ · Tributação" da empresa (classe .dado-empresa, D282). */
function dadoEmpresa(e: { cnpj: string; regime: string }) {
  return `${formatarCnpj(e.cnpj)} · ${ROTULO_REGIME[e.regime as Regime] ?? e.regime}`;
}

/**
 * Análise de documentos (equipe), em duas abas — sem item novo no menu:
 * - "Aguardando análise (N)": a fila (pedidos com arquivo do cliente esperando a validação da equipe);
 * - "Por tributação" (?aba=tributacao): o que está configurado nas empresas de cada tributação, com as contagens.
 * Item 4 — os filtros da fila ficam na URL (?regime=, ?competencia=, ?minhaCarteira=) e dentro de "Filtros", como no
 * Painel; a busca fica sempre à mostra. A carteira do Fiscal continua valendo (o servidor garante).
 */
export function FilaDocumentos() {
  const veTudo = useAuth().tem('carteira.visualizarTudo');
  const [sp, setSp] = useSearchParams();
  const aba: AbaAnalise = sp.get('aba') === 'tributacao' ? 'tributacao' : 'fila';
  const regime = regimeDaUrl(sp.get('regime'));
  const competencia = competenciaDaUrl(sp.get('competencia'));
  // D252: o Fiscal já vê só a carteira dele; o filtro é de Gestor e Administrador
  const minha = veTudo && sp.get('minhaCarteira') === 'true';
  // D303 — na gestão: busca na URL, filtros principais à vista e o detalhe sem repetir o que já está na lista
  const gestao = useGestao();
  const [busca, setBusca] = useBuscaNaUrl(gestao);
  const buscaFeita = useAtraso(busca);
  const detalhe = useRef<HTMLDivElement>(null);
  const [pagina, setPagina] = useState(1);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const competencias = useCompetencias();
  // A fila carrega também na outra aba: o número dela fica no nome da aba
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'fila', buscaFeita, regime, competencia, minha, pagina],
    queryFn: () => api.get<Paginado<ItemFila>>(`/interno/documentos/fila${qs({ busca: buscaFeita, regime, competencia, minhaCarteira: minha, pagina, porPagina: 20 })}`),
    placeholderData: (anterior) => anterior,
  });
  const itens = data?.itens ?? [];
  const atual = itens.find((i) => i.id === selecionado) ?? itens[0] ?? null;

  useEffect(() => {
    if (itens.length && !itens.some((i) => i.id === selecionado)) setSelecionado(itens[0].id);
  }, [itens, selecionado]);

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
  /** Com a lista em cima do detalhe (até 1023 px), escolher um item leva a tela até ele. */
  const escolher = (id: string) => {
    setSelecionado(id);
    if (gestao && window.matchMedia('(max-width: 1023.98px)').matches) requestAnimationFrame(() => detalhe.current?.scrollIntoView({ block: 'start' }));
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
        aoMudar={(nova) => definir({ aba: nova === 'fila' ? '' : nova })}
      />
      {aba === 'tributacao' ? (
        // "Ver na fila (N em análise)" leva a tributação e a competência; a busca digitada antes sai, para a fila mostrar o mesmo N
        <DocumentosPorTributacao aoAbrirFila={() => mudarBusca('')} />
      ) : (
        <>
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
            <div className={cx('grid gap-4 lg:grid-cols-5', gestao && 'lg:items-start')}>
              <div className="sombra-suave overflow-hidden rounded-2xl border border-borda bg-bloco lg:col-span-2">
                <ul className="max-h-[70vh] divide-y divide-borda overflow-y-auto">
                  {itens.map((i) => (
                    <li key={i.id}>
                      <button type="button" onClick={() => escolher(i.id)} className={cx('w-full px-4 py-3 text-left hover:bg-superficie-elevada', atual?.id === i.id && 'bg-destaque-suave hover:bg-destaque-suave')} data-testid="item-fila">
                        <p className="truncate font-medium text-texto">{i.empresa.razaoSocial}</p>
                        {/* Item 4: CNPJ e tributação da empresa (mesma classe do Painel, D282) */}
                        <p className="dado-empresa break-words" data-testid="dado-empresa-fila">
                          {dadoEmpresa(i.empresa)}
                        </p>
                        <p className="text-sm text-texto">
                          {i.titulo} {i.avulsa && <Badge cor="cinza">avulso</Badge>} {!i.obrigatorio && <span className="text-xs text-texto-terciario">(opcional)</span>}
                        </p>
                        <p className="text-xs text-texto-secundario">
                          {i.rotina.nome} {i.competencia} · enviado {formatarDataHora(i.ultimoEnvioEm)}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
                <Paginacao pagina={pagina} porPagina={20} total={data!.total} aoMudar={setPagina} />
              </div>
              <div ref={detalhe} className={cx('lg:col-span-3', gestao && 'min-w-0 scroll-mt-20')}>
                {atual && <PainelAnalise key={atual.id} item={atual} gestao={gestao} />}
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}

function PainelAnalise({ item, gestao }: { item: ItemFila; gestao: boolean }) {
  const atuais = item.arquivos.filter((a) => !a.substituido && !a.removido);
  const [previa, setPrevia] = useState<string | null>(atuais[0]?.id ?? null);
  const [complemento, setComplemento] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const aceitar = useMutation({
    mutationFn: () => api.post(`/interno/solicitacoes/${item.id}/aceitar`),
    onSuccess: () => {
      toast('sucesso', `"${item.titulo}" aceito.`);
      qc.invalidateQueries({ queryKey: ['interno'] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const arquivoPrevia = atuais.find((a) => a.id === previa);
  const temPrevia = !!arquivoPrevia && PREVIA.test(arquivoPrevia.nome);

  return (
    <div className="space-y-3 sombra-suave rounded-2xl border border-borda bg-bloco p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link to={`/interno/empresas/${item.empresa.id}`} className="font-semibold link">
            {item.empresa.razaoSocial}
          </Link>
          {/* Na gestão, o CNPJ e a tributação ficam só na lista */}
          {!gestao && <p className="dado-empresa">{dadoEmpresa(item.empresa)}</p>}
          <p className="mt-1 text-sm">
            <strong>{item.titulo}</strong> — <Link to={`/interno/rotinas/${item.rotina.id}`} className="link">{item.rotina.nome} {item.competencia}</Link>
          </p>
          <p className="text-xs text-texto-secundario">
            Responsável: {item.responsavel ?? '—'} · Prazo interno: {formatarData(item.rotina.prazoInterno)}
          </p>
        </div>
        <BadgeStatusRotina status={item.rotina.status} />
      </div>
      {item.instrucoes && <p className="rounded-lg bg-superficie-elevada p-2 text-xs text-texto-secundario">Instruções ao cliente: {item.instrucoes}</p>}

      <ul className="space-y-1">
        {item.arquivos.map((a) => (
          <li key={a.id} className={cx('flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-sm', a.id === previa ? 'border-destaque/40 bg-destaque-suave' : 'border-borda', a.substituido && 'opacity-60')}>
            <button type="button" className="min-w-0 truncate text-left" onClick={() => setPrevia(a.id)} disabled={a.substituido}>
              {a.nome} <span className="text-xs text-texto-terciario">({formatarTamanho(a.tamanho)}) · {a.enviadoPor}{!(gestao && item.arquivos.length === 1) && <> · {formatarDataHora(a.criadoEm)}</>}</span>
              {a.substituido && <Badge className="ml-1">versão anterior</Badge>}
            </button>
            {!a.removido && <AcoesArquivo url={`/api/interno/arquivos/${a.id}`} nome={a.nome} compacto />}
          </li>
        ))}
      </ul>

      {/* Sem pré-visualização, a gestão não reserva a altura da tela */}
      <div className={cx((temPrevia || !gestao) && 'h-[55vh]', 'overflow-hidden rounded-lg border border-borda bg-superficie-elevada')}>
        {arquivoPrevia && PREVIA.test(arquivoPrevia.nome) ? (
          /\.pdf$/i.test(arquivoPrevia.nome) ? (
            <iframe title={`Pré-visualização de ${arquivoPrevia.nome}`} src={`/api/interno/arquivos/${arquivoPrevia.id}?inline=1`} className="h-full w-full" />
          ) : (
            <img src={`/api/interno/arquivos/${arquivoPrevia.id}?inline=1`} alt={arquivoPrevia.nome} className="h-full w-full object-contain" />
          )
        ) : (
          <EstadoVazio icone={<FileQuestion className="h-10 w-10" />} titulo="Pré-visualização indisponível" descricao="Este tipo de arquivo (XML, planilha, OFX, ZIP...) precisa ser baixado para conferência." />
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <Botao variante="secundario" icone={<MessageSquareWarning className="h-4 w-4" />} onClick={() => setComplemento(true)}>
          Solicitar complemento/substituição
        </Botao>
        <Botao variante="sucesso" icone={<Check className="h-4 w-4" />} carregando={aceitar.isPending} onClick={() => aceitar.mutate()}>
          Aceitar
        </Botao>
      </div>
      {complemento && <ModalComplemento solicitacaoId={item.id} titulo={item.titulo} aoFechar={() => setComplemento(false)} />}
    </div>
  );
}

export function ModalComplemento({ solicitacaoId, titulo, aoFechar }: { solicitacaoId: string; titulo: string; aoFechar: () => void }) {
  const [motivo, setMotivo] = useState('');
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post(`/interno/solicitacoes/${solicitacaoId}/complemento`, { motivo }),
    onSuccess: () => {
      toast('sucesso', 'Complemento solicitado. O cliente foi avisado.');
      qc.invalidateQueries({ queryKey: ['interno'] });
      aoFechar();
    },
  });
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={`Solicitar complemento — ${titulo}`}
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
