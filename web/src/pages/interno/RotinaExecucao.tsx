import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, CalendarClock, Check, FilePlus2, Lock, MoreHorizontal, Play, Send, ShieldCheck, TriangleAlert, Undo2, Upload, X } from 'lucide-react';
import { api, mensagemErro } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarData, formatarDataHora, formatarMoeda } from '../../lib/formato';
import { ROTULO_ORIGEM_DATA_RECOMENDADA, ROTULO_STATUS_ROTINA, type AlertaVencimento, type CompetenciaRef, type StatusRotina } from '@shared/dominio';
import { nomeTipoEntrega, tributacaoDaRotina } from '@shared/tiposEntrega';
import { ROTULO_ETAPA, type Etapa } from '@shared/etapa';
import { ROTULO_CURTO_ETAPA_APURACAO, ROTULO_ETAPA_APURACAO, apuracaoPorIniciar, etapaAtualDaApuracao, type EtapaApuracao, type LinhaDoTempoApuracao } from '@shared/apuracao';
import { Alerta, Badge, Botao, CabecalhoPagina, Campo, CampoTexto, Cartao, Carregando, cx, EstadoErro, EstadoVazio, Gaveta, ItemDefinicao, Modal, SemMoldura, TabelaResponsiva, useToast } from '../../components/ui';
import { BadgeAtrasada, BadgeEtapa, BadgeEvidencia, BadgeSituacaoGestor, BadgeStatusRotina } from '../../components/status';
import { CartaoMovimentoRotina, type MovimentoCompetenciaInfo } from '../../components/movimento';
import { LinhaDoTempoDaApuracao, ModalDesfazerEtapa, ModalJustificarEtapa, motivoDoBloqueio, useMarcarEtapa } from '../../components/apuracao';
import { guardadosAEsperaDaGuia, LinhaDoTempoEntrega, ModalDisponibilizarEntrega, ModalDisponibilizarLote, type EntregaPronta, type GuiaValida, type RastreioEntrega } from '../../components/entregas';
import { PagamentoGuiaInterno, type PagamentoInterno } from '../../components/pagamentos';
import { AcoesArquivo, type ArquivoInfo } from '../../components/arquivos';
import { BotaoVerMais, GrupoDeSecoes, SecaoRecolhida, useGestao, usePerfilGestor, useRecolhida } from '../../components/verMais';
import { OpcoesEquipe } from '../../components/opcoesEquipe';
import { useEquipe } from './Empresas';
import { SolicitacoesRotina } from './documentos/SolicitacoesRotina';
import { AvisosAoCliente, LeituraClienteItem, type LeituraCliente } from '../../components/leituraCliente';
import { useCelularDaEquipe } from '../../lib/celularDaEquipe';
import { MENSAGEM_GUIA_COM_PAGAMENTO, guiaComPagamento } from '@shared/guias';
import type { ModalidadeParcelamento } from '@shared/documentosApuracao';
import { DocumentosDaApuracaoEquipe, useDispensarDocumento } from '../../components/documentosDaApuracao';
import { ModalPublicar, ModalTransicao } from '../../components/janelasDaRotina';
import type { DocumentoDaApuracao } from '../../lib/tiposRotinas';

export interface Transicao {
  para: StatusRotina;
  rotulo: string;
  exigeJustificativa: boolean;
  retrocesso: boolean;
}

export interface DetalheInterno {
  id: string;
  status: StatusRotina;
  empresa: { id: string; razaoSocial: string; cnpj: string; regime: string; responsavelFiscal: { nome: string } | null; preferenciaEntregaObservacao: string | null };
  tipoRotina: { nome: string; codigo: string };
  rotinaEmpresa: { descricao: string | null; modalidade: ModalidadeParcelamento | null };
  competencia: CompetenciaRef;
  competenciaRotulo: string;
  competenciaId: string;
  responsavel: { id: string; nome: string } | null;
  inicioPrevisto: string | null;
  prazoInterno: string | null;
  vencimentoFiscal: string | null;
  disponibilizadoEm: string | null;
  confirmadoEm: string | null;
  observacoesInternas: string | null;
  observacoesCliente: string | null;
  atraso: 'CLIENTE' | 'INTERNO' | null;
  podeOperar: boolean;
  transicoes: Transicao[];
  etapa: Etapa;
  evidencia: string;
  evidenciaAtualizadaEm: string | null;
  situacaoGestor: string;
  situacaoGestorData: string | null;
  situacaoGestorOrigem: string | null;
  situacaoGestorAtualizadaEm: string | null;
  idExternoGestor: string | null;
  dataRecomendada: string | null;
  dataRecomendadaOrigem: keyof typeof ROTULO_ORIGEM_DATA_RECOMENDADA | null;
  recomendadaNaoAtendidaEm: string | null;
  prazoInternoManual: boolean;
  alertaVencimento: AlertaVencimento | null;
  preferenciaEntrega: string | null;
  alertaPreferencia: string | null;
  /** D500 — linha do tempo da apuração (só da equipe) */
  apuracao: LinhaDoTempoApuracao;
  /** 8.11 — sem movimento nesta competência (só interno) */
  movimento?: MovimentoCompetenciaInfo;
  /** D408 — o que o cliente deve receber nesta rotina e a situação de cada documento */
  documentosDaApuracao: DocumentoDaApuracao[];
  /** Avisos aos usuários do cliente ligados a esta rotina, com a confirmação de leitura ("Li e estou ciente") */
  leiturasCliente?: LeituraCliente[];
  historico: { id: string; de: string | null; para: string; ator: string; justificativa: string | null; criadoEm: string; usuario: { nome: string } | null }[];
  entregas: (RastreioEntrega &
    EntregaPronta &
    Omit<PagamentoInterno, keyof RastreioEntrega | keyof EntregaPronta> & {
      observacao: string | null;
      motivoCancelamento: string | null;
      /** Guia atualizada que substituiu esta (D347: cancelar a nova não devolve esta) */
      substituidaPorId?: string | null;
      origem: string;
      leituraDocumento: string | null;
      prontaParaEnvio: boolean;
      /** 8.8 — guia importada que só fica visível ao cliente depois do "Conferir e publicar" */
      aguardandoConferencia: boolean;
      conferidaEm: string | null;
      conferidaPor: { nome: string } | null;
      arquivos: ArquivoInfo[];
    })[];
}

