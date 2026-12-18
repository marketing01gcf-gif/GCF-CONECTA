import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ListChecks } from 'lucide-react';
import { contarRotinasPorFiltro, FILTROS_GERAIS, FILTROS_POR_PASSO, FILTROS_ROTINAS_CLIENTE, lerFiltroRotinas, rotinasDoFiltro, type FiltroRotinasCliente } from '@shared/inicioCliente';
import { useAuth } from '../../auth/AuthContext';
import { lerCompetencia, urlInicioCliente, useDashboardCliente } from '../../lib/inicioCliente';
import { Botao, CabecalhoPagina, Carregando, cx, EstadoErro, EstadoVazio } from '../../components/ui';
import { SubtituloEmpresaCliente } from '../../components/empresaCliente';
import { CartaoRotinaCliente, useConfirmarRecebimento } from '../../components/cliente/CartaoRotinaCliente';
import { EmpresaSemAcesso, SeletorCompetenciaCliente, SemRotinas } from './InicioCliente';

const GRUPOS_FILTRO: { titulo: string; filtros: readonly FiltroRotinasCliente[] }[] = [
  { titulo: 'Mostrar', filtros: FILTROS_GERAIS },
  { titulo: 'Por passo', filtros: FILTROS_POR_PASSO },
];

/**
 * Rotinas da empresa na visão do cliente (/empresas/:empresaId/rotinas?competencia=AAAA-MM&filtro=…): a lista que saiu do
 * Início (D400). Mesma consulta e mesmas funções dos cartões, por isso os números batem.
 */
export function RotinasCliente() {
  const { empresaId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const filtro = lerFiltroRotinas(params.get('filtro'));
  const { sessao } = useAuth();
  const empresa = sessao?.empresas.find((e) => e.id === empresaId);
  const { data, isLoading, error, refetch } = useDashboardCliente(empresaId, lerCompetencia(params.get('competencia')));
  const confirmar = useConfirmarRecebimento(empresaId);

  // Trocar o filtro não cria histórico: o "voltar" do aparelho leva a quem abriu a lista
  const mudarFiltro = (f: FiltroRotinasCliente) =>
    setParams(
      (atual) => {
        if (f === 'todas') atual.delete('filtro');
        else atual.set('filtro', f);
        return atual;
      },
      { replace: true },
    );
  const mudarCompetencia = (chave: string) =>
    setParams((atual) => {
      atual.set('competencia', chave);
      return atual;
    });

  if (!empresa) return <EmpresaSemAcesso />;
  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;

  const contagem = contarRotinasPorFiltro(data.rotinas);
  const lista = rotinasDoFiltro(data.rotinas, filtro);
  const definicao = FILTROS_ROTINAS_CLIENTE[filtro];

  return (
    <>
      <CabecalhoPagina
        voltar={
          <Link to={urlInicioCliente(empresaId, data.competencia?.chave)} className="inline-flex items-center gap-1 text-sm link">
            <ArrowLeft className="h-4 w-4" aria-hidden /> Meu acompanhamento
          </Link>
        }
        titulo="Rotinas"
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
        acoes={<SeletorCompetenciaCliente painel={data} aoMudar={mudarCompetencia} />}
      />

      {!data.competencia ? (
        <SemRotinas painel={data} />
      ) : (
        <>
          {/* No celular, uma lista de escolha; do tablet em diante, botões com a quantidade de cada recorte */}
          <label className="mb-4 block md:hidden">
            <span className="mb-1 block text-sm font-medium text-texto">Mostrar</span>
            <select className="campo-input" value={filtro} onChange={(e) => mudarFiltro(e.target.value as FiltroRotinasCliente)} data-testid="filtro-rotinas-celular">
              {GRUPOS_FILTRO.map((g) => (
                <optgroup key={g.titulo} label={g.titulo}>
                  {g.filtros.map((f) => (
                    <option key={f} value={f}>
                      {FILTROS_ROTINAS_CLIENTE[f].rotulo} ({contagem[f]})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <div className="mb-5 space-y-2 max-md:hidden" data-testid="filtros-rotinas">
            {GRUPOS_FILTRO.map((g) => (
              <div key={g.titulo} className="flex flex-wrap items-center gap-2" role="group" aria-label={g.titulo}>
                <span className="rotulo w-20 shrink-0" aria-hidden>
                  {g.titulo}
                </span>
                {g.filtros.map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={f === filtro}
                    onClick={() => mudarFiltro(f)}
                    data-testid={`filtro-rotinas-${f}`}
                    className={cx(
                      'inline-flex min-h-9 items-center gap-2 rounded-full border px-3 py-1 text-sm font-medium transition-colors duration-150',
                      f === filtro ? 'border-destaque bg-destaque-suave text-destaque' : 'border-borda bg-superficie text-texto-secundario hover:border-borda-forte hover:text-texto',
                    )}
                  >
                    {FILTROS_ROTINAS_CLIENTE[f].rotulo}
                    <span className="font-semibold tabular-nums" data-testid="filtro-rotinas-numero">
                      {contagem[f]}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>

          <div className="mb-3">
            <h2 className="titulo-secao" data-testid="rotinas-cliente-titulo">
              {definicao.rotulo} ({lista.length}) <span className="text-sm font-normal text-texto-secundario">· competência {data.competencia.rotulo}</span>
            </h2>
            <p className="mt-0.5 text-sm text-texto-secundario">{definicao.descricao}</p>
          </div>

          {lista.length === 0 ? (
            <div className="sombra-suave rounded-2xl border border-borda bg-bloco" data-testid="rotinas-cliente-vazio">
              <EstadoVazio
                icone={<ListChecks className="h-10 w-10" />}
                titulo="Nenhuma rotina neste filtro"
                descricao={definicao.vazio}
                acao={
                  filtro !== 'todas' && (
                    <Botao variante="secundario" onClick={() => mudarFiltro('todas')}>
                      Ver todas ({contagem.todas})
                    </Botao>
                  )
                }
              />
            </div>
          ) : (
            <ul className="space-y-3" data-testid="rotinas-cliente">
              {lista.map((r) => (
                <CartaoRotinaCliente
                  key={r.id}
                  r={r}
                  empresaId={empresaId}
                  podeEnviarDocumentos={empresa.capacidades.includes('documento.enviar')}
                  confirmando={confirmar.isPending && confirmar.variables === r.id}
                  aoConfirmar={() => confirmar.mutate(r.id)}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
