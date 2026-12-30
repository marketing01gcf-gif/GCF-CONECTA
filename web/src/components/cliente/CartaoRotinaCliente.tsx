import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronRight, FileUp } from 'lucide-react';
import { vencimentoDaGuia } from '@shared/datasDaRotina';
import { api, mensagemErro } from '../../lib/api';
import { formatarData, formatarMoeda } from '../../lib/formato';
import { urlRotinaCliente } from '../../lib/inicioCliente';
import { linkEnviarDocumentos } from '../../lib/linkDocumentos';
import type { RotinaCliente } from '../../lib/tiposRotinas';
import { Botao, cx, useToast } from '../ui';
import { BadgeAtrasada, BadgeEtapaDoCliente, BadgeNovo } from '../status';
import { ArquivosEntregaCliente } from '../pagamentos';
import { situacaoRepeteTitulo } from '../etapaCliente';

export function useConfirmarRecebimento(empresaId: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (rotinaId: string) => api.post(`/cliente/empresas/${empresaId}/rotinas/${rotinaId}/confirmar`),
    onSuccess: () => {
      toast('sucesso', 'Recebimento confirmado. Obrigado!');
      void qc.invalidateQueries({ queryKey: ['cliente'] });
    },
    onError: (e) => toast('erro', mensagemErro(e)),
  });
}

interface PropsRotina {
  r: RotinaCliente;
  empresaId: string;
  /** Capacidade documento.enviar na empresa */
  podeEnviarDocumentos: boolean;
  confirmando: boolean;
  aoConfirmar: () => void;
}

/** D524 — os pedidos ficam no Início, com o botão de anexar. */
function BotaoEnviarAgora({ empresaId }: { empresaId: string }) {
  return (
    <Link to={linkEnviarDocumentos(empresaId)}>
      <Botao tamanho="sm" icone={<FileUp className="h-4 w-4" />}>
        Enviar agora
      </Botao>
    </Link>
  );
}

/**
 * Rotina na visão do cliente: o passo atual (Enviar documentos, Escritório trabalhando, Guia disponível, Pago ou
 * Recebimento confirmado), a situação em uma frase e o próximo passo — sem status internos nem linha do tempo.
 */
export function CartaoRotinaCliente({ r, empresaId, podeEnviarDocumentos, confirmando, aoConfirmar }: PropsRotina) {
  const p = r.etapaCliente;
  const vencimentoGuia = vencimentoDaGuia(r.entregas);
  return (
    <li className={cx('rounded-xl border bg-superficie p-4 shadow-xs', r.dependeDoCliente ? 'border-atencao-borda border-l-4 border-l-atencao-faixa' : 'border-borda')} data-testid="rotina-cliente">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link to={urlRotinaCliente(empresaId, r.id)} className="inline-flex items-center font-semibold text-texto hover:text-destaque-hover">
            {r.nome}
          </Link>
          {!situacaoRepeteTitulo(p) && <p className="text-sm text-texto-secundario">{p.situacao}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <BadgeEtapaDoCliente etapa={p.etapa} titulo={p.titulo} />
          <BadgeAtrasada motivo={r.atraso} />
        </div>
      </div>

      <p className="mt-2 text-sm text-texto" data-testid="proximo-passo">
        <span className="font-medium">Próximo passo:</span> {p.proximoPasso}
      </p>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        {p.etapa === 'ENVIAR_DOCUMENTOS' && r.prazoEnvio && (
          <div>
            <dt className="text-xs text-texto-secundario">Enviar documentos até</dt>
            <dd className={cx('font-medium', r.documentosEmAtraso ? 'text-perigo' : 'text-texto')}>{formatarData(r.prazoEnvio)}</dd>
          </div>
        )}
        {/* D565 — uma data só, em destaque: a da guia publicada; sem guia, o prazo da rotina */}
        <div data-testid="vencimento-do-cliente">
          <dt className="text-xs text-texto-secundario">Vence em</dt>
          <dd className="text-base font-semibold text-texto">{formatarData(vencimentoGuia ?? r.vencimentoFiscal)}</dd>
        </div>
        {r.disponibilizadoEm && (
          <div>
            <dt className="text-xs text-texto-secundario">Disponível em</dt>
            <dd className="font-medium text-texto">{formatarData(r.disponibilizadoEm)}</dd>
          </div>
        )}
        {r.confirmadoEm && (
          <div>
            <dt className="text-xs text-texto-secundario">Recebimento confirmado</dt>
            <dd className="font-medium text-texto">{formatarData(r.confirmadoEm)}</dd>
          </div>
        )}
      </dl>

      {r.entregas.length > 0 && (
        <ul className="mt-3 divide-y divide-borda rounded-lg border border-borda bg-superficie-elevada/60">
          {r.entregas.map((e) => (
            <li key={e.id} className={cx('flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm', e.substituida && 'opacity-60')}>
              <span className="min-w-0">
                <span className="font-medium text-texto">{e.titulo}</span>
                {e.novo && <BadgeNovo className="ml-2" />}
                {e.substituida && <span className="ml-2 text-xs text-texto-secundario">(substituída)</span>}
                <span className="ml-2 text-xs text-texto-secundario">
                  {e.tipoNome}
                  {e.valorCentavos !== null && ` · ${formatarMoeda(e.valorCentavos)}`}
                  {e.vencimento && ` · vence ${formatarData(e.vencimento)}`}
                </span>
              </span>
              <span className="flex flex-wrap gap-1">
                <ArquivosEntregaCliente empresaId={empresaId} entrega={e} />
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Link to={urlRotinaCliente(empresaId, r.id)} className="inline-flex items-center gap-1 text-sm link">
          Ver detalhes <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
        <span className="flex flex-wrap items-center gap-2">
          {p.acao === 'ENVIAR_DOCUMENTOS' && podeEnviarDocumentos && <BotaoEnviarAgora empresaId={empresaId} />}
          {r.podeConfirmar && (
            <Botao variante="sucesso" carregando={confirmando} onClick={aoConfirmar} icone={<CheckCircle2 className="h-4 w-4" />}>
              Confirmar recebimento
            </Botao>
          )}
        </span>
      </div>
    </li>
  );
}
