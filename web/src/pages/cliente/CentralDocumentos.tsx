import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronRight, Clock, FileStack, FileText, FileUp, Inbox, RefreshCcw, TriangleAlert, type LucideIcon } from 'lucide-react';
import { enviarArquivo, mensagemErro, qs, api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarData, formatarDataHora, formatarMoeda, formatarTamanho } from '../../lib/formato';
import { ROTULO_TIPO_ENTREGA, textoDocumentosNovos } from '@shared/dominio';
import { listarTitulos } from '@shared/etapaCliente';
import { guiasParaPagar } from '@shared/inicioCliente';
import { FILTRO_GUIAS_PARA_PAGAR, useDashboardCliente } from '../../lib/inicioCliente';
import { SubtituloEmpresaCliente } from '../../components/empresaCliente';
import type { EntregaCliente } from '../../lib/tiposRotinas';
import type { EmpresaAcesso } from '../../lib/tipos';
import { ArquivosEntregaCliente, BadgeGuiaVencida } from '../../components/pagamentos';
import { GuiasParaPagar } from '../../components/cliente/GuiasParaPagar';
import { PedidosNovaGuia } from '../../components/cliente/PedidosNovaGuia';
import { Abas, Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoSelect, Cartao, Carregando, cx, EstadoErro, EstadoVazio, Modal, useToast } from '../../components/ui';
import { BadgeNovo, BadgeSituacaoDocumento, PrazoDoPedido } from '../../components/status';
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
  /** D351 — até quando enviar: o prazo do pedido ou, sem ele, a data da rotina; null se não falta enviar */
  prazoEnvio: string | null;
  status: string;
  motivoRecusa: string | null;
  /** D344 — quando o escritório aceitou (só nos aceitos) */
  aceitoEm: string | null;
  rotina: { id: string; nome: string };
  podeEnviar: boolean;
  /** Do mais novo para o mais antigo; `substituido`: versão anterior, trocada por outra */
  arquivos: (ArquivoInfo & { substituido: boolean })[];
}

/** Um envio de "Meus envios", com a competência dele (com "Todas", a lista junta várias). */
type Envio = Solicitacao & { competencia: { chave: string; rotulo: string } };

interface Central {
  competencia: { chave: string; rotulo: string } | null;
  competencias: { chave: string; rotulo: string }[];
  solicitacoes: Solicitacao[];
  rotinas: { id: string; nome: string; status: string; prazoEnvio: string | null }[];
  historico: (ArquivoInfo & { solicitacao: string | null; status: string | null })[];
  pendentesEmOutrasCompetencias?: { chave: string; rotulo: string; pendentes: number }[];
  /** D263 — a empresa recebe pedidos de documento pelo portal; desligado, não há o botão "Enviar documento" (D295) */
  pedirDocumentosPortal: boolean;
}

const STATUS_PENDENTE = ['PENDENTE', 'COMPLEMENTO_SOLICITADO'];

/** Opção "Todas" do seletor de competência, só na aba "Meus envios" (?competencia=todas). */
const TODAS_COMPETENCIAS = 'todas';

/**
 * D344 — grupos de "Meus envios", sempre nesta ordem. "Precisa de atenção" só aparece quando há algum; os outros
 * dois ficam sempre, com a quantidade no título. Os nomes das situações são os do cliente em todas as telas dele.
 */
const GRUPOS_ENVIO: { status: string; chave: string; titulo: string; descricao: string; vazio: string | null; Icone: LucideIcon; corIcone: string }[] = [
  {
    status: 'COMPLEMENTO_SOLICITADO',
    chave: 'atencao',
    titulo: 'Precisa de atenção',
    descricao: 'O escritório pediu para complementar ou substituir. Veja o motivo e envie de novo.',
    vazio: null,
    Icone: TriangleAlert,
    corIcone: 'text-atencao',
  },
  { status: 'EM_ANALISE', chave: 'analise', titulo: 'Em análise', descricao: 'Enviados e esperando a análise do escritório.', vazio: 'Nenhum envio esperando análise.', Icone: Clock, corIcone: 'text-info' },
  { status: 'ACEITO', chave: 'aceitos', titulo: 'Aceitos', descricao: 'Conferidos e aceitos pelo escritório.', vazio: 'Nenhum envio aceito ainda.', Icone: CheckCircle2, corIcone: 'text-sucesso' },
];

/** O que entra em "Meus envios": tudo, menos o que ainda nem foi enviado (pedido pendente). Mais novo primeiro. */
function enviosDa(central: Central): Envio[] {
  const competencia = central.competencia;
  if (!competencia) return [];
  return central.solicitacoes.filter((s) => s.status !== 'PENDENTE').map((s) => ({ ...s, competencia }));
}

/** Data que ordena a lista: o último arquivo enviado (ou o aceite, no que foi recebido fora do portal). */
const quandoDoEnvio = (s: Envio) => s.arquivos[0]?.criadoEm ?? s.aceitoEm ?? '';

