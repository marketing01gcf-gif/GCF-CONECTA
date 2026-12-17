import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, ShieldCheck } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { formatarCnpj, formatarDataHora } from '../../lib/formato';
import { TIPOS_DIVERGENCIA, ROTULO_TIPO_DIVERGENCIA } from '@shared/dominio';
import { useCompetencias, chave } from '../../lib/competencias';
import type { Paginado } from '../../lib/tipos';
import { Abas, Botao, CabecalhoPagina, Carregando, Checkbox, EstadoErro, EstadoVazio, Paginacao, PainelFiltros, TabelaResponsiva } from '../../components/ui';
import { useGestao } from '../../components/verMais';
import { BadgeGravidade, ModalResolverDivergencia, rotuloTipoDivergencia, type Divergencia } from '../../components/divergencias';
import { CartaoIndicador } from '../../components/indicador';
import { BuscaEmpresas } from '../../components/busca';
import { OpcoesCompetencia } from '../../components/situacaoCompetencia';
import { FiltroResponsavel, nomeDoResponsavel, useEmpresasPorResponsavel } from '../../components/filtroResponsavel';
import { FiltrosEmFolha, FiltrosEmUso, ItemDaFolha } from '../../components/filtros';
import { useCelularDaEquipe } from '../../lib/celularDaEquipe';
import { useBuscaNaUrl } from '../../lib/buscaNaUrl';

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
  // Linhas abertas (detalhes à mostra); começam todas fechadas
  const [abertas, setAbertas] = useState<Set<string>>(() => new Set());
  const alternar = (id: string) =>
    setAbertas((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });
  const f = Object.fromEntries(PARAMS.map((k) => [k, sp.get(k) ?? ''])) as Record<Param, string>;
  const status = f.status === 'RESOLVIDA' ? 'RESOLVIDA' : 'ABERTA';
  // D273: cada aba começa com as linhas resumidas. Sem isto, a divergência aberta em "Abertas" e depois resolvida
  // já apareceria aberta em "Resolvidas". Zera durante a renderização (padrão do React), sem piscar a linha aberta.
  const [abaDasAbertas, setAbaDasAbertas] = useState(status);
  if (abaDasAbertas !== status) {
    setAbaDasAbertas(status);
    setAbertas(new Set());
  }
  // D252: o Fiscal vê só a própria carteira (o servidor garante) e não tem os filtros "Responsável" e "Minha carteira"
  const veTudo = tem('carteira.visualizarTudo');
  const minhaCarteira = veTudo && f.minhaCarteira === 'true';
  const competencias = useCompetencias();
  const gestao = useGestao();
  const celular = useCelularDaEquipe();
  const porPagina = gestao ? 15 : 30;
  const porResponsavel = useEmpresasPorResponsavel('true', celular && veTudo && !!f.responsavelId);
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['interno', 'divergencias', f, minhaCarteira, pagina],
    queryFn: () => api.get<Resposta>(`/interno/divergencias${qs({ ...f, status, minhaCarteira: minhaCarteira ? 'true' : '', pagina, porPagina })}`),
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
  const [busca, setBusca] = useBuscaNaUrl(true);
  const campoBusca = (
    <BuscaEmpresas
      placeholder="Nome, CNPJ, número ou grupo (G54)"
      valor={busca}
      aoMudar={(valor) => {
        setBusca(valor);
        setPagina(1);
      }}
    />
  );
  const seletorTipo = (
    <select className="campo-input" aria-label="Tipo" value={f.tipo} onChange={(e) => definir({ tipo: e.target.value })}>
      <option value="">Todos os tipos</option>
      {TIPOS_DIVERGENCIA.map((t) => (
        <option key={t} value={t}>
          {ROTULO_TIPO_DIVERGENCIA[t]} {data?.resumo.porTipo[t] ? `(${data.resumo.porTipo[t]})` : ''}
        </option>
      ))}
    </select>
  );
  const seletorResponsavel = veTudo && <FiltroResponsavel valor={f.responsavelId} aoMudar={(id) => definir({ responsavelId: id })} />;
  const seletorCompetencia = (
    <select className="campo-input" aria-label="Competência" value={f.competencia} onChange={(e) => definir({ competencia: e.target.value })}>
      <option value="">Todas as competências</option>
      <OpcoesCompetencia lista={competencias.data} />
    </select>
  );

  // D342 — celular da equipe: a busca e "Filtros (n)" na mesma linha; tipo, competência e (para quem vê tudo) responsável
  // e "Somente minha carteira" numa folha que só vale no "Aplicar". O que está em uso aparece logo abaixo, removível.
  const NOME_TIPO = ROTULO_TIPO_DIVERGENCIA as Record<string, string>;
  const filtrosEmUso = [
    ...(f.tipo ? [{ chave: 'tipo', rotulo: `Tipo: ${NOME_TIPO[f.tipo] ?? f.tipo}`, limpar: () => definir({ tipo: '' }) }] : []),
    ...(f.competencia ? [{ chave: 'competencia', rotulo: `Competência: ${f.competencia.slice(5)}/${f.competencia.slice(0, 4)}`, limpar: () => definir({ competencia: '' }) }] : []),
    ...(veTudo && f.responsavelId ? [{ chave: 'responsavelId', rotulo: `Responsável: ${nomeDoResponsavel(porResponsavel.data, f.responsavelId)}`, limpar: () => definir({ responsavelId: '' }) }] : []),
    ...(minhaCarteira ? [{ chave: 'minhaCarteira', rotulo: 'Somente minha carteira', limpar: () => definir({ minhaCarteira: '' }) }] : []),
  ];
  const folha = (
    <FiltrosEmFolha
      valores={{ tipo: f.tipo, competencia: f.competencia, responsavelId: veTudo ? f.responsavelId : '', minhaCarteira: minhaCarteira ? 'true' : '' }}
      vazio={{ tipo: '', competencia: '', responsavelId: '', minhaCarteira: '' }}
      ativos={filtrosEmUso.length}
      aoAplicar={(v) => definir({ tipo: v.tipo, competencia: v.competencia, responsavelId: veTudo ? v.responsavelId : '', minhaCarteira: veTudo ? v.minhaCarteira : '' })}
      aoLado={campoBusca}
    >
      {(v, mudar) => (
        <>
          <ItemDaFolha rotulo="Tipo">
            <select className="campo-input" value={v.tipo} onChange={(e) => mudar({ tipo: e.target.value })}>
              <option value="">Todos os tipos</option>
              {TIPOS_DIVERGENCIA.map((t) => (
                <option key={t} value={t}>
                  {ROTULO_TIPO_DIVERGENCIA[t]} {data?.resumo.porTipo[t] ? `(${data.resumo.porTipo[t]})` : ''}
                </option>
              ))}
            </select>
          </ItemDaFolha>
          <ItemDaFolha rotulo="Competência">
            <select className="campo-input" value={v.competencia} onChange={(e) => mudar({ competencia: e.target.value })}>
              <option value="">Todas as competências</option>
              <OpcoesCompetencia lista={competencias.data} />
            </select>
          </ItemDaFolha>
          {veTudo && (
            <>
              <ItemDaFolha rotulo="Responsável">
                <FiltroResponsavel valor={v.responsavelId} aoMudar={(id) => mudar({ responsavelId: id })} />
              </ItemDaFolha>
              <div className="border-t border-borda pt-1">
                <Checkbox rotulo="Somente minha carteira" checked={v.minhaCarteira === 'true'} onChange={(e) => mudar({ minhaCarteira: e.target.checked ? 'true' : '' })} />
              </div>
            </>
          )}
        </>
      )}
    </FiltrosEmFolha>
  );

  return (
    <>
      <CabecalhoPagina
        titulo="Divergências"
        subtitulo={gestao ? 'O que o gestor atual informa × a evidência no portal.' : 'Verificação independente: o que o gestor atual informa × a evidência encontrada no portal. O sistema aponta; quem decide é o fiscal.'}
      />
      <Abas
        abas={[
          { id: 'ABERTA', rotulo: 'Abertas' },
          { id: 'RESOLVIDA', rotulo: 'Resolvidas' },
        ]}
        ativa={status}
        aoMudar={(s) => definir({ status: s === 'RESOLVIDA' ? 'RESOLVIDA' : '' })}
      />
      <div className={gestao || celular ? 'mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 max-sm:[&>:first-child]:col-span-2' : 'mb-4 grid gap-3 sm:grid-cols-3 md:max-w-2xl'}>
        <CartaoIndicador rotulo="Críticas" valor={g.CRITICA ?? 0} cor="vermelho" ativo={f.gravidade === 'CRITICA'} aoClicar={() => definir({ gravidade: f.gravidade === 'CRITICA' ? '' : 'CRITICA' })} />
        <CartaoIndicador rotulo="Atenção" valor={g.ATENCAO ?? 0} cor="ambar" ativo={f.gravidade === 'ATENCAO'} aoClicar={() => definir({ gravidade: f.gravidade === 'ATENCAO' ? '' : 'ATENCAO' })} />
        <CartaoIndicador rotulo="Informativas" valor={g.INFORMATIVA ?? 0} cor="azul" ativo={f.gravidade === 'INFORMATIVA'} aoClicar={() => definir({ gravidade: f.gravidade === 'INFORMATIVA' ? '' : 'INFORMATIVA' })} />
      </div>
      {celular && folha}
      {celular && <FiltrosEmUso filtros={filtrosEmUso} limparTodos={() => definir({ tipo: '', competencia: '', responsavelId: '', minhaCarteira: '' })} />}
      {gestao && !celular && (
        <PainelFiltros
          ativos={(f.competencia ? 1 : 0) + (minhaCarteira ? 1 : 0)}
          className="mb-3"
          sempreRecolhivel
          chaveArmazenamento="gcf:divergencias:filtros"
          rotulo="Mais filtros"
          botaoDepois
          aoLadoDoBotao={
            <>
              <div className="w-full sm:w-72">{campoBusca}</div>
              <div className="min-w-32 flex-1 sm:max-w-60">{seletorTipo}</div>
              <div className="min-w-32 flex-1 sm:max-w-56">{seletorResponsavel}</div>
            </>
          }
        >
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="w-full sm:w-56">{seletorCompetencia}</div>
            <Checkbox rotulo="Somente minha carteira" checked={minhaCarteira} onChange={(e) => definir({ minhaCarteira: e.target.checked ? 'true' : 'false' })} />
          </div>
        </PainelFiltros>
      )}
      {!gestao && !celular && (
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {campoBusca}
          {seletorTipo}
          {seletorResponsavel}
          {seletorCompetencia}
          <div className="flex items-center gap-3">
            {veTudo && <Checkbox rotulo="Somente minha carteira" checked={minhaCarteira} onChange={(e) => definir({ minhaCarteira: e.target.checked ? 'true' : 'false' })} />}
            {isFetching && <span className="text-xs text-texto-terciario">atualizando...</span>}
          </div>
        </div>
      )}
      <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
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
                    {status === 'ABERTA' && <th />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {data!.itens.map((d) => {
                    // Linha resumida: a descrição e os detalhes aparecem ao abrir (clique na linha ou na seta)
                    const aberta = abertas.has(d.id);
                    const idDetalhes = `divergencia-detalhes-${d.id}`;
                    return (
                      <tr
                        key={d.id}
                        className="cursor-pointer"
                        data-testid="divergencia-linha"
                        onClick={(e) => {
                          // Botões, links e campos da própria linha (Resolver, empresa, a seta) não alternam por aqui
                          if ((e.target as HTMLElement).closest('a, button, input, select, textarea, label')) return;
                          alternar(d.id);
                        }}
                      >
                        <td>
                          <BadgeGravidade gravidade={d.gravidade} />
                        </td>
                        <td>
                          <Link to={`/interno/rotinas/${d.rotina.id}`} className="link">
                            {d.empresa.razaoSocial}
                          </Link>
                          <p className="dado-empresa break-words">
                            {d.rotina.nome} · {d.rotina.competencia} · <span className="dado-empresa">{formatarCnpj(d.empresa.cnpj)}</span>
                          </p>
                        </td>
                        <td className="text-sm">{d.responsavel?.nome ?? <span className="text-texto-terciario">—</span>}</td>
                        <td className="max-w-md">
                          <button
                            type="button"
                            className="-ml-1 inline-flex min-h-11 items-center gap-1 rounded-lg px-1 text-left text-sm font-medium text-texto hover:text-destaque"
                            aria-expanded={aberta}
                            aria-controls={aberta ? idDetalhes : undefined}
                            onClick={() => alternar(d.id)}
                            data-testid="divergencia-expandir"
                          >
                            {aberta ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />}
                            <span>{rotuloTipoDivergencia(d.tipo)}</span>
                            <span className="sr-only">{aberta ? ' (ocultar detalhes)' : ' (mostrar detalhes)'}</span>
                          </button>
                          {aberta && (
                            <div id={idDetalhes} className="mt-1 space-y-1 text-sm" data-testid="divergencia-detalhes">
                              <p className="break-words text-texto-secundario">{d.mensagem}</p>
                              <p className="text-texto-secundario">Aberta em {formatarDataHora(d.abertaEm)}</p>
                              {status === 'RESOLVIDA' && (
                                <>
                                  <p className="font-medium text-texto">
                                    {d.resolucao === 'AUTOMATICA' ? 'Resolvida automaticamente' : `Resolvida por ${d.resolvidaPor ?? '—'}`}
                                    {d.resolvidaEm && <span className="font-normal text-texto-secundario"> em {formatarDataHora(d.resolvidaEm)}</span>}
                                  </p>
                                  {d.resolucao === 'MANUAL' && d.conclusao && <p className="break-words text-texto">“{d.conclusao}”</p>}
                                </>
                              )}
                            </div>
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
                    );
                  })}
                </tbody>
              </table>
            </TabelaResponsiva>
            <Paginacao pagina={pagina} porPagina={porPagina} total={data!.total} aoMudar={setPagina} />
          </>
        )}
      </div>
      {resolver && <ModalResolverDivergencia divergencia={resolver} aoFechar={() => setResolver(null)} aoConcluir={() => refetch()} />}
    </>
  );
}
