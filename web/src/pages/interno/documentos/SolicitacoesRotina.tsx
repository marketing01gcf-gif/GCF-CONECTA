import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, FilePlus2, MessageSquareWarning } from 'lucide-react';
import { api, documentoJaAnalisado, mensagemErro } from '../../../lib/api';
import { useAuth } from '../../../auth/AuthContext';
import { formatarData, formatarDataHora } from '../../../lib/formato';
import { Alerta, Badge, Botao, Campo, CampoSelect, CampoTexto, Cartao, Checkbox, cx, EstadoErro, EstadoVazio, Modal, useToast } from '../../../components/ui';
import { useCelularDaEquipe } from '../../../lib/celularDaEquipe';
import { BadgeStatusSolicitacao } from '../../../components/status';
import { AcoesArquivo, type ArquivoInfo } from '../../../components/arquivos';
import { LeituraClienteItem } from '../../../components/leituraCliente';
import type { DetalheInterno } from '../RotinaExecucao';
import { ModalComplemento } from './FilaDocumentos';

export interface SolicitacaoInterna {
  id: string;
  titulo: string;
  instrucoes: string | null;
  obrigatorio: boolean;
  avulsa: boolean;
  origem: string;
  /** Prazo para o cliente (pedidos da equipe): é o que aparece nos "Próximos prazos" do cliente */
  prazo: string | null;
  status: string;
  motivoRecusa: string | null;
  recebidoForaPortal: boolean;
  analisadoEm: string | null;
  analisadoPor: { nome: string } | null;
  arquivos: (ArquivoInfo & { substituido: boolean })[];
}

export function useTiposDocumento() {
  return useQuery({ queryKey: ['interno', 'tipos-documento'], queryFn: () => api.get<{ id: string; nome: string; descricao: string | null; ativo: boolean; sistema: boolean }[]>('/interno/tipos-documento'), staleTime: 300_000 });
}