/**
 * "Todas" as competências: junta os envios de cada competência pela mesma consulta da tela (a que já filtra pela
 * empresa do vínculo). As respostas ficam guardadas e servem também quando a pessoa escolhe uma competência só.
 */
function useEnviosDeTodas(empresaId: string, competencias: { chave: string }[]) {
  return useQueries({
    queries: competencias.map((c) => ({
      queryKey: ['cliente', 'documentos', empresaId, c.chave],
      queryFn: () => api.get<Central>(`/cliente/empresas/${empresaId}/documentos${qs({ competencia: c.chave })}`),
    })),
    combine: (respostas) => ({
      envios: respostas.flatMap((r) => (r.data ? enviosDa(r.data) : [])),
      carregando: respostas.some((r) => r.isLoading),
      erro: respostas.find((r) => r.error)?.error ?? null,
      tentarNovamente: () => respostas.forEach((r) => r.error && r.refetch()),
    }),
  });
}

/**
 * Documentos do cliente ("Documentos" no menu e na barra do celular), em abas (?aba=), cada uma com a sua permissão
 * (ajustes do supervisor, item 6):
 * - "Pedidos": o que a equipe pediu e falta enviar (`documento.visualizar`) — a aba padrão;
 * - "Meus envios": o que o cliente mandou, em três grupos — Precisa de atenção, Em análise e Aceitos (D344,
 *   `documento.visualizar`);
 * - "Guias do escritório": guias, cálculos e recibos publicados (`entrega.visualizar`, Bloco 8.6); com ?filtro=pagar, só
 *   as guias para pagar, de todas as competências (D401).
 * Quem só tem a última (Financeiro) vê a tela apenas com as guias, sem a faixa de abas.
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
      <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
        <EstadoVazio icone={<FileStack className="h-10 w-10" />} titulo="Seu acesso não inclui a Central de documentos desta empresa" descricao="Fale com o responsável pela empresa ou com o escritório se precisar desse acesso." />
      </div>
    </>
  );
}

type AbaDocumentos = 'pedidos' | 'envios' | 'guias';

/** Endereços de antes das abas (avisos e e-mails já enviados, atalhos antigos): cada âncora abre a aba equivalente. */
const ABA_DA_ANCORA: Record<string, AbaDocumentos> = { '#pedidos-escritorio': 'pedidos', '#meus-envios': 'envios', '#guias-escritorio': 'guias' };

/**
 * Aba aberta (?aba=pedidos|envios|guias); trocar a aba ou a competência (?competencia=AAAA-MM) mantém a outra.
 * O endereço é corrigido sem criar histórico: a âncora antiga vira a aba; a aba que o perfil não tem vira a primeira
 * que ele tem; e, para quem não envia documentos, o ?enviar=1 de um link repassado sai. `corrigindo` fica ligado até
 * a correção chegar ao endereço (o ?enviar=1 espera por ela).
 */
function useAbaDocumentos(disponiveis: AbaDocumentos[], podeEnviar: boolean) {
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  const daAncora = ABA_DA_ANCORA[hash];
  const pedida = daAncora ?? params.get('aba');
  const ativa = disponiveis.find((a) => a === pedida) ?? disponiveis[0];
  const corrigindo = !!daAncora || (params.has('aba') && params.get('aba') !== ativa) || (!podeEnviar && params.has('enviar'));
  useEffect(() => {
    if (!corrigindo) return;
    const novos = new URLSearchParams(params);
    if (daAncora || novos.has('aba')) novos.set('aba', ativa);
    if (!podeEnviar) novos.delete('enviar');
    // Trocar só a busca tira a âncora do endereço
    setParams(novos, { replace: true });
  }, [corrigindo, daAncora, ativa, podeEnviar, params, setParams]);

  /** Troca parâmetros do endereço mantendo os demais. */
  const trocar = useCallback(
    (mudar: (p: URLSearchParams) => void, opcoes?: { replace?: boolean }) => {
      const novos = new URLSearchParams(params);
      mudar(novos);
      setParams(novos, opcoes);
    },
    [params, setParams],
  );
  return {
    ativa,
    corrigindo,
    params,
    trocar,
    // Trocar de aba não cria histórico (como nas outras telas com abas)
    mudarAba: (aba: AbaDocumentos) =>
      trocar(
        (p) => {
          p.set('aba', aba);
          p.delete('enviar');
          p.delete('filtro');
        },
        { replace: true },
      ),
    mudarCompetencia: (c: string) => trocar((p) => p.set('competencia', c)),
    // D401 — aba Guias: só as guias para pagar (todas as competências) ou tudo o que saiu na competência
    soParaPagar: ativa === 'guias' && params.get('filtro') === FILTRO_GUIAS_PARA_PAGAR,
    mudarFiltroGuias: (soParaPagar: boolean) =>
      trocar(
        (p) => {
          if (soParaPagar) p.set('filtro', FILTRO_GUIAS_PARA_PAGAR);
          else p.delete('filtro');
        },
        { replace: true },
      ),
  };
}

