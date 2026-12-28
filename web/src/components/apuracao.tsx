import { ROTULO_CURTO_ETAPA_APURACAO, ROTULO_ETAPA_APURACAO, TOTAL_ETAPAS_APURACAO, etapaAtualDaApuracao, mostrarProgressoApuracao, rotuloProgressoApuracao } from '@shared/apuracao';
import { cx } from './ui';

/** D500 — o progresso da apuração de uma rotina ("3 de 5") nas listas. Quem marca é a linha do tempo da empresa (D544). */

const descricaoProgresso = (feitas: number) => {
  const atual = etapaAtualDaApuracao(feitas);
  return `Apuração: ${rotuloProgressoApuracao(feitas)} etapas${atual ? `. Agora: ${ROTULO_ETAPA_APURACAO[atual]}` : ', todas concluídas'}`;
};

/** "3 de 5", com cinco risquinhos. Rotina já entregue sem nenhuma etapa marcada não mostra nada. */
export function ProgressoApuracao({ feitas, status, comEtapa }: { feitas: number; status: string; /** Diz também qual é a etapa de agora */ comEtapa?: boolean }) {
  if (!mostrarProgressoApuracao({ status, feitas })) return null;
  const atual = etapaAtualDaApuracao(feitas);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-xs text-texto-secundario" title={descricaoProgresso(feitas)} data-testid="progresso-apuracao">
      <span className="inline-flex gap-0.5" aria-hidden>
        {Array.from({ length: TOTAL_ETAPAS_APURACAO }, (_, i) => (
          <span key={i} className={cx('h-1.5 w-2.5 rounded-full', i < feitas ? 'bg-sucesso-faixa' : 'bg-borda-forte')} />
        ))}
      </span>
      <span className="whitespace-nowrap">
        <span className="sr-only">Apuração: </span>
        {rotuloProgressoApuracao(feitas)}
      </span>
      {comEtapa && atual && <span>· {ROTULO_CURTO_ETAPA_APURACAO[atual]}</span>}
    </span>
  );
}
