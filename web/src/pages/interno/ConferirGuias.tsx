import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FileCheck2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { api, mensagemErro, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarData, formatarDataHora, formatarMoeda } from '../../lib/formato';
import type { TipoEntrega } from '@shared/dominio';
import { nomeTipoEntrega } from '@shared/tiposEntrega';
import { MENSAGEM_GUIA_COM_PAGAMENTO } from '@shared/guias';
import { Alerta, Badge, Botao, CabecalhoPagina, Carregando, EstadoErro, EstadoVazio, Modal, cx, useToast } from '../../components/ui';
import { useGestao } from '../../components/verMais';

/** 8.8 — guia importada aguardando o "Conferir e publicar" (CNPJ da guia sempre mascarado). */
export interface GuiaAguardando {
  id: string;
  titulo: string;
  tipo: TipoEntrega;
  tipoNome?: string | null;
  empresa: { id: string; razaoSocial: string; cnpj: string };
  cnpjGuia: string | null;
  situacaoCnpj: 'CONFERE' | 'OUTRO_CNPJ' | 'SEM_CNPJ';
  competencia: string;
  vencimento: string | null;
  valorCentavos: number | null;
  sugestaoPendente: boolean;
  conferencia: string | null;
  origem: string;
  importadaEm: string;
  rotina: { id: string; nome: string; status: string };
  arquivos: { id: string; nome: string; mime: string }[];
  lote: { id: string; nome: string | null; criadoEm: string } | null;
  /** D345 — guia que esta substitui ao ser publicada (só guia sem pagamento informado) */
  substituira?: { id: string; titulo: string; vencimento: string | null } | null;
  /** D345 — a sugestão da importação aponta para uma guia que recebeu pagamento depois */
  substituiGuiaPaga?: boolean;
  /** D345 — guias da rotina com pagamento informado (ficam guardadas; esta entra ao lado) */
  guiasPagas?: { id: string; titulo: string; vencimento: string | null }[];
  podeOperar: boolean;
}

/** D345 — o que a publicação faz com as guias que já estão com o cliente. */
function SubstituicaoDaGuia({ g, compacto }: { g: GuiaAguardando; compacto?: boolean }) {
  const pagas = g.guiasPagas ?? [];
  const lista = pagas.map((p) => `“${p.titulo}”`).join(', ');
  if (compacto) {
    return (
      <>
        {g.substituira && <span className="text-xs text-texto-secundario">Substitui “{g.substituira.titulo}”</span>}
        {pagas.length > 0 && (
          <span className="inline-flex items-center gap-1 text-xs text-atencao">
            <ShieldAlert className="h-3.5 w-3.5" /> Ao lado de guia paga: {lista}
          </span>
        )}
      </>
    );
  }
  if (!g.substituira && pagas.length === 0) return null;
  return (
    <div className="mt-2 space-y-2" data-testid="substituicao-da-guia">
      {g.substituira && (
        <p className="text-sm text-texto">
          Ao publicar, esta guia substitui <strong>“{g.substituira.titulo}”</strong>
          {g.substituira.vencimento && ` (vencimento ${formatarData(g.substituira.vencimento)})`}, que fica no histórico.
        </p>
      )}
      {pagas.length > 0 && (
        <Alerta tipo="aviso" titulo={`${MENSAGEM_GUIA_COM_PAGAMENTO}: ${lista}`}>
          {g.substituiGuiaPaga
            ? 'A importação sugeriu substituir essa guia, mas ela já tem pagamento informado e fica guardada. Se esta guia é uma cobrança a mais, publique-a como guia complementar, ao lado da paga.'
            : 'A guia paga fica guardada. Esta entra ao lado dela, como guia complementar: confira se não é a mesma cobrança, para o cliente não pagar duas vezes.'}
        </Alerta>
      )}
    </div>
  );
}

interface ResultadoConferencia {
  publicadas: { entregaId: string; titulo: string; empresa: string }[];
  bloqueadas: { entregaId: string; titulo: string; empresa: string; motivo: string }[];
  ignoradas: { entregaId: string; titulo: string; empresa: string; motivo: string }[];
}

const ROTULO_LEITURA: Record<string, string> = { CONTEUDO: 'Conferido pelo conteúdo', PARCIAL: 'Conferido parcialmente', APENAS_NOME: 'Apenas pelo nome', MANUAL: 'Vínculo manual' };

