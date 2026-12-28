import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, CheckCircle2, FileWarning, Lock, Paperclip, XCircle } from 'lucide-react';
import { ROTULO_STATUS_PAGAMENTO, rotuloPagamento, type StatusPagamento } from '@shared/dominio';
import { api, mensagemErro } from '../lib/api';
import { formatarData, formatarDataHora, hojeIso } from '../lib/formato';
import type { EntregaCliente, GuiaVencidaCliente } from '../lib/tiposRotinas';
import { Alerta, Badge, Botao, Campo, CampoTexto, cx, Modal, useToast, type CorBadge, Dica } from './ui';
import { AcoesArquivo, type ArquivoInfo } from './arquivos';
import { BotaoReenviarGuia } from './guiasVencidas';

/** Pagamento de guias (Bloco 5): componentes do cliente e da equipe. */

const COR_PAGAMENTO: Record<StatusPagamento, CorBadge> = {
  NAO_INFORMADO: 'cinza',
  INFORMADO: 'azul',
  COMPROVANTE_ANEXADO: 'indigo',
  CONFERIDO: 'verde',
  CONFIRMADO: 'verdeEscuro',
};

/** Situação do pagamento; guia vencida sem nenhuma informação aparece como "Vencido sem informação" (8.7). */
export function BadgePagamento({ status, vencida }: { status?: string | null; vencida?: boolean }) {
  if (!status) return null;
  const vencidoSemInformacao = status === 'NAO_INFORMADO' && !!vencida;
  return (
    <Badge cor={vencidoSemInformacao ? 'vermelho' : (COR_PAGAMENTO[status as StatusPagamento] ?? 'cinza')}>
      {vencidoSemInformacao && <FileWarning className="h-3 w-3" />}
      {rotuloPagamento(status, vencida)}
    </Badge>
  );
}

export function BadgeGuiaVencida() {
  return (
    <Badge cor="vermelho">
      <FileWarning className="h-3 w-3" /> Guia vencida
    </Badge>
  );
}

/** D356 — prazo do comprovante (vencimento + 5 dias): o cliente lê até quando enviar; depois do prazo, "Comprovante atrasado". */
export function PrazoComprovante({ prazo, atrasado, daEquipe }: { prazo?: string | null; atrasado?: boolean; daEquipe?: boolean }) {
  if (!prazo) return null;
  const dia = formatarData(prazo).slice(0, 5);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-texto-secundario" data-testid="prazo-comprovante">
      {atrasado && (
        <Badge cor="vermelho">
          <FileWarning className="h-3 w-3" /> Comprovante atrasado
        </Badge>
      )}
      <span>{atrasado ? `O prazo era ${dia}` : daEquipe ? `Comprovante até ${dia}` : `Envie o comprovante até ${dia}`}</span>
    </span>
  );
}

const ACEITA_COMPROVANTE = '.pdf,.png,.jpg,.jpeg,.webp,.gif';

function useAcaoCliente(sucesso: string, aoConcluir: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (f: () => Promise<unknown>) => f(),
    onSuccess: () => {
      toast('sucesso', sucesso);
      qc.invalidateQueries({ queryKey: ['cliente'] });
      aoConcluir();
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
}

// ─────────── Cliente ───────────

/** Arquivos da guia: com download, ou bloqueados (guia vencida sem pagamento / substituída). */
export function ArquivosEntregaCliente({ empresaId, entrega, compacto }: { empresaId: string; entrega: EntregaCliente; compacto?: boolean }) {
  const qc = useQueryClient();
  // Ver ou baixar tira o selo "Novo" (8.6) e, na primeira vez, libera o "Confirmar recebimento" (rastreio no servidor):
  // recarrega as telas do cliente logo depois
  const aoAbrir = () => window.setTimeout(() => void qc.invalidateQueries({ queryKey: ['cliente'] }), 1000);
  if (entrega.bloqueio) {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-perigo-borda bg-perigo-fundo px-2 py-1 text-xs text-perigo">
        <Lock className="h-3.5 w-3.5" /> {entrega.bloqueio.codigo === 'GUIA_VENCIDA' ? 'Download bloqueado: guia vencida' : 'Guia substituída'}
        <Dica texto={entrega.bloqueio.mensagem} rotulo="Por que o download está bloqueado" />
      </span>
    );
  }
  return (
    <>
      {entrega.arquivos.map((a) =>
        compacto ? (
          <span key={a.id} className="inline-flex items-center gap-1 rounded-lg border border-borda bg-superficie pl-2 text-xs text-texto">
            {a.nome}
            <AcoesArquivo url={`/api/cliente/empresas/${empresaId}/arquivos/${a.id}`} nome={a.nome} compacto aoAbrir={aoAbrir} />
          </span>
        ) : (
          <AcoesArquivo key={a.id} url={`/api/cliente/empresas/${empresaId}/arquivos/${a.id}`} nome={a.nome} aoAbrir={aoAbrir} />
        ),
      )}
    </>
  );
}

