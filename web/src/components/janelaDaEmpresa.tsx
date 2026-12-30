import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Lock, Send, TriangleAlert, Upload } from 'lucide-react';
import type { ChecklistDaEmpresa, RespostaChecklistEmpresas } from '@shared/checklistEmpresa';
import { datasParaEquipe, duasDatas } from '@shared/datasDaRotina';
import { MENSAGEM_GUIA_COM_PAGAMENTO, guiaComPagamento } from '@shared/guias';
import { nomeTipoEntrega, tributacaoDaRotina } from '@shared/tiposEntrega';
import { useAuth } from '../auth/AuthContext';
import { api, ErroApi } from '../lib/api';
import { formatarCnpj, formatarData, formatarDataHora, formatarMoeda } from '../lib/formato';
import type { DocumentoDaApuracao } from '../lib/tiposRotinas';
import { PedirAoCliente } from '../pages/interno/documentos/SolicitacoesRotina';
import type { DetalheInterno } from '../lib/detalheInterno';
import { AcoesArquivo } from './arquivos';
import { ChecklistDaEmpresaAberta, rotuloMes, useLinhaDoTempo } from './checklistEmpresas';
import { AbaRotina } from './dadosDaRotina';
import { ListaDeDocumentosDaApuracao, useDispensarDocumento } from './documentosDaApuracao';
import { guardadosAEsperaDaGuia, ModalDisponibilizarEntrega, ModalDisponibilizarLote } from './entregas';
import { AvisosDasGuias } from './guiasVencidas';
import { ModalCancelarEntrega, ModalPublicar } from './janelasDaRotina';
import { BadgePagamento, HistoricoDoPagamento, PedidosDeNovaGuia, PrazoComprovante } from './pagamentos';
import { BadgeStatusRotina } from './status';
import { Abas, Botao, Carregando, Dica, EstadoErro, EstadoVazio, Modal } from './ui';
import { BotaoVerMais, useGestao } from './verMais';

/**
 * D519, D546 e D549 — a janela da empresa no mês, onde a equipe faz tudo: a linha do tempo, os documentos de cada rotina, os pedidos
 * ao cliente e, na aba Rotina, as datas e o histórico. Abre ao clicar na empresa em Minhas atividades ou por qualquer atalho de rotina
 * (RotinaNaJanela). É a mesma para todos: a permissão decide os botões a mais do Supervisor e do Administrador, e o Gestor só consulta.
 */
export interface EmpresaAberta {
  id: string;
  razaoSocial: string;
  cnpj: string;
  /** AAAA-MM, o mês em que a janela abre primeiro */
  meses: string[];
}

export const ABAS_DA_JANELA = ['etapas', 'documentos', 'pedir', 'rotina'] as const;
export type AbaDaJanela = (typeof ABAS_DA_JANELA)[number];

type Entrega = DetalheInterno['entregas'][number];
type Acao =
  | { tipo: 'anexar'; rotina: DetalheInterno; documento: DocumentoDaApuracao | null }
  | { tipo: 'publicar'; rotina: DetalheInterno }
  | { tipo: 'revisar'; rotina: DetalheInterno; entrega: Entrega }
  | { tipo: 'cancelar'; rotina: DetalheInterno; entregaId: string };

/** D559 — "2 de 4 publicados": o que o cliente já vê, entre os documentos que ele deve receber no mês */
const publicadosDe = ({ anexados, total }: ChecklistDaEmpresa['documentos']) => `${anexados} de ${total} publicado${total === 1 ? '' : 's'}`;

const prontasDa = (r: DetalheInterno) => r.entregas.filter((e) => e.prontaParaEnvio);
const guiasValidasDa = (r: DetalheInterno) => r.entregas.filter((e) => e.tipo === 'GUIA' && e.disponibilizadaEm && !e.canceladaEm && !e.substituidaEm);

