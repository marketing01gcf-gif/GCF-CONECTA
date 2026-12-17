import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Layers } from 'lucide-react';
import { parseCompetencia } from '@shared/dominio';
import { api, qs } from '../../../lib/api';
import { chave, rotuloDeChave, useCompetencias } from '../../../lib/competencias';
import { Badge, Carregando, classeBotao, cx, Dica, EstadoErro, EstadoVazio } from '../../../components/ui';
import { OpcoesCompetencia } from '../../../components/situacaoCompetencia';

/** Competência vinda da URL, no formato da API (AAAA-MM); valor estranho = sem filtro. */
export function competenciaDaUrl(valor: string | null): string {
  const c = valor ? parseCompetencia(valor) : null;
  return c ? chave(c) : '';
}

interface DocumentoNaTributacao {
  tipoDocumentoId: string;
  nome: string;
  /** Empresas com o documento pedido na competência */
  empresas: number;
  /** Pendente ou com complemento pedido */
  pendentes: number;
  emAnalise: number;
  /** Aceitos, inclusive os recebidos fora do portal */
  recebidos: number;
  recebidosForaPortal: number;
}

interface Tributacao {
  regime: string;
  rotulo: string;
  empresas: number;
  rotinas: { tipoRotinaId: string; nome: string; empresas: number }[];
  documentos: DocumentoNaTributacao[];
  totais: { pendentes: number; emAnalise: number; recebidos: number };
}

interface RespostaPorTributacao {
  competencia: { chave: string; rotulo: string } | null;
  tributacoes: Tributacao[];
}

const AVISO = 'O cadastro ainda não liga documentos à tributação. Esta visão mostra o que está configurado nas empresas de cada tributação.';
const COMO_CONTA = 'Os números contam os documentos pedidos na competência, não as rotinas — por isso podem ser diferentes dos cartões do Painel. “Recebidos” inclui os recebidos fora do portal.';

const nEmpresas = (n: number) => `${n} ${n === 1 ? 'empresa' : 'empresas'}`;
const nPendentes = (n: number) => `${n} ${n === 1 ? 'pendente' : 'pendentes'}`;
const nRecebidos = (n: number) => `${n} ${n === 1 ? 'recebido' : 'recebidos'}`;

type Contagem = { pendentes: number; emAnalise: number; recebidos: number };

/**
 * D340 — barra de progresso empilhada: recebidos, em análise e pendentes, nessa ordem. Só reforça os números, que estão
 * sempre escritos ao lado (para o leitor de tela, a barra é uma imagem com a frase inteira).
 */
function BarraEmpilhada({ c, mini, className }: { c: Contagem; mini?: boolean; className?: string }) {
  const total = c.recebidos + c.emAnalise + c.pendentes;
  const largura = (n: number) => `${total ? (n / total) * 100 : 0}%`;
  return (
    <span role="img" aria-label={`${nRecebidos(c.recebidos)}, ${c.emAnalise} em análise e ${nPendentes(c.pendentes)}`} className={cx('barra-empilhada', mini && 'mini', className)} data-testid="barra-empilhada">
      {c.recebidos > 0 && <span className="bg-sucesso-faixa" style={{ width: largura(c.recebidos) }} />}
      {c.emAnalise > 0 && <span className="bg-info-faixa" style={{ width: largura(c.emAnalise) }} />}
      {c.pendentes > 0 && <span className="bg-atencao-faixa" style={{ width: largura(c.pendentes) }} />}
    </span>
  );
}

/**
 * Item 4 — aba "Por tributação" da Análise de documentos (?aba=tributacao). Para cada tributação com empresas no
 * recorte (o Fiscal, só a carteira dele): quantas empresas, as rotinas configuradas nelas e os documentos pedidos na
 * competência, com pendentes, em análise e recebidos. O cadastro ainda não liga documento nem rotina à tributação:
 * a tela mostra o que está CONFIGURADO nas empresas de cada uma, e diz isso no "i".
 * Competência na URL (?competencia=AAAA-MM); sem ela, a mais recente (a mesma do Painel).
 * `aoAbrirFila`: chamado ao seguir "Ver na fila" (a fila tira a busca digitada, para mostrar o mesmo número).
 * D340 — redesenho: uma linha por tributação (nome, empresas, barra empilhada e os três números), que abre o bloco com
 * as rotinas em etiquetas e os documentos em linhas simples. Fechados, menos o primeiro com pendência. Só apresentação:
 * os números são os mesmos da API.
 */