/**
 * Situação do pagamento de uma guia e o "Enviar comprovante" do cliente: um botão só (D543). Com o comprovante enviado ele some, e
 * volta se o escritório recusar. A vencida sem pagamento não chega aqui (D520).
 */
export function PagamentoGuiaCliente({ empresaId, entrega }: { empresaId: string; entrega: EntregaCliente }) {
  const [modal, setModal] = useState<'informar' | 'anexar' | null>(null);
  const p = entrega.pagamento;
  if (!p) return null;
  // Dados antigos: pagamento informado sem o comprovante, que hoje é obrigatório (D348)
  const faltaSoOArquivo = p.podeAnexar && p.comprovantes.length === 0;
  if (entrega.substituida) {
    return <p className="mt-1 text-xs text-texto-secundario">Esta guia foi substituída por uma guia atualizada e fica apenas no histórico.</p>;
  }
  return (
    <div className="mt-2 space-y-2">
      {p.controle && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-texto-secundario">
          <BadgePagamento status={p.status} vencida={entrega.vencida} />
          {entrega.vencida && p.status !== 'NAO_INFORMADO' && <BadgeGuiaVencida />}
          {p.data && <span>Pago em {formatarData(p.data)}</span>}
          <PrazoComprovante prazo={p.prazoComprovante} atrasado={p.comprovanteAtrasado} />
          {(p.podeInformar || faltaSoOArquivo) && (
            <Botao tamanho="sm" variante="secundario" icone={<Paperclip className="h-4 w-4" />} onClick={() => setModal(p.podeInformar ? 'informar' : 'anexar')}>
              Enviar comprovante
            </Botao>
          )}
        </div>
      )}
      {p.recusaMotivo && (
        <Alerta tipo="aviso" titulo="O escritório não pôde confirmar o pagamento informado">
          Motivo: {p.recusaMotivo}. Confira e envie o comprovante de novo.
        </Alerta>
      )}
      {p.comprovantes.length > 0 && <ListaComprovantes arquivos={p.comprovantes} url={(a) => `/api/cliente/empresas/${empresaId}/arquivos/${a.id}`} />}
      <ModalInformarPagamento aberto={modal === 'informar'} aoFechar={() => setModal(null)} empresaId={empresaId} entrega={entrega} />
      <ModalAnexarComprovante aberto={modal === 'anexar'} aoFechar={() => setModal(null)} empresaId={empresaId} entrega={entrega} />
    </div>
  );
}

/**
 * D520 — a guia que venceu sem pagamento sai da página do cliente. No lugar dela, só este aviso: o escritório vai mandar outra, e
 * quem já pagou envia o comprovante.
 */
