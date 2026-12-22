import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { linkEnviarDocumentos } from '../../lib/linkDocumentos';
import { CabecalhoPagina, EstadoErro } from '../../components/ui';
import { periodoDaGrade, useMesCalendario, type EventoCalendario } from '../../components/Calendario';
import { SubtituloEmpresaCliente } from '../../components/empresaCliente';
import { CalendarioDoCliente } from '../../components/cliente/CalendarioDoCliente';
import { ProximosPrazosCliente } from '../../components/cliente/ProximosPrazosCliente';

export function CalendarioCliente() {
  const { empresaId = '' } = useParams();
  const m = useMesCalendario();
  const { de, ate } = periodoDaGrade(m.ano, m.mes);
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ['cliente', 'calendario', empresaId, de, ate],
    queryFn: () => api.get<EventoCalendario[]>(`/cliente/empresas/${empresaId}/calendario${qs({ de, ate })}`),
    // Mantém o mês anterior na tela enquanto o novo carrega — mas SÓ da mesma empresa (isolamento:
    // ao trocar de empresa, o calendário da anterior nunca aparece, nem por um instante)
    placeholderData: (anterior, consultaAnterior) => (consultaAnterior?.queryKey[2] === empresaId ? anterior : undefined),
  });

  return (
    <>
      <CabecalhoPagina
        titulo="Calendário e vencimentos"
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
      />
      {error ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : (
        <CalendarioDoCliente
          ano={m.ano}
          mes={m.mes}
          eventos={data ?? []}
          carregando={isFetching}
          aoMover={m.mover}
          aoHoje={m.hoje}
          // Prazo de documento ainda pendente: o envio, no Início
          linkDoEvento={(e) => (e.tipo === 'PRAZO_DOCUMENTOS' && !e.concluido ? linkEnviarDocumentos(empresaId) : `/empresas/${empresaId}/rotinas/${e.rotinaId}`)}
        />
      )}
      <ProximosPrazosCliente empresaId={empresaId} pronto={!!data || !!error} />
    </>
  );
}