/**
 * Trocar de aba com a página rolada para baixo (toque na aba, "Documentos" da barra do celular, "Enviar documento", outra
 * competência) traz o começo das abas de volta à vista — o papel que a âncora fazia. Com as abas à vista, nada rola.
 */
function useAbasAVista(pronto: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const { key } = useLocation();
  useEffect(() => {
    const el = ref.current;
    // 56 px: altura do cabeçalho fixo (h-14), que cobre o topo da página
    if (pronto && el && el.getBoundingClientRect().top < 56) el.scrollIntoView({ block: 'start' });
  }, [pronto, key]);
  return ref;
}

/** "Guias do escritório" (no celular, só "Guias", para as três abas caberem a 360 px), com os documentos novos da competência. */
function rotuloAbaGuias(novos: number): ReactNode {
  return (
    <>
      Guias<span className="hidden sm:inline"> do escritório</span>
      {novos > 0 && ` (${novos} ${novos === 1 ? 'novo' : 'novos'})`}
    </>
  );
}

/** `comTodas`: só em "Meus envios" (D344), com a opção "Todas" no começo da lista. */
function SeletorCompetencia({ competencias, valor, aoMudar, comTodas = false }: { competencias: { chave: string; rotulo: string }[]; valor: string; aoMudar: (c: string) => void; comTodas?: boolean }) {
  if (competencias.length === 0) return null;
  return (
    <select className="campo-input w-32" aria-label="Competência" value={valor} onChange={(e) => aoMudar(e.target.value)}>
      {comTodas && <option value={TODAS_COMPETENCIAS}>Todas</option>}
      {competencias.map((c) => (
        <option key={c.chave} value={c.chave}>
          {c.rotulo}
        </option>
      ))}
    </select>
  );
}

/** Financeiro (entrega.visualizar sem documento.visualizar): só as guias do escritório, sem a faixa de abas. */
function CentralSoDisponibilizados({ empresaId }: { empresaId: string }) {
  // Link antigo ou repassado (#pedidos-escritorio, ?aba=pedidos, ?enviar=1): cai nas guias, que é o que ele vê
  const { params, mudarCompetencia, soParaPagar, mudarFiltroGuias } = useAbaDocumentos(['guias'], false);
  const competencia = params.get('competencia') ?? undefined;
  // Mesma chave da seção: a lista e o seletor saem de uma consulta só
  const { data } = useQuery({
    queryKey: ['cliente', 'disponibilizados', empresaId, competencia],
    queryFn: () => api.get<RespostaDisponibilizados>(`/cliente/empresas/${empresaId}/documentos/disponibilizados${qs({ competencia })}`),
  });
  return (
    <>
      <CabecalhoPagina
        titulo="Central de Documentos"
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
        acoes={data && !soParaPagar && <SeletorCompetencia competencias={data.competencias} valor={data.competencia?.chave ?? ''} aoMudar={mudarCompetencia} />}
      />
      <div className="space-y-5" data-testid="central-so-disponibilizados">
        <Alerta tipo="info">Aqui ficam as guias, cálculos e recibos que o escritório disponibilizou para a empresa. Os documentos pedidos à empresa ficam com quem cuida do envio.</Alerta>
        <GuiasDoEscritorio empresaId={empresaId} competencia={competencia} aoTrocarCompetencia={mudarCompetencia} soParaPagar={soParaPagar} aoFiltrar={mudarFiltroGuias} />
      </div>
    </>
  );
}

