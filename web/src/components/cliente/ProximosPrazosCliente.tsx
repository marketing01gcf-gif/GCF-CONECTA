import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CalendarClock } from 'lucide-react';
import { formatarData, formatarMoeda } from '../../lib/formato';
import { ID_PROXIMOS_PRAZOS, urlDoPrazo, type PrazoCliente } from '../../lib/filtrosInicioCliente';
import { cx } from '../ui';

const ROTULO_PRAZO = { PRAZO_DOCUMENTOS: 'Documento pedido pelo escritório', GUIA_VENCE: 'Vencimento da guia' } as const;

interface PropsProximosPrazos {
  empresaId: string;
  /** painel.prazos (use proximosPrazos(dashboard.painel) de lib/filtrosInicioCliente: a mesma lista e o mesmo número do cartão do Início) */
  prazos: readonly PrazoCliente[];
  /** Ação no canto do título (ex.: um link) */
  acao?: ReactNode;
  className?: string;
}

/**
 * "Próximos prazos (30 dias)" (cópia do bloco do Início de hoje, D245): pedidos de documento criados pela equipe com prazo
 * (inclusive os vencidos ainda pendentes) e guias sem pagamento informado que vencem nos próximos 30 dias.
 * O prazo de documento leva a Documentos › Pedidos na competência do item; o vencimento de guia, à rotina.
 * id="proximos-prazos": o cartão do Início abre /calendario#proximos-prazos, e o bloco rola até ficar à vista.
 */
export function ProximosPrazosCliente({ empresaId, prazos, acao, className }: PropsProximosPrazos) {
  const ref = useRef<HTMLElement>(null);
  const { hash } = useLocation();
  // O roteador não rola até a âncora sozinho: com #proximos-prazos no endereço, o bloco vem para o topo da tela
  useEffect(() => {
    if (hash === `#${ID_PROXIMOS_PRAZOS}`) ref.current?.scrollIntoView({ block: 'start' });
  }, [hash]);

  return (
    <section
      ref={ref}
      id={ID_PROXIMOS_PRAZOS}
      className={cx('scroll-mt-20 rounded-xl border border-borda bg-superficie shadow-xs', className)}
      data-testid="proximos-prazos"
      aria-label="Próximos prazos (30 dias)"
    >
      <div className="flex items-center justify-between gap-2 border-b border-borda px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-texto [&_svg]:h-4 [&_svg]:w-4 [&_svg]:text-texto-terciario">
          <CalendarClock aria-hidden /> Próximos prazos (30 dias)
        </h2>
        {acao}
      </div>
      {prazos.length === 0 ? (
        <p className="px-4 py-5 text-sm text-texto-secundario" data-testid="sem-prazos">
          Nenhum prazo pendente com o escritório
        </p>
      ) : (
        <ul className="divide-y divide-borda">
          {prazos.map((p, i) => (
            <li key={`${p.tipo}-${p.rotinaId}-${i}`} className="flex items-start gap-3 px-4 py-2.5">
              <span
                className={cx(
                  'w-12 shrink-0 rounded-md py-1 text-center text-xs font-semibold tabular-nums ring-1',
                  p.concluido ? 'bg-superficie-elevada text-texto-secundario ring-borda' : p.atrasado ? 'bg-perigo-fundo text-perigo ring-perigo/40' : 'bg-destaque-suave text-destaque ring-destaque/40',
                )}
              >
                {formatarData(p.data).slice(0, 5)}
              </span>
              <span className="min-w-0">
                <Link to={urlDoPrazo(empresaId, p)} className="block text-sm font-medium text-texto hover:text-destaque-hover" data-testid="prazo-cliente">
                  {p.titulo}
                </Link>
                <span className="text-xs text-texto-secundario">
                  {ROTULO_PRAZO[p.tipo]}
                  {p.atrasado && <span className="font-medium text-perigo"> · prazo vencido</span>}
                  {p.valorCentavos !== null && ` · ${formatarMoeda(p.valorCentavos)}`}
                  {p.concluido && ' · concluído'}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
