import { RefreshCw } from 'lucide-react';
import { formatarData } from '../../lib/formato';
import type { PainelCliente } from '../../lib/tiposRotinas';
import { Badge, cx, type CorBadge } from '../ui';

export type PedidoNovaGuia = PainelCliente['solicitacoes']['pedidos'][number];

const ROTULO_PEDIDO: Record<PedidoNovaGuia['status'], string> = { ABERTO: 'Aguardando o escritório', ATENDIDO: 'Atendido', ENCERRADO: 'Encerrado' };
const COR_PEDIDO: Record<PedidoNovaGuia['status'], CorBadge> = { ABERTO: 'ambar', ATENDIDO: 'verde', ENCERRADO: 'cinza' };

/**
 * Pedidos de nova guia do cliente, com a situação e a RESPOSTA do escritório (antes, dentro de "Pendências e
 * solicitações" do Início — o único lugar onde o cliente vê essa resposta). Dados: dashboard.painel.solicitacoes.pedidos
 * (abertos ou dos últimos 60 dias, até 6; o servidor só manda para quem vê entregas). Sem nenhum pedido, não aparece.
 */
export function PedidosNovaGuia({ pedidos, className }: { pedidos: readonly PedidoNovaGuia[] | null | undefined; className?: string }) {
  if (!pedidos || pedidos.length === 0) return null;
  return (
    <section id="pedidos-nova-guia" className={cx('scroll-mt-20 rounded-xl border border-borda bg-superficie shadow-xs', className)} data-testid="pedidos-nova-guia" aria-label="Pedidos de nova guia">
      <div className="border-b border-borda px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-texto">
          <RefreshCw className="h-4 w-4 text-texto-terciario" aria-hidden /> Pedidos de nova guia
        </h2>
        <p className="mt-0.5 text-xs text-texto-secundario">Os pedidos que você fez ao escritório e a resposta dele.</p>
      </div>
      <ul className="divide-y divide-borda">
        {pedidos.map((p) => (
          <li key={p.id} className="px-4 py-2.5 text-sm" data-testid="pedido-nova-guia">
            <span className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-medium text-texto">{p.guia ?? 'Nova guia'}</span>
              <Badge cor={COR_PEDIDO[p.status] ?? 'cinza'}>{ROTULO_PEDIDO[p.status] ?? 'Pedido registrado'}</Badge>
            </span>
            <span className="block text-xs text-texto-secundario">
              Pedido em {formatarData(p.criadoEm)}
              {p.rotina && ` · ${p.rotina.nome} ${p.rotina.competencia}`}
            </span>
            {p.resposta && <span className="block text-xs text-texto-secundario italic">Resposta: {p.resposta}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
