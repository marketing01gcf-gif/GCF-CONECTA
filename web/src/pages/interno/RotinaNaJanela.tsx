import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { chaveCompetencia } from '@shared/dominio';
import { EstadoErro } from '../../components/ui';
import { ABAS_DA_JANELA, JanelaDaEmpresa } from '../../components/janelaDaEmpresa';
import { api } from '../../lib/api';
import { MinhaCarteira } from './MinhaCarteira';
import type { DetalheInterno } from './RotinaExecucao';

/**
 * D546 — o endereço da rotina, para o Fiscal: Minhas atividades com a janela da empresa aberta no mês e na aba certa (`?aba=`). Todos os
 * atalhos passam por aqui, inclusive os dos avisos antigos. Fechar volta para a tela de onde a pessoa veio.
 */
export function RotinaNaJanela() {
  const { id = '' } = useParams();
  const [sp] = useSearchParams();
  const navegar = useNavigate();
  const { data: r, error, refetch } = useQuery({ queryKey: ['interno', 'rotina', id], queryFn: () => api.get<DetalheInterno>(`/interno/rotinas/${id}`) });
  if (error) return <EstadoErro erro={error} tentarNovamente={refetch} />;
  const fechar = () => ((window.history.state?.idx ?? 0) > 0 ? navegar(-1) : navegar('/interno/minha-carteira', { replace: true }));
  return (
    <>
      <MinhaCarteira />
      {r && (
        <JanelaDaEmpresa
          key={id}
          empresa={{ id: r.empresa.id, razaoSocial: r.empresa.razaoSocial, cnpj: r.empresa.cnpj, meses: [chaveCompetencia(r.competencia)] }}
          rotinaId={id}
          abaInicial={ABAS_DA_JANELA.find((a) => a === sp.get('aba'))}
          aoFechar={fechar}
        />
      )}
    </>
  );
}
