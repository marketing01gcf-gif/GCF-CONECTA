import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { chaveCompetencia } from '@shared/dominio';
import { EstadoErro, Modal } from '../../components/ui';
import { ABAS_DA_JANELA, JanelaDaEmpresa } from '../../components/janelaDaEmpresa';
import { api } from '../../lib/api';
import type { DetalheInterno } from '../../lib/detalheInterno';

/**
 * D546 e D549 — o endereço da rotina, para a equipe toda: a janela da empresa aberta no mês e na aba certa (`?aba=`), por cima da tela de
 * onde a pessoa veio. Todos os atalhos passam por aqui, inclusive os dos avisos antigos. Fechar volta para essa tela.
 */
export function RotinaNaJanela({ id, aba, telaInicial }: { id: string; aba: string | null; telaInicial: string }) {
  const navegar = useNavigate();
  const { data: r, error, refetch } = useQuery({ queryKey: ['interno', 'rotina', id], queryFn: () => api.get<DetalheInterno>(`/interno/rotinas/${id}`) });
  const fechar = () => ((window.history.state?.idx ?? 0) > 0 ? navegar(-1) : navegar(telaInicial, { replace: true }));
  if (error)
    return (
      <Modal aberto aoFechar={fechar} titulo="Rotina">
        <EstadoErro erro={error} tentarNovamente={refetch} />
      </Modal>
    );
  if (!r) return null;
  return (
    <JanelaDaEmpresa
      empresa={{ id: r.empresa.id, razaoSocial: r.empresa.razaoSocial, cnpj: r.empresa.cnpj, meses: [chaveCompetencia(r.competencia)] }}
      rotinaId={id}
      abaInicial={ABAS_DA_JANELA.find((a) => a === aba)}
      aoFechar={fechar}
    />
  );
}
