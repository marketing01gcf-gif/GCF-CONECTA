import { Link, useParams, useSearchParams } from 'react-router-dom';
import { BellDot, ChevronRight, CircleAlert, ListChecks } from 'lucide-react';
import { textoDocumentosNovos } from '@shared/dominio';
import { contarRotinasPorFiltro, guiasParaPagar, outrosDocumentosPendentes, proximosPrazos, rotinasDoFiltro } from '@shared/inicioCliente';
import { useAuth } from '../../auth/AuthContext';
import { lerCompetencia, urlGuiasDocumentos, urlGuiasParaPagar, urlProximosPrazos, urlRotinasCliente, useDashboardCliente } from '../../lib/inicioCliente';
import { linkEnviarDocumentos } from '../../lib/linkDocumentos';
import type { Dashboard } from '../../lib/tiposRotinas';
import { Botao, CabecalhoPagina, Carregando, cx, EstadoErro, EstadoVazio } from '../../components/ui';
import { SubtituloEmpresaCliente } from '../../components/empresaCliente';
import { CartaoIndicador, type CorIndicador } from '../../components/indicador';
import { ItemDependeDeVoce, useConfirmarRecebimento } from '../../components/cliente/CartaoRotinaCliente';

/** Quantas rotinas do "Depende de você" aparecem no Início (as primeiras da MESMA lista da tela Rotinas). */
const MAXIMO_DEPENDE = 3;