/** Documentos solicitados de uma rotina (tela de execução). */
export function SolicitacoesRotina({
  rotina,
  pedido,
}: {
  rotina: DetalheInterno & { solicitacoes?: SolicitacaoInterna[] };
  /** D343 — quem controla a janela "Pedir documento" (no celular, ela também abre pela folha "Ações da rotina") */
  pedido?: { aberto: boolean; mudar: (aberto: boolean) => void };
}) {
  const { tem } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [complemento, setComplemento] = useState<SolicitacaoInterna | null>(null);
  const [novaInterna, setNovaInterna] = useState(false);
  const nova = pedido ? pedido.aberto : novaInterna;
  const setNova = pedido ? pedido.mudar : setNovaInterna;
  // D343 — no celular da equipe, "Aceitar" e "Pedir complemento" são botões grandes, que dividem a largura do cartão
  const celular = useCelularDaEquipe();
  const sols = rotina.solicitacoes ?? [];
  const pode = rotina.podeOperar && tem('documento.analisar');
  const aceitar = useMutation({
    mutationFn: ({ id, foraPortal }: { id: string; foraPortal: boolean }) => api.post(`/interno/solicitacoes/${id}/aceitar`, { recebidoForaPortal: foraPortal }),
    onSuccess: () => {
      toast('sucesso', 'Documento aceito.');
      qc.invalidateQueries({ queryKey: ['interno'] });
    },
    onError: (e) => {
      toast('erro', mensagemErro(e));
      if (documentoJaAnalisado(e)) qc.invalidateQueries({ queryKey: ['interno'] });
    },
  });

  return (
    <Cartao
      titulo={`Documentos solicitados (${sols.filter((s) => s.status === 'ACEITO').length}/${sols.length} recebidos)`}
      semPadding
      acoes={rotina.podeOperar && tem('documento.solicitar') && <Botao tamanho="sm" variante="secundario" icone={<FilePlus2 className="h-4 w-4" />} onClick={() => setNova(true)}>Pedir documento</Botao>}
    >
      {sols.length === 0 ? (
        <EstadoVazio titulo="Nenhum documento solicitado nesta rotina" />
      ) : (
        <ul className="divide-y divide-borda">
          {sols.map((s) => (
            <li key={s.id} className="px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="font-medium text-texto">
                    {s.titulo} {!s.obrigatorio && <span className="text-xs font-normal text-texto-secundario">(opcional)</span>} {s.avulsa && <Badge>{s.origem === 'CLIENTE' ? 'enviado pelo cliente' : 'avulso'}</Badge>}
                  </p>
                  {s.prazo && (
                    <p className="text-xs text-texto-secundario" data-testid="prazo-pedido">
                      Prazo para o cliente: {formatarData(s.prazo)}
                    </p>
                  )}
                  {s.motivoRecusa && s.status === 'COMPLEMENTO_SOLICITADO' && <p className="text-xs text-perigo">Complemento pedido: {s.motivoRecusa}</p>}
                  {s.analisadoPor && (
                    <p className="text-xs text-texto-secundario">
                      Analisado por {s.analisadoPor.nome} em {formatarDataHora(s.analisadoEm)}
                      {s.recebidoForaPortal && ' · recebido fora do portal'}
                    </p>
                  )}
                  {/* D263 — marcado pelo sistema: a empresa não recebe pedidos de documentos pelo portal */}
                  {!s.analisadoPor && s.recebidoForaPortal && s.status === 'ACEITO' && (
                    <p className="text-xs text-texto-secundario" data-testid="recebido-fora-do-portal">
                      Recebido fora do portal (a empresa não recebe pedidos de documentos pelo portal)
                    </p>
                  )}
                  <LeituraClienteItem itemId={s.id} leituras={rotina.leiturasCliente} />
                </div>
                <BadgeStatusSolicitacao status={s.status} />
              </div>
              {s.arquivos.length > 0 && (
                <ul className="mt-1 space-y-0.5">
                  {s.arquivos.map((a) => (
                    <li key={a.id} className={a.substituido ? 'flex items-center gap-2 text-xs text-texto-terciario line-through' : 'flex items-center gap-2 text-xs text-texto-secundario'}>
                      {a.nome} · {a.enviadoPor} · {formatarDataHora(a.criadoEm)}
                      {!a.removido && <AcoesArquivo url={`/api/interno/arquivos/${a.id}`} nome={a.nome} compacto />}
                    </li>
                  ))}
                </ul>
              )}
              {pode && (
                <div className={cx('mt-2 flex flex-wrap gap-2', celular && '[&>button]:min-h-11 [&>button]:flex-1 [&>button]:text-sm')} data-testid="acoes-pedido">
                  {s.status === 'EM_ANALISE' && (
                    <Botao tamanho="sm" variante="sucesso" icone={<Check className="h-3.5 w-3.5" />} onClick={() => aceitar.mutate({ id: s.id, foraPortal: false })}>
                      Aceitar
                    </Botao>
                  )}
                  {(s.status === 'EM_ANALISE' || s.status === 'ACEITO') && (
                    <Botao tamanho="sm" variante="secundario" icone={<MessageSquareWarning className="h-3.5 w-3.5" />} onClick={() => setComplemento(s)}>
                      Pedir complemento
                    </Botao>
                  )}
                  {(s.status === 'PENDENTE' || s.status === 'COMPLEMENTO_SOLICITADO') && (
                    <Botao tamanho="sm" variante="fantasma" onClick={() => confirm('Marcar como recebido por outro canal (fora do portal)?') && aceitar.mutate({ id: s.id, foraPortal: true })}>
                      Recebido fora do portal
                    </Botao>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {complemento && <ModalComplemento solicitacaoId={complemento.id} titulo={complemento.titulo} documentoAceito={complemento.status === 'ACEITO'} aoFechar={() => setComplemento(null)} />}
      {nova && <ModalNovaSolicitacao rotinaId={rotina.id} aoFechar={() => setNova(false)} />}
    </Cartao>
  );
}

const PEDIDO_VAZIO = { tipoDocumentoId: '', titulo: '', instrucoes: '', obrigatorio: true, prazo: '' };

/** O pedido ao cliente, igual na janela da rotina e na aba "Pedir ao cliente" da janela da empresa (D532). */
function useNovoPedido(rotinaId: string, aoConcluir: () => void) {
  const [f, setF] = useState(PEDIDO_VAZIO);
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => api.post(`/interno/rotinas/${rotinaId}/solicitacoes`, { ...f, titulo: f.titulo || null, instrucoes: f.instrucoes || null, prazo: f.prazo || null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['interno'] });
      setF(PEDIDO_VAZIO);
      aoConcluir();
    },
  });
  return { f, setF, m };
}

function CamposDoPedido({ pedido: { f, setF, m } }: { pedido: ReturnType<typeof useNovoPedido> }) {
  const tipos = useTiposDocumento();
  return (
    <div className="space-y-3">
      {m.error && <Alerta tipo="erro">{mensagemErro(m.error)}</Alerta>}
      <CampoSelect rotulo="Tipo de documento" value={f.tipoDocumentoId} onChange={(e) => setF({ ...f, tipoDocumentoId: e.target.value })}>
        <option value="">Selecione...</option>
        {(tipos.data ?? []).filter((t) => t.ativo).map((t) => (
          <option key={t.id} value={t.id}>
            {t.nome}
          </option>
        ))}
      </CampoSelect>
      <Campo rotulo="Título (opcional)" value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} placeholder="Padrão: nome do tipo de documento" />
      <CampoTexto rotulo="Instruções ao cliente" value={f.instrucoes} onChange={(e) => setF({ ...f, instrucoes: e.target.value })} />
      <Campo
        rotulo="Prazo para o cliente enviar (opcional)"
        type="date"
        min={new Date().toLocaleDateString('sv-SE')}
        value={f.prazo}
        onChange={(e) => setF({ ...f, prazo: e.target.value })}
        ajuda="Com prazo, o pedido aparece nos “Próximos prazos” e no calendário do cliente."
        data-testid="prazo-novo-pedido"
      />
      <Checkbox rotulo="Obrigatório (a rotina aguardará o cliente)" checked={f.obrigatorio} onChange={(e) => setF({ ...f, obrigatorio: e.target.checked })} />
      <p className="text-xs text-texto-secundario">O cliente será notificado.</p>
    </div>
  );
}

export function ModalNovaSolicitacao({ rotinaId, aoFechar }: { rotinaId: string; aoFechar: () => void }) {
  const pedido = useNovoPedido(rotinaId, aoFechar);
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Pedir documento ao cliente" rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao carregando={pedido.m.isPending} disabled={!pedido.f.tipoDocumentoId} onClick={() => pedido.m.mutate()}>Pedir ao cliente</Botao></>}>
      <CamposDoPedido pedido={pedido} />
    </Modal>
  );
}

/**
 * D532 — a aba "Pedir ao cliente" da janela da empresa: escolhe a rotina (quando há mais de uma), preenche e pede, sem abrir
 * outra janela. Embaixo, o que já foi pedido naquela rotina, para ninguém pedir duas vezes.
 */
export function PedirAoCliente({ rotinas }: { rotinas: { id: string; nome: string }[] }) {
  const toast = useToast();
  const [rotinaId, setRotinaId] = useState(rotinas[0]?.id ?? '');
  const { data: rotina, error, refetch } = useQuery({
    queryKey: ['interno', 'rotina', rotinaId],
    queryFn: () => api.get<DetalheInterno & { solicitacoes?: SolicitacaoInterna[] }>(`/interno/rotinas/${rotinaId}`),
    enabled: !!rotinaId,
  });
  const pedido = useNovoPedido(rotinaId, () => toast('sucesso', 'Pedido enviado ao cliente.'));
  const pedidos = rotina?.solicitacoes ?? [];
  if (!rotinaId) return <EstadoVazio titulo="Nenhuma rotina para pedir documento neste mês" />;
  return (
    <div className="space-y-4" data-testid="pedir-ao-cliente">
      {rotinas.length > 1 && (
        <CampoSelect rotulo="Rotina" value={rotinaId} onChange={(e) => setRotinaId(e.target.value)}>
          {rotinas.map((r) => (
            <option key={r.id} value={r.id}>
              {r.nome}
            </option>
          ))}
        </CampoSelect>
      )}
      {error ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : rotina && !rotina.podeOperar ? (
        <p className="text-sm text-texto-secundario">Esta rotina é de outro responsável.</p>
      ) : (
        <>
          <CamposDoPedido pedido={pedido} />
          <div className="flex justify-end">
            <Botao carregando={pedido.m.isPending} disabled={!rotina || !pedido.f.tipoDocumentoId} onClick={() => pedido.m.mutate()} className="max-sm:min-h-11 max-sm:w-full">
              Pedir ao cliente
            </Botao>
          </div>
        </>
      )}
      {pedidos.length > 0 && (
        <section aria-label="Já pedidos nesta rotina" data-testid="ja-pedidos">
          <h3 className="mb-1 text-sm font-semibold text-texto">Já pedidos nesta rotina</h3>
          <ul className="divide-y divide-borda rounded-xl border border-borda">
            {pedidos.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 text-sm">
                <span className="min-w-0 text-texto [overflow-wrap:anywhere]">
                  {s.titulo}
                  {s.prazo && <span className="text-texto-secundario"> · até {formatarData(s.prazo)}</span>}
                </span>
                <BadgeStatusSolicitacao status={s.status} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