export function DocumentosPorTributacao({ aoAbrirFila }: { aoAbrirFila?: () => void }) {
  const [sp, setSp] = useSearchParams();
  const competencia = competenciaDaUrl(sp.get('competencia'));
  const competencias = useCompetencias();
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['interno', 'documentos-por-tributacao', competencia],
    queryFn: () => api.get<RespostaPorTributacao>(`/interno/documentos/por-tributacao${qs({ competencia })}`),
    placeholderData: (anterior) => anterior,
  });
  const comp = data?.competencia ?? null;
  const escolher = (valor: string) => {
    const novo = new URLSearchParams(sp);
    if (valor) novo.set('competencia', valor);
    else novo.delete('competencia');
    setSp(novo, { replace: true });
  };
  // Aberto por padrão: só o primeiro bloco com pendência
  const primeiroComPendencia = data?.tributacoes.find((t) => t.totais.pendentes > 0)?.regime ?? null;

  return (
    <div data-testid="documentos-por-tributacao">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="inline-flex items-center gap-2 text-sm text-texto">
          Competência
          <select className="campo-input w-52" value={competencia || comp?.chave || ''} onChange={(e) => escolher(e.target.value)}>
            <OpcoesCompetencia lista={competencias.data} />
          </select>
        </label>
        {isFetching && !isLoading && <span className="text-xs text-texto-terciario">atualizando...</span>}
        {/* D303/D340 — uma frase curta; a explicação abre no "i" */}
        <p className="text-sm text-texto-secundario" data-testid="aviso-tributacao">
          O que está configurado em cada tributação.
          <Dica
            className="ml-1"
            rotulo="Como ler estes números"
            texto={
              <span className="block space-y-1.5">
                <span className="block">{AVISO}</span>
                <span className="block">{COMO_CONTA}</span>
              </span>
            }
          />
        </p>
      </div>
      {isLoading ? (
        <Carregando />
      ) : error ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : !comp ? (
        <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
          {/* Link com uma competência que não foi aberta: diz qual é, em vez de "nenhuma competência aberta" */}
          {competencia ? (
            <EstadoVazio icone={<Layers className="h-10 w-10" />} titulo={`A competência ${rotuloDeChave(competencia)} não foi aberta`} descricao="Escolha outra competência." />
          ) : (
            <EstadoVazio icone={<Layers className="h-10 w-10" />} titulo="Nenhuma competência aberta" descricao="Quando a competência for aberta, os documentos de cada tributação aparecem aqui." />
          )}
        </div>
      ) : data!.tributacoes.length === 0 ? (
        <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
          <EstadoVazio icone={<Layers className="h-10 w-10" />} titulo="Nenhuma empresa com rotina nesta competência" descricao="Nada por aqui — escolha outra competência." />
        </div>
      ) : (
        <div className="space-y-2">
          {data!.tributacoes.map((t) => (
            // A chave muda com a competência: cada competência volta ao padrão (aberto só o primeiro com pendência)
            <BlocoTributacao key={`${comp.chave}-${t.regime}`} t={t} competencia={comp} abertoNoInicio={t.regime === primeiroComPendencia} aoAbrirFila={aoAbrirFila} />
          ))}
        </div>
      )}
    </div>
  );
}