/** Competência do Início e da lista de rotinas (a lista é a mesma nas duas telas). */
export function SeletorCompetenciaCliente({ painel, aoMudar }: { painel: Dashboard; aoMudar: (chave: string) => void }) {
  if (painel.competencias.length === 0) return null;
  return (
    <label className="flex items-center gap-2 text-sm text-texto-secundario">
      Competência
      <select className="campo-input w-32" value={painel.competencia?.chave ?? ''} onChange={(e) => aoMudar(e.target.value)}>
        {!painel.competencia && <option value="">Escolha</option>}
        {painel.competencias.map((c) => (
          <option key={c.chave} value={c.chave}>
            {c.rotulo}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Sem rotina para mostrar: a empresa ainda não tem nenhuma, ou a competência do endereço não existe. */
export function SemRotinas({ painel }: { painel: Dashboard }) {
  const temOutras = painel.competencias.length > 0;
  return (
    <div className="sombra-suave rounded-2xl border border-borda bg-bloco">
      <EstadoVazio
        icone={<ListChecks className="h-10 w-10" />}
        titulo={temOutras ? 'Nenhuma rotina nesta competência' : 'Ainda não há rotinas para esta empresa'}
        descricao={temOutras ? 'Escolha outra competência acima.' : 'Assim que o escritório programar as rotinas da competência, elas aparecerão aqui.'}
      />
    </div>
  );
}

export function EmpresaSemAcesso() {
  return (
    <EstadoVazio
      titulo="Empresa não encontrada"
      descricao="Você não tem acesso a esta empresa ou o acesso foi revogado."
      acao={
        <Link to="/">
          <Botao>Voltar</Botao>
        </Link>
      }
    />
  );
}

interface Cartao {
  testid: string;
  para: string;
  rotulo: string;
  valor: number;
  apoio: string;
  cor: CorIndicador;
}

/**
 * Início do cliente (D400): cartões que levam às listas completas — "Depende de você" e "Em dia" (Rotinas, nesta
 * competência), "Guias para pagar" (Documentos, todas as competências) e "Próximos prazos" (Calendário, 30 dias) —, mais
 * as primeiras rotinas do "Depende de você". Cada número sai da função que monta a lista de destino
 * (shared/inicioCliente.ts), por isso batem. As listas longas ficam nas telas próprias.
 */
export function InicioCliente() {
  const { empresaId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { sessao } = useAuth();
  const empresa = sessao?.empresas.find((e) => e.id === empresaId);
  const { data, isLoading, error, refetch } = useDashboardCliente(empresaId, lerCompetencia(params.get('competencia')));
  const confirmar = useConfirmarRecebimento(empresaId);

  if (!empresa) return <EmpresaSemAcesso />;
  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;

  const veEntregas = empresa.capacidades.includes('entrega.visualizar');
  // Bloco 8.6 — documentos novos (todas as competências), só para quem vê entregas
  const novos = veEntregas ? (data.resumo.documentosNovos ?? 0) : 0;
  const comp = data.competencia;

  const contagem = contarRotinasPorFiltro(data.rotinas);
  const dependentes = rotinasDoFiltro(data.rotinas, 'depende');
  const outros = outrosDocumentosPendentes(data);
  const guias = guiasParaPagar(data);
  const prazos = proximosPrazos(data.painel);

  // O apoio diz o escopo de cada número: os cartões têm escopos diferentes e não se somam
  const cartoes: Cartao[] = [
    { testid: 'inicio-cartao-depende', para: urlRotinasCliente(empresaId, 'depende', comp?.chave), rotulo: 'Depende de você', valor: contagem.depende, apoio: `Em ${comp?.rotulo}`, cor: 'ambar' },
  ];
  if (veEntregas)
    cartoes.push({
      testid: 'inicio-cartao-guias',
      para: urlGuiasParaPagar(empresaId),
      rotulo: 'Guias para pagar',
      valor: guias.total,
      apoio: guias.vencidas > 0 ? `${guias.vencidas} ${guias.vencidas === 1 ? 'vencida' : 'vencidas'}` : 'Todos os meses',
      cor: guias.vencidas > 0 ? 'vermelho' : 'azul',
    });
  if (empresa.capacidades.includes('calendario.visualizar'))
    cartoes.push({
      testid: 'inicio-cartao-prazos',
      para: urlProximosPrazos(empresaId),
      rotulo: 'Próximos prazos',
      valor: prazos.total,
      apoio: prazos.vencidos > 0 ? `${prazos.vencidos} ${prazos.vencidos === 1 ? 'vencido' : 'vencidos'}` : 'Em 30 dias',
      cor: prazos.vencidos > 0 ? 'vermelho' : 'indigo',
    });
  cartoes.push({ testid: 'inicio-cartao-em-dia', para: urlRotinasCliente(empresaId, 'em-dia', comp?.chave), rotulo: 'Em dia', valor: contagem['em-dia'], apoio: `Em ${comp?.rotulo}`, cor: 'verde' });

  return (
    <>
      <CabecalhoPagina
        titulo="Meu Acompanhamento Fiscal"
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
        acoes={
          <>
            {novos > 0 && (
              <Link
                to={urlGuiasDocumentos(empresaId)}
                className="inline-flex items-center gap-1.5 rounded-md border border-info-borda bg-info-fundo px-3 py-1 text-sm font-medium text-info hover:underline max-md:min-h-11"
                data-testid="contador-documentos-novos"
                title="Documentos disponibilizados pelo escritório que você ainda não abriu"
              >
                <BellDot className="h-4 w-4" aria-hidden /> {textoDocumentosNovos(novos)}
              </Link>
            )}
            <SeletorCompetenciaCliente painel={data} aoMudar={(competencia) => setParams({ competencia })} />
          </>
        }
      />

      {!comp ? (
        <SemRotinas painel={data} />
      ) : (
        <>
          {/* 2 por linha até o tablet, uma linha só no computador; com 3 cartões (quem não vê guias), o último ocupa a linha no celular */}
          <div className={cx('mb-5 grid grid-cols-2 gap-3', cartoes.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3')} data-testid="inicio-cartoes">
            {cartoes.map((c, i) => (
              <div key={c.testid} className={cx('min-w-0', cartoes.length % 2 === 1 && i === cartoes.length - 1 && 'max-lg:col-span-2')}>
                <CartaoIndicador {...c} />
              </div>
            ))}
          </div>

          <section className={cx('sombra-suave rounded-2xl border bg-bloco', dependentes.length > 0 ? 'border-atencao-borda' : 'border-borda')} data-testid="inicio-depende" aria-labelledby="titulo-inicio-depende">
            <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-borda px-4 py-3">
              <h2 id="titulo-inicio-depende" className="titulo-secao flex items-center gap-2">
                <CircleAlert className={cx('h-5 w-5', dependentes.length > 0 ? 'text-atencao' : 'text-detalhe')} aria-hidden /> Depende de você
              </h2>
              <span className="text-xs text-texto-secundario">Competência {comp.rotulo}</span>
            </header>
            {dependentes.length === 0 ? (
              <p className="px-4 py-5 text-sm text-texto-secundario" data-testid="inicio-depende-vazio">
                Nada depende de você nesta competência.
              </p>
            ) : (
              <ul className="divide-y divide-borda">
                {dependentes.slice(0, MAXIMO_DEPENDE).map((r) => (
                  <ItemDependeDeVoce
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
            {outros > 0 && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-borda bg-atencao-fundo px-4 py-3 text-sm text-atencao" data-testid="inicio-outros-documentos">
                {outros === 1 ? 'Também há 1 documento para enviar, opcional ou de outra competência.' : `Também há ${outros} documentos para enviar, opcionais ou de outras competências.`}
                <Link to={linkEnviarDocumentos(empresaId, data.painel?.pendencias?.competencia)} className="inline-flex items-center link">
                  Ver pedidos
                </Link>
              </p>
            )}
            <Link
              to={dependentes.length > 0 ? urlRotinasCliente(empresaId, 'depende', comp.chave) : urlRotinasCliente(empresaId, 'todas', comp.chave)}
              className="flex min-h-11 items-center justify-center gap-1 border-t border-borda px-4 py-2 text-sm link"
              data-testid="inicio-ver-todos"
            >
              {dependentes.length > 0 ? `Ver todos (${dependentes.length})` : `Ver as rotinas de ${comp.rotulo} (${contagem.todas})`} <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </section>
        </>
      )}
    </>
  );
}
