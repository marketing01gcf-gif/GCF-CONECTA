import { useCallback } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, FileStack, Inbox } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarData, formatarMoeda } from '../../lib/formato';
import { guiasParaPagar } from '@shared/inicioCliente';
import { FILTRO_GUIAS_PARA_PAGAR, urlMeusEnvios, useDashboardCliente } from '../../lib/inicioCliente';
import { linkEnviarDocumentos } from '../../lib/linkDocumentos';
import { SubtituloEmpresaCliente } from '../../components/empresaCliente';
import type { EntregaCliente, GuiaVencidaCliente } from '../../lib/tiposRotinas';
import { ArquivosEntregaCliente } from '../../components/pagamentos';
import { DocumentosAReceber, type RotinaAReceber } from '../../components/documentosDaApuracao';
import { GuiasParaPagar } from '../../components/cliente/GuiasParaPagar';
import { PedidosNovaGuia } from '../../components/cliente/PedidosNovaGuia';
import { SeletorCompetencia } from '../../components/cliente/SeletorCompetencia';
import { Badge, CabecalhoPagina, Cartao, Carregando, cx, EstadoErro, EstadoVazio } from '../../components/ui';
import { BadgeNovo } from '../../components/status';

type EntregaDisponibilizada = EntregaCliente & { disponibilizadaEm: string | null; rotina: { id: string; nome: string; competencia: string } };
interface RespostaDisponibilizados {
  competencia: { chave: string; rotulo: string } | null;
  competencias: { chave: string; rotulo: string }[];
  novos: number;
  entregas: EntregaDisponibilizada[];
  guiasVencidas: GuiaVencidaCliente[];
  /** D412 — o que o escritório ainda vai enviar na competência */
  aReceber: RotinaAReceber[];
  novosEmOutrasCompetencias: { chave: string; rotulo: string; novos: number }[];
}

/**
 * D524 — Documentos do cliente: só pagar guias e ver o que a equipe enviou (`entrega.visualizar`).
 * - "Pagar guias" (a que abre): de todas as competências, a mesma lista do cartão do Início;
 * - "Enviados pela equipe" (?aba=guias): guias, cálculos e recibos publicados na competência.
 * O que o cliente precisa anexar fica no Início, e o que ele já mandou, em Meus envios. Endereços de antes (avisos e e-mails
 * já enviados, atalhos) levam à tela nova.
 */
export function CentralDocumentos() {
  const { empresaId = '' } = useParams();
  const { hash } = useLocation();
  const [params] = useSearchParams();
  const { temNaEmpresa } = useAuth();
  const veSolicitacoes = temNaEmpresa(empresaId, 'documento.visualizar');
  const veEntregas = temNaEmpresa(empresaId, 'entrega.visualizar');
  const aba = hash === '#pedidos-escritorio' || params.has('enviar') ? 'pedidos' : hash === '#meus-envios' ? 'envios' : params.get('aba');
  if (veSolicitacoes && aba === 'envios') return <Navigate to={urlMeusEnvios(empresaId, params.get('competencia'))} replace />;
  if (veSolicitacoes && (aba === 'pedidos' || !veEntregas)) return <Navigate to={linkEnviarDocumentos(empresaId)} replace />;
  if (veEntregas) return <DocumentosDaEquipe empresaId={empresaId} mostrarEnviados={aba === 'guias' || hash === '#guias-escritorio'} />;
  return (
    <>
      <CabecalhoPagina titulo="Documentos" />
      <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
        <EstadoVazio icone={<FileStack className="h-10 w-10" />} titulo="Seu acesso não inclui os documentos desta empresa" descricao="Fale com o responsável pela empresa ou com o escritório se precisar desse acesso." />
      </div>
    </>
  );
}