export function JanelaDaEmpresa({
  empresa,
  checklist: daLista,
  abaInicial = 'etapas',
  rotinaId,
  aoFechar,
}: {
  empresa: EmpresaAberta;
  /** A lista de Minhas atividades: o que ela já tem aparece antes de a consulta da empresa chegar */
  checklist?: RespostaChecklistEmpresas | null;
  abaInicial?: AbaDaJanela;
  /** Aberta pelo atalho de uma rotina: ela vem primeiro nas abas */
  rotinaId?: string;
  aoFechar: () => void;
}) {
  const cache = useQueryClient();
  const { tem } = useAuth();
  const gestao = useGestao();
  const ficha = `/interno/empresas/${empresa.id}`;
  const naFicha = useLocation().pathname === ficha; // D607 — aberta pela própria ficha, o atalho não levaria a lugar nenhum
  const [aba, setAba] = useState<AbaDaJanela>(abaInicial);
  const [mes, setMes] = useState(empresa.meses[0]);
  const [acao, setAcao] = useState<Acao | null>(null);
  const consulta = useLinhaDoTempo(empresa.id, mes);
  const semRotina = consulta.error instanceof ErroApi && consulta.error.status === 404;
  const checklist = consulta.data ?? (daLista?.competencia === mes && !consulta.error ? daLista.itens.find((e) => e.id === empresa.id) : undefined);
  const rotinas = [...(checklist?.rotinas ?? [])].sort((a, b) => Number(b.id === rotinaId) - Number(a.id === rotinaId));
  // Publicar mexe na lista, no resumo, no menu e na própria rotina
  const atualizar = () => cache.invalidateQueries({ queryKey: ['interno'] });
  const fecharAcao = () => setAcao(null);

  return (
    <>
      <Modal aberto aoFechar={aoFechar} titulo={empresa.razaoSocial} largura="lg" testid="janela-empresa">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-texto-secundario">
          <span>
            <span className="whitespace-nowrap">{formatarCnpj(empresa.cnpj)}</span>
            {empresa.meses.length === 1 && ` · ${rotuloMes(mes)}`}
            {gestao && !naFicha && (
              <>
                {' · '}
                <Link to={ficha} className="link inline-flex min-h-11 items-center sm:min-h-0">
                  Ficha da empresa
                </Link>
              </>
            )}
          </span>
          {empresa.meses.length > 1 && (
            <select className="campo-input min-h-11 w-32" aria-label="Mês" value={mes} onChange={(e) => setMes(e.target.value)} data-testid="mes-da-janela">
              {empresa.meses.map((m) => (
                <option key={m} value={m}>
                  {rotuloMes(m)}
                </option>
              ))}
            </select>
          )}
        </div>
        <Abas
          rotulo="Partes da apuração"
          ativa={aba}
          aoMudar={setAba}
          abas={[
            { id: 'etapas', rotulo: 'Linha do tempo', testid: 'aba-etapas' },
            { id: 'documentos', rotulo: checklist?.documentos.total ? `Documentos (${publicadosDe(checklist.documentos)})` : 'Documentos', testid: 'aba-documentos' },
            // D532 — o pedido fica à vista, e não mais no rodapé de cada rotina. Quem não pede (o Gestor) só acompanha os pedidos
            { id: 'pedir', rotulo: tem('documento.solicitar') ? 'Pedir ao cliente' : 'Pedidos ao cliente', testid: 'aba-pedir' },
            { id: 'rotina', rotulo: 'Rotina', testid: 'aba-rotina' },
          ]}
        />
        {semRotina ? (
          <EstadoVazio titulo={gestao ? 'Nenhuma rotina neste mês' : 'Nenhuma rotina sua neste mês'} />
        ) : consulta.error ? (
          <EstadoErro erro={consulta.error} tentarNovamente={consulta.refetch} />
        ) : !checklist ? (
          <Carregando />
        ) : aba === 'etapas' ? (
          <ChecklistDaEmpresaAberta key={mes} empresa={checklist} competencia={mes} irParaDocumentos={() => setAba('documentos')} />
        ) : aba === 'pedir' ? (
          <PedirAoCliente key={mes} rotinas={rotinas} />
        ) : aba === 'rotina' ? (
          <AbaRotina key={mes} rotinas={rotinas} />
        ) : (
          <DocumentosDaEmpresa rotinas={rotinas} deOutro={checklist.documentos.faltamDeOutroResponsavel} aoAgir={setAcao} />
        )}
      </Modal>
      {/* Fora da janela da empresa: cada uma tem o próprio fundo, e o Esc fecha só a de cima */}
      {acao?.tipo === 'anexar' && (
        <ModalPublicar
          rotina={acao.rotina}
          documento={acao.documento}
          guiasValidas={guiasValidasDa(acao.rotina)}
          titulo={acao.documento ? `Anexar: ${acao.documento.nome}` : 'Anexar documento'}
          aoFechar={fecharAcao}
          aoConcluir={atualizar}
        />
      )}
      {acao?.tipo === 'publicar' && (
        <ModalDisponibilizarLote
          rotinaIds={[acao.rotina.id]}
          documentos={prontasDa(acao.rotina).map((e) => ({ id: e.id, titulo: e.titulo, sugestaoPendente: e.sugestaoPendente }))}
          aoRevisar={
            tem('conferencia.operar')
              ? (entregaId) => {
                  const entrega = prontasDa(acao.rotina).find((e) => e.id === entregaId);
                  if (entrega) setAcao({ tipo: 'revisar', rotina: acao.rotina, entrega });
                }
              : undefined
          }
          aoFechar={fecharAcao}
          aoConcluir={atualizar}
        />
      )}
      {acao?.tipo === 'revisar' && (
        <ModalDisponibilizarEntrega
          entrega={acao.entrega}
          tributacao={tributacaoDaRotina({ codigoRotina: acao.rotina.tipoRotina.codigo, regime: acao.rotina.empresa.regime })}
          competencia={acao.rotina.competencia}
          guiasValidas={guiasValidasDa(acao.rotina)}
          guardados={guardadosAEsperaDaGuia(acao.rotina.entregas, guiasValidasDa(acao.rotina))}
          aoFechar={fecharAcao}
          aoConcluir={atualizar}
        />
      )}
      {acao?.tipo === 'cancelar' && (
        <ModalCancelarEntrega
          entregaId={acao.entregaId}
          guiaSubstituida={acao.rotina.entregas.find((e) => e.substituidaPorId === acao.entregaId)?.titulo ?? null}
          aoFechar={fecharAcao}
          aoConcluir={atualizar}
        />
      )}
    </>
  );
}

