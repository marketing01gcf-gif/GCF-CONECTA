import { ROTULO_CURTO_ETAPA_APURACAO, ROTULO_ETAPA_APURACAO, mostrarProgressoApuracao, progressoDaApuracao } from '@shared/apuracao';
import { cx } from './ui';

/** D500 — o progresso da apuração de uma rotina ("3 de 5") nas listas. Quem marca é a linha do tempo da empresa (D544). */

/** "3 de 5", com um risquinho por etapa que vale no tipo da rotina (D555). Rotina já entregue sem nenhuma etapa marcada não mostra nada. */
export function ProgressoApuracao({ codigo, feitas, status, comEtapa }: { codigo: string; feitas: number; status: string; /** Diz também qual é a etapa de agora */ comEtapa?: boolean }) {
  if (!mostrarProgressoApuracao({ status, feitas })) return null;
  const { feitas: marcadas, total, atual } = progressoDaApuracao({ codigo, feitas });
  const descricao = `Apuração: ${marcadas} de ${total} ${total === 1 ? 'etapa' : 'etapas'}${atual ? `. Agora: ${ROTULO_ETAPA_APURACAO[atual]}` : ', todas concluídas'}`;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-xs text-texto-secundario" title={descricao} data-testid="progresso-apuracao">
      <span className="inline-flex gap-0.5" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={cx('h-1.5 w-2.5 rounded-full', i < marcadas ? 'bg-sucesso-faixa' : 'bg-borda-forte')} />
        ))}
      </span>
      <span className="whitespace-nowrap">
        <span className="sr-only">Apuração: </span>
        {marcadas} de {total}
      </span>
      {comEtapa && atual && <span>· {ROTULO_CURTO_ETAPA_APURACAO[atual]}</span>}
    </span>
  );
}