function CentralCompleta({ empresaId, veEntregas }: { empresaId: string; veEntregas: boolean }) {
  const { temNaEmpresa, sessao } = useAuth();
  const podeEnviar = temNaEmpresa(empresaId, 'documento.enviar');
  const { ativa, corrigindo, params, trocar, mudarAba, mudarCompetencia, soParaPagar, mudarFiltroGuias } = useAbaDocumentos(veEntregas ? ['pedidos', 'envios', 'guias'] : ['pedidos', 'envios'], podeEnviar);
  // D344 — "Todas" vale só para "Meus envios"; as outras abas (e o envio avulso) ficam na competência padrão
  const todas = params.get('competencia') === TODAS_COMPETENCIAS;
  const competencia = todas ? undefined : (params.get('competencia') ?? undefined);
  const [avulso, setAvulso] = useState(false);
  // Pedido a que o "Enviar documento" levou: fica contornado por um instante, para a pessoa ver onde enviar
  const [pedidoAlvo, setPedidoAlvo] = useState<string | null>(null);
  const empresaAberta = sessao?.empresas.find((e) => e.id === empresaId) ?? null;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['cliente', 'documentos', empresaId, competencia],
    queryFn: () => api.get<Central>(`/cliente/empresas/${empresaId}/documentos${qs({ competencia })}`),
  });
  // Documentos novos da competência, no rótulo da aba das guias (mesma consulta da aba: um pedido só ao servidor)
  const competenciaAberta = data?.competencia?.chave;
  const { data: guias } = useQuery({
    queryKey: ['cliente', 'disponibilizados', empresaId, competenciaAberta],
    queryFn: () => api.get<RespostaDisponibilizados>(`/cliente/empresas/${empresaId}/documentos/disponibilizados${qs({ competencia: competenciaAberta })}`),
    enabled: veEntregas && !!competenciaAberta,
  });
  const refAbas = useAbasAVista(!!data);
  const deTodas = useEnviosDeTodas(empresaId, todas ? (data?.competencias ?? []) : []);

  // Sem o botão: quem não envia documentos, empresa com os pedidos pelo portal desligados (D263) ou competência sem rotina
  const mostraEnviar = !!data && podeEnviar && data.pedirDocumentosPortal && data.rotinas.length > 0;

  // "Enviar documento" (e os links antigos do "Enviar" da barra) abre ?aba=pedidos&enviar=1, na competência do seletor:
  // com pedido pendente, leva ao primeiro pedido, onde se envia o arquivo; sem nenhum, abre direto o envio de outro
  // documento. O parâmetro sai do endereço (voltar não reabre a janela).
  const querEnviar = params.get('enviar') === '1';
  useEffect(() => {
    if (!querEnviar || !data || corrigindo) return;
    trocar(
      (p) => {
        p.set('aba', 'pedidos');
        p.delete('enviar');
      },
      { replace: true },
    );
    const pendente = data.solicitacoes.find((s) => STATUS_PENDENTE.includes(s.status));
    if (pendente) setPedidoAlvo(pendente.id);
    else if (mostraEnviar) setAvulso(true);
  }, [querEnviar, data, corrigindo, trocar, mostraEnviar]);
  // Espera o enviar=1 sair do endereço, porque essa troca traz as abas de volta à vista (useAbasAVista)
  useEffect(() => {
    if (!pedidoAlvo || querEnviar) return;
    const el = document.getElementById(`pedido-${pedidoAlvo}`);
    el?.scrollIntoView({ block: 'nearest' });
    el?.focus({ preventScroll: true });
    const t = window.setTimeout(() => setPedidoAlvo(null), 3000);
    return () => window.clearTimeout(t);
  }, [pedidoAlvo, querEnviar]);

  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;

  // Pedidos do escritório: o que a equipe pediu e ainda falta enviar (inclusive o que ela recusou e pediu de novo)
  const pendentes = data.solicitacoes.filter((s) => STATUS_PENDENTE.includes(s.status));
  // Meus envios (D344): o que já foi mandado — com complemento pedido, em análise ou aceito —, inclusive o que o cliente
  // enviou por conta própria; com "Todas", de todas as competências
  const enviados = todas ? deTodas.envios : enviosDa(data);
  // D351 — o prazo mais próximo entre os obrigatórios que faltam (sem obrigatório, entre os opcionais), como no Início
  const obrigatorios = pendentes.filter((s) => s.obrigatorio);
  const prazo = (obrigatorios.length > 0 ? obrigatorios : pendentes).map((s) => s.prazoEnvio).filter(Boolean).sort()[0];
  const outrasCompetencias = data.pendentesEmOutrasCompetencias ?? [];
  const abas: { id: AbaDocumentos; rotulo: ReactNode; testid: string }[] = [
    { id: 'pedidos', rotulo: `Pedidos (${pendentes.length})`, testid: 'aba-central-pedidos' },
    // Conta os envios que a aba lista (não os arquivos: um envio pode ter vários)
    { id: 'envios', rotulo: `Meus envios (${enviados.length})`, testid: 'aba-central-envios' },
  ];
  if (veEntregas) abas.push({ id: 'guias', rotulo: rotuloAbaGuias(guias?.novos ?? 0), testid: 'aba-central-guias' });
  // Mantém a competência escolhida no seletor (?competencia=)
  const pedirEnvio = () =>
    trocar(
      (p) => {
        p.set('aba', 'pedidos');
        p.set('enviar', '1');
      },
      { replace: true },
    );

  return (
    <>
      <CabecalhoPagina
        titulo="Central de Documentos"
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
        acoesLargas
        acoes={
          <>
            {!soParaPagar && (
              <SeletorCompetencia
                competencias={data.competencias}
                valor={todas && ativa === 'envios' ? TODAS_COMPETENCIAS : (data.competencia?.chave ?? '')}
                aoMudar={mudarCompetencia}
                comTodas={ativa === 'envios'}
              />
            )}
            {/* D295 — no celular, na largura toda, entre o seletor e as abas; do tablet em diante, ao lado do seletor */}
            {mostraEnviar && (
              <Botao className="w-full max-md:py-3 max-md:text-base md:w-auto" icone={<FileUp className="h-4 w-4" />} onClick={pedirEnvio} data-testid="botao-enviar-documento">
                Enviar documento
              </Botao>
            )}
          </>
        }
      />

      {!data.competencia ? (
        <div className="space-y-5">
          <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
            <EstadoVazio icone={<FileStack className="h-10 w-10" />} titulo="Nenhum documento solicitado ainda" descricao="Nada por aqui — quando o escritório pedir um documento, ele aparece nesta lista e você recebe um aviso." />
          </div>
          {veEntregas && <Disponibilizados empresaId={empresaId} competencia={undefined} aoTrocarCompetencia={mudarCompetencia} />}
        </div>
      ) : (
        <>
          {/* Uma aba por vez (antes eram três seções na mesma página, com atalhos) */}
          <div ref={refAbas} className="scroll-mt-20" data-testid="secoes-central">
            <Abas rotulo="Seções de Documentos" abas={abas} ativa={ativa} aoMudar={mudarAba} />
          </div>

          {ativa === 'pedidos' && (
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
                      <button key={c.chave} type="button" className="font-medium underline-offset-2 hover:underline" onClick={() => mudarCompetencia(c.chave)}>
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
                      <ItemSolicitacao key={s.id} s={s} empresaId={empresaId} podeEnviar={podeEnviar} destacado={s.id === pedidoAlvo} />
                    ))}
                  </ul>
                )}
              </Cartao>
            </section>
          )}

          {ativa === 'envios' && (
            <MeusEnvios
              empresaId={empresaId}
              envios={enviados}
              competencia={todas ? null : data.competencia.rotulo}
              carregando={todas && deTodas.carregando}
              erro={todas ? deTodas.erro : null}
              tentarNovamente={deTodas.tentarNovamente}
              podeEnviar={podeEnviar}
              empresaAberta={empresaAberta}
              aoEnviarOutro={podeEnviar && data.rotinas.length > 0 ? () => setAvulso(true) : null}
            />
          )}

          {ativa === 'guias' && <GuiasDoEscritorio empresaId={empresaId} competencia={data.competencia.chave} aoTrocarCompetencia={mudarCompetencia} soParaPagar={soParaPagar} aoFiltrar={mudarFiltroGuias} />}
        </>
      )}
      {avulso && <ModalAvulso empresaId={empresaId} competencia={data.competencia?.rotulo ?? ''} rotinas={data.rotinas} aoFechar={() => setAvulso(false)} />}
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
 * D401 — a aba Guias em duas listas: "Para pagar" (todas as competências, a mesma do cartão do Início) e "Da competência"
 * (tudo o que o escritório publicou). Os pedidos de nova guia, com a resposta do escritório, ficam embaixo das duas.
 */
