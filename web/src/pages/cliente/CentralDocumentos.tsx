import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronRight, FileStack, FileUp, Inbox, RefreshCcw } from 'lucide-react';
import { enviarArquivo, mensagemErro, qs, api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarData, formatarDataHora, formatarMoeda, formatarTamanho } from '../../lib/formato';
import { ROTULO_TIPO_ENTREGA, textoDocumentosNovos } from '@shared/dominio';
import { listarTitulos } from '@shared/etapaCliente';
import { SubtituloEmpresaCliente } from '../../components/empresaCliente';
import type { EntregaCliente } from '../../lib/tiposRotinas';
import { ArquivosEntregaCliente, BadgeGuiaVencida } from '../../components/pagamentos';
import { Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, Cartao, Carregando, cx, EstadoErro, EstadoVazio, Modal, TabelaResponsiva, useToast } from '../../components/ui';
import { BadgeNovo, BadgeStatusSolicitacao } from '../../components/status';
import { AcoesArquivo, AreaUpload, type ArquivoInfo } from '../../components/arquivos';
import { BotoesPerguntaEnvio, CorpoPerguntaEnvio, EmpresaDoEnvio, ModalPerguntaEnvio, useEnvioParaEmpresa } from '../../components/envioParaEmpresa';

interface Solicitacao {
  id: string;
  titulo: string;
  instrucoes: string | null;
  obrigatorio: boolean;
  avulsa: boolean;
  /** ESCRITORIO (pedido da equipe ou da configuração) | CLIENTE (envio avulso do cliente) */
  origem: string;
  /** Prazo definido pela equipe (pedidos criados por ela) */
  prazo: string | null;
  status: string;
  motivoRecusa: string | null;
  rotina: { id: string; nome: string };
  podeEnviar: boolean;
  arquivos: (ArquivoInfo & { substituido: boolean })[];
}

interface Central {
  competencia: { chave: string; rotulo: string } | null;
  competencias: { chave: string; rotulo: string }[];
  solicitacoes: Solicitacao[];
  rotinas: { id: string; nome: string; status: string; prazoEnvio: string | null }[];
  historico: (ArquivoInfo & { solicitacao: string | null; status: string | null })[];
  pendentesEmOutrasCompetencias?: { chave: string; rotulo: string; pendentes: number }[];
}

const STATUS_PENDENTE = ['PENDENTE', 'COMPLEMENTO_SOLICITADO'];

/** Situação de um envio do cliente, na linguagem dele: Em análise / Aceito / Recusado. */
const SITUACAO_ENVIO: Record<string, { rotulo: string; cor: 'azul' | 'verde' | 'vermelho' }> = {
  EM_ANALISE: { rotulo: 'Em análise', cor: 'azul' },
  ACEITO: { rotulo: 'Aceito', cor: 'verde' },
  COMPLEMENTO_SOLICITADO: { rotulo: 'Recusado', cor: 'vermelho' },
};

function BadgeSituacaoEnvio({ status }: { status: string | null }) {
  const s = status ? SITUACAO_ENVIO[status] : undefined;
  if (!s) return <span className="text-texto-terciario">—</span>;
  return (
    <span data-testid="situacao-envio">
      <Badge cor={s.cor}>{s.rotulo}</Badge>
    </span>
  );
}

/**
 * Central de documentos, em três seções (ajustes do supervisor, item 6), cada parte com a sua permissão:
 * - "Pedidos do escritório": o que a equipe pediu e falta enviar (`documento.visualizar`);
 * - "Meus envios": o que o cliente mandou, com a situação Em análise / Aceito / Recusado (`documento.visualizar`);
 * - "Guias e documentos do escritório": guias, cálculos e recibos publicados (`entrega.visualizar`, Bloco 8.6).
 * Quem só tem a última (Financeiro) vê a Central apenas com essa seção.
 */
