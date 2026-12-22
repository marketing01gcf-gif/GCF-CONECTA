import type { ReactNode } from 'react';
import type { ResumoDasAtividades } from '@shared/checklistEmpresa';
import { cx, Dica } from './ui';
import { rotuloMes } from './checklistEmpresas';

/**
 * D516 — o resumo no alto de Minhas atividades: como está o mês (barra) e quanto saiu dentro do prazo interno, na mesma
 * linha dos três contadores de prazo. O número do mês anterior aparece ao lado, só para comparar.
 */

const PARTES = [
  { chave: 'entregues', cor: 'faixa-sucesso', rotulo: (n: number) => (n === 1 ? 'entregue' : 'entregues') },
  { chave: 'comEquipe', cor: 'faixa-info', rotulo: () => 'com a equipe' },
  { chave: 'comCliente', cor: 'faixa-atencao', rotulo: () => 'com o cliente' },
  { chave: 'programadas', cor: 'faixa-neutra', rotulo: (n: number) => (n === 1 ? 'programada' : 'programadas') },
] as const;

const porcento = (parte: number, total: number) => Math.round((parte / total) * 100);

function Bloco({ titulo, ajuda, className, testid, children }: { titulo: string; ajuda?: string; className?: string; testid: string; children: ReactNode }) {
  return (
    <div className={cx('relative min-w-0 rounded-lg border border-borda bg-superficie px-3 py-3 sm:px-4', className)} data-testid={testid}>
      <h2 className={cx('rotulo', ajuda && 'pr-8')}>{titulo}</h2>
      {children}
      {ajuda && <Dica texto={ajuda} rotulo={`Sobre: ${titulo}`} className="absolute top-1 right-1 text-texto-secundario" />}
    </div>
  );
}

/** Os três contadores entram como `children`, cada um numa coluna da mesma grade. */
export function ResumoAtividades({ resumo: r, competencia, children }: { resumo: ResumoDasAtividades; competencia: string; children: ReactNode }) {
  const pct = porcento(r.entregues, r.total || 1);
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-6 xl:grid-cols-[minmax(0,2.3fr)_minmax(0,1.3fr)_repeat(3,minmax(0,1fr))] [&>button]:md:col-span-2 [&>button]:xl:col-span-1" data-testid="resumo-atividades">
      <Bloco titulo={`Atividades de ${rotuloMes(competencia)}`} className="col-span-2 md:col-span-4 xl:col-span-1" testid="resumo-do-mes">
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 leading-8">
          <span className="numero-grande text-texto">{pct}%</span>
          <span className="text-sm text-texto">
            {r.entregues} de {r.total} {r.total === 1 ? 'rotina entregue' : 'rotinas entregues'}
          </span>
        </p>
        <div className="mt-1 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
          {PARTES.map((p) => r[p.chave] > 0 && <span key={p.chave} className={cx(p.cor, 'bg-(--cor-faixa)')} style={{ flexGrow: r[p.chave] }} />)}
        </div>
        <ul className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-texto-secundario">
          {PARTES.slice(1).map(
            (p) =>
              r[p.chave] > 0 && (
                <li key={p.chave} className="flex items-center gap-1">
                  <span className={cx(p.cor, 'h-2 w-2 rounded-full bg-(--cor-faixa)')} aria-hidden />
                  {r[p.chave]} {p.rotulo(r[p.chave])}
                </li>
              ),
          )}
          <li data-testid="checklist-resumo">
            {r.finalizadas} de {r.empresas} {r.empresas === 1 ? 'empresa finalizada' : 'empresas finalizadas'}
          </li>
        </ul>
      </Bloco>
      <Bloco
        titulo="Entregues no prazo"
        ajuda="Rotinas do mês publicadas até o prazo interno. Contam as já entregues e as atrasadas que estão com a equipe; as que esperam o cliente ficam de fora."
        className="md:col-span-2 xl:col-span-1"
        testid="resumo-desempenho"
      >
        <p className={cx('numero-grande mt-0.5', r.prazo.total ? 'text-texto' : 'text-texto-secundario')}>{r.prazo.total ? `${porcento(r.prazo.noPrazo, r.prazo.total)}%` : '—'}</p>
        <p className="text-xs text-texto-secundario">{r.prazo.total ? `${r.prazo.noPrazo} de ${r.prazo.total} ${r.prazo.total === 1 ? 'rotina' : 'rotinas'}` : 'nenhuma entrega ainda'}</p>
        {r.anterior && (
          <p className="text-xs text-texto-secundario">
            {rotuloMes(r.anterior.competencia)}: {porcento(r.anterior.noPrazo, r.anterior.total)}%
          </p>
        )}
      </Bloco>
      {children}
    </div>
  );
}