function GuiasDoEscritorio({
  empresaId,
  competencia,
  aoTrocarCompetencia,
  soParaPagar,
  aoFiltrar,
}: {
  empresaId: string;
  competencia: string | undefined;
  aoTrocarCompetencia: (c: string) => void;
  soParaPagar: boolean;
  aoFiltrar: (soParaPagar: boolean) => void;
}) {
  const { data: painel, isLoading, error, refetch } = useDashboardCliente(empresaId);
  const opcoes = [
    { paraPagar: false, rotulo: 'Da competência', testid: 'guias-da-competencia' },
    { paraPagar: true, rotulo: `Para pagar${painel ? ` (${guiasParaPagar(painel).total})` : ''}`, testid: 'guias-so-para-pagar' },
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-borda bg-superficie p-1 md:inline-grid" role="group" aria-label="Quais guias mostrar">
        {opcoes.map((o) => (
          <button
            key={o.testid}
            type="button"
            aria-pressed={o.paraPagar === soParaPagar}
            onClick={() => aoFiltrar(o.paraPagar)}
            data-testid={o.testid}
            className={cx('min-h-9 rounded-md px-4 py-1 text-sm font-medium', o.paraPagar === soParaPagar ? 'bg-destaque text-sobre-destaque' : 'text-texto-secundario hover:bg-superficie-elevada hover:text-texto')}
          >
            {o.rotulo}
          </button>
        ))}
      </div>
      {!soParaPagar ? (
        <Disponibilizados empresaId={empresaId} competencia={competencia} aoTrocarCompetencia={aoTrocarCompetencia} />
      ) : isLoading ? (
        <Carregando />
      ) : error || !painel ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : (
        <GuiasParaPagar empresaId={empresaId} painel={painel} />
      )}
      {painel?.painel && <PedidosNovaGuia pedidos={painel.painel.solicitacoes.pedidos} />}
    </div>
  );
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
          <h2 className="titulo-secao flex flex-wrap items-center gap-2">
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

/**
 * Envio de arquivos num documento (pedido pendente ou envio já feito): confirma para qual empresa vai (isolamento),
 * avisa do CNPJ divergente, mostra o progresso e o erro. `enviar` devolve true quando algum arquivo foi enviado.
 */
function useEnvioDeArquivos(empresaId: string, solicitacaoId: string) {
  const [progresso, setProgresso] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const envio = useEnvioParaEmpresa(empresaId);

  async function enviar(arquivos: File[], substituiArquivoId: string | null) {
    setErro(null);
    // Isolamento: confirma para qual empresa vai o documento antes de enviar
    if (!(await envio.confirmarEmpresa(arquivos))) return false;
    let algum = false;
    for (const arquivo of arquivos) {
      try {
        setProgresso(0);
        const r = await envio.enviarComAviso(
          arquivo,
          (confirmar) => {
            setProgresso(0);
            return enviarArquivo(
              `/cliente/empresas/${empresaId}/solicitacoes/${solicitacaoId}/arquivos`,
              arquivo,
              { substituiArquivoId: substituiArquivoId ?? undefined, confirmarCnpjDivergente: confirmar ? 'true' : undefined },
              setProgresso,
            );
          },
          () => setProgresso(null),
        );
        if (r === null) toast('info', `"${arquivo.name}" não foi enviado.`);
        else {
          algum = true;
          toast('sucesso', `"${arquivo.name}" enviado. A equipe fiscal vai analisar.`);
        }
      } catch (e) {
        setErro(`${arquivo.name}: ${mensagemErro(e)}`);
        break;
      }
    }
    setProgresso(null);
    qc.invalidateQueries({ queryKey: ['cliente'] });
    return algum;
  }

  return { progresso, erro, enviar, envio };
}

function ProgressoEnvio({ progresso }: { progresso: number }) {
  return (
    <div className="rounded-lg bg-superficie-elevada p-3">
      <p className="mb-1 text-xs text-texto-secundario">Enviando... {progresso}%</p>
      <div className="h-2 overflow-hidden rounded-full bg-borda">
        <div className="h-full bg-apoio transition-all" style={{ width: `${progresso}%` }} />
      </div>
    </div>
  );
}

/**
 * Um pedido do escritório que falta enviar (aba "Pedidos"): pendente ou com complemento pedido.
 * `destacado`: o "Enviar documento" acabou de trazer a pessoa a este pedido (contorno por um instante).
 */
function ItemSolicitacao({ s, empresaId, podeEnviar, destacado = false }: { s: Solicitacao; empresaId: string; podeEnviar: boolean; destacado?: boolean }) {
  const [substituir, setSubstituir] = useState<string | null>(null);
  const { progresso, erro, enviar, envio } = useEnvioDeArquivos(empresaId, s.id);
  const atuais = s.arquivos.filter((a) => !a.substituido);

  async function selecionar(arquivos: File[]) {
    await enviar(arquivos, substituir);
    setSubstituir(null);
  }

  return (
    <li
      id={`pedido-${s.id}`}
      tabIndex={-1}
      // A folga embaixo tira o pedido de trás da barra do celular quando o "Enviar documento" rola até ele
      className={cx('scroll-mt-20 scroll-mb-28 border-l-4 border-l-atencao-faixa bg-atencao-fundo/40 px-4 py-4', destacado && 'ring-2 ring-destaque ring-inset')}
      data-testid="pedido-escritorio"
      data-destacado={destacado || undefined}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-texto">
            {s.titulo} {!s.obrigatorio && <span className="text-xs font-normal text-texto-secundario">(opcional)</span>}
          </p>
          <p className="text-xs text-texto-secundario">
            {s.rotina.nome}
            {s.origem === 'CLIENTE' && ' · enviado por você, sem pedido do escritório'}
          </p>
          <PrazoDoPedido prazo={s.prazoEnvio} />
          {s.instrucoes && <p className="mt-1 text-sm text-texto-secundario">{s.instrucoes}</p>}
        </div>
        <BadgeSituacaoDocumento status={s.status} />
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
              <span className="text-xs text-texto-terciario">
                {formatarDataHora(a.criadoEm)} · {a.enviadoPor}
              </span>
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
            <ProgressoEnvio progresso={progresso} />
          ) : (
            <AreaUpload compacto multiplo={!substituir} aoSelecionar={selecionar} texto={substituir ? 'Arraste a nova versão do arquivo' : 'Arraste o arquivo aqui para enviar'} />
          )}
        </div>
      )}
      <ModalPerguntaEnvio empresa={envio.empresa} pergunta={envio.pergunta} />
    </li>
  );
}

