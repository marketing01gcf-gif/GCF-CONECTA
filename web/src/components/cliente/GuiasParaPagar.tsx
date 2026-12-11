import { Link } from 'react-router-dom';
import { FileWarning, Wallet } from 'lucide-react';
import { formatarData, formatarMoeda } from '../../lib/formato';
import { urlRotinaCliente } from '../../lib/filtrosInicioCliente';
import type { GuiaPendente } from '../../lib/tiposRotinas';
import { cx, EstadoVazio } from '../ui';
import { ArquivosEntregaCliente, PagamentoGuiaCliente } from '../pagamentos';

interface PropsGuiasParaPagar {
  empresaId: string;
  /** As guias (use guiasParaPagar(dashboard) de lib/filtrosInicioCliente: a mesma lista e o mesmo número do cartão do Início) */
  guias: readonly GuiaPendente[];
  /** Quantas guias, sem o corte da lista (padrão: o tamanho da lista) */
  total?: number;
  /** Quantas vencidas (padrão: contadas na lista) */
  vencidas?: number;
  /** A lista veio cortada pelo servidor (padrão: total maior que a lista) */
  cortada?: boolean;
  /** Sem nenhuma guia, não mostra nada (padrão: mostra o estado vazio com orientação) */
  ocultarSeVazio?: boolean;
  className?: string;
}

const textoVencidas = (n: number) => `${n} ${n === 1 ? 'vencida' : 'vencidas'}`;

/**
 * Guias para pagar (antes, o bloco "Pagamentos pendentes de informação" / "Guias vencidas" do Início): guias de TODAS as
 * competências sem pagamento informado, vencidas primeiro, com Ver/Baixar, Informar pagamento, Anexar comprovante,
 * Solicitar nova guia (guia vencida) e o motivo de recusa. Os dados vêm por props (dashboard.pagamentos).
 */
export function GuiasParaPagar({ empresaId, guias, total, vencidas, cortada, ocultarSeVazio = false, className }: PropsGuiasParaPagar) {
  const quantas = total ?? guias.length;
  const quantasVencidas = vencidas ?? guias.filter((g) => g.vencida).length;
  const incompleta = cortada ?? quantas > guias.length;
  if (quantas === 0 && ocultarSeVazio) return null;
  return (
    <section id="guias-para-pagar" className={cx('scroll-mt-20 sombra-suave rounded-2xl border border-borda bg-superficie', className)} data-testid="guias-para-pagar" aria-labelledby="titulo-guias-para-pagar">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-3">
        <h2 id="titulo-guias-para-pagar" className="flex items-center gap-2 text-base font-semibold tracking-tight text-texto">
          <Wallet className="h-5 w-5 text-texto-terciario" aria-hidden /> Guias para pagar ({quantas})
        </h2>
        {quantasVencidas > 0 && (
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-perigo" data-testid="guias-vencidas">
            <FileWarning className="h-4 w-4" aria-hidden /> {textoVencidas(quantasVencidas)}
          </span>
        )}
      </header>
      <div className="p-4">
        {quantas === 0 ? (
          <div data-testid="sem-guias-para-pagar">
            <EstadoVazio
              icone={<Wallet />}
              titulo="Nenhuma guia para pagar"
              descricao="Nada por aqui — quando o escritório publicar uma guia, ela aparece aqui até você informar o pagamento."
            />
          </div>
        ) : (
          <>
            <p className="mb-3 text-sm text-texto-secundario">Guias de todas as competências ainda sem pagamento informado. Depois de pagar, informe o pagamento na guia.</p>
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
                    <div className="text-right text-sm">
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
            {incompleta && (
              <p className="mt-3 text-xs text-texto-secundario" data-testid="guias-para-pagar-cortada">
                Mostrando {guias.length} de {quantas} guias (as de vencimento mais antigo). As demais estão no detalhe de cada rotina.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
