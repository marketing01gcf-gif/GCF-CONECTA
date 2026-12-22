import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, ListChecks, Paperclip } from 'lucide-react';
import { locaisDoMes, ROTULO_LOCAL_APURACAO, pedeLocal, type ChecklistDaEmpresa, type LocalApuracao } from '@shared/checklistEmpresa';
import { api, mensagemErro } from '../lib/api';
import { formatarDataHora } from '../lib/formato';
import { Badge, Botao, cx, useToast } from './ui';

/**
 * D510 — checklist da apuração de cada empresa, na janela dela em Minhas atividades (D519). Os passos vêm da tributação dela (D514) e são
 * marcados por quem trabalha na carteira; o último é do sistema, que olha os documentos do cliente no mês. O cliente não vê nada disto.
 */

/** "2026-11" → "11/2026" */
export const rotuloMes = (chave: string) => chave.split('-').reverse().join('/');
/** "11/2026" → "2026-11" */
export const mesDoRotulo = (rotulo: string) => rotulo.split('/').reverse().join('-');

/** Na linha da empresa, junto das outras etiquetas da situação. */
export function SeloChecklist({ empresa: e }: { empresa: ChecklistDaEmpresa }) {
  return (
    <Badge cor={e.finalizada ? 'verde' : 'contorno'} titulo="Checklist da apuração">
      {e.finalizada ? <CheckCircle2 aria-hidden /> : <ListChecks aria-hidden />}
      <span data-testid="checklist-progresso">
        {e.finalizada ? 'Finalizada · ' : 'Checklist '}
        {e.feitas} de {e.total}
      </span>
    </Badge>
  );
}

/** D519 — a linha do tempo da empresa no mês, na janela dela: um botão em cada passo. Os passos podem ser feitos em qualquer ordem. */
export function ChecklistDaEmpresaAberta({ empresa, competencia, aoAnexar }: { empresa: ChecklistDaEmpresa; competencia: string; aoAnexar: () => void }) {
  const proximo = empresa.etapas.find((p) => p.situacao === 'A_FAZER')?.etapa;
  return (
    <section aria-label={`Linha do tempo da apuração de ${empresa.razaoSocial}`} data-testid="checklist-empresa" data-finalizada={empresa.finalizada}>
      <p className="mb-2 text-sm text-texto-secundario" data-testid="progresso-da-janela">
        {empresa.feitas} de {empresa.total} passos feitos
      </p>
      <ol>
        {empresa.etapas.map((p, i) => (
          <Passo key={p.etapa} numero={i + 1} empresa={empresa} passo={p} competencia={competencia} proximo={p.etapa === proximo} />
        ))}
        <PassoFinalizado empresa={empresa} aoAnexar={aoAnexar} />
      </ol>
    </section>
  );
}

/** O ponto do passo no trilho e a linha até o próximo. */
function Ponto({ numero, feito, proximo, ultimo }: { numero: number; feito: boolean; proximo?: boolean; ultimo?: boolean }) {
  return (
    <span className="relative flex w-7 shrink-0 justify-center" aria-hidden>
      <span
        className={cx(
          'mt-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
          feito ? 'bg-sucesso-solido text-white' : proximo ? 'bg-destaque text-sobre-destaque' : 'border border-borda-forte text-texto-secundario',
        )}
      >
        {feito ? <Check className="h-4 w-4" /> : numero}
      </span>
      {!ultimo && <span className={cx('absolute top-9 -bottom-2 w-px', feito ? 'bg-sucesso-faixa' : 'bg-borda-forte')} />}
    </span>
  );
}

const ITEM = 'flex min-h-11 gap-3 rounded-lg px-2';