function DocumentosDaEquipe({ empresaId, mostrarEnviados }: { empresaId: string; mostrarEnviados: boolean }) {
  const [params, setParams] = useSearchParams();
  const enviados = mostrarEnviados && params.get('filtro') !== FILTRO_GUIAS_PARA_PAGAR;
  const competencia = params.get('competencia') ?? undefined;
  const mudarCompetencia = useCallback((c: string) => setParams({ aba: 'guias', competencia: c }), [setParams]);
  const { data: painel, isLoading, error, refetch } = useDashboardCliente(empresaId);
  // Mesma chave da lista: ela e o seletor saem de uma consulta só
  const { data } = useQuery({ ...consultaEnviados(empresaId, competencia), enabled: enviados });
  const novos = painel?.resumo.documentosNovos ?? 0;
  const opcoes = [
    { ativa: !enviados, rotulo: `Pagar guias${painel ? ` (${guiasParaPagar(painel).total})` : ''}`, testid: 'guias-so-para-pagar', abrir: () => setParams({ aba: 'guias', filtro: FILTRO_GUIAS_PARA_PAGAR }, { replace: true }) },
    { ativa: enviados, rotulo: `Enviados pela equipe${novos > 0 ? ` (${novos} ${novos === 1 ? 'novo' : 'novos'})` : ''}`, testid: 'guias-da-competencia', abrir: () => setParams({ aba: 'guias', ...(competencia ? { competencia } : {}) }, { replace: true }) },
  ];
  return (
    <>
      <CabecalhoPagina
        titulo="Documentos"
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
        acoes={enviados && data && <SeletorCompetencia competencias={data.competencias} valor={data.competencia?.chave ?? ''} aoMudar={mudarCompetencia} />}
      />
      <div className="space-y-4" data-testid="documentos-do-cliente">
        <div className="abas-segmentadas grid grid-cols-2 gap-1 p-1 md:inline-grid" role="group" aria-label="O que mostrar em Documentos">
          {opcoes.map((o) => (
            <button key={o.testid} type="button" aria-pressed={o.ativa} onClick={o.abrir} data-testid={o.testid} className="aba-segmentada min-h-11 px-4 py-1 text-sm font-medium">
              {o.rotulo}
            </button>
          ))}
        </div>
        {enviados ? (
          <Disponibilizados empresaId={empresaId} competencia={competencia} aoTrocarCompetencia={mudarCompetencia} />
        ) : isLoading ? (
          <Carregando />
        ) : error || !painel ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : (
          <>
            <GuiasParaPagar empresaId={empresaId} painel={painel} />
            {painel.painel && <PedidosNovaGuia pedidos={painel.painel.solicitacoes.pedidos} />}
          </>
        )}
      </div>
    </>
  );
}

const consultaEnviados = (empresaId: string, competencia: string | undefined) => ({
  queryKey: ['cliente', 'disponibilizados', empresaId, competencia],
  queryFn: () => api.get<RespostaDisponibilizados>(`/cliente/empresas/${empresaId}/documentos/disponibilizados${qs({ competencia })}`),
});

/**
 * Bloco 8.6 — o que o escritório disponibilizou na competência (guias, cálculos, recibos...), com o selo "Novo"
 * no que o cliente ainda não abriu. Ver a lista não conta como visualização: o selo some ao abrir a rotina,
 * ver ou baixar o arquivo.
 */
function Disponibilizados({ empresaId, competencia, aoTrocarCompetencia }: { empresaId: string; competencia: string | undefined; aoTrocarCompetencia: (c: string) => void }) {
  const { data, isLoading, error, refetch } = useQuery(consultaEnviados(empresaId, competencia));
  return (
    <div className="space-y-4">
    <section id="guias-escritorio" className="scroll-mt-20" data-testid="secao-guias-escritorio">
      <Cartao
        titulo={
          <h2 className="titulo-secao flex flex-wrap items-center gap-2">
            Documentos enviados pela equipe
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
                        </p>
                        <p className="text-xs text-texto-secundario">
                          {e.tipoNome} · {e.rotina.nome} {e.rotina.competencia}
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
    {data && <DocumentosAReceber rotinas={data.aReceber} />}
    </div>
  );
}
