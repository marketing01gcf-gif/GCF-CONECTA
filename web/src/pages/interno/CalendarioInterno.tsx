import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { CabecalhoPagina, Checkbox, EstadoErro } from '../../components/ui';
import { Calendario, periodoDaGrade, useMesCalendario, type EventoCalendario } from '../../components/Calendario';
import { useEquipe } from './Empresas';
import { useAuth } from '../../auth/AuthContext';

export function CalendarioInterno() {
  const m = useMesCalendario();
  const { de, ate } = periodoDaGrade(m.ano, m.mes);
  // D252: o Fiscal vê só a própria carteira (o servidor garante) e não tem os filtros "Responsável" e "Minha carteira"
  const veTudo = useAuth().tem('carteira.visualizarTudo');
  const [minhaCarteira, setMinhaCarteira] = useState(false);
  const [responsavelId, setResponsavelId] = useState('');
  const equipe = useEquipe();
  // Ajustes de 10/12, item 4: o calendário mostra só o que está pendente (saiu a caixa "Só pendentes").
  // O servidor já tira as rotinas concluídas; o componente Calendario esconde os demais eventos concluídos.
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ['interno', 'calendario', de, ate, minhaCarteira, responsavelId],
    queryFn: () => api.get<EventoCalendario[]>(`/interno/calendario${qs({ de, ate, minhaCarteira, somentePendentes: true, responsavelId })}`),
    placeholderData: (a) => a,
  });

  return (
    <>
      <CabecalhoPagina titulo="Calendário interno" subtitulo="Prazos internos, datas recomendadas de entrega e vencimentos fiscais da carteira, com a etapa real de cada item. O alerta ⚠ marca vencimentos em fim de semana ou feriado. Os itens concluídos não aparecem." />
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
          tiposVisiveis={['PRAZO_INTERNO', 'DATA_RECOMENDADA', 'VENCIMENTO']}
          linkDoEvento={(e) => `/interno/rotinas/${e.rotinaId}`}
          extraCabecalho={
            veTudo ? (
              <>
                <select className="campo-input w-44 py-1 text-xs" aria-label="Responsável" value={responsavelId} onChange={(e) => setResponsavelId(e.target.value)}>
                  <option value="">Todos os responsáveis</option>
                  {(equipe.data ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nome}
                    </option>
                  ))}
                </select>
                <Checkbox rotulo="Minha carteira" checked={minhaCarteira} onChange={(e) => setMinhaCarteira(e.target.checked)} />
              </>
            ) : undefined
          }
        />
      )}
    </>
  );
}