function Passo({ numero, empresa, passo, competencia, proximo }: { numero: number; empresa: ChecklistDaEmpresa; passo: ChecklistDaEmpresa['etapas'][number]; competencia: string; proximo: boolean }) {
  const toast = useToast();
  const cache = useQueryClient();
  // O que a pessoa acabou de marcar, até a lista nova chegar: o passo muda no próprio clique, sem piscar
  const [pedido, setPedido] = useState<{ feito: boolean; apuradoEm?: LocalApuracao } | null>(null);
  // D513 — o lugar escolhido antes do "Feito"; sem ele, o botão leva à lista em vez de marcar
  const [escolhido, setEscolhido] = useState<LocalApuracao | ''>('');
  const [pedirLocal, setPedirLocal] = useState(false);
  const lista = useRef<HTMLSelectElement>(null);
  const m = useMutation({
    mutationFn: (p: { feito: boolean; apuradoEm?: LocalApuracao }) => api.put(`/interno/checklist-empresas/${empresa.id}/${passo.etapa}`, { competencia, ...p }),
    onError: (erro) => toast('erro', mensagemErro(erro)),
    onSettled: async () => {
      // O passo também marca a etapa nas rotinas (D512): o progresso delas e as seções da tela mudam junto
      await Promise.all(['checklist-empresas', 'painel', 'minha-carteira', 'rotina'].map((chave) => cache.invalidateQueries({ queryKey: ['interno', chave] })));
      setPedido(null);
    },
  });
  const naoSeAplica = passo.situacao === 'NAO_SE_APLICA';
  const feito = pedido?.feito ?? passo.situacao === 'FEITA';
  const comLocal = pedeLocal(passo.etapa) && !naoSeAplica;
  const local = pedido ? (pedido.apuradoEm ?? '') : (passo.apuradoEm ?? escolhido);
  const marcar = (p: { feito: boolean; apuradoEm?: LocalApuracao }) => {
    setPedirLocal(false);
    setEscolhido('');
    setPedido(p);
    m.mutate(p);
  };
  const concluir = () => {
    if (!comLocal) return marcar({ feito: true });
    if (local) return marcar({ feito: true, apuradoEm: local });
    setPedirLocal(true);
    lista.current?.focus();
  };
  const idLocal = `apurado-em-${empresa.id}-${passo.etapa}`;
  return (
    <li className={cx(ITEM, proximo && !feito && 'bg-destaque-suave')} data-testid={`passo-${passo.etapa}`} data-situacao={passo.situacao} aria-current={proximo && !feito ? 'step' : undefined}>
      <Ponto numero={numero} feito={feito} proximo={proximo} />
      <div className="min-w-0 flex-1 py-2">
        <div className="flex min-h-7 items-center justify-between gap-3">
          <div className="min-w-0 text-sm">
            <p className={naoSeAplica ? 'text-texto-secundario' : 'font-medium text-texto'}>{passo.rotulo}</p>
            {passo.motivo && <p className="text-xs text-texto-secundario">{passo.motivo}</p>}
            {passo.situacao === 'FEITA' && feito && (
              <p className="text-xs text-texto-secundario">
                {passo.feitoEm ? formatarDataHora(passo.feitoEm) : 'Marcado dentro das rotinas'}
                {passo.feitoPor ? ` · ${passo.feitoPor}` : ''}
              </p>
            )}
          </div>
          {!naoSeAplica &&
            (feito ? (
              <Botao variante="fantasma" tamanho="sm" className="min-h-11 shrink-0 sm:min-h-8" disabled={pedido !== null} onClick={() => marcar({ feito: false })} aria-label={`Desfazer: ${passo.rotulo}`} data-testid="desfazer-passo">
                Desfazer
              </Botao>
            ) : (
              <Botao variante={proximo ? 'primario' : 'secundario'} tamanho="sm" className="min-h-11 shrink-0 sm:min-h-8" icone={<Check className="h-4 w-4" />} disabled={pedido !== null} onClick={concluir} aria-label={`Feito: ${passo.rotulo}`} data-testid="feito-passo">
                Feito
              </Botao>
            ))}
        </div>
        {comLocal && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <label htmlFor={idLocal} className="text-sm text-texto">
              Apurado em:
            </label>
            <select
              id={idLocal}
              ref={lista}
              className="campo-input min-h-11 w-60 max-w-full"
              data-testid="apurado-em"
              value={local}
              disabled={pedido !== null}
              aria-describedby={pedirLocal ? `${idLocal}-aviso` : undefined}
              // Passo já feito: trocar o lugar grava na hora, e continua quem marcou e quando
              onChange={(ev) => {
                const novo = ev.target.value as LocalApuracao;
                setPedirLocal(false);
                if (feito) marcar({ feito: true, apuradoEm: novo });
                else setEscolhido(novo);
              }}
            >
              <option value="" disabled>
                Escolha onde
              </option>
              {locaisDoMes(competencia).map((l) => (
                <option key={l} value={l}>
                  {ROTULO_LOCAL_APURACAO[l]}
                </option>
              ))}
            </select>
            {pedirLocal && (
              <p id={`${idLocal}-aviso`} role="alert" className="w-full text-xs text-atencao">
                Escolha onde foi apurado para marcar este passo.
              </p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** O último passo não tem "Feito": o sistema conclui quando todos os documentos do mês estão disponíveis ao cliente. */
function PassoFinalizado({ empresa: { etapas, finalizada, documentos: d }, aoAnexar }: { empresa: ChecklistDaEmpresa; aoAnexar: () => void }) {
  return (
    <li className={ITEM} data-testid="passo-FINALIZADO" data-situacao={finalizada ? 'FEITA' : 'A_FAZER'}>
      <Ponto numero={etapas.length + 1} feito={finalizada} ultimo />
      <div className="flex min-w-0 flex-1 items-center justify-between gap-3 py-2">
        <div className="min-w-0 text-sm">
          <p className="font-medium text-texto">
            Finalizado <span className="text-xs font-normal text-texto-secundario">(automático)</span>
          </p>
          <p className="text-xs text-texto-secundario">
            {d.total === 0 ? 'Nenhum documento a enviar neste mês' : finalizada ? 'Todos os documentos já estão disponíveis ao cliente' : `${d.anexados} de ${d.total} documentos disponíveis ao cliente`}
          </p>
        </div>
        {!finalizada && (
          <Botao variante="secundario" tamanho="sm" className="min-h-11 shrink-0 sm:min-h-8" icone={<Paperclip className="h-4 w-4" />} onClick={aoAnexar}>
            Anexar
            <span className="sr-only"> os documentos</span>
          </Botao>
        )}
      </div>
    </li>
  );
}
