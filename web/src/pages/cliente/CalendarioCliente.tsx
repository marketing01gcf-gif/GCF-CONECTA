import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj } from '../../lib/formato';
import { CabecalhoPagina, EstadoErro } from '../../components/ui';
import { Calendario, periodoDaGrade, useMesCalendario, type EventoCalendario } from '../../components/Calendario';

export function CalendarioCliente() {
  const { empresaId = '' } = useParams();
  const { sessao, temNaEmpresa } = useAuth();
  const empresa = sessao?.empresas.find((e) => e.id === empresaId);
  const m = useMesCalendario();
  const { de, ate } = periodoDaGrade(m.ano, m.mes);
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ['cliente', 'calendario', empresaId, de, ate],
    queryFn: () => api.get<EventoCalendario[]>(`/cliente/empresas/${empresaId}/calendario${qs({ de, ate })}`),
    // Mantém o mês anterior na tela enquanto o novo carrega — mas SÓ da mesma empresa (isolamento:
    // ao trocar de empresa, o calendário da anterior nunca aparece, nem por um instante)
    placeholderData: (anterior, consultaAnterior) => (consultaAnterior?.queryKey[2] === empresaId ? anterior : undefined),
  });

  const tipos: EventoCalendario['tipo'][] = ['VENCIMENTO'];
  if (temNaEmpresa(empresaId, 'documento.visualizar')) tipos.push('PRAZO_DOCUMENTOS');
  if (temNaEmpresa(empresaId, 'entrega.visualizar')) tipos.push('ENTREGA_DISPONIVEL', 'GUIA_VENCE');

  return (
    <>
      <CabecalhoPagina
        titulo="Calendário e vencimentos"
        subtitulo={empresa && <>{empresa.razaoSocial} · <span className="font-mono">{formatarCnpj(empresa.cnpj)}</span></>}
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
          linkDoEvento={(e) => (e.tipo === 'PRAZO_DOCUMENTOS' && !e.concluido ? `/empresas/${empresaId}/documentos` : `/empresas/${empresaId}/rotinas/${e.rotinaId}`)}
        />
      )}
    </>
  );
}