const ROTULO_ATOR: Record<string, string> = { SISTEMA: 'Automático', INTERNO: 'Equipe', CLIENTE: 'Cliente' };

export function RotinaExecucao() {
  const { id = '' } = useParams();
  const { tem, sessao } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [transicao, setTransicao] = useState<Transicao | null>(null);
  // `true`: o botão geral; um documento da lista da apuração: a janela abre com o tipo e o título dele
  const [publicar, setPublicar] = useState<DocumentoDaApuracao | boolean>(false);
  const [editarDatas, setEditarDatas] = useState(false);
  const [cancelar, setCancelar] = useState<string | null>(null);
  const [disponibilizar, setDisponibilizar] = useState<EntregaPronta | null>(null);
  const [publicarProntas, setPublicarProntas] = useState(false);
  // D306 — na gestão: cada informação num lugar só e o secundário em "Ver mais"
  const gestao = useGestao();
  const gestor = usePerfilGestor();
  // D335 e D515 — a tela de onde cada perfil chega à rotina
  const perfil = sessao?.usuario.perfilInterno;
  const volta = gestor
    ? { para: '/interno/gestao', rotulo: 'Gestão do escritório' }
    : perfil === 'FISCAL' || perfil === 'SUPERVISOR'
      ? { para: '/interno/minha-carteira', rotulo: 'Minhas atividades' }
      : { para: '/interno/painel', rotulo: 'Painel' };
  const celular = useCelularDaEquipe();
  const [maisDados, alternarMaisDados] = useRecolhida('rotina-dados');
  // D343 — celular do Fiscal: a folha "Ações da rotina" e o "Pedir documento" aberto por ela
  const [acoesAbertas, setAcoesAbertas] = useState(false);
  const [pedirDocumento, setPedirDocumento] = useState(false);
  const [desfazerEtapa, setDesfazerEtapa] = useState<EtapaApuracao | null>(null);
  const [justificarEtapa, setJustificarEtapa] = useState<{ etapa: EtapaApuracao; porque: string } | null>(null);
  const chaveQuery = ['interno', 'rotina', id];
  const { data: r, isLoading, error, refetch } = useQuery({ queryKey: chaveQuery, queryFn: () => api.get<DetalheInterno>(`/interno/rotinas/${id}`) });
  const equipe = useEquipe();

  const atualizar = (d: DetalheInterno) => {
    qc.setQueryData(chaveQuery, d);
    qc.invalidateQueries({ queryKey: ['interno', 'painel'] });
  };
  const etapaMarcada = (d: DetalheInterno) => {
    atualizar(d);
    qc.invalidateQueries({ queryKey: ['interno', 'minha-carteira'] });
  };
  const marcarEtapa = useMarcarEtapa<DetalheInterno>(id, { aoConcluir: etapaMarcada, aoFalhar: () => refetch() });
  const responsavel = useMutation({
    mutationFn: (responsavelId: string | null) => api.patch(`/interno/rotinas/${id}/responsavel`, { responsavelId }),
    onSuccess: () => {
      toast('sucesso', 'Responsável atualizado.');
      refetch();
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });

  const dispensar = useDispensarDocumento(id);

  if (isLoading) return <Carregando />;
  if (error || !r) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const nome = r.rotinaEmpresa.descricao ? `${r.tipoRotina.nome} — ${r.rotinaEmpresa.descricao}` : r.tipoRotina.nome;
  // Publicar direto ao cliente exige "Em andamento"; preparar (pronta para envio) é possível em qualquer status.
  const podePublicar = r.podeOperar && tem('entrega.publicar');
  const responsavelDaRotina = r.responsavel?.nome ?? r.empresa.responsavelFiscal?.nome ?? null;
  const prontas = r.entregas.filter((e) => e.prontaParaEnvio);
  const aguardandoConferencia = r.entregas.filter((e) => e.aguardandoConferencia);
  const podeMudarStatus = r.podeOperar && tem('rotina.alterarStatus');
  const retrocessos = r.transicoes.filter((t) => t.retrocesso);
  const botoesRetrocesso = (
    <div className="flex flex-wrap gap-2">
      {retrocessos.map((t) => (
        <Botao key={t.para} variante="secundario" tamanho="sm" onClick={() => setTransicao(t)}>
          {t.rotulo}
        </Botao>
      ))}
    </div>
  );
  const historico = (
    <TabelaResponsiva>
      <ul className="divide-y divide-borda text-sm">
        {[...r.historico].reverse().map((h) => (
          <li key={h.id} className="px-4 py-2">
            <p className="font-medium text-texto">
              {h.de ? `${ROTULO_STATUS_ROTINA[h.de as StatusRotina]} → ` : ''}
              {ROTULO_STATUS_ROTINA[h.para as StatusRotina]}
            </p>
            <p className="text-xs text-texto-secundario">
              {formatarDataHora(h.criadoEm)} · {ROTULO_ATOR[h.ator]}
              {h.usuario && ` (${h.usuario.nome})`}
            </p>
            {h.justificativa && <p className="mt-0.5 text-xs text-texto-secundario italic">“{h.justificativa}”</p>}
          </li>
        ))}
      </ul>
    </TabelaResponsiva>
  );
  const guiasValidas: GuiaValida[] = r.entregas.filter((e) => e.tipo === 'GUIA' && e.disponibilizadaEm && !e.canceladaEm && !e.substituidaEm);

  // D343 — celular de quem trabalha na rotina (Fiscal e Administrador fora da gestão): as ações ficam numa barra presa
  // embaixo, perto do polegar — a principal à mostra e as outras na folha "Ações da rotina", todas em botões grandes. O
  // cartão "Andamento" sai da página (o que ele tinha está na folha).
  const etapaAtual = etapaAtualDaApuracao(r.apuracao.feitas);
  const etapaLiberada = r.apuracao.podeMarcar && !motivoDoBloqueio(r.apuracao) ? etapaAtual : null;
  // D540 — o "Feito" da etapa inicia a apuração. "Iniciar apuração" só sobra na rotina reaberta sem etapa que se possa marcar
  const avancos = podeMudarStatus ? r.transicoes.filter((t) => !t.retrocesso && !(t.para === 'EM_ANDAMENTO' && etapaLiberada)) : [];
  const marcar = (etapa: EtapaApuracao) =>
    r.status === 'AGUARDANDO_CLIENTE'
      ? setJustificarEtapa({ etapa, porque: 'Ainda falta documento do cliente nesta rotina. Marcar esta etapa inicia a apuração assim mesmo.' })
      : marcarEtapa.mutate({ etapa });
  const rotuloAvanco = (t: Transicao) => (t.para === 'EM_ANDAMENTO' ? 'Iniciar apuração' : `Mover para "${t.rotulo}"`);
  const podePedirDocumento = r.podeOperar && tem('documento.solicitar');
  const acoesNoPolegar = celular && !gestao && r.podeOperar;
  const avancoPrincipal = avancos.find((t) => t.para === 'EM_ANDAMENTO') ?? avancos[0];
  // D505 e D540 — o "Feito" da etapa atual é a ação principal do celular; na verificação dos arquivos, enquanto eles não
  // conferem, "Publicar entrega": é o que falta fazer.
  const feitoNoPolegar = acoesNoPolegar ? etapaLiberada : null;
  const daFolha = (acao: () => void) => () => {
    setAcoesAbertas(false);
    acao();
  };
  const botaoDaFolha = 'botao-grande w-full text-base';

  return (
    <>
      <CabecalhoPagina
        voltar={
          <Link to={volta.para} className="inline-flex items-center gap-1 text-sm link">
            <ArrowLeft className="h-4 w-4" /> {volta.rotulo}
          </Link>
        }
        titulo={nome}
        subtitulo={
          <span className="flex flex-wrap items-center gap-2">
            <Link to={`/interno/empresas/${r.empresa.id}`} className="link">
              {r.empresa.razaoSocial}
            </Link>
            {celular ? (
              // D338 — no celular, o CNPJ e a competência juntos, numa linha embaixo do nome da empresa
              <span className="basis-full">
                <span className="dado-empresa whitespace-nowrap">{formatarCnpj(r.empresa.cnpj)}</span> · <span className="whitespace-nowrap">Competência {r.competenciaRotulo}</span>
              </span>
            ) : (
              <>
                <span className="dado-empresa">{formatarCnpj(r.empresa.cnpj)}</span>· Competência {r.competenciaRotulo}
              </>
            )}
          </span>
        }
        acoes={
          <div className="flex flex-wrap items-center gap-2">
            <BadgeStatusRotina status={r.status} />
            {gestao && <BadgeEtapa etapa={r.etapa} />}
            <BadgeAtrasada motivo={r.atraso} />
          </div>
        }
      />
      {r.alertaPreferencia && (
        <div data-testid="alerta-preferencia">
          <Alerta tipo="aviso" className="mb-4" titulo="Prazo personalizado da empresa">
            {r.alertaPreferencia}
          </Alerta>
        </div>
      )}
      {/* D323 e D601 — o Gestor só consulta; quem trabalha na rotina é o responsável, e quem troca o responsável é o Administrador */}
      {!r.podeOperar && (
        <div data-testid="rotina-consulta">
          <Alerta tipo={responsavelDaRotina ? 'info' : 'aviso'} className="mb-4" titulo="Para consulta">
            {responsavelDaRotina ? `Quem trabalha nesta rotina é ${responsavelDaRotina}.` : 'Esta rotina está sem responsável. Quem define o responsável é o Administrador.'}
          </Alerta>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {!acoesNoPolegar && podeMudarStatus && avancos.length + (gestao ? 0 : retrocessos.length) > 0 && (
            <Cartao titulo="Andamento">
              <div className="flex flex-wrap gap-2">
                {avancos.map((t) => (
                  <Botao key={t.para} onClick={() => setTransicao(t)}>
                    {rotuloAvanco(t)}
                  </Botao>
                ))}
              </div>
              {retrocessos.length > 0 && !gestao && (
                <div className={cx(avancos.length > 0 && 'mt-3 border-t border-borda pt-3')}>
                  <p className="rotulo mb-2">Reabrir / retroceder (exige justificativa)</p>
                  {botoesRetrocesso}
                </div>
              )}
              {r.status === 'AGUARDANDO_CLIENTE' && <p className="mt-3 text-xs text-texto-secundario">A rotina avança sozinha para “Documentos em análise” quando o cliente envia todos os documentos obrigatórios.</p>}
            </Cartao>
          )}
          {!acoesNoPolegar && r.podeOperar && !r.transicoes.length && podePublicar && !gestao && (
            <Botao variante="sucesso" icone={<Upload className="h-4 w-4" />} onClick={() => setPublicar(true)}>
              Publicar entrega
            </Botao>
          )}

          {apuracaoPorIniciar(r.status) && r.apuracao.podeMarcar && etapaLiberada && <p className="text-sm text-texto-secundario">A apuração começa quando você marca “Feito” na etapa abaixo.</p>}
          <LinhaDoTempoDaApuracao
            linha={r.apuracao}
            botaoNaLista={!feitoNoPolegar}
            marcando={marcarEtapa.isPending}
            aoMarcar={marcar}
            aoJustificar={() => setJustificarEtapa({ etapa: 'ARQUIVOS', porque: 'O sistema não conseguiu confirmar o CNPJ ou o mês nos arquivos. Abra e confira cada um antes de concluir.' })}
            aoDesfazer={setDesfazerEtapa}
          />

          <SolicitacoesRotina rotina={r} pedido={{ aberto: pedirDocumento, mudar: setPedirDocumento }} />

          <DocumentosDaApuracaoEquipe
            documentos={r.documentosDaApuracao}
            guardados={guardadosAEsperaDaGuia(r.entregas, guiasValidas)}
            podePublicar={podePublicar && !gestao}
            salvando={dispensar.isPending}
            aoPublicar={setPublicar}
            aoDispensar={(d, dispensado) => dispensar.mutate({ tipo: d.tipo, dispensado })}
          />

          <Cartao
            titulo="Entregas"
            semPadding
            acoes={podePublicar && <Botao tamanho="sm" variante="sucesso" icone={<Upload className="h-4 w-4" />} onClick={() => setPublicar(true)}>Publicar entrega</Botao>}
          >
            {/* Na gestão, o selo e o botão de cada entrega já dizem isto */}
            {aguardandoConferencia.length > 0 && !gestao && (
              <div className="border-b border-borda px-4 py-2" data-testid="alerta-aguardando-conferencia">
                <Alerta tipo="aviso">
                  {aguardandoConferencia.length} guia(s) importada(s) <strong>aguardando conferência</strong>: não aparece(m) ao cliente nem gera(m) aviso até {tem('conferencia.operar') ? 'alguém da equipe' : 'o Supervisor'} conferir e publicar para o cliente.
                  {tem('conferencia.operar') && (
                    <>
                      {' '}
                      <Link to={`/interno/conferencia?aba=guias&rotina=${r.id}`} className="link">
                        Ir para a Conferência
                      </Link>
                    </>
                  )}
                </Alerta>
              </div>
            )}
            {prontas.length > 0 && !gestao && (
              <div className="border-b border-borda px-4 py-2">
                <Alerta tipo="info">
                  {prontas.length} entrega(s) <strong>pronta(s) para envio</strong>: identificada(s), mas ainda não visível(is) ao cliente.
                  {/* D412 — guia, extrato, recibo e declaração saem juntos, com um aviso só */}
                  {prontas.length > 1 && podePublicar && (
                    <Botao tamanho="sm" variante="sucesso" icone={<Send className="h-3.5 w-3.5" />} className={cx('mt-2 flex', celular && 'min-h-11 w-full')} onClick={() => setPublicarProntas(true)} data-testid="publicar-prontas">
                      Publicar os {prontas.length} juntos
                    </Botao>
                  )}
                </Alerta>
              </div>
            )}
            {r.entregas.length === 0 ? (
              <EstadoVazio titulo="Nenhuma entrega" descricao={!r.podeOperar ? undefined : 'Publique a guia, o cálculo ou o recibo quando estiver pronto.'} />
            ) : (
              <ul className="divide-y divide-borda">
                {r.entregas.map((e) => (
                  <li key={e.id} className={e.canceladaEm || e.substituidaEm ? 'bg-superficie-elevada px-4 py-3 opacity-70' : 'px-4 py-3'}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-texto">
                          {e.titulo} <span className="text-xs font-normal text-texto-secundario">({nomeTipoEntrega(e)})</span>
                        </p>
                        <p className="text-xs text-texto-secundario">
                          {e.valorCentavos !== null && formatarMoeda(e.valorCentavos)}
                          {e.vencimento && ` · vence ${formatarData(e.vencimento)}`}
                          {e.origem !== 'MANUAL' && ` · origem: ${e.origem === 'LOTE' ? 'importação em lote' : 'conferência'}`}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {e.canceladaEm ? (
                            <Badge cor="vermelho">Cancelada: {e.motivoCancelamento}</Badge>
                          ) : e.substituidaEm ? (
                            <Badge cor="cinza">Substituída por guia atualizada</Badge>
                          ) : e.aguardandoConferencia ? (
                            <Badge cor="ambar">Aguardando conferência (não visível ao cliente)</Badge>
                          ) : e.prontaParaEnvio ? (
                            <Badge cor="marca">Pronta para envio (não visível ao cliente)</Badge>
                          ) : (
                            <Badge cor="verde">Disponível ao cliente</Badge>
                          )}
                          {e.sugestaoPendente && !e.canceladaEm && <Badge cor="ambar">Valor/vencimento sugeridos — confirmar</Badge>}
                          {e.conferencia === 'APENAS_NOME' && <Badge cor="ambar">Conferido apenas pelo nome</Badge>}
                          {e.conferencia === 'CONTEUDO' && <Badge cor="verde">Conferido pelo conteúdo</Badge>}
                          {e.conferencia === 'PARCIAL' && <Badge cor="ambar">Conferido parcialmente</Badge>}
                          {(e.prontaParaEnvio || e.aguardandoConferencia) && e.substituiEntregaId && <Badge cor="indigo">Substituirá a guia anterior ao ser disponibilizada</Badge>}
                          {e.conferidaEm && <Badge cor="verde">Conferida por {e.conferidaPor?.nome ?? '—'} em {formatarDataHora(e.conferidaEm)}</Badge>}
                        </div>
                        <ResumoLeitura json={e.leituraDocumento} />
                        <LeituraClienteItem itemId={e.id} leituras={r.leiturasCliente} />
                      </div>
                      {/* D343 — no celular da equipe, os botões de cada entrega numa linha própria, dividindo a largura */}
                      <div className={celular ? 'flex w-full flex-wrap gap-2 [&>*]:flex-auto [&_button]:min-h-11 [&_button]:w-full [&_button]:text-sm' : 'flex gap-1'}>
                        {e.aguardandoConferencia && r.podeOperar && tem('conferencia.operar') && (
                          <Link to={`/interno/conferencia?aba=guias&rotina=${r.id}`}>
                            <Botao tamanho="sm" variante="sucesso" icone={<ShieldCheck className="h-3.5 w-3.5" />}>
                              Conferir guia
                            </Botao>
                          </Link>
                        )}
                        {e.prontaParaEnvio && r.podeOperar && tem('entrega.publicar') && (
                          <Botao tamanho="sm" variante="sucesso" icone={<Send className="h-3.5 w-3.5" />} onClick={() => setDisponibilizar(e)}>
                            Publicar para o cliente
                          </Botao>
                        )}
                        {!e.canceladaEm && r.podeOperar && tem('entrega.cancelar') && (
                          <Botao
                            tamanho="sm"
                            variante="fantasma"
                            icone={guiaComPagamento(e) ? <Lock className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                            disabled={guiaComPagamento(e)}
                            title={guiaComPagamento(e) ? `${MENSAGEM_GUIA_COM_PAGAMENTO}: não pode ser cancelada nem substituída.` : undefined}
                            aria-describedby={guiaComPagamento(e) ? `guia-paga-${e.id}` : undefined}
                            onClick={() => setCancelar(e.id)}
                          >
                            Cancelar
                          </Botao>
                        )}
                      </div>
                    </div>
                    {/* D346 — guia paga fica guardada: o motivo aparece junto do botão desabilitado */}
                    {!e.canceladaEm && guiaComPagamento(e) && r.podeOperar && tem('entrega.cancelar') && (
                      <p id={`guia-paga-${e.id}`} data-testid="guia-paga-nao-cancela" className="mt-1 flex items-start gap-1 text-xs text-texto-secundario">
                        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                        <span>{MENSAGEM_GUIA_COM_PAGAMENTO}: não pode ser cancelada nem substituída. Para cobrar um valor a mais, publique uma guia complementar.</span>
                      </p>
                    )}
                    <div className="mt-1 flex flex-wrap gap-2">
                      {e.arquivos.map((a) => (
                        <span key={a.id} className="inline-flex items-center gap-1 rounded-lg border border-borda bg-superficie pl-2 text-xs">
                          {a.nome}
                          <AcoesArquivo url={`/api/interno/arquivos/${a.id}`} nome={a.nome} compacto />
                        </span>
                      ))}
                    </div>
                    {!e.canceladaEm && <LinhaDoTempoEntrega e={e} />}
                    <PagamentoGuiaInterno entrega={e} podeOperar={r.podeOperar && tem('pagamento.conferir')} aoAtualizar={() => refetch()} />
                  </li>
                ))}
              </ul>
            )}
          </Cartao>

          {!gestao && <AvisosAoCliente leituras={r.leiturasCliente} />}

          {!gestao && <Observacoes r={r} aoSalvar={atualizar} />}
        </div>

        <div className="space-y-5">
          {r.movimento && !gestao && <CartaoMovimentoRotina rotinaId={r.id} movimento={r.movimento} podeAlterar={r.podeOperar && tem('rotina.alterarStatus')} aoAlterar={() => refetch()} />}
          <Cartao titulo="Evidência e entrega">
            <dl className="space-y-3">
              {/* Na gestão, a etapa fica só no topo da tela */}
              {!gestao && (
                <ItemDefinicao rotulo="Etapa real">
                  <BadgeEtapa etapa={r.etapa} />
                  <p className="mt-1 text-xs text-texto-secundario">{ROTULO_ETAPA[r.etapa]}: calculada pela evidência, entrega e pagamento — não pelo "concluído" de outro sistema.</p>
                </ItemDefinicao>
              )}
              <ItemDefinicao rotulo="Evidência (documento)">
                <BadgeEvidencia evidencia={r.evidencia} />
                {r.evidenciaAtualizadaEm && <span className="ml-1 text-xs text-texto-secundario">desde {formatarDataHora(r.evidenciaAtualizadaEm)}</span>}
              </ItemDefinicao>
              <ItemDefinicao rotulo="Situação no gestor atual">
                <BadgeSituacaoGestor situacao={r.situacaoGestor} />
                {r.situacaoGestorData && <span className="ml-1 text-xs text-texto-secundario">informada para {formatarData(r.situacaoGestorData)}</span>}
                {r.situacaoGestorOrigem && <p className="mt-1 text-xs text-texto-secundario">Origem: {r.situacaoGestorOrigem}{r.situacaoGestorAtualizadaEm && ` (${formatarDataHora(r.situacaoGestorAtualizadaEm)})`}{r.idExternoGestor && ` · id ${r.idExternoGestor}`}</p>}
              </ItemDefinicao>
            </dl>
          </Cartao>
          <Cartao titulo="Dados" acoes={r.podeOperar && <Botao tamanho="sm" variante="fantasma" onClick={() => setEditarDatas(true)}>Editar datas</Botao>}>
            <dl className="space-y-3">
              <ItemDefinicao rotulo="Responsável">
                {tem('carteira.redistribuir') ? (
                  <select className="campo-input py-1" value={r.responsavel?.id ?? ''} onChange={(e) => responsavel.mutate(e.target.value || null)}>
                    <option value="">— Sem responsável —</option>
                    <OpcoesEquipe equipe={equipe.data} atual={r.responsavel} />
                  </select>
                ) : (
                  (r.responsavel?.nome ?? '—')
                )}
              </ItemDefinicao>
              {(!gestao || maisDados) && (
                <>
                  {r.empresa.responsavelFiscal && r.empresa.responsavelFiscal.nome !== r.responsavel?.nome && <ItemDefinicao rotulo="Responsável fiscal da empresa">{r.empresa.responsavelFiscal.nome}</ItemDefinicao>}
                  <ItemDefinicao rotulo="Início previsto (prazo do cliente)">{formatarData(r.inicioPrevisto)}</ItemDefinicao>
                </>
              )}
              <ItemDefinicao rotulo="Data recomendada de entrega (interna)">
                <span data-testid="data-recomendada">{formatarData(r.dataRecomendada)}</span>
                {r.dataRecomendadaOrigem && <span className="ml-1 text-xs text-texto-secundario">({ROTULO_ORIGEM_DATA_RECOMENDADA[r.dataRecomendadaOrigem]})</span>}
                {r.recomendadaNaoAtendidaEm && (
                  <Badge cor="ambar" className="ml-1" titulo={`Disponibilizada em ${formatarDataHora(r.recomendadaNaoAtendidaEm)}`}>
                    Preferência não atendida
                  </Badge>
                )}
                {!gestao && <p className="mt-1 text-xs text-texto-secundario">Meta para disponibilizar ao cliente; o cliente não vê esta data.</p>}
              </ItemDefinicao>
              {(!gestao || maisDados) && (r.preferenciaEntrega || r.empresa.preferenciaEntregaObservacao) && (
                <ItemDefinicao rotulo="Preferência de recebimento da empresa">
                  {r.preferenciaEntrega ? `Receber ${r.preferenciaEntrega}` : 'Sem preferência (vale a regra geral)'}
                  {r.empresa.preferenciaEntregaObservacao && <p className="mt-0.5 text-xs text-texto-secundario">{r.empresa.preferenciaEntregaObservacao}</p>}
                </ItemDefinicao>
              )}
              <ItemDefinicao rotulo="Prazo interno">
                {formatarData(r.prazoInterno)}
                {r.prazoInternoManual && <span className="ml-1 text-xs text-texto-secundario">(definido manualmente)</span>}
              </ItemDefinicao>
              <ItemDefinicao rotulo="Vencimento fiscal">
                {formatarData(r.vencimentoFiscal)}
                {r.alertaVencimento && (
                  <p className="mt-1 flex items-start gap-1 text-xs text-atencao" data-testid="alerta-vencimento">
                    <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /> {r.alertaVencimento.mensagem}
                  </p>
                )}
              </ItemDefinicao>
              {(!gestao || maisDados) && (
                <>
                  {r.disponibilizadoEm && <ItemDefinicao rotulo="Guia disponível em">{formatarDataHora(r.disponibilizadoEm)}</ItemDefinicao>}
                  {r.confirmadoEm && <ItemDefinicao rotulo="Recebimento confirmado em">{formatarDataHora(r.confirmadoEm)}</ItemDefinicao>}
                </>
              )}
            </dl>
            {gestao && <div className="mt-2 -ml-2"><BotaoVerMais aberto={maisDados} aoClicar={alternarMaisDados} rotulo="Ver mais dados" testid="ver-mais-rotina-dados" /></div>}
          </Cartao>

          {!gestao && (
            <Cartao titulo="Histórico de status" semPadding>
              {historico}
            </Cartao>
          )}
        </div>
      </div>

      {gestao && (
        <GrupoDeSecoes id="rotina-ver-mais" titulo="Ver mais">
          <SecaoRecolhida id="rotina-observacoes" titulo="Observações" resumo={r.observacoesInternas || r.observacoesCliente ? 'Com anotação' : 'Nenhuma'} manterMontada>
            <SemMoldura>
              <Observacoes r={r} aoSalvar={atualizar} />
            </SemMoldura>
          </SecaoRecolhida>
          {(r.leiturasCliente ?? []).length > 0 && (
            <SecaoRecolhida id="rotina-avisos" titulo="Avisos ao cliente" resumo={`${r.leiturasCliente!.filter((l) => l.leituraConfirmadaEm).length} de ${r.leiturasCliente!.length} lido(s)`}>
              <SemMoldura>
                <AvisosAoCliente leituras={r.leiturasCliente} />
              </SemMoldura>
            </SecaoRecolhida>
          )}
          {r.movimento && (
            <SecaoRecolhida
              id="rotina-movimento"
              titulo="Movimento na competência"
              resumo={r.movimento.alerta ? <Badge cor="ambar">Sem movimento há {r.movimento.alerta.meses} meses</Badge> : r.movimento.semMovimento === true ? 'Sem movimento' : r.movimento.semMovimento === false ? 'Com movimento' : 'Sem informação'}
            >
              <SemMoldura>
                <CartaoMovimentoRotina rotinaId={r.id} movimento={r.movimento} podeAlterar={r.podeOperar && tem('rotina.alterarStatus')} aoAlterar={() => refetch()} />
              </SemMoldura>
            </SecaoRecolhida>
          )}
          {podeMudarStatus && retrocessos.length > 0 && (
            <SecaoRecolhida id="rotina-voltar" titulo="Reabrir ou voltar etapa" resumo="Exige justificativa">
              <div className="p-4">{botoesRetrocesso}</div>
            </SecaoRecolhida>
          )}
          <SecaoRecolhida id="rotina-historico" titulo="Histórico de status" total={r.historico.length}>
            {historico}
          </SecaoRecolhida>
        </GrupoDeSecoes>
      )}

      {acoesNoPolegar && (
        <div className="acoes-rotina sticky z-20 -mx-3 mt-5 flex gap-2 border-t border-borda bg-barra px-3 pt-2 sm:-mx-6 sm:px-6" data-testid="acoes-rotina">
          {feitoNoPolegar ? (
            <Botao
              className="botao-grande min-w-0 flex-1 text-base"
              icone={<Check className="h-4 w-4 shrink-0" />}
              carregando={marcarEtapa.isPending}
              onClick={() => marcar(feitoNoPolegar)}
              aria-label={`Feito: ${ROTULO_ETAPA_APURACAO[feitoNoPolegar]}`}
              data-testid="acao-principal-rotina"
            >
              <span className="truncate">Feito: {ROTULO_CURTO_ETAPA_APURACAO[feitoNoPolegar]}</span>
            </Botao>
          ) : avancoPrincipal ? (
            <Botao className="botao-grande min-w-0 flex-1 text-base" icone={<Play className="h-4 w-4" />} onClick={() => setTransicao(avancoPrincipal)} data-testid="acao-principal-rotina">
              {rotuloAvanco(avancoPrincipal)}
            </Botao>
          ) : (
            podePublicar && (
              <Botao variante="sucesso" className="botao-grande min-w-0 flex-1 text-base" icone={<Upload className="h-4 w-4" />} onClick={() => setPublicar(true)} data-testid="acao-principal-rotina">
                Publicar entrega
              </Botao>
            )
          )}
          <Botao
            variante="secundario"
            className={cx('botao-grande text-base', avancoPrincipal || feitoNoPolegar || podePublicar ? 'shrink-0' : 'flex-1')}
            icone={<MoreHorizontal className="h-4 w-4" />}
            onClick={() => setAcoesAbertas(true)}
            aria-haspopup="dialog"
            aria-expanded={acoesAbertas}
            data-testid="abrir-acoes-rotina"
          >
            Ações
          </Botao>
        </div>
      )}
      <Gaveta aberto={acoesAbertas} aoFechar={() => setAcoesAbertas(false)} rotulo="Ações da rotina" lado="baixo" testid="folha-acoes-rotina">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-borda py-1 pr-1.5 pl-4">
          <h2 className="titulo-secao">Ações da rotina</h2>
          <button type="button" onClick={() => setAcoesAbertas(false)} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-texto-secundario hover:bg-superficie-elevada hover:text-texto" aria-label="Fechar">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </header>
        <div className="space-y-2 px-4 py-3">
          {avancos.map((t) => (
            <Botao key={t.para} className={botaoDaFolha} icone={<Play className="h-4 w-4" />} onClick={daFolha(() => setTransicao(t))}>
              {rotuloAvanco(t)}
            </Botao>
          ))}
          {podePublicar && (
            <Botao variante="sucesso" className={botaoDaFolha} icone={<Upload className="h-4 w-4" />} onClick={daFolha(() => setPublicar(true))}>
              Publicar entrega
            </Botao>
          )}
          {podePedirDocumento && (
            <Botao variante="secundario" className={botaoDaFolha} icone={<FilePlus2 className="h-4 w-4" />} onClick={daFolha(() => setPedirDocumento(true))}>
              Pedir documento
            </Botao>
          )}
          <Botao variante="secundario" className={botaoDaFolha} icone={<CalendarClock className="h-4 w-4" />} onClick={daFolha(() => setEditarDatas(true))}>
            Editar datas
          </Botao>
          {podeMudarStatus && retrocessos.length > 0 && (
            <div className="space-y-2 border-t border-borda pt-3" data-testid="folha-retroceder">
              <p className="rotulo">Reabrir / retroceder (exige justificativa)</p>
              {retrocessos.map((t) => (
                <Botao key={t.para} variante="secundario" className={botaoDaFolha} icone={<Undo2 className="h-4 w-4" />} onClick={daFolha(() => setTransicao(t))}>
                  {t.rotulo}
                </Botao>
              ))}
            </div>
          )}
          {r.status === 'AGUARDANDO_CLIENTE' && <p className="text-xs text-texto-secundario">A rotina avança sozinha para “Documentos em análise” quando o cliente envia todos os documentos obrigatórios.</p>}
        </div>
      </Gaveta>

      {justificarEtapa && <ModalJustificarEtapa<DetalheInterno> rotinaId={r.id} {...justificarEtapa} aoFechar={() => setJustificarEtapa(null)} aoConcluir={etapaMarcada} />}
      {desfazerEtapa && <ModalDesfazerEtapa<DetalheInterno> rotinaId={r.id} etapa={desfazerEtapa} aoFechar={() => setDesfazerEtapa(null)} aoConcluir={atualizar} aoFalhar={() => refetch()} />}
      {transicao && <ModalTransicao rotinaId={r.id} transicao={transicao} aoFechar={() => setTransicao(null)} aoConcluir={atualizar} />}
      {publicar && <ModalPublicar rotina={r} documento={publicar === true ? null : publicar} guiasValidas={guiasValidas} aoFechar={() => setPublicar(false)} aoConcluir={() => refetch()} />}
      {editarDatas && <ModalDatas r={r} aoFechar={() => setEditarDatas(false)} aoConcluir={atualizar} />}
      {cancelar && (
        <ModalCancelarEntrega
          entregaId={cancelar}
          guiaSubstituida={r.entregas.find((x) => x.substituidaPorId === cancelar)?.titulo ?? null}
          aoFechar={() => setCancelar(null)}
          aoConcluir={() => refetch()}
        />
      )}
      {publicarProntas && (
        <ModalDisponibilizarLote
          rotinaIds={[r.id]}
          documentos={prontas.map((e) => ({ id: e.id, titulo: e.titulo, sugestaoPendente: e.sugestaoPendente }))}
          aoFechar={() => setPublicarProntas(false)}
          aoConcluir={() => {
            refetch();
            qc.invalidateQueries({ queryKey: ['interno', 'painel'] });
          }}
        />
      )}
      {disponibilizar && (
        <ModalDisponibilizarEntrega
          entrega={disponibilizar}
          tributacao={tributacaoDaRotina({ codigoRotina: r.tipoRotina.codigo, regime: r.empresa.regime })}
          competencia={r.competencia}
          guiasValidas={guiasValidas}
          guardados={guardadosAEsperaDaGuia(r.entregas, guiasValidas)}
          aoFechar={() => setDisponibilizar(null)}
          aoConcluir={() => {
            refetch();
            qc.invalidateQueries({ queryKey: ['interno', 'painel'] });
          }}
        />
      )}
    </>
  );
}

/** O que foi lido do PDF na importação em lote (conferência — não prova). */
function ResumoLeitura({ json }: { json: string | null }) {
  if (!json) return null;
  let l: { textoDisponivel: boolean; confirmados: string[]; naoEncontrados: string[]; campos: { periodo: { ano: number; mes: number } | null; vencimento: string | null; valorCentavos: number | null; numeroDocumento: string | null } };
  try {
    l = JSON.parse(json);
  } catch {
    return null;
  }
  if (!l.textoDisponivel) return <p className="mt-1 text-xs text-texto-secundario">PDF sem texto legível: identificado apenas pelo nome do arquivo.</p>;
  const c = l.campos;
  const partes = [
    l.confirmados.length ? `confirmado: ${l.confirmados.join(', ')}` : null,
    l.naoEncontrados.length ? `não encontrado: ${l.naoEncontrados.join(', ')}` : null,
    c.vencimento ? `vencimento ${formatarData(c.vencimento)}` : null,
    c.valorCentavos !== null ? `valor ${formatarMoeda(c.valorCentavos)}` : null,
    c.numeroDocumento ? `nº ${c.numeroDocumento}` : null,
  ].filter(Boolean);
  return <p className="mt-1 text-xs text-texto-secundario">Lido do documento — {partes.join(' · ')}</p>;
}

function ModalDatas({ r, aoFechar, aoConcluir }: { r: DetalheInterno; aoFechar: () => void; aoConcluir: (d: DetalheInterno) => void }) {
  const [f, setF] = useState({ inicioPrevisto: r.inicioPrevisto?.slice(0, 10) ?? '', prazoInterno: r.prazoInterno?.slice(0, 10) ?? '', vencimentoFiscal: r.vencimentoFiscal?.slice(0, 10) ?? '' });
  const m = useMutation({
    mutationFn: () => api.patch<DetalheInterno>(`/interno/rotinas/${r.id}`, { inicioPrevisto: f.inicioPrevisto || null, prazoInterno: f.prazoInterno || null, vencimentoFiscal: f.vencimentoFiscal || null }),
    onSuccess: (d) => {
      aoConcluir(d);
      aoFechar();
    },
  });
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Editar datas desta competência" rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao carregando={m.isPending} onClick={() => m.mutate()}>Salvar</Botao></>}>
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <Campo rotulo="Início previsto (prazo para o cliente enviar documentos)" type="date" value={f.inicioPrevisto} onChange={(e) => setF({ ...f, inicioPrevisto: e.target.value })} />
        <Campo rotulo="Prazo interno" type="date" value={f.prazoInterno} onChange={(e) => setF({ ...f, prazoInterno: e.target.value })} />
        <Campo rotulo="Vencimento fiscal" type="date" value={f.vencimentoFiscal} onChange={(e) => setF({ ...f, vencimentoFiscal: e.target.value })} />
        <p className="text-xs text-texto-secundario">Altera apenas esta competência. Para mudar o padrão, edite a rotina na ficha da empresa.</p>
      </div>
    </Modal>
  );
}

function ModalCancelarEntrega({ entregaId, guiaSubstituida, aoFechar, aoConcluir }: { entregaId: string; guiaSubstituida: string | null; aoFechar: () => void; aoConcluir: () => void }) {
  const [motivo, setMotivo] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/interno/entregas/${entregaId}/cancelar`, { motivo }),
    onSuccess: () => {
      aoConcluir();
      aoFechar();
    },
    // D346 — a guia ganhou pagamento enquanto o modal estava aberto: a tela recarrega para mostrar o bloqueio
    onError: () => aoConcluir(),
  });
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Cancelar entrega" rodape={<><Botao variante="secundario" onClick={aoFechar}>Voltar</Botao><Botao variante="perigo" carregando={m.isPending} disabled={motivo.trim().length < 5} onClick={() => m.mutate()}>Cancelar entrega</Botao></>}>
      <div className="space-y-3">
        {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
        <Alerta tipo="aviso">O cliente deixará de ver esta entrega. Sem outras entregas ativas, a rotina volta para “Em andamento”.</Alerta>
        {guiaSubstituida && (
          <p data-testid="cancelar-nao-reativa" className="text-sm text-texto-secundario">
            Esta guia substituiu “{guiaSubstituida}”. A guia antiga continua substituída e não volta a valer: se o cliente precisar de guia, publique uma nova.
          </p>
        )}
        <CampoTexto rotulo="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} obrigatorio />
      </div>
    </Modal>
  );
}

function Observacoes({ r, aoSalvar }: { r: DetalheInterno; aoSalvar: (d: DetalheInterno) => void }) {
  const [internas, setInternas] = useState(r.observacoesInternas ?? '');
  const [cliente, setCliente] = useState(r.observacoesCliente ?? '');
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.patch<DetalheInterno>(`/interno/rotinas/${r.id}`, { observacoesInternas: internas || null, observacoesCliente: cliente || null }),
    onSuccess: (d) => {
      toast('sucesso', 'Observações salvas.');
      aoSalvar(d);
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  const alterado = internas !== (r.observacoesInternas ?? '') || cliente !== (r.observacoesCliente ?? '');
  // D601 — quem só consulta lê o texto, sem campos de escrever (nem desabilitados)
  if (!r.podeOperar)
    return (
      <Cartao titulo="Observações">
        <dl className="grid gap-3 sm:grid-cols-2">
          <ItemDefinicao rotulo="Internas (nunca visíveis ao cliente)">
            <span className="whitespace-pre-wrap">{r.observacoesInternas || '—'}</span>
          </ItemDefinicao>
          <ItemDefinicao rotulo="Recado ao cliente">
            <span className="whitespace-pre-wrap">{r.observacoesCliente || '—'}</span>
          </ItemDefinicao>
        </dl>
      </Cartao>
    );
  return (
    <Cartao titulo="Observações" acoes={<Botao tamanho="sm" carregando={m.isPending} disabled={!alterado} onClick={() => m.mutate()}>Salvar</Botao>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <CampoTexto
          rotulo={
            <span className="inline-flex items-center gap-1">
              <Lock className="h-3.5 w-3.5" /> Internas (nunca visíveis ao cliente)
            </span>
          }
          rows={4}
          value={internas}
          onChange={(e) => setInternas(e.target.value)}
        />
        <CampoTexto rotulo="Recado ao cliente" rows={4} value={cliente} onChange={(e) => setCliente(e.target.value)} ajuda="Aparece no dashboard e no detalhe da rotina." />
      </div>
    </Cartao>
  );
}
