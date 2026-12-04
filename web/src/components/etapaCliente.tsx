import type { ReactNode } from 'react';
import { CheckCircle2, FileDown, FileUp, Hourglass } from 'lucide-react';
import { ETAPAS_DO_CLIENTE, type EtapaDoCliente, type EtapaDoClienteInfo } from '@shared/etapaCliente';
import { cx } from './ui';

// Os 4 passos do cliente (shared/etapaCliente.ts): ícone + texto; a cor só reforça (mesmos tokens dos cartões de resumo).
const ESTILO: Record<EtapaDoCliente, { icone: ReactNode; circulo: string; borda: string }> = {
  ENVIAR_DOCUMENTOS: { icone: <FileUp />, circulo: 'text-atencao bg-atencao-fundo ring-atencao-borda', borda: 'border-l-atencao-solido' },
  ESCRITORIO_TRABALHANDO: { icone: <Hourglass />, circulo: 'text-andamento bg-andamento-fundo ring-andamento-borda', borda: 'border-l-andamento-solido' },
  GUIA_DISPONIVEL: { icone: <FileDown />, circulo: 'text-info bg-info-fundo ring-info-borda', borda: 'border-l-info-solido' },
  CONCLUIDO: { icone: <CheckCircle2 />, circulo: 'text-sucesso bg-sucesso-fundo ring-sucesso-borda', borda: 'border-l-sucesso-solido' },
};

/**
 * Etapa atual da rotina em destaque + o próximo passo, na linguagem do cliente (sem linha do tempo).
 * `acoes`: botões do passo (Enviar agora, Baixar a guia, Confirmar recebimento); `children`: recado e datas.
 */
export function PassoDoCliente({ passo, acoes, children, className }: { passo: EtapaDoClienteInfo; acoes?: ReactNode; children?: ReactNode; className?: string }) {
  const estilo = ESTILO[passo.etapa] ?? ESTILO.ESCRITORIO_TRABALHANDO;
  return (
    <section aria-label="Situação desta rotina" data-testid="passo-do-cliente" className={cx('rounded-xl border border-l-4 border-borda bg-superficie p-4 shadow-xs', estilo.borda, className)}>
      <div className="flex items-start gap-3">
        <span className={cx('flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-1 [&_svg]:h-5 [&_svg]:w-5', estilo.circulo)} aria-hidden>
          {estilo.icone}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-texto-secundario">
            Etapa {passo.numero} de {ETAPAS_DO_CLIENTE.length}
          </p>
          <h2 className="text-lg leading-snug font-semibold text-texto">{passo.titulo}</h2>
          <p className="mt-0.5 text-sm text-texto">{passo.situacao}</p>
        </div>
      </div>
      <div className="mt-3 rounded-lg bg-superficie-elevada px-3 py-2.5">
        <p className="text-xs font-semibold tracking-wide text-texto-secundario uppercase">Próximo passo</p>
        <p className="mt-0.5 text-sm text-texto" data-testid="proximo-passo">
          {passo.proximoPasso}
        </p>
        {acoes && <div className="mt-2.5 flex flex-wrap items-center gap-2">{acoes}</div>}
      </div>
      {children}
    </section>
  );
}