export function CentralDocumentos() {
  const { empresaId = '' } = useParams();
  const { temNaEmpresa } = useAuth();
  const veSolicitacoes = temNaEmpresa(empresaId, 'documento.visualizar');
  const veEntregas = temNaEmpresa(empresaId, 'entrega.visualizar');
  if (veSolicitacoes) return <CentralCompleta empresaId={empresaId} veEntregas={veEntregas} />;
  if (veEntregas) return <CentralSoDisponibilizados empresaId={empresaId} />;
  return (
    <>
      <CabecalhoPagina titulo="Central de Documentos" />
      <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
        <EstadoVazio icone={<FileStack className="h-10 w-10" />} titulo="Seu acesso não inclui a Central de documentos desta empresa" descricao="Fale com o responsável pela empresa ou com o escritório se precisar desse acesso." />
      </div>
    </>
  );
}

const CLASSE_ATALHO = 'inline-flex items-center gap-1 rounded-full border border-borda bg-superficie px-3 py-1.5 text-sm font-medium text-texto hover:border-destaque hover:text-destaque';

/**
 * Rola até a seção do endereço (#pedidos-escritorio, #meus-envios, #guias-escritorio): os atalhos da barra inferior
 * do celular (Enviar, Guias) abrem a Central já na parte certa. A navegação interna não rola sozinha, e a seção de
 * guias tem consulta própria (pode chegar depois): tenta por até 3 s. Repetir o clique no mesmo atalho rola de novo.
 */
function useRolarParaSecao(pronto: boolean) {
  const { hash, key } = useLocation();
  useEffect(() => {
    if (!pronto || !hash) return;
    const id = decodeURIComponent(hash.slice(1));
    let tentativas = 0;
    let espera: number | undefined;
    const tentar = () => {
      const alvo = document.getElementById(id);
      if (alvo) alvo.scrollIntoView({ block: 'start' });
      else if (++tentativas < 30) espera = window.setTimeout(tentar, 100);
    };
    tentar();
    return () => window.clearTimeout(espera);
  }, [pronto, hash, key]);
}

function SeletorCompetencia({ competencias, valor, aoMudar }: { competencias: { chave: string; rotulo: string }[]; valor: string; aoMudar: (c: string) => void }) {
  if (competencias.length === 0) return null;
  return (
    <select className="campo-input w-32" aria-label="Competência" value={valor} onChange={(e) => aoMudar(e.target.value)}>
      {competencias.map((c) => (
        <option key={c.chave} value={c.chave}>
          {c.rotulo}
        </option>
      ))}
    </select>
  );
}

/** Financeiro (entrega.visualizar sem documento.visualizar): a Central só com "Guias e documentos do escritório". */
function CentralSoDisponibilizados({ empresaId }: { empresaId: string }) {
  const [params, setParams] = useSearchParams();
  const competencia = params.get('competencia') ?? undefined;
  // Mesma chave da seção: a lista e o seletor saem de uma consulta só
  const { data } = useQuery({
    queryKey: ['cliente', 'disponibilizados', empresaId, competencia],
    queryFn: () => api.get<RespostaDisponibilizados>(`/cliente/empresas/${empresaId}/documentos/disponibilizados${qs({ competencia })}`),
  });
  useRolarParaSecao(!!data);
  return (
    <>
      <CabecalhoPagina
        titulo="Central de Documentos"
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
        acoes={data && <SeletorCompetencia competencias={data.competencias} valor={data.competencia?.chave ?? ''} aoMudar={(c) => setParams({ competencia: c })} />}
      />
      <div className="space-y-5" data-testid="central-so-disponibilizados">
        <Alerta tipo="info">Aqui ficam as guias, cálculos e recibos que o escritório disponibilizou para a empresa. Os documentos pedidos à empresa ficam com quem cuida do envio.</Alerta>
        <Disponibilizados empresaId={empresaId} competencia={competencia} aoTrocarCompetencia={(c) => setParams({ competencia: c })} />
      </div>
    </>
  );
}