/**
 * D344 — aba "Meus envios": o que a empresa mandou ao escritório, em três grupos, sempre nesta ordem —
 * "Precisa de atenção" (só quando há algum), "Em análise" e "Aceitos" —, cada envio num cartão.
 * `competencia`: rótulo da competência do seletor; null com "Todas".
 * `aoEnviarOutro`: o envio avulso ("Enviar outro documento"), para quem envia e com rotina na competência padrão.
 */
function MeusEnvios({
  empresaId,
  envios,
  competencia,
  carregando,
  erro,
  tentarNovamente,
  podeEnviar,
  empresaAberta,
  aoEnviarOutro,
}: {
  empresaId: string;
  envios: Envio[];
  competencia: string | null;
  carregando: boolean;
  erro: unknown;
  tentarNovamente: () => void;
  podeEnviar: boolean;
  empresaAberta: EmpresaAcesso | null;
  aoEnviarOutro: (() => void) | null;
}) {
  const { sessao } = useAuth();
  // "Quem enviou" só quando há envio de mais de uma pessoa: se todos foram da própria pessoa, o nome não ajuda
  const mostrarQuem = envios.some((s) => s.arquivos.some((a) => a.enviadoPor && a.enviadoPor !== sessao?.usuario.nome));
  const ordenados = [...envios].sort((a, b) => quandoDoEnvio(b).localeCompare(quandoDoEnvio(a)));
  const grupos = GRUPOS_ENVIO.map((g) => ({ ...g, envios: ordenados.filter((s) => s.status === g.status) })).filter((g) => g.vazio !== null || g.envios.length > 0);

  return (
    <section id="meus-envios" className="scroll-mt-20 space-y-5" data-testid="secao-meus-envios">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="titulo-secao">Meus envios</h2>
          <p className="text-sm text-texto-secundario" data-testid="resumo-meus-envios">
            {competencia ? `Competência ${competencia}` : 'Todas as competências'} · {envios.length === 1 ? '1 envio' : `${envios.length} envios`}
          </p>
        </div>
        {aoEnviarOutro && (
          <Botao variante="secundario" className="w-full sm:w-auto" icone={<FileUp className="h-4 w-4" />} onClick={aoEnviarOutro}>
            Enviar outro documento
          </Botao>
        )}
      </div>
      {/* D170: onde ainda dá para mandar arquivos, a empresa de destino fica em destaque, como na aba Pedidos */}
      {podeEnviar && envios.some((s) => s.podeEnviar) && <EmpresaDoEnvio empresa={empresaAberta} />}
      {carregando ? (
        <Carregando />
      ) : erro ? (
        <EstadoErro erro={erro} tentarNovamente={tentarNovamente} />
      ) : (
        grupos.map((g) => (
          <section key={g.chave} aria-labelledby={`grupo-envios-${g.chave}-titulo`} className="space-y-3" data-testid={`grupo-envios-${g.chave}`}>
            <div>
              <h3 id={`grupo-envios-${g.chave}-titulo`} className="flex items-center gap-2 text-base font-semibold text-texto">
                <g.Icone className={cx('h-5 w-5 shrink-0', g.corIcone)} aria-hidden />
                {`${g.titulo} (${g.envios.length})`}
              </h3>
              <p className="text-sm text-texto-secundario">{g.descricao}</p>
            </div>
            {g.envios.length === 0 ? (
              <p className="rounded-xl border border-dashed border-borda px-4 py-3 text-sm text-texto-secundario">{g.vazio}</p>
            ) : (
              <ul className="grid gap-3 lg:grid-cols-2">
                {g.envios.map((s) => (
                  <CartaoEnvio key={s.id} s={s} empresaId={empresaId} podeEnviar={podeEnviar} mostrarQuem={mostrarQuem} />
                ))}
              </ul>
            )}
          </section>
        ))
      )}
    </section>
  );
}