export function GuiasVencidasCliente({ empresaId, guias }: { empresaId: string; guias: GuiaVencidaCliente[] | undefined }) {
  const [pagou, setPagou] = useState<GuiaVencidaCliente | null>(null);
  if (!guias?.length) return null;
  return (
    <div className="space-y-2">
      {guias.map((g) => (
        <div key={g.id} data-testid="guia-vencida-cliente">
          <Alerta tipo="aviso" titulo={`${g.titulo}: venceu em ${formatarData(g.vencimento)}`}>
            O escritório vai enviar outra guia, com juros e novo vencimento.{g.podeInformar && ' Se você já pagou, envie o comprovante.'}
            {g.recusaMotivo && <p className="mt-1">O comprovante enviado não foi aceito. Motivo: {g.recusaMotivo}</p>}
            {g.podeInformar && (
              <div className="mt-2">
                <Botao tamanho="sm" variante="secundario" className="min-h-11 sm:min-h-8" icone={<Paperclip className="h-4 w-4" />} onClick={() => setPagou(g)}>
                  Enviar comprovante
                </Botao>
              </div>
            )}
          </Alerta>
        </div>
      ))}
      {pagou && <ModalInformarPagamento aberto aoFechar={() => setPagou(null)} empresaId={empresaId} entrega={pagou} />}
    </div>
  );
}

function ListaComprovantes({ arquivos, url }: { arquivos: ArquivoInfo[]; url: (a: ArquivoInfo) => string }) {
  return (
    <ul className="space-y-0.5 text-xs text-texto-secundario">
      {arquivos.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-1">
          <Paperclip className="h-3.5 w-3.5 text-texto-terciario" /> Comprovante: {a.nome}
          {a.criadoEm && <span className="text-texto-terciario">· {formatarDataHora(a.criadoEm)}</span>}
          {a.enviadoPor && <span className="text-texto-terciario">· {a.enviadoPor}</span>}
          <AcoesArquivo url={url(a)} nome={a.nome} compacto />
        </li>
      ))}
    </ul>
  );
}

/** D525 — o comprovante se anexa por um botão; com o arquivo escolhido, o botão mostra o nome dele e troca o arquivo. */
function SeletorComprovante({ arquivo, aoMudar }: { arquivo: File | null; aoMudar: (f: File | null) => void }) {
  return (
    <div>
      <label
        className={cx(
          'flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-foco',
          arquivo ? 'border-sucesso-borda bg-sucesso-fundo text-sucesso' : 'border-destaque bg-destaque-suave text-destaque hover:text-destaque-hover',
        )}
        data-testid="botao-comprovante"
      >
        {arquivo ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> : <Paperclip className="h-4 w-4 shrink-0" aria-hidden />}
        <span className="min-w-0 truncate">{arquivo ? arquivo.name : 'Anexar comprovante'}</span>
        {arquivo && <span className="shrink-0 underline">Trocar</span>}
        <input type="file" accept={ACEITA_COMPROVANTE} className="sr-only" aria-label={arquivo ? `Trocar o comprovante ${arquivo.name}` : 'Anexar comprovante'} onChange={(e) => e.target.files?.[0] && aoMudar(e.target.files[0])} />
      </label>
      <p className="mt-1 text-center text-xs text-texto-secundario">PDF ou imagem (PNG/JPG)</p>
    </div>
  );
}

function ModalInformarPagamento({ aberto, aoFechar, empresaId, entrega }: { aberto: boolean; aoFechar: () => void; empresaId: string; entrega: Pick<EntregaCliente, 'id' | 'titulo' | 'vencimento'> }) {
  const [data, setData] = useState(hojeIso());
  const [arquivo, setArquivo] = useState<File | null>(null);
  const acao = useAcaoCliente('Comprovante enviado. O escritório vai conferir.', aoFechar);
  const enviar = () =>
    acao.mutate(() => {
      const fd = new FormData();
      fd.append('dataPagamento', data);
      if (arquivo) fd.append('arquivo', arquivo);
      return api.form(`/cliente/empresas/${empresaId}/entregas/${entrega.id}/pagamento`, fd);
    });
  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Enviar comprovante"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          {/* D348 — sem comprovante o botão não conclui (o servidor também recusa) */}
          <Botao carregando={acao.isPending} disabled={!data || !arquivo} onClick={enviar}>
            Enviar comprovante
          </Botao>
        </>
      }
    >
      <p className="mb-3 text-sm text-texto-secundario">
        <strong>{entrega.titulo}</strong>
        {entrega.vencimento && ` · vencimento ${formatarData(entrega.vencimento)}`}
      </p>
      <div className="space-y-3">
        <Campo rotulo="Data do pagamento" type="date" max={hojeIso()} value={data} onChange={(e) => setData(e.target.value)} />
        <SeletorComprovante arquivo={arquivo} aoMudar={setArquivo} />
        <p className="text-xs text-texto-secundario" data-testid="comprovante-obrigatorio">
          {arquivo ? 'O escritório confere o comprovante e confirma o pagamento.' : 'Anexe o arquivo do comprovante. O escritório confere e confirma o pagamento.'}
        </p>
      </div>
    </Modal>
  );
}

