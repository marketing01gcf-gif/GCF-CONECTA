import { Link } from 'react-router-dom';
import { FileWarning, Wallet } from 'lucide-react';
import { guiasParaPagar } from '@shared/inicioCliente';
import { formatarData, formatarMoeda } from '../../lib/formato';
import { urlRotinaCliente } from '../../lib/inicioCliente';
import type { Dashboard } from '../../lib/tiposRotinas';
import { Cartao, cx, EstadoVazio } from '../ui';
import { ArquivosEntregaCliente, PagamentoGuiaCliente } from '../pagamentos';

/**
 * Guias de TODAS as competências sem pagamento informado, vencidas primeiro, com ver/baixar, informar pagamento, pedir
 * nova guia e o motivo da recusa. A mesma lista e o mesmo número do cartão "Guias para pagar" do Início.
 */
export function GuiasParaPagar({ empresaId, painel }: { empresaId: string; painel: Dashboard }) {
  const { guias, total, vencidas } = guiasParaPagar(painel);
  return (
    <div data-testid="guias-para-pagar">
      <Cartao
        titulo={
          <h2 className="titulo-secao flex flex-wrap items-center gap-x-2 gap-y-1">
            Guias para pagar ({total})
            {vencidas > 0 && (
              <span className="inline-flex items-center gap-1 text-sm font-medium text-perigo" data-testid="guias-vencidas">
                <FileWarning className="h-4 w-4" aria-hidden /> {vencidas} {vencidas === 1 ? 'vencida' : 'vencidas'}
              </span>
            )}
          </h2>
        }
      >
        {total === 0 ? (
          <EstadoVazio icone={<Wallet />} titulo="Nenhuma guia para pagar" descricao="Quando o escritório publicar uma guia, ela aparece aqui até você informar o pagamento." />
        ) : (
          <>
            <p className="mb-3 text-sm text-texto-secundario">De todas as competências. Depois de pagar, informe o pagamento na guia.</p>
            <ul className="space-y-2">
              {guias.map((g) => (
                <li key={g.id} className={cx('rounded-xl border bg-superficie p-3 shadow-xs', g.vencida ? 'border-perigo-borda' : 'border-atencao-borda')} data-testid="guia-pendente">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-texto">{g.titulo}</p>
                      <Link to={urlRotinaCliente(empresaId, g.rotina.id)} className="inline-flex items-center text-xs link">
                        {g.rotina.nome} · {g.rotina.competencia}
                      </Link>
                    </div>
                    <div className="text-sm max-sm:basis-full sm:text-right">
                      {g.valorCentavos !== null && <p className="font-semibold text-texto">{formatarMoeda(g.valorCentavos)}</p>}
                      {g.vencimento && <p className={cx('text-xs', g.vencida ? 'font-medium text-perigo' : 'text-texto-secundario')}>Vencimento {formatarData(g.vencimento)}</p>}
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