/**
 * Um envio: o documento, a rotina e a competência, quando foi enviado (e por quem), o aceite, os arquivos — o mais novo
 * à vista e as versões anteriores recolhidas. Onde ainda dá para mandar arquivos (complemento pedido ou em análise),
 * "Enviar novamente" / "Enviar mais arquivos" e "Substituir" abrem a área de envio no próprio cartão.
 */
function CartaoEnvio({ s, empresaId, podeEnviar, mostrarQuem }: { s: Envio; empresaId: string; podeEnviar: boolean; mostrarQuem: boolean }) {
  // null: área de envio fechada; { substituir }: aberta, para mandar mais arquivos (null) ou a nova versão de um arquivo
  const [aberto, setAberto] = useState<{ substituir: string | null } | null>(null);
  const { progresso, erro, enviar, envio } = useEnvioDeArquivos(empresaId, s.id);
  const atuais = s.arquivos.filter((a) => !a.substituido);
  const anteriores = s.arquivos.filter((a) => a.substituido);
  const ultimo = s.arquivos[0];
  const atencao = s.status === 'COMPLEMENTO_SOLICITADO';
  const podeMandar = podeEnviar && s.podeEnviar;
  const url = (id: string) => `/api/cliente/empresas/${empresaId}/arquivos/${id}`;

  async function selecionar(arquivos: File[]) {
    if (await enviar(arquivos, aberto?.substituir ?? null)) setAberto(null);
  }

  return (
    <li className={cx('sombra-suave flex min-w-0 flex-col gap-3 rounded-2xl border border-borda bg-bloco p-4', atencao && 'border-l-4 border-l-atencao-faixa')} data-testid="meu-envio" data-situacao={s.status}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="font-semibold break-words text-texto">{s.titulo}</h4>
          <p className="text-sm text-texto-secundario" data-testid="rotina-do-envio">
            {s.rotina.nome} · {s.competencia.rotulo}
          </p>
          <PrazoDoPedido prazo={s.prazoEnvio} />
        </div>
        <span className="shrink-0" data-testid="situacao-envio">
          <BadgeSituacaoDocumento status={s.status} />
        </span>
      </div>

      {atencao && s.motivoRecusa && (
        <Alerta tipo="aviso" titulo="O que o escritório pediu">
          <span data-testid="motivo-complemento">{s.motivoRecusa}</span>
        </Alerta>
      )}

      {(ultimo?.criadoEm || s.aceitoEm) && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          {ultimo?.criadoEm && (
            <>
              <dt className="text-texto-secundario">Enviado em</dt>
              <dd className="text-texto" data-testid="data-do-envio">
                {formatarData(ultimo.criadoEm)}
              </dd>
            </>
          )}
          {mostrarQuem && ultimo?.enviadoPor && (
            <>
              <dt className="text-texto-secundario">Enviado por</dt>
              <dd className="min-w-0 break-words text-texto" data-testid="quem-enviou">
                {ultimo.enviadoPor}
              </dd>
            </>
          )}
          {s.aceitoEm && (
            <>
              <dt className="text-texto-secundario">Aceito em</dt>
              <dd className="text-texto" data-testid="data-do-aceite">
                {formatarData(s.aceitoEm)}
              </dd>
            </>
          )}
        </dl>
      )}

      {atuais.length > 0 ? (
        <ul className="divide-y divide-borda rounded-xl border border-borda" aria-label={`Arquivos de ${s.titulo}`}>
          {atuais.map((a) => (
            <LinhaArquivoEnviado key={a.id} a={a} url={url(a.id)}>
              {podeMandar && (
                <button
                  type="button"
                  className={cx('inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-destaque hover:bg-destaque-suave', aberto?.substituir === a.id && 'bg-destaque-suave')}
                  aria-pressed={aberto?.substituir === a.id}
                  onClick={() => setAberto(aberto?.substituir === a.id ? null : { substituir: a.id })}
                >
                  <RefreshCcw className="h-3.5 w-3.5" aria-hidden /> Substituir
                </button>
              )}
            </LinhaArquivoEnviado>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-texto-secundario">Nenhum arquivo enviado pelo portal.</p>
      )}

      {anteriores.length > 0 && (
        <details className="text-sm" data-testid="versoes-anteriores">
          <summary className="inline-flex cursor-pointer items-center gap-1 font-medium text-destaque">Versões anteriores ({anteriores.length})</summary>
          <ul className="mt-2 divide-y divide-borda rounded-xl border border-borda">
            {anteriores.map((a) => (
              <LinhaArquivoEnviado key={a.id} a={a} url={url(a.id)} anterior />
            ))}
          </ul>
        </details>
      )}

      {podeMandar &&
        (aberto ? (
          <div className="space-y-2" data-testid="area-reenvio">
            {erro && <Alerta tipo="erro">{erro}</Alerta>}
            {progresso !== null ? (
              <ProgressoEnvio progresso={progresso} />
            ) : (
              <>
                <AreaUpload compacto multiplo={!aberto.substituir} aoSelecionar={selecionar} texto={aberto.substituir ? 'Arraste a nova versão do arquivo' : 'Arraste o arquivo aqui para enviar'} />
                <Botao variante="fantasma" className="w-full sm:w-auto" onClick={() => setAberto(null)}>
                  Cancelar
                </Botao>
              </>
            )}
          </div>
        ) : (
          <Botao
            variante={atencao ? 'primario' : 'secundario'}
            className="w-full sm:w-auto sm:self-start"
            icone={<FileUp className="h-4 w-4" />}
            onClick={() => setAberto({ substituir: null })}
            data-testid={atencao ? 'enviar-novamente' : 'enviar-mais-arquivos'}
          >
            {atencao ? 'Enviar novamente' : 'Enviar mais arquivos'}
          </Botao>
        ))}
      <ModalPerguntaEnvio empresa={envio.empresa} pergunta={envio.pergunta} />
    </li>
  );
}

/** Um arquivo do envio: nome, tamanho (e a data, nas versões anteriores), Ver e Baixar; `children`: ações a mais. */
function LinhaArquivoEnviado({ a, url, anterior = false, children }: { a: ArquivoInfo; url: string; anterior?: boolean; children?: ReactNode }) {
  return (
    <li className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3" data-testid={anterior ? 'versao-anterior' : 'arquivo-do-envio'}>
      <span className="flex min-w-0 items-center gap-2">
        <FileText className="h-4 w-4 shrink-0 text-texto-terciario" aria-hidden />
        <span className="truncate text-texto" title={a.nome}>
          {a.nome}
        </span>
        <span className="shrink-0 text-xs text-texto-terciario">
          {formatarTamanho(a.tamanho)}
          {anterior && a.criadoEm && ` · ${formatarData(a.criadoEm)}`}
        </span>
      </span>
      <span className="flex shrink-0 flex-wrap items-center gap-1">
        <AcoesArquivo url={url} nome={a.nome} />
        {children}
      </span>
    </li>
  );
}

/** `competencia`: rótulo da competência do seletor, à vista na janela (as rotinas da lista são só dela). */
function ModalAvulso({ empresaId, competencia, rotinas, aoFechar }: { empresaId: string; competencia: string; rotinas: Central['rotinas']; aoFechar: () => void }) {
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
        <p className="text-sm text-texto-secundario" data-testid="competencia-do-envio">
          Competência <span className="font-semibold text-texto">{competencia}</span>
        </p>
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