function ModalAnexarComprovante({ aberto, aoFechar, empresaId, entrega }: { aberto: boolean; aoFechar: () => void; empresaId: string; entrega: EntregaCliente }) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const acao = useAcaoCliente('Comprovante enviado. O escritório vai conferir.', aoFechar);
  const enviar = () =>
    acao.mutate(() => {
      const fd = new FormData();
      fd.append('arquivo', arquivo!);
      return api.form(`/cliente/empresas/${empresaId}/entregas/${entrega.id}/comprovante`, fd);
    });
  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Enviar comprovante"
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao carregando={acao.isPending} disabled={!arquivo} onClick={enviar}>
            Enviar comprovante
          </Botao>
        </>
      }
    >
      <p className="mb-3 text-sm text-texto-secundario">
        <strong>{entrega.titulo}</strong>
      </p>
      <SeletorComprovante arquivo={arquivo} aoMudar={setArquivo} />
    </Modal>
  );
}

// ─────────── Equipe ───────────

export interface PagamentoInterno {
  id: string;
  rotinaCompetenciaId: string;
  tipo: string;
  titulo: string;
  vencimento: string | null;
  vencida?: boolean;
  /** D356 — até quando o cliente envia o comprovante; nulo quando não falta */
  prazoComprovante?: string | null;
  comprovanteAtrasado?: boolean;
  disponibilizadaEm: string | null;
  canceladaEm: string | null;
  substituidaEm: string | null;
  substituidaPorId: string | null;
  controlePagamento: boolean;
  pagamentoStatus: StatusPagamento;
  pagamentoData: string | null;
  pagamentoInformadoEm: string | null;
  pagamentoInformadoPor?: { nome: string } | null;
  pagamentoConferidoEm: string | null;
  pagamentoConferidoPor?: { nome: string } | null;
  pagamentoConfirmadoEm: string | null;
  pagamentoConfirmadoPor?: { nome: string } | null;
  pagamentoRecusadoEm: string | null;
  pagamentoRecusaMotivo: string | null;
  comprovantes: ArquivoInfo[];
  historicoPagamento: { id: string; de: string | null; para: string; ator: string; usuario: { nome: string } | null; dataPagamento: string | null; motivo: string | null; criadoEm: string }[];
  pedidos: { id: string; status: string; mensagem: string | null; criadoEm: string; solicitadoPor: { nome: string } | null; resposta: string | null; atendidoEm: string | null }[];
}