function BlocoTributacao({ t, competencia, abertoNoInicio, aoAbrirFila }: { t: Tributacao; competencia: { chave: string; rotulo: string }; abertoNoInicio: boolean; aoAbrirFila?: () => void }) {
  const [aberto, setAberto] = useState(abertoNoInicio);
  const idTitulo = `tributacao-${t.regime}`;
  const idConteudo = useId();
  // Documentos com tudo recebido vão para o fim (a ordem da API vale dentro de cada parte)
  const completo = (d: DocumentoNaTributacao) => d.pendentes === 0 && d.emAnalise === 0;
  const documentos = [...t.documentos.filter((d) => !completo(d)), ...t.documentos.filter(completo)];
  return (
    <section className="sombra-suave rounded-2xl border border-borda bg-superficie" aria-labelledby={idTitulo} data-testid="tributacao" data-regime={t.regime} data-aberto={aberto ? 'true' : 'false'}>
      {/* A linha de resumo (um div: o <header> do cartão ganha o fundo de cabeçalho e cantos só em cima) */}
      {/* No computador largo, colunas de largura fixa: nome, barra, números e botões alinhados de um bloco para o outro.
          Abaixo disso, em linhas: nome, a barra na largura toda, os números e os botões */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 sm:px-4 xl:grid xl:grid-cols-[17rem_minmax(6rem,1fr)_19.5rem_12.5rem]" data-testid="cabecalho-tributacao">
        <span className="inline-flex min-w-0 items-center gap-2">
          {/* O título é o botão que abre e fecha o bloco (padrão de sanfona: o botão dentro do título) */}
          <h2 id={idTitulo} className="titulo-secao whitespace-nowrap">
            <button type="button" onClick={() => setAberto(!aberto)} aria-expanded={aberto} aria-controls={aberto ? idConteudo : undefined} className="-ml-1 inline-flex min-h-11 items-center gap-2 rounded-md px-1 text-left" data-testid="ver-mais-tributacao">
              <ChevronDown className={cx('h-4 w-4 shrink-0 text-texto-secundario transition-transform duration-150', !aberto && '-rotate-90')} aria-hidden />
              {t.rotulo}
            </button>
          </h2>
          <span className="text-sm whitespace-nowrap text-texto-secundario" data-testid="empresas-tributacao" title={`${nEmpresas(t.empresas)} com rotina em ${competencia.rotulo}`}>
            {nEmpresas(t.empresas)}
          </span>
        </span>
        <BarraEmpilhada c={t.totais} className="basis-full xl:basis-auto" />
        <span className="flex flex-wrap items-center gap-1.5" data-testid="totais-tributacao">
          <Badge cor="verde" redondo>
            {nRecebidos(t.totais.recebidos)}
          </Badge>
          <Badge cor="azul" redondo>
            {t.totais.emAnalise} em análise
          </Badge>
          <Badge cor="ambar" redondo>
            {nPendentes(t.totais.pendentes)}
          </Badge>
        </span>
        {/* O Painel usa o mesmo recorte (competência + carteira + tributação): o número de empresas é o mesmo lá */}
        <span className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          <Link to={`/interno/painel${qs({ competencia: competencia.chave, regime: t.regime })}`} className={classeBotao('secundario', 'sm')} data-testid="ver-no-painel">
            Ver no Painel
          </Link>
          {t.totais.emAnalise > 0 && (
            <Link to={`/interno/documentos${qs({ regime: t.regime, competencia: competencia.chave })}`} className={classeBotao('secundario', 'sm')} data-testid="ver-na-fila" onClick={aoAbrirFila}>
              Ver na fila
            </Link>
          )}
        </span>
      </div>
      {aberto && (
        <div id={idConteudo} className="space-y-3 border-t border-borda px-3 py-3 sm:px-4">
          <div>
            <h3 className="rotulo mb-1.5">Rotinas</h3>
            <ul className="flex flex-wrap gap-1.5" data-testid="rotinas-tributacao">
              {t.rotinas.map((r) => (
                <li key={r.tipoRotinaId}>
                  <Badge cor="marca" redondo titulo={`${r.nome}: ${nEmpresas(r.empresas)}`}>
                    {r.nome} · {r.empresas}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="rotulo mb-1">Documentos pedidos em {competencia.rotulo}</h3>
            {documentos.length === 0 ? (
              <p className="text-sm text-texto-secundario">Nenhum documento pedido nesta competência.</p>
            ) : (
              <ul className="divide-y divide-borda" data-testid="documentos-tributacao">
                {documentos.map((d) => (
                  <LinhaDocumento key={d.tipoDocumentoId} d={d} completo={completo(d)} />
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Uma linha por documento: o nome, quantos pendentes e a mini barra; em análise e recebidos numa linha pequena (e
 * ao passar o mouse). "X de Y empresas" quando cada empresa tem um pedido; senão, a conta é de pedidos (o número da
 * API não muda).
 */
function LinhaDocumento({ d, completo }: { d: DocumentoNaTributacao; completo: boolean }) {
  const pedidos = d.pendentes + d.emAnalise + d.recebidos;
  // "5 de 9 empresas pendentes": o "pendentes" concorda com as empresas (ou os pedidos), como na fala
  const principal = completo
    ? 'Tudo recebido'
    : pedidos === d.empresas
      ? d.pendentes === 0
        ? 'Nenhuma empresa pendente'
        : `${d.pendentes} de ${d.empresas} ${d.empresas === 1 ? 'empresa pendente' : 'empresas pendentes'}`
      : d.pendentes === 0
        ? 'Nenhum pedido pendente'
        : `${d.pendentes} de ${pedidos} pedidos pendentes`;
  // Com mais de um pedido por empresa, quantas empresas vai na linha pequena
  const apoio = `${pedidos === d.empresas ? '' : `${nEmpresas(d.empresas)} · `}${d.emAnalise} em análise · ${nRecebidos(d.recebidos)}${d.recebidosForaPortal > 0 ? ` (${d.recebidosForaPortal} fora do portal)` : ''}`;
  return (
    <li className="grid items-center gap-x-4 gap-y-1 py-2 sm:grid-cols-[minmax(0,1fr)_16rem]" title={apoio} data-testid="documento-tributacao" data-completo={completo ? 'true' : 'false'}>
      <div className="min-w-0">
        <p className={cx('break-words', completo ? 'text-texto-secundario' : 'font-medium text-texto')} data-testid="nome-documento-tributacao">
          {d.nome}
        </p>
        <p className="text-xs text-texto-secundario" data-testid="apoio-documento-tributacao">
          {apoio}
        </p>
      </div>
      <div className="min-w-0">
        <p className={cx('text-sm', completo ? 'text-texto-secundario' : 'text-texto')} data-testid="pendentes-documento-tributacao">
          {principal}
        </p>
        <BarraEmpilhada c={d} mini className="mt-1" />
      </div>
    </li>
  );
}