function DocumentosDaEmpresa({ rotinas, deOutro, aoAgir }: { rotinas: ChecklistDaEmpresa['rotinas']; deOutro: number; aoAgir: (a: Acao) => void }) {
  return (
    <div className="space-y-3" data-testid="documentos-da-empresa">
      {rotinas.map((r) => (
        <RotinaDaEmpresa key={r.id} id={r.id} nome={r.nome} aoAgir={aoAgir} />
      ))}
      {deOutro > 0 && (
        <p className="text-sm text-texto-secundario">
          {deOutro === 1 ? 'Falta 1 documento' : `Faltam ${deOutro} documentos`} em rotina de outro responsável.
        </p>
      )}
    </div>
  );
}

/** Uma rotina do mês: o que o cliente deve receber, com o "Anexar" em cada documento, e o que já foi anexado. */
function RotinaDaEmpresa({ id, nome, aoAgir }: { id: string; nome: string; aoAgir: (a: Acao) => void }) {
  const { tem } = useAuth();
  const gestao = useGestao();
  const cache = useQueryClient();
  const { data: r, error, refetch } = useQuery({ queryKey: ['interno', 'rotina', id], queryFn: () => api.get<DetalheInterno>(`/interno/rotinas/${id}`) });
  const dispensar = useDispensarDocumento(id);
  const podePublicar = !!r?.podeOperar && tem('entrega.publicar');
  const esperaCliente = r?.status === 'AGUARDANDO_CLIENTE';
  const prontas = r ? prontasDa(r) : [];
  const aguardandoConferencia = !!r?.entregas.some((e) => e.aguardandoConferencia);
  const publicarProntas = prontas.length > 0 && !esperaCliente;
  const anexados = r ? r.entregas.filter((e) => !e.canceladaEm && !e.substituidaEm && e.arquivos.length > 0) : [];
  const foraDeUso = r && gestao ? r.entregas.filter((e) => e.canceladaEm || e.substituidaEm) : [];
  // D563 — as duas datas: a da guia publicada e o prazo legal (o vencimento da rotina); sem guia, só o prazo legal
  const datas = r ? datasParaEquipe(duasDatas(r, r.entregas), formatarData) : '';
  return (
    <section className="rounded-xl border border-borda" aria-label={nome} data-testid="rotina-da-empresa">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-borda px-4 py-2">
        <h3 className="flex min-h-7 flex-wrap items-center gap-x-2 text-sm font-semibold text-texto">
          {nome}
          {datas && (
            <span className="font-normal text-texto-secundario" data-testid="datas-da-rotina">
              {datas}
            </span>
          )}
          {r?.alertaVencimento && (
            <span className="inline-flex text-atencao" data-testid="alerta-vencimento">
              <Dica aoPassar texto={r.alertaVencimento.mensagem} rotulo={`Alerta de vencimento: ${r.alertaVencimento.mensagem}`}>
                <TriangleAlert className="h-4 w-4" aria-hidden />
              </Dica>
            </span>
          )}
        </h3>
        {r && <BadgeStatusRotina status={r.status} />}
      </header>
      {error ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : !r ? (
        <Carregando linhas={2} />
      ) : (
        <>
          <AvisosDasGuias rotina={r} />
          <ListaDeDocumentosDaApuracao
            documentos={r.documentosDaApuracao}
            guardados={guardadosAEsperaDaGuia(r.entregas, guiasValidasDa(r))}
            podePublicar={podePublicar}
            salvando={dispensar.isPending}
            rotuloEnviar="Anexar"
            aoPublicar={(documento) => aoAgir({ tipo: 'anexar', rotina: r, documento })}
            aoDispensar={(d, dispensado) => dispensar.mutate({ tipo: d.tipo, dispensado })}
          />
          {anexados.length > 0 && (
            <ul className="divide-y divide-borda border-t border-borda" data-testid="anexados-da-rotina" aria-label="Documentos anexados">
              {anexados.map((e) => (
                <DocumentoAnexado
                  key={e.id}
                  entrega={e}
                  podeOperar={r.podeOperar && tem('pagamento.conferir')}
                  aoCancelar={r.podeOperar && tem('entrega.cancelar') ? () => aoAgir({ tipo: 'cancelar', rotina: r, entregaId: e.id }) : undefined}
                  aoAtualizar={() => cache.invalidateQueries({ queryKey: ['interno'] })}
                />
              ))}
            </ul>
          )}
          {foraDeUso.length > 0 && <ForaDeUso entregas={foraDeUso} />}
          {podePublicar && (
            <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-borda px-4 py-2 [&_button]:min-h-11 sm:[&_button]:min-h-8">
              {aguardandoConferencia &&
                (tem('conferencia.operar') ? (
                  <Link to={`/interno/conferencia?aba=guias&rotina=${id}`} className="link mr-auto inline-flex min-h-11 items-center text-sm sm:min-h-8">
                    Conferir a guia importada
                  </Link>
                ) : (
                  <span className="mr-auto text-sm text-texto-secundario">Guia importada: o Supervisor confere e publica.</span>
                ))}
              <Botao tamanho="sm" variante="fantasma" icone={<Upload className="h-3.5 w-3.5" />} onClick={() => aoAgir({ tipo: 'anexar', rotina: r, documento: null })}>
                {r.documentosDaApuracao.length > 0 ? 'Anexar outro documento' : 'Anexar documento'}
              </Botao>
              {/* D558 — um botão só para publicar. Quem opera a Conferência (D529) revisa o valor e o vencimento por dentro dele.
                  Enquanto a rotina espera o cliente, o que está guardado sai junto com a guia: anexá-la inicia a apuração (D521) */}
              {publicarProntas && (
                <Botao tamanho="sm" variante="sucesso" icone={<Send className="h-3.5 w-3.5" />} onClick={() => aoAgir(prontas.length === 1 && tem('conferencia.operar') ? { tipo: 'revisar', rotina: r, entrega: prontas[0] } : { tipo: 'publicar', rotina: r })} data-testid="publicar-prontas">
                  Publicar {prontas.length === 1 ? 'o documento pronto' : `os ${prontas.length} prontos`}
                </Botao>
              )}
            </footer>
          )}
        </>
      )}
    </section>
  );
}

