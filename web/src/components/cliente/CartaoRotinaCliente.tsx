import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronRight, FileUp } from 'lucide-react';
import { ROTULO_TIPO_ENTREGA } from '@shared/dominio';
import { api, mensagemErro } from '../../lib/api';
import { formatarData, formatarMoeda } from '../../lib/formato';
import { competenciaDaRotina, urlEnviarDocumentos, urlRotinaCliente } from '../../lib/filtrosInicioCliente';
import type { RotinaCliente } from '../../lib/tiposRotinas';
import { Botao, cx, useToast } from '../ui';
import { BadgeAtrasada, BadgeEtapaDoCliente, BadgeNovo } from '../status';
import { ArquivosEntregaCliente, BadgeGuiaVencida } from '../pagamentos';

/**
 * "Confirmar recebimento" da rotina (cópia do hook de pages/cliente/Dashboard.tsx, para as telas novas do cliente não
 * dependerem do Início antigo). Quando o Dashboard sair, o detalhe da rotina pode importar daqui.
 */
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

/** Ação principal de uma rotina para quem a vê: a mesma regra no "Depende de você" do Início e na lista. */
export type AcaoRotinaCliente = 'ENVIAR' | 'CONFIRMAR' | 'DETALHES';

/**
 * - "Enviar agora": só quando falta documento e o perfil envia documentos (documento.enviar);
 * - "Confirmar recebimento": só com r.podeConfirmar (a guia já foi aberta ou baixada; antes disso o servidor recusa);
 * - senão, "Ver detalhes" (ex.: guia ainda não aberta, ou o Financeiro numa rotina que espera documentos).
 */
export function acaoDaRotina(r: Pick<RotinaCliente, 'etapaCliente' | 'podeConfirmar'>, podeEnviarDocumentos: boolean): AcaoRotinaCliente {
  if (r.etapaCliente.acao === 'ENVIAR_DOCUMENTOS' && podeEnviarDocumentos) return 'ENVIAR';
  if (r.podeConfirmar) return 'CONFIRMAR';
  return 'DETALHES';
}

interface PropsRotina {
  r: RotinaCliente;
  empresaId: string;
  /** Capacidade documento.enviar na empresa */
  podeEnviarDocumentos: boolean;
  confirmando: boolean;
  aoConfirmar: () => void;
}

function BotaoEnviarAgora({ r, empresaId }: { r: RotinaCliente; empresaId: string }) {
  // Documentos já na aba Pedidos e na competência DESTA rotina (antes abria na competência mais recente)
  return (
    <Link to={urlEnviarDocumentos(empresaId, competenciaDaRotina(r))}>
      <Botao tamanho="sm" icone={<FileUp className="h-4 w-4" />}>
        Enviar agora
      </Botao>
    </Link>
  );
}

/**
 * Rotina na visão do cliente (cópia do CartaoRotina do Início de hoje): o passo atual (Enviar documentos, Escritório
 * trabalhando, Guia disponível, Concluído), a situação em uma frase e o próximo passo — sem status internos.
 * "Enviar agora" leva a Documentos › Pedidos na competência da rotina; "Confirmar recebimento" só com r.podeConfirmar.
 */
export function CartaoRotinaCliente({ r, empresaId, podeEnviarDocumentos, confirmando, aoConfirmar }: PropsRotina) {
  const p = r.etapaCliente;
  return (
    <li className={cx('rounded-xl border bg-superficie p-4 shadow-xs', r.dependeDoCliente ? 'border-atencao-borda border-l-4 border-l-atencao-solido' : 'border-borda')} data-testid="rotina-cliente">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link to={urlRotinaCliente(empresaId, r.id)} className="font-semibold text-texto hover:text-destaque-hover">
            {r.nome}
          </Link>
          <p className="text-sm text-texto-secundario">{p.situacao}</p>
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
        {p.etapa === 'ENVIAR_DOCUMENTOS' && r.inicioPrevisto && (
          <div>
            <dt className="text-xs text-texto-secundario">Enviar documentos até</dt>
            <dd className={cx('font-medium', r.documentosEmAtraso ? 'text-perigo' : 'text-texto')}>{formatarData(r.inicioPrevisto)}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-texto-secundario">Vencimento fiscal</dt>
          <dd className="font-medium text-texto">{formatarData(r.vencimentoFiscal)}</dd>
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
                {e.bloqueio?.codigo === 'GUIA_VENCIDA' && <BadgeGuiaVencida />}
                <span className="ml-2 text-xs text-texto-secundario">
                  {ROTULO_TIPO_ENTREGA[e.tipo]}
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
          {p.acao === 'ENVIAR_DOCUMENTOS' && podeEnviarDocumentos && <BotaoEnviarAgora r={r} empresaId={empresaId} />}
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

/**
 * Item compacto do "Depende de você" (cópia da lista do Início de hoje, corrigida): uma ação por item —
 * "Enviar agora" (Documentos › Pedidos, na competência da rotina, só com documento.enviar), "Confirmar recebimento"
 * (só com r.podeConfirmar, isto é, depois de abrir a guia) ou "Ver detalhes".
 */
export function ItemDependeDeVoce({ r, empresaId, podeEnviarDocumentos, confirmando, aoConfirmar }: PropsRotina) {
  const p = r.etapaCliente;
  const acao = acaoDaRotina(r, podeEnviarDocumentos);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3" data-testid="item-depende-de-voce">
      <div className="min-w-0 flex-1 basis-60">
        <p className="flex flex-wrap items-center gap-2 font-medium text-texto">
          {r.nome} <BadgeEtapaDoCliente etapa={p.etapa} titulo={p.titulo} />
        </p>
        <p className="mt-0.5 text-sm text-texto-secundario">
          {p.proximoPasso}
          {p.etapa === 'ENVIAR_DOCUMENTOS' && r.inicioPrevisto && !r.documentosEmAtraso && ` Envie até ${formatarData(r.inicioPrevisto)}.`}
          {r.documentosEmAtraso && (
            <span className="ml-1 font-medium text-perigo">
              Prazo de envio vencido{r.inicioPrevisto ? ` em ${formatarData(r.inicioPrevisto)}` : ''}.
            </span>
          )}
        </p>
      </div>
      <div className="shrink-0">
        {acao === 'ENVIAR' ? (
          <BotaoEnviarAgora r={r} empresaId={empresaId} />
        ) : acao === 'CONFIRMAR' ? (
          <Botao tamanho="sm" variante="sucesso" carregando={confirmando} onClick={aoConfirmar} icone={<CheckCircle2 className="h-4 w-4" />}>
            Confirmar recebimento
          </Botao>
        ) : (
          <Link to={urlRotinaCliente(empresaId, r.id)} className="inline-flex items-center gap-1 text-sm link">
            Ver detalhes <ChevronRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </div>
    </li>
  );
}
