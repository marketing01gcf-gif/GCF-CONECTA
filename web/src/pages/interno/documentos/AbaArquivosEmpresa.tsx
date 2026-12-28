import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { formatarDataHora, formatarTamanho } from '../../../lib/formato';
import { Badge, Cartao, Carregando, EstadoVazio, TabelaResponsiva } from '../../../components/ui';
import { BadgeStatusSolicitacao } from '../../../components/status';
import { AcoesArquivo } from '../../../components/arquivos';

interface ArquivoEmpresa {
  id: string;
  nome: string;
  tamanho: number;
  origem: 'CLIENTE' | 'ESCRITORIO';
  criadoEm: string;
  enviadoPor: string | null;
  removido: boolean;
  sha256: string;
  referencia: string;
  statusSolicitacao: string | null;
  rotina: { id: string; nome: string; competencia: string } | null;
}

export function AbaArquivosEmpresa({ empresaId }: { empresaId: string }) {
  const { data, isLoading } = useQuery({ queryKey: ['interno', 'empresa', empresaId, 'arquivos'], queryFn: () => api.get<ArquivoEmpresa[]>(`/interno/empresas/${empresaId}/arquivos`) });
  if (isLoading) return <Carregando />;
  if (!data?.length) return <EstadoVazio titulo="Nenhum arquivo" descricao="Documentos enviados pelo cliente e entregas publicadas aparecem aqui." />;
  return (
    <Cartao semPadding>
      <TabelaResponsiva>
        <table className="tabela">
          <thead>
            <tr>
              <th>Arquivo</th>
              <th>Origem</th>
              <th>Referência</th>
              <th>Rotina</th>
              <th>Enviado</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {data.map((a) => (
              <tr key={a.id}>
                <td className="max-w-64">
                  <p className="truncate" title={a.nome}>{a.nome}</p>
                  <p className="font-mono text-xs text-texto-terciario" title="SHA-256">{a.sha256.slice(0, 16)}… · {formatarTamanho(a.tamanho)}</p>
                </td>
                <td>{a.origem === 'CLIENTE' ? <Badge cor="azul">Cliente</Badge> : <Badge cor="marca">Escritório</Badge>}</td>
                <td>
                  {a.referencia}
                  {a.statusSolicitacao && <div className="mt-0.5"><BadgeStatusSolicitacao status={a.statusSolicitacao} /></div>}
                </td>
                <td>{a.rotina ? <Link to={`/interno/rotinas/${a.rotina.id}?aba=documentos`} className="link">{a.rotina.nome} {a.rotina.competencia}</Link> : '—'}</td>
                <td className="text-xs whitespace-nowrap">
                  {formatarDataHora(a.criadoEm)}
                  <br />
                  {a.enviadoPor}
                </td>
                <td>{a.removido ? <Badge>Removido (retenção)</Badge> : <AcoesArquivo url={`/api/interno/arquivos/${a.id}`} nome={a.nome} compacto />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TabelaResponsiva>
    </Cartao>
  );
}