/** Quem conferiu a guia importada e o que o cliente já fez com o documento, numa linha: baixar não é confirmar o recebimento. */
function rastroDoCliente(e: Entrega): string {
  if (e.aguardandoConferencia) return 'Aguarda a conferência: o cliente ainda não vê';
  if (!e.disponibilizadaEm) return 'Guardado: o cliente ainda não vê';
  const [confirmacao] = e.confirmacoes;
  const feito = [
    [e.conferidaEm, 'Conferida', e.conferidaPor],
    [e.visualizadaEm, 'Visto', e.visualizadaPor],
    [e.baixadaEm, 'Baixado', e.baixadaPor],
    [confirmacao?.criadoEm, 'Recebimento confirmado', confirmacao?.usuario],
  ] as const;
  const linha = feito.flatMap(([quando, oque, quem]) => (quando ? [`${oque}${quem ? ` por ${quem.nome}` : ''} em ${formatarDataHora(quando)}`] : []));
  if (!e.visualizadaEm && !e.baixadaEm && !confirmacao) linha.push('O cliente ainda não viu');
  return linha.join(' · ');
}

function NomeDoDocumento({ entrega: e }: { entrega: Entrega }) {
  const dados = [e.valorCentavos !== null && formatarMoeda(e.valorCentavos), e.vencimento && `vence ${formatarData(e.vencimento)}`].filter(Boolean).join(' · ');
  return (
    <p className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
      <span className="font-medium text-texto">{e.titulo}</span>
      {nomeTipoEntrega(e) !== e.titulo && <span className="text-texto-secundario"> ({nomeTipoEntrega(e)})</span>}
      {dados && <span className="text-texto-secundario"> · {dados}</span>}
    </p>
  );
}