/** Painel de pagamento de uma guia na rotina (equipe): conferir, confirmar, recusar; pedidos de nova guia. */
export function PagamentoGuiaInterno({ entrega, podeOperar, aoAtualizar }: { entrega: PagamentoInterno; podeOperar: boolean; aoAtualizar: () => void }) {
  const toast = useToast();
  const [recusar, setRecusar] = useState(false);
  const [motivo, setMotivo] = useState('');
  const acao = useMutation({
    mutationFn: ({ caminho, corpo }: { caminho: string; corpo?: unknown }) => api.post(caminho, corpo),
    onSuccess: (_r, v) => {
      toast('sucesso', v.caminho.endsWith('conferir') ? 'Pagamento conferido.' : v.caminho.endsWith('confirmar') ? 'Pagamento verificado.' : 'Informação recusada. O cliente foi avisado.');
      setRecusar(false);
      setMotivo('');
      aoAtualizar();
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  if (entrega.tipo !== 'GUIA' || !entrega.disponibilizadaEm || entrega.canceladaEm) return null;
  const s = entrega.pagamentoStatus;
  const base = `/interno/entregas/${entrega.id}/pagamento`;
  const reenviar = podeOperar && entrega.controlePagamento && !entrega.substituidaEm && !!entrega.vencida && s === 'NAO_INFORMADO';

  return (
    <div className="mt-2 rounded-lg border border-borda bg-superficie-elevada/60 p-3 text-sm" data-testid="pagamento-guia">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rotulo">Pagamento</span>
        {entrega.substituidaEm ? (
          <Badge cor="cinza">Substituída em {formatarData(entrega.substituidaEm)}</Badge>
        ) : !entrega.controlePagamento ? (
          <span className="text-xs text-texto-secundario">Sem controle de pagamento (guia anterior ao controle).</span>
        ) : (
          <>
            <BadgePagamento status={s} vencida={entrega.vencida} />
            <PrazoComprovante prazo={entrega.prazoComprovante} atrasado={entrega.comprovanteAtrasado} daEquipe />
          </>
        )}
        {reenviar && <BotaoReenviarGuia rotinaId={entrega.rotinaCompetenciaId} guia={entrega} />}
      </div>
      {entrega.controlePagamento && (
        <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs text-texto-secundario sm:grid-cols-2">
          {entrega.pagamentoData && (
            <div>
              Pago em <strong>{formatarData(entrega.pagamentoData)}</strong>
              {entrega.pagamentoInformadoPor && ` · informado por ${entrega.pagamentoInformadoPor.nome}`}
            </div>
          )}
          {entrega.pagamentoConferidoEm && (
            <div>
              Conferido em {formatarDataHora(entrega.pagamentoConferidoEm)}
              {entrega.pagamentoConferidoPor && ` por ${entrega.pagamentoConferidoPor.nome}`}
            </div>
          )}
          {entrega.pagamentoConfirmadoEm && (
            <div>
              Confirmado em {formatarDataHora(entrega.pagamentoConfirmadoEm)}
              {entrega.pagamentoConfirmadoPor && ` por ${entrega.pagamentoConfirmadoPor.nome}`}
            </div>
          )}
          {s === 'NAO_INFORMADO' && entrega.pagamentoRecusaMotivo && <div className="text-atencao">Última recusa: {entrega.pagamentoRecusaMotivo}</div>}
        </dl>
      )}
      {entrega.comprovantes.length > 0 && (
        <div className="mt-2">
          <ListaComprovantes arquivos={entrega.comprovantes} url={(a) => `/api/interno/arquivos/${a.id}`} />
        </div>
      )}
      {podeOperar && entrega.controlePagamento && !entrega.substituidaEm && (
        <div className="mt-2 flex flex-wrap gap-2">
          {s === 'COMPROVANTE_ANEXADO' && (
            <Botao tamanho="sm" variante="secundario" icone={<BadgeCheck className="h-4 w-4" />} carregando={acao.isPending && acao.variables?.caminho === `${base}/conferir`} onClick={() => acao.mutate({ caminho: `${base}/conferir` })}>
              Conferir pagamento
            </Botao>
          )}
          {/* D348 — a baixa só acontece com o comprovante: informado sem comprovante (dado antigo) espera o cliente anexar */}
          {s === 'INFORMADO' && (
            <p className="w-full text-xs text-texto-secundario" data-testid="aguardando-comprovante">
              Aguardando o comprovante do cliente: a baixa só acontece depois de conferir o comprovante.
            </p>
          )}
          {['INFORMADO', 'COMPROVANTE_ANEXADO', 'CONFERIDO'].includes(s) && (
            <>
              {s !== 'INFORMADO' && <Botao tamanho="sm" variante="sucesso" icone={<BadgeCheck className="h-4 w-4" />} carregando={acao.isPending && acao.variables?.caminho === `${base}/confirmar`} onClick={() => acao.mutate({ caminho: `${base}/confirmar` })}>
                Verificar pagamento
              </Botao>}
              <Botao tamanho="sm" variante="secundario" icone={<XCircle className="h-4 w-4" />} onClick={() => setRecusar(true)}>
                Recusar
              </Botao>
            </>
          )}
        </div>
      )}
      <PedidosDeNovaGuia pedidos={entrega.pedidos} podeOperar={podeOperar} aoAtualizar={aoAtualizar} />
      {entrega.historicoPagamento.length > 0 && (
        <details className="mt-2 text-xs text-texto-secundario">
          <summary className="cursor-pointer">Histórico do pagamento ({entrega.historicoPagamento.length})</summary>
          <ol className="mt-1 space-y-0.5">
            {entrega.historicoPagamento.map((h) => (
              <li key={h.id}>
                {formatarDataHora(h.criadoEm)} — {ROTULO_STATUS_PAGAMENTO[h.para as StatusPagamento] ?? h.para}
                {h.usuario && ` · ${h.usuario.nome}`}
                {h.dataPagamento && ` · pago em ${formatarData(h.dataPagamento)}`}
                {h.motivo && ` · motivo: ${h.motivo}`}
              </li>
            ))}
          </ol>
        </details>
      )}

      <Modal
        aberto={recusar}
        aoFechar={() => setRecusar(false)}
        titulo="Recusar informação de pagamento"
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setRecusar(false)}>
              Cancelar
            </Botao>
            <Botao variante="perigo" disabled={motivo.trim().length < 5} carregando={acao.isPending} onClick={() => acao.mutate({ caminho: `${base}/recusar`, corpo: { motivo } })}>
              Recusar e avisar o cliente
            </Botao>
          </>
        }
      >
        <p className="mb-3 text-sm text-texto-secundario">O pagamento volta para “não informado” e o cliente é notificado com o motivo.</p>
        <CampoTexto rotulo="Motivo" obrigatorio rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: o comprovante enviado é de outra guia." />
      </Modal>
    </div>
  );
}

/** O cliente pediu uma nova guia: publicar a atualizada atende o pedido; sem nova guia, encerra com uma resposta. */
export function PedidosDeNovaGuia({ pedidos, podeOperar, aoAtualizar }: { pedidos: PagamentoInterno['pedidos']; podeOperar: boolean; aoAtualizar: () => void }) {
  const toast = useToast();
  const [encerrar, setEncerrar] = useState<string | null>(null);
  const [resposta, setResposta] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/interno/pedidos-cliente/${encerrar}/encerrar`, { resposta }),
    onSuccess: () => {
      toast('sucesso', 'Pedido encerrado.');
      setEncerrar(null);
      setResposta('');
      aoAtualizar();
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
  return (
    <>
      {pedidos.filter((p) => p.status === 'ABERTO').map((p) => (
        <Alerta key={p.id} tipo="aviso" className="mt-2" titulo="Cliente pediu uma nova guia">
          {p.solicitadoPor?.nome ?? 'Cliente'} em {formatarDataHora(p.criadoEm)}
          {p.mensagem && <span className="block whitespace-pre-line">“{p.mensagem}”</span>}
          <span className="mt-1 block text-xs">Publique a guia atualizada nesta rotina (marcando “Substituir a guia anterior”): o pedido é atendido automaticamente.</span>
          {podeOperar && (
            <Botao tamanho="sm" variante="secundario" className="mt-2" onClick={() => setEncerrar(p.id)}>
              Encerrar sem nova guia
            </Botao>
          )}
        </Alerta>
      ))}
      <Modal
        aberto={!!encerrar}
        aoFechar={() => setEncerrar(null)}
        titulo="Encerrar pedido de nova guia"
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setEncerrar(null)}>
              Cancelar
            </Botao>
            <Botao disabled={resposta.trim().length < 5} carregando={m.isPending} onClick={() => m.mutate()}>
              Encerrar pedido
            </Botao>
          </>
        }
      >
        <CampoTexto rotulo="Resposta (registrada no pedido)" obrigatorio rows={3} value={resposta} onChange={(e) => setResposta(e.target.value)} placeholder="Ex.: guia paga no prazo; o cliente vai informar o pagamento." />
      </Modal>
    </>
  );
}
