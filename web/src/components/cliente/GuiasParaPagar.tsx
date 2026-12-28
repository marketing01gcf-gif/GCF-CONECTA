import { Link } from 'react-router-dom';
import { Wallet } from 'lucide-react';
import { guiasParaPagar } from '@shared/inicioCliente';
import { formatarData, formatarMoeda } from '../../lib/formato';
import { urlRotinaCliente } from '../../lib/inicioCliente';
import type { Dashboard } from '../../lib/tiposRotinas';
import { Cartao, EstadoVazio } from '../ui';
import { ArquivosEntregaCliente, GuiasVencidasCliente, PagamentoGuiaCliente } from '../pagamentos';

/**
 * Guias de TODAS as competências sem pagamento informado, com ver/baixar, enviar o comprovante e o motivo da
 * recusa. Em cima, o aviso das que venceram e esperam a nova (D520). A mesma lista e o mesmo número do cartão "Guias para pagar" do Início.
 */
export function GuiasParaPagar({ empresaId, painel }: { empresaId: string; painel: Dashboard }) {
  const { guias, total } = guiasParaPagar(painel);
  return (
    <div className="space-y-4" data-testid="guias-para-pagar">
      <GuiasVencidasCliente empresaId={empresaId} guias={painel.guiasVencidas} />
      <Cartao
        titulo={
          <h2 className="titulo-secao">Guias para pagar ({total})</h2>
        }
      >
        {total === 0 ? (
          <EstadoVazio icone={<Wallet />} titulo="Nenhuma guia para pagar" descricao="Quando o escritório publicar uma guia, ela aparece aqui até você enviar o comprovante." />
        ) : (
          <>
            <p className="mb-3 text-sm text-texto-secundario">De todas as competências. Depois de pagar, envie o comprovante na própria guia.</p>
            <ul className="space-y-2">
              {guias.map((g) => (
                <li key={g.id} className="rounded-xl border border-atencao-borda bg-superficie p-3 shadow-xs" data-testid="guia-pendente">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-texto">{g.titulo}</p>
                      <Link to={urlRotinaCliente(empresaId, g.rotina.id)} className="inline-flex items-center text-xs link">
                        {g.rotina.nome} · {g.rotina.competencia}
                      </Link>
                    </div>
                    <div className="text-sm max-sm:basis-full sm:text-right">
                      {g.valorCentavos !== null && <p className="font-semibold text-texto">{formatarMoeda(g.valorCentavos)}</p>}
                      {g.vencimento && <p className="text-xs text-texto-secundario">Vencimento {formatarData(g.vencimento)}</p>}
                    </div>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <ArquivosEntregaCliente empresaId={empresaId} entrega={g} />
                  </div>
                  <PagamentoGuiaCliente empresaId={empresaId} entrega={g} />
                </li>
              ))}
            </ul>
            {total > guias.length && (
              <p className="mt-3 text-xs text-texto-secundario">
                Mostrando {guias.length} de {total} guias, as de vencimento mais antigo. As demais estão em cada rotina.
              </p>
            )}
          </>
        )}
      </Cartao>
    </div>
  );
}