function ArquivosDoDocumento({ arquivos }: { arquivos: Entrega['arquivos'] }) {
  return arquivos.map((a) => (
    <div key={a.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 sm:min-h-8">
      <span className="min-w-0 break-all text-texto-secundario">{a.nome}</span>
      <AcoesArquivo url={`/api/interno/arquivos/${a.id}`} nome={a.nome} />
    </div>
  ));
}

/** D549 — o que o cliente já não usa, fechado até clicar: a guia cancelada, com o motivo, e a trocada por uma atualizada. */
function ForaDeUso({ entregas }: { entregas: Entrega[] }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="border-t border-borda px-2">
      <BotaoVerMais aberto={aberto} aoClicar={() => setAberto(!aberto)} rotulo={`Canceladas e substituídas (${entregas.length})`} rotuloAberto="Fechar canceladas e substituídas" testid="ver-canceladas" />
      {aberto && (
        <ul className="divide-y divide-borda" data-testid="canceladas-e-substituidas">
          {entregas.map((e) => (
            <li key={e.id} className="px-2 py-2 text-sm">
              <NomeDoDocumento entrega={e} />
              <p className="text-xs text-texto-secundario">
                {e.canceladaEm ? `Cancelada em ${formatarDataHora(e.canceladaEm)}${e.motivoCancelamento ? `: ${e.motivoCancelamento}` : ''}` : `Substituída por guia atualizada em ${formatarDataHora(e.substituidaEm)}`}
              </p>
              <ArquivosDoDocumento arquivos={e.arquivos} />
              <HistoricoDoPagamento entrega={e} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** D546 — um documento já anexado: o arquivo, quem viu ou baixou, o pagamento e o "Cancelar". */
function DocumentoAnexado({ entrega: e, podeOperar, aoCancelar, aoAtualizar }: { entrega: Entrega; podeOperar: boolean; aoCancelar?: () => void; aoAtualizar: () => void }) {
  const paga = guiaComPagamento(e);
  return (
    <li className="px-4 py-2 text-sm" data-testid="documento-anexado">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <NomeDoDocumento entrega={e} />
        {e.tipo === 'GUIA' && e.disponibilizadaEm && e.controlePagamento && (
          <>
            <BadgePagamento status={e.pagamentoStatus} vencida={e.vencida} />
            <PrazoComprovante prazo={e.prazoComprovante} atrasado={e.comprovanteAtrasado} daEquipe />
          </>
        )}
        {aoCancelar && (
          <Botao
            tamanho="sm"
            variante="fantasma"
            className="ml-auto min-h-11 sm:min-h-8"
            icone={paga ? <Lock className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
            disabled={paga}
            aria-describedby={paga ? `anexado-pago-${e.id}` : undefined}
            onClick={aoCancelar}
            aria-label={`Cancelar: ${e.titulo}`}
          >
            Cancelar
          </Botao>
        )}
      </div>
      <ArquivosDoDocumento arquivos={e.arquivos} />
      <p className="text-xs text-texto-secundario" data-testid="rastro-do-cliente">
        {rastroDoCliente(e)}
      </p>
      {paga && aoCancelar && (
        <p id={`anexado-pago-${e.id}`} className="text-xs text-texto-secundario">
          {MENSAGEM_GUIA_COM_PAGAMENTO}: não pode ser cancelada. Para cobrar um valor a mais, anexe outra guia.
        </p>
      )}
      <HistoricoDoPagamento entrega={e} />
      <PedidosDeNovaGuia pedidos={e.pedidos} podeOperar={podeOperar} aoAtualizar={aoAtualizar} />
    </li>
  );
}
