import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, Info, ShieldCheck, TriangleAlert } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarDataHora } from '../../lib/formato';
import { TIPOS_DIVERGENCIA, ROTULO_TIPO_DIVERGENCIA } from '@shared/dominio';
import { useCompetencias, chave } from '../../lib/competencias';
import type { Paginado } from '../../lib/tipos';
import { Abas, Botao, CabecalhoPagina, Carregando, Checkbox, EstadoErro, EstadoVazio, Paginacao, TabelaResponsiva } from '../../components/ui';
import { BadgeGravidade, ModalResolverDivergencia, rotuloTipoDivergencia, type Divergencia } from '../../components/divergencias';
import { CartaoResumo } from '../cliente/Dashboard';
import { useEquipe } from './Empresas';

interface Resposta extends Paginado<Divergencia> {
  resumo: { porGravidade: Record<string, number>; porTipo: Record<string, number> };
}

const PARAMS = ['status', 'gravidade', 'tipo', 'responsavelId', 'competencia', 'minhaCarteira', 'busca'] as const;
type Param = (typeof PARAMS)[number];

export function Divergencias() {
  const { tem, sessao } = useAuth();
  const [sp, setSp] = useSearchParams();
  const [pagina, setPagina] = useState(1);
  const [resolver, setResolver] = useState<Divergencia | null>(null);
  const f = Object.fromEntries(PARAMS.map((k) => [k, sp.get(k) ?? ''])) as Record<Param, string>;
  const status = f.status === 'RESOLVIDA' ? 'RESOLVIDA' : 'ABERTA';
  // D252: o Fiscal vê só a própria carteira (o servidor garante) e não tem os filtros "Responsável" e "Minha carteira"
  const veTudo = tem('carteira.visualizarTudo');
  const minhaCarteira = veTudo && f.minhaCarteira === 'true';
  const equipe = useEquipe();
  const competencias = useCompetencias();
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['interno', 'divergencias', f, minhaCarteira, pagina],
    queryFn: () => api.get<Resposta>(`/interno/divergencias${qs({ ...f, status, minhaCarteira: minhaCarteira ? 'true' : '', pagina, porPagina: 30 })}`),
    placeholderData: (anterior) => anterior,
  });
  const definir = (m: Partial<Record<Param, string>>) => {
    const novo = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(m)) {
      if (v) novo.set(k, v);
      else novo.delete(k);
    }
    setSp(novo, { replace: true });
    setPagina(1);
  };
  const g = data?.resumo.porGravidade ?? {};

  return (
    <>
      <CabecalhoPagina
        titulo="Divergências"
        subtitulo="Verificação independente: o que o gestor atual informa × a evidência encontrada no portal. O sistema aponta; quem decide é o fiscal."
      />
      <Abas
        abas={[
          { id: 'ABERTA', rotulo: 'Abertas' },
          { id: 'RESOLVIDA', rotulo: 'Resolvidas' },
        ]}
        ativa={status}
        aoMudar={(s) => definir({ status: s === 'RESOLVIDA' ? 'RESOLVIDA' : '' })}
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3 md:max-w-2xl">
        <CartaoResumo rotulo="Críticas" valor={g.CRITICA ?? 0} icone={<CircleAlert />} cor="vermelho" ativo={f.gravidade === 'CRITICA'} aoClicar={() => definir({ gravidade: f.gravidade === 'CRITICA' ? '' : 'CRITICA' })} />
        <CartaoResumo rotulo="Atenção" valor={g.ATENCAO ?? 0} icone={<TriangleAlert />} cor="ambar" ativo={f.gravidade === 'ATENCAO'} aoClicar={() => definir({ gravidade: f.gravidade === 'ATENCAO' ? '' : 'ATENCAO' })} />
        <CartaoResumo rotulo="Informativas" valor={g.INFORMATIVA ?? 0} icone={<Info />} cor="azul" ativo={f.gravidade === 'INFORMATIVA'} aoClicar={() => definir({ gravidade: f.gravidade === 'INFORMATIVA' ? '' : 'INFORMATIVA' })} />
      </div>
      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <input className="campo-input" placeholder="Empresa ou CNPJ" defaultValue={f.busca} onKeyDown={(e) => e.key === 'Enter' && definir({ busca: (e.target as HTMLInputElement).value })} onBlur={(e) => e.target.value !== f.busca && definir({ busca: e.target.value })} />
        <select className="campo-input" aria-label="Tipo" value={f.tipo} onChange={(e) => definir({ tipo: e.target.value })}>
          <option value="">Todos os tipos</option>
          {TIPOS_DIVERGENCIA.map((t) => (
            <option key={t} value={t}>
              {ROTULO_TIPO_DIVERGENCIA[t]} {data?.resumo.porTipo[t] ? `(${data.resumo.porTipo[t]})` : ''}
            </option>
          ))}
        </select>
        {veTudo && (
          <select className="campo-input" aria-label="Responsável" value={f.responsavelId} onChange={(e) => definir({ responsavelId: e.target.value })}>
            <option value="">Todos os responsáveis</option>
            {(equipe.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.nome}
              </option>
            ))}
          </select>
        )}
        <select className="campo-input" aria-label="Competência" value={f.competencia} onChange={(e) => definir({ competencia: e.target.value })}>
          <option value="">Todas as competências</option>
          {(competencias.data ?? []).map((c) => (
            <option key={c.id} value={chave(c)}>
              {c.rotulo}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-3">
          {veTudo && <Checkbox rotulo="Somente minha carteira" checked={minhaCarteira} onChange={(e) => definir({ minhaCarteira: e.target.checked ? 'true' : 'false' })} />}
          {isFetching && <span className="text-xs text-texto-terciario">atualizando...</span>}
        </div>
      </div>
      <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
        {isLoading ? (
          <Carregando />
        ) : error ? (
          <EstadoErro erro={error} tentarNovamente={refetch} />
        ) : data!.itens.length === 0 ? (
          <EstadoVazio icone={<ShieldCheck className="h-10 w-10" />} titulo={status === 'ABERTA' ? 'Nenhuma divergência aberta com estes filtros' : 'Nenhuma divergência resolvida com estes filtros'} descricao="Nada por aqui — mude os filtros acima ou troque a aba para ver as demais." />
        ) : (
          <>
            <TabelaResponsiva cabecalhoFixo>
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Gravidade</th>
                    <th>Empresa / rotina</th>
                    <th>Responsável</th>
                    <th>Divergência</th>
                    <th>{status === 'ABERTA' ? 'Aberta em' : 'Resolução'}</th>
                    {status === 'ABERTA' && <th />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {data!.itens.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <BadgeGravidade gravidade={d.gravidade} />
                      </td>
                      <td>
                        <Link to={`/interno/rotinas/${d.rotina.id}`} className="link">
                          {d.empresa.razaoSocial}
                        </Link>
                        <p className="text-xs text-texto-secundario">
                          {d.rotina.nome} · {d.rotina.competencia} · <span className="font-mono">{formatarCnpj(d.empresa.cnpj)}</span>
                        </p>
                      </td>
                      <td className="text-sm">{d.responsavel?.nome ?? <span className="text-texto-terciario">—</span>}</td>
                      <td className="max-w-md">
                        <p className="text-sm font-medium text-texto">{rotuloTipoDivergencia(d.tipo)}</p>
                        <p className="text-xs text-texto-secundario">{d.mensagem}</p>
                      </td>
                      <td className="text-xs">
                        {status === 'ABERTA' ? (
                          formatarDataHora(d.abertaEm)
                        ) : (
                          <>
                            <p className="font-medium">{d.resolucao === 'AUTOMATICA' ? 'Resolvida automaticamente' : `Resolvida por ${d.resolvidaPor ?? '—'}`}</p>
                            <p className="text-texto-secundario">{formatarDataHora(d.resolvidaEm)}</p>
                            {d.resolucao === 'MANUAL' && d.conclusao && <p className="mt-1 text-texto">“{d.conclusao}”</p>}
                          </>
                        )}
                      </td>
                      {status === 'ABERTA' && (
                        <td className="text-right">
                          {tem('divergencia.resolver') && (
                            <Botao tamanho="sm" variante="secundario" onClick={() => setResolver(d)}>
                              Resolver
                            </Botao>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TabelaResponsiva>
            <Paginacao pagina={pagina} porPagina={30} total={data!.total} aoMudar={setPagina} />
          </>
        )}
      </div>
      {resolver && <ModalResolverDivergencia divergencia={resolver} aoFechar={() => setResolver(null)} aoConcluir={() => refetch()} />}
    </>
  );
}
