import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { formatarData } from '../../../lib/formato';
import { Cartao, Carregando, EstadoVazio, TabelaResponsiva } from '../../../components/ui';
import { BadgeAtrasada, BadgeStatusRotina } from '../../../components/status';

interface ItemHistorico {
  id: string;
  competencia: string;
  rotina: string;
  status: string;
  responsavel: string | null;
  prazoInterno: string | null;
  vencimentoFiscal: string | null;
  disponibilizadoEm: string | null;
  confirmadoEm: string | null;
  entregas: number;
  atraso: 'CLIENTE' | 'INTERNO' | null;
}

/** As rotinas da empresa em todos os meses, do mais recente para o mais antigo. */
export const useHistoricoDaEmpresa = (empresaId: string) =>
  useQuery({ queryKey: ['interno', 'empresa', empresaId, 'historico'], queryFn: () => api.get<ItemHistorico[]>(`/interno/empresas/${empresaId}/historico`) });

export function AbaHistoricoEmpresa({ empresaId }: { empresaId: string }) {
  const { data, isLoading } = useHistoricoDaEmpresa(empresaId);
  if (isLoading) return <Carregando />;
  if (!data?.length) return <EstadoVazio titulo="Sem histórico" descricao="As rotinas aparecem aqui depois que a competência é aberta." />;
  return (
    <Cartao semPadding>
      <TabelaResponsiva>
        <table className="tabela">
          <thead>
            <tr>
              <th>Competência</th>
              <th>Rotina</th>
              <th>Status</th>
              <th>Responsável</th>
              <th>Vencimento</th>
              <th>Guia disponível em</th>
              <th>Recebimento confirmado em</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {data.map((h) => (
              <tr key={h.id}>
                <td className="font-medium">{h.competencia}</td>
                <td>
                  <Link to={`/interno/rotinas/${h.id}`} className="link">
                    {h.rotina}
                  </Link>
                </td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    <BadgeStatusRotina status={h.status} />
                    <BadgeAtrasada motivo={h.atraso} />
                  </div>
                </td>
                <td>{h.responsavel ?? '—'}</td>
                <td>{formatarData(h.vencimentoFiscal)}</td>
                <td>{formatarData(h.disponibilizadoEm)}</td>
                <td>{formatarData(h.confirmadoEm)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TabelaResponsiva>
    </Cartao>
  );
}
