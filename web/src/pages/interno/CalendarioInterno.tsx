import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { CabecalhoPagina, Checkbox, EstadoErro } from '../../components/ui';
import { Calendario, periodoDaGrade, useMesCalendario, type EventoCalendario } from '../../components/Calendario';
import { FiltroResponsavel, nomeDoResponsavel, useEmpresasPorResponsavel } from '../../components/filtroResponsavel';
import { FiltrosEmFolha, FiltrosEmUso, ItemDaFolha } from '../../components/filtros';
import { useCelularDaEquipe } from '../../lib/celularDaEquipe';
import { useAuth } from '../../auth/AuthContext';

export function CalendarioInterno() {
  const m = useMesCalendario();
  const { de, ate } = periodoDaGrade(m.ano, m.mes);
  // D252: o Fiscal vê só a própria carteira (o servidor garante) e não tem os filtros "Responsável" e "Minha carteira"
  const { tem } = useAuth();
  const veTudo = tem('carteira.visualizarTudo');
  // D324 — o Gestor não tem carteira própria: "Minha carteira" é só do Administrador
  const temCarteira = veTudo && tem('rotina.alterarStatus');
  // D305 — os filtros ficam na URL
  const [sp, setSp] = useSearchParams();
  const minhaCarteira = temCarteira && sp.get('minhaCarteira') === 'true';
  const responsavelId = veTudo ? (sp.get('responsavelId') ?? '') : '';
  const definir = (mudancas: Partial<Record<'minhaCarteira' | 'responsavelId', string>>) =>
    setSp(
      (atual) => {
        const novo = new URLSearchParams(atual);
        for (const [chave, valor] of Object.entries(mudancas)) {
          if (valor) novo.set(chave, valor);
          else novo.delete(chave);
        }
        return novo;
      },
      { replace: true },
    );
  // Ajustes de 10/12, item 4: o calendário mostra só o que está pendente (saiu a caixa "Só pendentes").
  // O servidor já tira as rotinas concluídas; o componente Calendario esconde os demais eventos concluídos.
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ['interno', 'calendario', de, ate, minhaCarteira, responsavelId],
    queryFn: () => api.get<EventoCalendario[]>(`/interno/calendario${qs({ de, ate, minhaCarteira, somentePendentes: true, responsavelId })}`),
    placeholderData: (a) => a,
  });
  // D337 — celular da equipe: Responsável e "Minha carteira" numa folha de filtros; o que estiver em uso aparece em cima
  const celular = useCelularDaEquipe();
  const porResponsavel = useEmpresasPorResponsavel('true', celular && !!responsavelId);
  const filtrosEmUso = [
    ...(responsavelId ? [{ chave: 'responsavelId', rotulo: `Responsável: ${nomeDoResponsavel(porResponsavel.data, responsavelId)}`, limpar: () => definir({ responsavelId: '' }) }] : []),
    ...(minhaCarteira ? [{ chave: 'minhaCarteira', rotulo: 'Minha carteira', limpar: () => definir({ minhaCarteira: '' }) }] : []),
  ];

  const filtros = !veTudo ? undefined : celular ? (
    <FiltrosEmFolha
      className=""
      valores={{ responsavelId, minhaCarteira: minhaCarteira ? 'true' : '' }}
      vazio={{ responsavelId: '', minhaCarteira: '' }}
      ativos={filtrosEmUso.length}
      aoAplicar={definir}
    >
      {(v, mudar) => (
        <>
          <ItemDaFolha rotulo="Responsável">
            <FiltroResponsavel valor={v.responsavelId} aoMudar={(id) => mudar({ responsavelId: id })} />
          </ItemDaFolha>
          {temCarteira && <Checkbox rotulo="Minha carteira" checked={v.minhaCarteira === 'true'} onChange={(e) => mudar({ minhaCarteira: e.target.checked ? 'true' : '' })} />}
        </>
      )}
    </FiltrosEmFolha>
  ) : (
    <>
      <FiltroResponsavel valor={responsavelId} aoMudar={(id) => definir({ responsavelId: id })} className="campo-input w-56" />
      {temCarteira && <Checkbox rotulo="Minha carteira" checked={minhaCarteira} onChange={(e) => definir({ minhaCarteira: e.target.checked ? 'true' : '' })} />}
    </>
  );

  return (
    <>
      <CabecalhoPagina
        titulo="Calendário interno"
        subtitulo={
          celular
            ? 'O que ainda está pendente. Toque num evento para abrir a rotina.'
            : veTudo
              ? 'O que ainda está pendente. Clique num dia para ver tudo o que há nele.'
              : 'O que ainda está pendente na carteira. Clique num dia para ver tudo o que há nele.'
        }
      />
      {celular && <FiltrosEmUso filtros={filtrosEmUso} limparTodos={() => definir({ responsavelId: '', minhaCarteira: '' })} />}
      {error ? (
        <EstadoErro erro={error} tentarNovamente={refetch} />
      ) : (
        <Calendario
          ano={m.ano}
          mes={m.mes}
          eventos={semDataRepetida(data ?? [])}
          carregando={isFetching}
          aoMover={m.mover}
          aoHoje={m.hoje}
          tiposVisiveis={['PRAZO_INTERNO', 'DATA_RECOMENDADA', 'VENCIMENTO']}
          listaCurta={veTudo}
          // D549 — o vencimento abre nos documentos (a guia); os prazos, na linha do tempo
          linkDoEvento={(e) => `/interno/rotinas/${e.rotinaId}${e.tipo === 'VENCIMENTO' ? '?aba=documentos' : ''}`}
          extraCabecalho={filtros}
        />
      )}
    </>
  );
}

/** D521 — a data recomendada da regra geral, no mesmo dia do prazo interno da mesma rotina, não diz nada de novo. */
function semDataRepetida(eventos: EventoCalendario[]): EventoCalendario[] {
  const prazos = new Set(eventos.filter((e) => e.tipo === 'PRAZO_INTERNO').map((e) => `${e.rotinaId} ${e.data}`));
  return eventos.filter((e) => e.tipo !== 'DATA_RECOMENDADA' || e.origem === 'PREFERENCIA' || !prazos.has(`${e.rotinaId} ${e.data}`));
}
