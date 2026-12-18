import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { proximosPrazos } from '@shared/inicioCliente';
import { formatarData, formatarMoeda } from '../../lib/formato';
import { ID_PROXIMOS_PRAZOS, urlRotinaCliente, useDashboardCliente } from '../../lib/inicioCliente';
import { linkEnviarDocumentos } from '../../lib/linkDocumentos';
import { Carregando, Cartao, cx, EstadoErro } from '../ui';

const ROTULO_PRAZO = { PRAZO_DOCUMENTOS: 'Documento pedido pelo escritório', GUIA_VENCE: 'Vencimento da guia' } as const;

/**
 * "Próximos prazos (30 dias)", no Calendário (D245): pedidos de documento da equipe, inclusive os vencidos ainda
 * pendentes, e guias a vencer sem pagamento informado. A mesma lista e o mesmo número do cartão do Início, que abre
 * /calendario#proximos-prazos. `pronto`: o calendário acima já carregou (a altura dele não muda mais).
 */
export function ProximosPrazosCliente({ empresaId, pronto }: { empresaId: string; pronto: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const { hash, key } = useLocation();
  const { data, isLoading, error, refetch } = useDashboardCliente(empresaId);
  const { prazos, total } = proximosPrazos(data?.painel);

  // O roteador não rola até a âncora sozinho; rola uma vez por visita, com a página já na altura final
  const visitaRolada = useRef<string | null>(null);
  const rolar = hash === `#${ID_PROXIMOS_PRAZOS}` && pronto && !isLoading;
  useEffect(() => {
    if (!rolar || visitaRolada.current === key) return;
    visitaRolada.current = key;
    ref.current?.scrollIntoView({ block: 'start' });
  }, [rolar, key]);

  return (
    <section ref={ref} id={ID_PROXIMOS_PRAZOS} className="mt-5 scroll-mt-20" data-testid="proximos-prazos" aria-label="Próximos prazos (30 dias)">
      <Cartao titulo={`Próximos prazos (30 dias)${total > 0 ? ` · ${total}` : ''}`} semPadding>
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : total === 0 ? (
          <p className="px-4 py-5 text-sm text-texto-secundario" data-testid="sem-prazos">
            Nenhum prazo pendente com o escritório
          </p>
        ) : (
          <ul className="divide-y divide-borda">
            {prazos.map((p, i) => (
              <li key={`${p.tipo}-${p.rotinaId}-${i}`} className="flex items-start gap-3 px-4 py-3">
                <span
                  className={cx(
                    'w-12 shrink-0 rounded-md py-1 text-center text-xs font-semibold tabular-nums ring-1',
                    p.atrasado ? 'bg-perigo-fundo text-perigo ring-perigo/40' : 'bg-destaque-suave text-destaque ring-destaque/40',
                  )}
                >
                  {formatarData(p.data).slice(0, 5)}
                </span>
                {/* A linha inteira é o link. Documento: o envio, na competência do pedido (o título termina nela); guia: a rotina */}
                <Link
                  to={p.tipo === 'PRAZO_DOCUMENTOS' ? linkEnviarDocumentos(empresaId, p.titulo) : urlRotinaCliente(empresaId, p.rotinaId)}
                  className="min-w-0 flex-1 text-texto hover:text-destaque-hover"
                  data-testid="prazo-cliente"
                >
                  <span className="block text-sm font-medium">{p.titulo}</span>
                  <span className="block text-xs text-texto-secundario">
                    {ROTULO_PRAZO[p.tipo]}
                    {p.atrasado && <span className="font-medium text-perigo"> · prazo vencido</span>}
                    {p.valorCentavos !== null && ` · ${formatarMoeda(p.valorCentavos)}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </section>
  );
}
