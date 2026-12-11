import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { chaveCompetencia, parseCompetencia } from '@shared/dominio';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { CabecalhoPagina, EstadoErro } from '../../components/ui';
import { Calendario, periodoDaGrade, useMesCalendario, type EventoCalendario } from '../../components/Calendario';
import { SubtituloEmpresaCliente } from '../../components/empresaCliente';

/**
 * Prazo de documento ainda pendente → Documentos, aba Pedidos, na competência da rotina. O evento não traz a chave da
 * competência, mas o título termina nela ("Enviar … — Simples Nacional / DAS 11/2026"); sem ela, abre na mais recente.
 */
function linkDosPedidos(empresaId: string, titulo: string) {
  const rotulo = /(\d{2}\/\d{4})$/.exec(titulo.trim())?.[1];
  const competencia = rotulo ? parseCompetencia(rotulo) : null;
  return `/empresas/${empresaId}/documentos?aba=pedidos${competencia ? `&competencia=${chaveCompetencia(competencia)}` : ''}`;
}

export function CalendarioCliente() {
  const { empresaId = '' } = useParams();
  const { temNaEmpresa } = useAuth();
  const m = useMesCalendario();
  const { de, ate } = periodoDaGrade(m.ano, m.mes);
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ['cliente', 'calendario', empresaId, de, ate],
    queryFn: () => api.get<EventoCalendario[]>(`/cliente/empresas/${empresaId}/calendario${qs({ de, ate })}`),
    // Mantém o mês anterior na tela enquanto o novo carrega — mas SÓ da mesma empresa (isolamento:
    // ao trocar de empresa, o calendário da anterior nunca aparece, nem por um instante)
    placeholderData: (anterior, consultaAnterior) => (consultaAnterior?.queryKey[2] === empresaId ? anterior : undefined),
  });

  // Só o que a equipe adicionou ou publicou: pedidos de documento (prazo da equipe) e guias publicadas
  const tipos: EventoCalendario['tipo'][] = [];
  if (temNaEmpresa(empresaId, 'documento.visualizar')) tipos.push('PRAZO_DOCUMENTOS');
  if (temNaEmpresa(empresaId, 'entrega.visualizar')) tipos.push('ENTREGA_DISPONIVEL', 'GUIA_VENCE');

  return (
    <>
      <CabecalhoPagina
        titulo="Calendário e vencimentos"
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
      />
      {error ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : (
        <Calendario
          ano={m.ano}
          mes={m.mes}
          eventos={data ?? []}
          carregando={isFetching}
          aoMover={m.mover}
          aoHoje={m.hoje}
          tiposVisiveis={tipos}
          etapaDoCliente
          linkDoEvento={(e) => (e.tipo === 'PRAZO_DOCUMENTOS' && !e.concluido ? linkDosPedidos(empresaId, e.titulo) : `/empresas/${empresaId}/rotinas/${e.rotinaId}`)}
        />
      )}
    </>
  );
}