function SituacaoCnpj({ g }: { g: GuiaAguardando }) {
  if (g.situacaoCnpj === 'CONFERE') return <Badge cor="verde">CNPJ confere</Badge>;
  if (g.situacaoCnpj === 'OUTRO_CNPJ') return <Badge cor="vermelho">CNPJ diferente — publicação bloqueada</Badge>;
  return <Badge cor="ambar">CNPJ não lido no PDF</Badge>;
}

export function ConferirGuias() {
  const [sp] = useSearchParams();
  const gestao = useGestao();
  const veTudo = useAuth().tem('carteira.visualizarTudo');
  // D317 — o responsável é escolhido no topo da Conferência (só quem vê o escritório todo)
  const filtros = { rotina: sp.get('rotina') ?? '', lote: sp.get('lote') ?? '', responsavelId: veTudo ? (sp.get('responsavelId') ?? '') : '' };
  const qc = useQueryClient();
  const toast = useToast();
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [atualId, setAtualId] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<string[] | null>(null);
  const [resultado, setResultado] = useState<ResultadoConferencia | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['interno', 'guias-importadas', filtros],
    queryFn: () => api.get<{ itens: GuiaAguardando[]; total: number }>(`/interno/guias-importadas${qs(filtros)}`),
  });
  const itens = data?.itens ?? [];
  const atual = itens.find((g) => g.id === atualId) ?? itens[0] ?? null;
  // D345: a guia que substituiria uma guia paga só sai depois de o fiscal escolher publicá-la ao lado (complementar)
  const publicaveis = itens.filter((g) => g.podeOperar && g.situacaoCnpj !== 'OUTRO_CNPJ' && !g.substituiGuiaPaga);

  // Guias que saíram da lista (publicadas por outra pessoa) deixam de ficar marcadas
  useEffect(() => {
    setMarcadas((m) => new Set([...m].filter((id) => itens.some((g) => g.id === id))));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const conferir = useMutation({
    mutationFn: (entregaIds: string[]) => api.post<ResultadoConferencia>('/interno/guias-importadas/conferir', { entregaIds }),
    onSuccess: (r) => {
      setConfirmar(null);
      setResultado(r);
      setMarcadas(new Set());
      if (r.publicadas.length) toast('sucesso', `${r.publicadas.length} guia(s) conferida(s) e publicada(s) ao cliente.`);
      if (r.bloqueadas.length || r.ignoradas.length) toast('info', `${r.bloqueadas.length + r.ignoradas.length} guia(s) não publicada(s): veja o motivo na tela.`);
      qc.invalidateQueries({ queryKey: ['interno'] });
    },
    onError: (e) => {
      setConfirmar(null);
      toast('erro', mensagemErro(e));
      refetch();
    },
  });

  // D345 — a importação sugeriu substituir uma guia que recebeu pagamento depois: tirar a substituição e publicar ao lado
  const semSubstituir = useMutation({
    mutationFn: (entregaId: string) => api.patch(`/interno/entregas/${entregaId}`, { substituiEntregaId: null }),
    onSuccess: () => {
      toast('sucesso', 'Pronto: esta guia será publicada ao lado da guia paga, como guia complementar.');
      refetch();
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });

  const alternar = (id: string) =>
    setMarcadas((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const guiasConfirmar = itens.filter((g) => confirmar?.includes(g.id));

  return (
    <>
      <CabecalhoPagina
        titulo="Conferir guias importadas"
        subtitulo={gestao ? undefined : 'Guias trazidas pela automação ou pela importação em lote. Nenhuma aparece ao cliente, nem gera aviso ou e-mail, antes de alguém da equipe conferir e clicar em “Publicar para o cliente”.'}
        acoes={
          marcadas.size > 0 && (
            <Botao variante="sucesso" icone={<ShieldCheck className="h-4 w-4" />} onClick={() => setConfirmar([...marcadas])} data-testid="conferir-marcadas">
              Publicar marcadas para o cliente ({marcadas.size})
            </Botao>
          )
        }
      />

      {(filtros.rotina || filtros.lote) && (
        <Alerta tipo="info" className="mb-3">
          Mostrando só as guias {filtros.rotina ? 'desta rotina' : 'deste lote'}.{' '}
          <Link to="/interno/conferencia?aba=guias" className="link">
            Ver todas
          </Link>
        </Alerta>
      )}

      {resultado && (resultado.bloqueadas.length > 0 || resultado.ignoradas.length > 0) && (
        <Alerta tipo={resultado.bloqueadas.length ? 'erro' : 'aviso'} titulo="Guias não publicadas" className="mb-3">
          <ul className="mt-1 list-disc space-y-1 pl-4" data-testid="resultado-nao-publicadas">
            {[...resultado.bloqueadas, ...resultado.ignoradas].map((i) => (
              <li key={i.entregaId}>
                <strong>{i.empresa}</strong> — {i.titulo}: {i.motivo}
              </li>
            ))}
          </ul>
        </Alerta>
      )}

      {isLoading ? (
        <Carregando />
      ) : error ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : itens.length === 0 ? (
        <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
          <EstadoVazio icone={<FileCheck2 className="h-10 w-10" />} titulo="Nenhuma guia aguardando conferência" descricao="As guias importadas aparecem aqui até alguém da equipe conferir e publicar." />
        </div>
      ) : (
        <div className={cx('grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]', gestao && 'lg:items-start')}>
          <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
            <div className="flex flex-wrap items-center gap-3 border-b border-borda px-4 py-2 text-sm">
              <label className="inline-flex items-center gap-2 text-texto">
                <input
                  type="checkbox"
                  aria-label="Marcar todas as guias que podem ser publicadas"
                  checked={publicaveis.length > 0 && publicaveis.every((g) => marcadas.has(g.id))}
                  onChange={(e) => setMarcadas(e.target.checked ? new Set(publicaveis.map((g) => g.id)) : new Set())}
                />
                Marcar todas
              </label>
              {/* D305 — na gestão, o total já está na aba; aqui só quando a lista está filtrada (lote ou rotina) */}
              {(!gestao || filtros.rotina || filtros.lote) && <span className="text-texto-secundario">{itens.length} guia(s) aguardando conferência</span>}
            </div>
            <ul className="divide-y divide-borda" data-testid="lista-guias">
              {itens.map((g) => {
                const bloqueada = g.situacaoCnpj === 'OUTRO_CNPJ' || !!g.substituiGuiaPaga;
                return (
                  <li key={g.id} className={cx('flex gap-3 px-4 py-3', atual?.id === g.id && 'bg-destaque-suave')} data-testid="guia-aguardando">
                    {/* Toque de 44 px em volta da caixa (no celular a caixa sozinha teria 20 px) */}
                    <label className="-my-2.5 -ml-3 flex h-11 w-11 shrink-0 cursor-pointer items-start justify-center pt-3">
                      <input
                        type="checkbox"
                        aria-label={`Marcar ${g.empresa.razaoSocial} — ${g.titulo}`}
                        checked={marcadas.has(g.id)}
                        disabled={!g.podeOperar || bloqueada}
                        onChange={() => alternar(g.id)}
                      />
                    </label>
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setAtualId(g.id)}>
                      <p className="font-medium text-texto">{g.empresa.razaoSocial}</p>
                      <p className="text-xs text-texto-secundario">
                        {g.titulo} · competência {g.competencia}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {/* Na gestão, a lista só marca a exceção; "CNPJ confere" fica no detalhe */}
                        {(!gestao || g.situacaoCnpj !== 'CONFERE') && <SituacaoCnpj g={g} />}
                        {/* D252: o selo "Fora da sua carteira" saiu — o Fiscal só recebe guias da carteira dele */}
                        {g.rotina.status === 'AGUARDANDO_CLIENTE' && <Badge cor="ambar">Rotina aguardando o cliente</Badge>}
                        {(g.guiasPagas?.length ?? 0) > 0 && <Badge cor="ambar">Rotina com guia paga</Badge>}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {atual && (
            <div className="sombra-suave rounded-2xl border border-borda bg-bloco" data-testid="detalhe-guia">
              <div className="border-b border-borda px-4 py-3">
                <p className="text-base font-semibold text-texto">{atual.empresa.razaoSocial}</p>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-texto-secundario">Empresa no sistema</dt>
                    <dd className="text-texto">{atual.empresa.cnpj}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-texto-secundario">CNPJ da guia</dt>
                    <dd className="text-texto" data-testid="cnpj-guia">
                      {atual.cnpjGuia ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-texto-secundario">Competência</dt>
                    <dd className="text-texto">{atual.competencia}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-texto-secundario">Vencimento</dt>
                    <dd className="text-texto">{atual.vencimento ? formatarData(atual.vencimento) : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-texto-secundario">Valor</dt>
                    <dd className="text-texto" data-testid="valor-guia">
                      {atual.valorCentavos !== null ? formatarMoeda(atual.valorCentavos) : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-texto-secundario">Documento</dt>
                    <dd className="text-texto">{nomeTipoEntrega(atual)}</dd>
                  </div>
                </dl>
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <SituacaoCnpj g={atual} />
                  {atual.conferencia && <Badge cor={atual.conferencia === 'CONTEUDO' ? 'verde' : 'ambar'}>{ROTULO_LEITURA[atual.conferencia] ?? atual.conferencia}</Badge>}
                  <span className="text-xs text-texto-secundario">
                    Importada em {formatarDataHora(atual.importadaEm)}
                    {atual.lote?.nome && ` · lote ${atual.lote.nome}`}
                  </span>
                </div>
                <SubstituicaoDaGuia g={atual} />
                {atual.situacaoCnpj === 'OUTRO_CNPJ' && (
                  <Alerta tipo="erro" className="mt-2">
                    O CNPJ lido no PDF não é o da empresa. A publicação fica bloqueada: confira se o arquivo é desta empresa e, se não for, cancele a entrega na rotina.
                  </Alerta>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {atual.podeOperar && atual.situacaoCnpj !== 'OUTRO_CNPJ' && atual.substituiGuiaPaga && (
                    <Botao variante="secundario" carregando={semSubstituir.isPending} onClick={() => semSubstituir.mutate(atual.id)} data-testid="publicar-complementar">
                      Não substituir: publicar ao lado da paga
                    </Botao>
                  )}
                  {atual.podeOperar && atual.situacaoCnpj !== 'OUTRO_CNPJ' && !atual.substituiGuiaPaga && (
                    <Botao variante="sucesso" icone={<ShieldCheck className="h-4 w-4" />} onClick={() => setConfirmar([atual.id])} data-testid="conferir-uma">
                      Publicar para o cliente
                    </Botao>
                  )}
                  <Link to={`/interno/rotinas/${atual.rotina.id}`}>
                    <Botao variante="secundario">Abrir a rotina</Botao>
                  </Link>
                  {atual.arquivos[0] && (
                    <a href={`/api/interno/arquivos/${atual.arquivos[0].id}?inline=1`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 self-center text-sm link">
                      <ExternalLink className="h-4 w-4" /> Abrir o PDF em outra aba
                    </a>
                  )}
                </div>
              </div>
              {atual.arquivos[0] ? (
                <iframe key={atual.arquivos[0].id} title={`PDF: ${atual.arquivos[0].nome}`} src={`/api/interno/arquivos/${atual.arquivos[0].id}?inline=1`} className="hidden h-[70vh] w-full rounded-b-xl bg-white lg:block" />
              ) : (
                <p className="px-4 py-6 text-sm text-texto-secundario">Esta guia não tem arquivo.</p>
              )}
            </div>
          )}
        </div>
      )}

      <Modal
        aberto={!!confirmar}
        aoFechar={() => !conferir.isPending && setConfirmar(null)}
        titulo="Publicar para o cliente"
        rodape={
          <>
            <Botao variante="fantasma" onClick={() => setConfirmar(null)} disabled={conferir.isPending}>
              Voltar
            </Botao>
            <Botao variante="sucesso" icone={<ShieldCheck className="h-4 w-4" />} carregando={conferir.isPending} onClick={() => confirmar && conferir.mutate(confirmar)} data-testid="confirmar-publicacao">
              Publicar para o cliente
            </Botao>
          </>
        }
      >
        <p className="text-sm text-texto">
          Você conferiu {guiasConfirmar.length === 1 ? 'a guia abaixo' : `as ${guiasConfirmar.length} guias abaixo`} (empresa, CNPJ, competência, vencimento, valor e PDF)? Ao confirmar, ela(s) passa(m) a aparecer ao cliente e o cliente é avisado. Seu nome e o horário ficam registrados na auditoria.
        </p>
        <ul className="mt-3 space-y-1 text-sm">
          {guiasConfirmar.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-2">
              <strong className="text-texto">{g.empresa.razaoSocial}</strong>
              <span className="text-texto-secundario">
                {g.titulo} · {g.valorCentavos !== null ? formatarMoeda(g.valorCentavos) : 'sem valor'} · vence {g.vencimento ? formatarData(g.vencimento) : '—'}
              </span>
              {g.situacaoCnpj === 'SEM_CNPJ' && (
                <span className="inline-flex items-center gap-1 text-xs text-atencao">
                  <ShieldAlert className="h-3.5 w-3.5" /> CNPJ não lido no PDF
                </span>
              )}
              <SubstituicaoDaGuia g={g} compacto />
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}
