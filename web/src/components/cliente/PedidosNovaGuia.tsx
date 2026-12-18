import { formatarData } from '../../lib/formato';
import type { PainelCliente } from '../../lib/tiposRotinas';
import { Badge, Cartao } from '../ui';

const ROTULO_PEDIDO = { ABERTO: 'Aguardando o escritório', ATENDIDO: 'Atendido', ENCERRADO: 'Encerrado' } as const;
const COR_PEDIDO = { ABERTO: 'ambar', ATENDIDO: 'verde', ENCERRADO: 'cinza' } as const;

/**
 * Pedidos de nova guia do cliente, com a situação e a RESPOSTA do escritório (é aqui que ele a lê). O servidor manda os
 * abertos e os dos últimos 60 dias, só para quem vê guias. Sem nenhum pedido, o bloco não aparece.
 */
export function PedidosNovaGuia({ pedidos }: { pedidos: PainelCliente['solicitacoes']['pedidos'] }) {
  if (pedidos.length === 0) return null;
  return (
    <div data-testid="pedidos-nova-guia">
      <Cartao titulo="Pedidos de nova guia" semPadding>
        <ul className="divide-y divide-borda">
          {pedidos.map((p) => (
            <li key={p.id} className="px-4 py-3 text-sm" data-testid="pedido-nova-guia">
              <span className="flex flex-wrap items-center justify-between gap-1">
                <span className="font-medium text-texto">{p.guia ?? 'Nova guia'}</span>
                <Badge cor={COR_PEDIDO[p.status]}>{ROTULO_PEDIDO[p.status]}</Badge>
              </span>
              <span className="block text-xs text-texto-secundario">
                Pedido em {formatarData(p.criadoEm)}
                {p.rotina && ` · ${p.rotina.nome} ${p.rotina.competencia}`}
              </span>
              {p.resposta && <span className="mt-1 block text-texto">Resposta do escritório: {p.resposta}</span>}
            </li>
          ))}
        </ul>
      </Cartao>
    </div>
  );
}
