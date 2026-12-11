import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ListChecks } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { Botao, CabecalhoPagina, Carregando, cx, EstadoErro, EstadoVazio } from '../../components/ui';
import { SubtituloEmpresaCliente } from '../../components/empresaCliente';
import { CartaoRotinaCliente, useConfirmarRecebimento } from '../../components/cliente/CartaoRotinaCliente';
import {
  contarRotinasPorFiltro,
  FILTROS_ROTINAS_CLIENTE,
  FILTROS_ROTINAS_ETAPA,
  FILTROS_ROTINAS_RECORTE,
  lerCompetencia,
  lerFiltroRotinas,
  rotinasDoFiltro,
  useDashboardCliente,
  type FiltroRotinasCliente,
} from '../../lib/filtrosInicioCliente';

/**
 * Rotinas da empresa na visão do cliente (/empresas/:empresaId/rotinas?competencia=AAAA-MM&filtro=…): a lista que saiu
 * do Início. Mesma consulta e mesma chave de cache do Início; os números dos filtros e a lista saem das MESMAS funções
 * (lib/filtrosInicioCliente), por isso batem com os cartões "Depende de você" e "Em dia / concluídas".
 */
export function RotinasCliente() {
  const { empresaId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const competencia = lerCompetencia(params.get('competencia'));
  const filtro = lerFiltroRotinas(params.get('filtro'));
  const { sessao } = useAuth();
  const empresa = sessao?.empresas.find((e) => e.id === empresaId);
  const podeEnviarDocumentos = !!empresa?.capacidades.includes('documento.enviar');
  const { data, isLoading, error, refetch } = useDashboardCliente(empresaId, competencia);
  const confirmar = useConfirmarRecebimento(empresaId);

  // Trocar o filtro não cria histórico (o "voltar" do navegador leva de volta a quem abriu a lista);
  // trocar a competência mantém o filtro escolhido
  const mudarFiltro = (f: FiltroRotinasCliente) =>
    setParams(
      (atual) => {
        const p = new URLSearchParams(atual);
        if (f === 'todas') p.delete('filtro');
        else p.set('filtro', f);
        return p;
      },
      { replace: true },
    );
  const mudarCompetencia = (chave: string) =>
    setParams((atual) => {
      const p = new URLSearchParams(atual);
      p.set('competencia', chave);
      return p;
    });

  if (!empresa) return <EstadoVazio titulo="Empresa não encontrada" descricao="Você não tem acesso a esta empresa ou o acesso foi revogado." acao={<Link to="/"><Botao>Voltar</Botao></Link>} />;
  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;

  const comp = data.competencia;
  const contagem = contarRotinasPorFiltro(data.rotinas);
  const lista = rotinasDoFiltro(data.rotinas, filtro);
  const definicao = FILTROS_ROTINAS_CLIENTE[filtro];

  return (
    <>
      <CabecalhoPagina
        titulo="Rotinas"
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
        acoes={
          data.competencias.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-texto-secundario">
              Competência
              <select className="campo-input w-32" value={comp?.chave ?? ''} onChange={(e) => mudarCompetencia(e.target.value)}>
                {!comp && <option value="">Escolha</option>}
                {data.competencias.map((c) => (
                  <option key={c.chave} value={c.chave}>
                    {c.rotulo}
                  </option>
                ))}
              </select>
            </label>
          )
        }
      />

      {!comp ? (
        <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
          {data.competencias.length > 0 ? (
            <EstadoVazio icone={<ListChecks className="h-10 w-10" />} titulo="Nenhuma rotina nesta competência" descricao="Nada por aqui — escolha outra competência acima." />
          ) : (
            <EstadoVazio icone={<ListChecks className="h-10 w-10" />} titulo="Ainda não há rotinas para esta empresa" descricao="Assim que o escritório programar as rotinas da competência, elas aparecerão aqui." />
          )}
        </div>
      ) : (
        <>
          <div className="mb-5 space-y-2" data-testid="filtros-rotinas">
            <GrupoFiltros titulo="Mostrar" chaves={FILTROS_ROTINAS_RECORTE} ativo={filtro} contagem={contagem} aoEscolher={mudarFiltro} />
            <GrupoFiltros titulo="Por etapa" chaves={FILTROS_ROTINAS_ETAPA} ativo={filtro} contagem={contagem} aoEscolher={mudarFiltro} />
          </div>

          <div className="mb-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h2 className="font-semibold text-texto">
                {definicao.titulo} <span className="font-normal text-texto-secundario">· competência {comp.rotulo}</span>
              </h2>
              <p className="text-sm text-texto-secundario" aria-live="polite" data-testid="rotinas-cliente-total">
                {lista.length} {lista.length === 1 ? 'rotina' : 'rotinas'}
              </p>
            </div>
            <p className="mt-0.5 text-sm text-texto-secundario">{definicao.descricao}</p>
          </div>

          {lista.length === 0 ? (
            <div className="sombra-suave rounded-2xl border border-borda bg-superficie" data-testid="rotinas-cliente-vazio">
              <EstadoVazio
                icone={<ListChecks className="h-10 w-10" />}
                titulo="Nenhuma rotina neste filtro"
                descricao={definicao.vazio}
                acao={
                  filtro !== 'todas' && contagem.todas > 0 ? (
                    <Botao variante="secundario" onClick={() => mudarFiltro('todas')}>
                      Ver todas as rotinas ({contagem.todas})
                    </Botao>
                  ) : undefined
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
                  podeEnviarDocumentos={podeEnviarDocumentos}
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

/** Uma linha de filtros (botões que quebram de linha: nada de rolagem lateral a 360 px), cada um com a contagem dele. */
function GrupoFiltros({
  titulo,
  chaves,
  ativo,
  contagem,
  aoEscolher,
}: {
  titulo: string;
  chaves: readonly FiltroRotinasCliente[];
  ativo: FiltroRotinasCliente;
  contagem: Record<FiltroRotinasCliente, number>;
  aoEscolher: (f: FiltroRotinasCliente) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={titulo}>
      <span className="w-full text-xs font-semibold tracking-wide text-texto-secundario uppercase sm:w-24 sm:shrink-0" aria-hidden>
        {titulo}
      </span>
      {chaves.map((c) => {
        const selecionado = c === ativo;
        return (
          <button
            key={c}
            type="button"
            aria-pressed={selecionado}
            onClick={() => aoEscolher(c)}
            data-testid={`filtro-rotinas-${c}`}
            className={cx(
              'inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors duration-150',
              selecionado ? 'border-destaque bg-destaque-suave text-destaque' : 'border-borda bg-superficie text-texto-secundario hover:border-borda-forte hover:text-texto',
            )}
          >
            {FILTROS_ROTINAS_CLIENTE[c].rotulo}
            <span
              className={cx('min-w-6 rounded-full px-1.5 text-center text-xs font-semibold tabular-nums', selecionado ? 'bg-superficie text-destaque' : 'bg-superficie-elevada text-texto')}
              data-testid="filtro-rotinas-numero"
            >
              {contagem[c]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