function CentralCompleta({ empresaId, veEntregas }: { empresaId: string; veEntregas: boolean }) {
  const [params, setParams] = useSearchParams();
  const competencia = params.get('competencia') ?? undefined;
  const { temNaEmpresa } = useAuth();
  const podeEnviar = temNaEmpresa(empresaId, 'documento.enviar');
  const [avulso, setAvulso] = useState(false);
  const { sessao } = useAuth();
  const empresaAberta = sessao?.empresas.find((e) => e.id === empresaId) ?? null;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['cliente', 'documentos', empresaId, competencia],
    queryFn: () => api.get<Central>(`/cliente/empresas/${empresaId}/documentos${qs({ competencia })}`),
  });
  useRolarParaSecao(!!data);

  // "Enviar" da barra inferior do celular (?enviar=1): com pedidos pendentes, a página já abre neles (#pedidos-escritorio);
  // sem nenhum, abre direto o envio de outro documento. O parâmetro sai do endereço (voltar não reabre a janela).
  const querEnviar = params.get('enviar') === '1';
  const navigate = useNavigate();
  const { hash } = useLocation();
  useEffect(() => {
    if (!querEnviar || !data) return;
    const semEnviar = new URLSearchParams(params);
    semEnviar.delete('enviar');
    navigate({ search: semEnviar.toString(), hash }, { replace: true });
    const temPendentes = data.solicitacoes.some((s) => STATUS_PENDENTE.includes(s.status));
    if (!temPendentes && podeEnviar && data.rotinas.length > 0) setAvulso(true);
  }, [querEnviar, data, params, hash, navigate, podeEnviar]);

  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;

  // Pedidos do escritório: o que a equipe pediu e ainda falta enviar (inclusive o que ela recusou e pediu de novo)
  const pendentes = data.solicitacoes.filter((s) => STATUS_PENDENTE.includes(s.status));
  // Meus envios: o que já foi mandado (em análise ou aceito), inclusive o que o cliente enviou por conta própria
  const enviados = data.solicitacoes.filter((s) => !STATUS_PENDENTE.includes(s.status));
  const prazo = data.rotinas.filter((r) => r.status === 'AGUARDANDO_CLIENTE').map((r) => r.prazoEnvio).filter(Boolean).sort()[0];
  const outrasCompetencias = data.pendentesEmOutrasCompetencias ?? [];
  const trocarCompetencia = (c: string) => setParams({ competencia: c });

  return (
    <>
      <CabecalhoPagina
        titulo="Central de Documentos"
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
        acoes={<SeletorCompetencia competencias={data.competencias} valor={data.competencia?.chave ?? ''} aoMudar={trocarCompetencia} />}
      />

      {!data.competencia ? (
        <div className="space-y-5">
          <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
            <EstadoVazio icone={<FileStack className="h-10 w-10" />} titulo="Nenhum documento solicitado ainda" descricao="Nada por aqui — quando o escritório pedir um documento, ele aparece nesta lista e você recebe um aviso." />
          </div>
          {veEntregas && <Disponibilizados empresaId={empresaId} competencia={undefined} aoTrocarCompetencia={trocarCompetencia} />}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Atalhos para as três seções (no celular, evita rolar a página inteira) */}
          <nav aria-label="Seções da Central de documentos" className="flex flex-wrap gap-2" data-testid="secoes-central">
            <a href="#pedidos-escritorio" className={CLASSE_ATALHO}>
              Pedidos do escritório <span className={cx('tabular-nums', pendentes.length > 0 && 'font-semibold text-atencao')}>({pendentes.length})</span>
            </a>
            <a href="#meus-envios" className={CLASSE_ATALHO}>
              Meus envios <span className="tabular-nums">({data.historico.length})</span>
            </a>
            {veEntregas && (
              <a href="#guias-escritorio" className={CLASSE_ATALHO}>
                Guias e documentos do escritório
              </a>
            )}
          </nav>

          <section id="pedidos-escritorio" className="scroll-mt-20 space-y-3" data-testid="secao-pedidos-escritorio">
            {pendentes.length > 0 ? (
              <Alerta tipo="aviso" titulo={`${pendentes.length === 1 ? 'Falta 1 documento' : `Faltam ${pendentes.length} documentos`} na competência ${data.competencia.rotulo}`}>
                {/* O que falta, como no passo "Enviar documentos" do painel (shared/etapaCliente.ts) */}
                <span data-testid="faltam-documentos">{listarTitulos(pendentes.map((s) => (s.obrigatorio ? s.titulo : `${s.titulo} (opcional)`)))}.</span>{' '}
                {prazo ? `Envie até ${formatarData(prazo)} para não atrasar a apuração.` : 'Envie assim que possível para não atrasar a apuração.'}
              </Alerta>
            ) : (
              <Alerta tipo="sucesso">Nenhum documento pendente nesta competência. Obrigado!</Alerta>
            )}
            {podeEnviar && pendentes.length > 0 && <EmpresaDoEnvio empresa={empresaAberta} />}
            <Cartao titulo="Pedidos do escritório" semPadding>
              {outrasCompetencias.length > 0 && (
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-borda bg-atencao-fundo px-4 py-2 text-sm text-atencao" data-testid="pedidos-outras-competencias">
                  Também há pedidos pendentes em:
                  {outrasCompetencias.map((c) => (
                    <button key={c.chave} type="button" className="font-medium underline-offset-2 hover:underline" onClick={() => trocarCompetencia(c.chave)}>
                      {c.rotulo} ({c.pendentes})
                    </button>
                  ))}
                </p>
              )}
              {pendentes.length === 0 ? (
                <EstadoVazio titulo="Nada pendente com o escritório nesta competência" descricao="Quando a equipe pedir um documento, ele aparece aqui e você é avisado." />
              ) : (
                <ul className="divide-y divide-borda">
                  {pendentes.map((s) => (
                    <ItemSolicitacao key={s.id} s={s} empresaId={empresaId} podeEnviar={podeEnviar} />
                  ))}
                </ul>
              )}
            </Cartao>
          </section>

          <section id="meus-envios" className="scroll-mt-20" data-testid="secao-meus-envios">
            <Cartao
              titulo="Meus envios"
              semPadding
              acoes={
                podeEnviar &&
                data.rotinas.length > 0 && (
                  <Botao tamanho="sm" variante="secundario" icone={<FileUp className="h-4 w-4" />} onClick={() => setAvulso(true)}>
                    Enviar outro documento
                  </Botao>
                )
              }
            >
              {enviados.length > 0 && (
                <ul className="divide-y divide-borda border-b border-borda">
                  {enviados.map((s) => (
                    <ItemSolicitacao key={s.id} s={s} empresaId={empresaId} podeEnviar={podeEnviar} envio />
                  ))}
                </ul>
              )}
              {data.historico.length === 0 ? (
                <EstadoVazio titulo="Nenhum arquivo enviado nesta competência" descricao="Nada por aqui — os arquivos que você enviar nesta competência aparecem nesta lista." />
              ) : (
                <>
                  <h3 className="px-4 pt-3 text-sm font-semibold text-texto">Todos os arquivos enviados</h3>
                  <TabelaResponsiva>
                    <table className="tabela">
                      <thead>
                        <tr>
                          <th>Arquivo</th>
                          <th>Documento</th>
                          <th>Enviado por</th>
                          <th>Data</th>
                          <th>Situação</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-borda">
                        {data.historico.map((a) => (
                          <tr key={a.id} data-testid="arquivo-enviado">
                            <td className="max-w-56 truncate" title={a.nome}>
                              {a.nome} <span className="text-xs text-texto-terciario">({formatarTamanho(a.tamanho)})</span>
                            </td>
                            <td>{a.solicitacao ?? '—'}</td>
                            <td>{a.enviadoPor ?? '—'}</td>
                            <td className="whitespace-nowrap">{formatarDataHora(a.criadoEm)}</td>
                            <td>
                              <BadgeSituacaoEnvio status={a.status} />
                            </td>
                            <td>{!a.removido && <AcoesArquivo url={`/api/cliente/empresas/${empresaId}/arquivos/${a.id}`} nome={a.nome} compacto />}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TabelaResponsiva>
                </>
              )}
            </Cartao>
          </section>

          {veEntregas && <Disponibilizados empresaId={empresaId} competencia={data.competencia.chave} aoTrocarCompetencia={trocarCompetencia} />}
        </div>
      )}
      {avulso && <ModalAvulso empresaId={empresaId} rotinas={data.rotinas} aoFechar={() => setAvulso(false)} />}
    </>
  );
}

type EntregaDisponibilizada = EntregaCliente & { disponibilizadaEm: string | null; rotina: { id: string; nome: string; competencia: string } };
interface RespostaDisponibilizados {
  competencia: { chave: string; rotulo: string } | null;
  competencias: { chave: string; rotulo: string }[];
  novos: number;
  entregas: EntregaDisponibilizada[];
  novosEmOutrasCompetencias: { chave: string; rotulo: string; novos: number }[];
}

/**
 * Bloco 8.6 — o que o escritório disponibilizou na competência (guias, cálculos, recibos...), com o selo "Novo"
 * no que o cliente ainda não abriu. Ver a lista não conta como visualização: o selo some ao abrir a rotina,
 * ver ou baixar o arquivo.
 */
function Disponibilizados({ empresaId, competencia, aoTrocarCompetencia }: { empresaId: string; competencia: string | undefined; aoTrocarCompetencia: (c: string) => void }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['cliente', 'disponibilizados', empresaId, competencia],
    queryFn: () => api.get<RespostaDisponibilizados>(`/cliente/empresas/${empresaId}/documentos/disponibilizados${qs({ competencia })}`),
  });
  return (
    <section id="guias-escritorio" className="scroll-mt-20" data-testid="secao-guias-escritorio">
      <Cartao
        titulo={
          <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold text-texto">
            Guias e documentos do escritório
            {data && data.novos > 0 && <span className="text-sm font-medium text-info">· {textoDocumentosNovos(data.novos)}</span>}
          </h2>
        }
        semPadding
      >
        <div data-testid="disponibilizados">
          {isLoading ? (
            <Carregando />
          ) : error || !data ? (
            <EstadoErro erro={error} tentarNovamente={refetch} />
          ) : (
            <>
              {data.novosEmOutrasCompetencias.length > 0 && (
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-borda bg-info-fundo px-4 py-2 text-sm text-info" data-testid="novos-outras-competencias">
                  Também há documentos novos em:
                  {data.novosEmOutrasCompetencias.map((c) => (
                    <button key={c.chave} type="button" className="font-medium underline-offset-2 hover:underline" onClick={() => aoTrocarCompetencia(c.chave)}>
                      {c.rotulo} ({c.novos})
                    </button>
                  ))}
                </p>
              )}
              {data.entregas.length === 0 ? (
                <EstadoVazio icone={<Inbox className="h-10 w-10" />} titulo="Nada disponibilizado nesta competência ainda" descricao="Quando o escritório disponibilizar uma guia, cálculo ou recibo, ele aparece aqui e você é avisado." />
              ) : (
                <ul className="divide-y divide-borda">
                  {data.entregas.map((e) => (
                    <li key={e.id} className={cx('flex flex-wrap items-start justify-between gap-3 px-4 py-3', e.substituida && 'opacity-60')} data-testid="disponibilizado">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-medium text-texto">
                          <span>{e.titulo}</span>
                          {e.novo && <BadgeNovo />}
                          {e.substituida && <Badge cor="cinza">Substituída</Badge>}
                          {e.bloqueio?.codigo === 'GUIA_VENCIDA' && <BadgeGuiaVencida />}
                        </p>
                        <p className="text-xs text-texto-secundario">
                          {ROTULO_TIPO_ENTREGA[e.tipo]} · {e.rotina.nome} {e.rotina.competencia}
                          {e.disponibilizadaEm && ` · disponível em ${formatarData(e.disponibilizadaEm)}`}
                          {e.valorCentavos !== null && ` · ${formatarMoeda(e.valorCentavos)}`}
                          {e.vencimento && ` · vence ${formatarData(e.vencimento)}`}
                        </p>
                      </div>
                      <span className="flex flex-wrap items-center gap-1">
                        <ArquivosEntregaCliente empresaId={empresaId} entrega={e} compacto />
                        <Link to={`/empresas/${empresaId}/rotinas/${e.rotina.id}`} className="inline-flex items-center gap-0.5 text-xs link">
                          Ver rotina <ChevronRight className="h-3.5 w-3.5" />
                        </Link>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </Cartao>
    </section>
  );
}

/** Um pedido do escritório (para enviar) ou, com `envio`, um envio já feito (com a situação Em análise / Aceito). */
function ItemSolicitacao({ s, empresaId, podeEnviar, envio: modoEnvio = false }: { s: Solicitacao; empresaId: string; podeEnviar: boolean; envio?: boolean }) {
  const [progresso, setProgresso] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [substituir, setSubstituir] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const envio = useEnvioParaEmpresa(empresaId);
  const pendente = STATUS_PENDENTE.includes(s.status);
  const prazoVencido = !!s.prazo && pendente && s.prazo.slice(0, 10) < new Date().toLocaleDateString('sv-SE');
  const atuais = s.arquivos.filter((a) => !a.substituido);

  async function enviar(arquivos: File[]) {
    setErro(null);
    // Isolamento: confirma para qual empresa vai o documento antes de enviar
    if (!(await envio.confirmarEmpresa(arquivos))) return;
    for (const arquivo of arquivos) {
      try {
        setProgresso(0);
        const r = await envio.enviarComAviso(
          arquivo,
          (confirmar) => {
            setProgresso(0);
            return enviarArquivo(
              `/cliente/empresas/${empresaId}/solicitacoes/${s.id}/arquivos`,
              arquivo,
              { substituiArquivoId: substituir ?? undefined, confirmarCnpjDivergente: confirmar ? 'true' : undefined },
              setProgresso,
            );
          },
          () => setProgresso(null),
        );
        if (r === null) toast('info', `"${arquivo.name}" não foi enviado.`);
        else toast('sucesso', `"${arquivo.name}" enviado. A equipe fiscal vai analisar.`);
      } catch (e) {
        setErro(`${arquivo.name}: ${mensagemErro(e)}`);
        break;
      }
    }
    setProgresso(null);
    setSubstituir(null);
    qc.invalidateQueries({ queryKey: ['cliente'] });
  }

  return (
    <li className={cx('px-4 py-4', pendente && 'border-l-4 border-l-atencao-solido bg-atencao-fundo/40')} data-testid={modoEnvio ? 'meu-envio' : 'pedido-escritorio'}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-texto">
            {s.titulo} {!s.obrigatorio && <span className="text-xs font-normal text-texto-secundario">(opcional)</span>}
          </p>
          <p className="text-xs text-texto-secundario">
            {s.rotina.nome}
            {s.origem === 'CLIENTE' && ' · enviado por você, sem pedido do escritório'}
          </p>
          {s.prazo && pendente && (
            <p className={cx('mt-0.5 text-xs font-medium', prazoVencido ? 'text-perigo' : 'text-texto-secundario')} data-testid="prazo-pedido-cliente">
              {prazoVencido ? `Prazo vencido em ${formatarData(s.prazo)}` : `Enviar até ${formatarData(s.prazo)}`}
            </p>
          )}
          {s.instrucoes && <p className="mt-1 text-sm text-texto-secundario">{s.instrucoes}</p>}
        </div>
        {modoEnvio ? <BadgeSituacaoEnvio status={s.status} /> : <BadgeStatusSolicitacao status={s.status} />}
      </div>
      {s.status === 'COMPLEMENTO_SOLICITADO' && s.motivoRecusa && (
        <Alerta tipo="erro" className="mt-2" titulo="A equipe pediu complemento/substituição">
          {s.motivoRecusa}
        </Alerta>
      )}
      {atuais.length > 0 && (
        <ul className="mt-2 space-y-1">
          {atuais.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4 text-sucesso" />
              <span className="truncate">{a.nome}</span>
              <span className="text-xs text-texto-terciario">{formatarDataHora(a.criadoEm)} · {a.enviadoPor}</span>
              <AcoesArquivo url={`/api/cliente/empresas/${empresaId}/arquivos/${a.id}`} nome={a.nome} compacto />
              {podeEnviar && s.podeEnviar && (
                <button type="button" className={cx('inline-flex items-center gap-1 text-xs', substituir === a.id ? 'font-semibold text-destaque' : 'text-destaque hover:underline')} onClick={() => setSubstituir(substituir === a.id ? null : a.id)}>
                  <RefreshCcw className="h-3 w-3" /> {substituir === a.id ? 'Substituindo...' : 'Substituir'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {podeEnviar && s.podeEnviar && (
        <div className="mt-3">
          {erro && <Alerta tipo="erro" className="mb-2">{erro}</Alerta>}
          {progresso !== null ? (
            <div className="rounded-lg bg-superficie-elevada p-3">
              <p className="mb-1 text-xs text-texto-secundario">Enviando... {progresso}%</p>
              <div className="h-2 overflow-hidden rounded-full bg-borda">
                <div className="h-full bg-destaque transition-all" style={{ width: `${progresso}%` }} />
              </div>
            </div>
          ) : (
            <AreaUpload compacto multiplo={!substituir} aoSelecionar={enviar} texto={substituir ? 'Arraste a nova versão do arquivo' : pendente ? 'Arraste o arquivo aqui para enviar' : 'Enviar mais arquivos para este documento'} />
          )}
        </div>
      )}
      {s.status === 'ACEITO' && <p className="mt-2 text-xs font-medium text-sucesso">Recebido e conferido pela equipe.</p>}
      <ModalPerguntaEnvio empresa={envio.empresa} pergunta={envio.pergunta} />
    </li>
  );
}

function ModalAvulso({ empresaId, rotinas, aoFechar }: { empresaId: string; rotinas: Central['rotinas']; aoFechar: () => void }) {
  const [rotinaId, setRotinaId] = useState(rotinas[0]?.id ?? '');
  const [descricao, setDescricao] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [progresso, setProgresso] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const envio = useEnvioParaEmpresa(empresaId);

  async function enviar() {
    if (!arquivo) return;
    setErro(null);
    // Isolamento: confirma para qual empresa vai o documento antes de enviar
    if (!(await envio.confirmarEmpresa([arquivo]))) return;
    try {
      setProgresso(0);
      const r = await envio.enviarComAviso(
        arquivo,
        (confirmar) => {
          setProgresso(0);
          return enviarArquivo(
            `/cliente/empresas/${empresaId}/documentos/avulso`,
            arquivo,
            { rotinaCompetenciaId: rotinaId, descricao, confirmarCnpjDivergente: confirmar ? 'true' : undefined },
            setProgresso,
          );
        },
        () => setProgresso(null),
      );
      if (r === null) {
        setProgresso(null);
        return;
      }
      toast('sucesso', 'Documento enviado. A equipe fiscal vai analisar.');
      qc.invalidateQueries({ queryKey: ['cliente'] });
      aoFechar();
    } catch (e) {
      setErro(mensagemErro(e));
      setProgresso(null);
    }
  }

  // A confirmação aparece dentro deste mesmo modal (um modal por vez)
  if (envio.pergunta) {
    return (
      <Modal
        aberto
        aoFechar={() => envio.pergunta?.responder(false)}
        titulo={envio.pergunta.p.tipo === 'empresa' ? 'Confirmar envio' : 'Documento de outra empresa?'}
        rodape={<BotoesPerguntaEnvio empresa={envio.empresa} pergunta={envio.pergunta} />}
      >
        <CorpoPerguntaEnvio empresa={envio.empresa} pergunta={envio.pergunta} />
      </Modal>
    );
  }

  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo="Enviar outro documento"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={progresso !== null} disabled={!arquivo || descricao.trim().length < 3 || !rotinaId} onClick={enviar}>
            Enviar
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        <EmpresaDoEnvio empresa={envio.empresa} />
        {erro && <Alerta tipo="erro">{erro}</Alerta>}
        <CampoSelect rotulo="Rotina relacionada" value={rotinaId} onChange={(e) => setRotinaId(e.target.value)}>
          {rotinas.map((r) => (
            <option key={r.id} value={r.id}>
              {r.nome}
            </option>
          ))}
        </CampoSelect>
        <Campo rotulo="Do que se trata?" placeholder="ex.: Contrato de locação, nota fiscal extra..." value={descricao} onChange={(e) => setDescricao(e.target.value)} obrigatorio />
        {arquivo ? (
          <div className="flex items-center justify-between rounded-lg bg-superficie-elevada px-3 py-2 text-sm">
            <span className="truncate">{arquivo.name}</span>
            <Botao tamanho="sm" variante="fantasma" onClick={() => setArquivo(null)}>
              Trocar
            </Botao>
          </div>
        ) : (
          <AreaUpload compacto aoSelecionar={(l) => setArquivo(l[0])} />
        )}
        {progresso !== null && <p className="text-xs text-texto-secundario">Enviando... {progresso}%</p>}
      </div>
    </Modal>
  );
}
