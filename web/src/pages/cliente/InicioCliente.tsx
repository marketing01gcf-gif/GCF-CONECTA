import { Link, useParams, useSearchParams } from 'react-router-dom';
import { BellDot, ChevronRight, CircleCheck, ListChecks } from 'lucide-react';
import { textoDocumentosNovos } from '@shared/dominio';
import { contarRotinasPorFiltro, dependeDeVoce, guiasParaPagar, proximosPrazos } from '@shared/inicioCliente';
import { useAuth } from '../../auth/AuthContext';
import { lerCompetencia, urlGuiasDocumentos, urlGuiasParaPagar, urlProximosPrazos, urlRotinasCliente, useDashboardCliente } from '../../lib/inicioCliente';
import type { Dashboard } from '../../lib/tiposRotinas';
import { Botao, CabecalhoPagina, Carregando, EstadoErro, EstadoVazio } from '../../components/ui';
import { SubtituloEmpresaCliente } from '../../components/empresaCliente';
import { CartaoIndicador, type CorIndicador } from '../../components/indicador';
import { DocumentosPedidos } from '../../components/cliente/documentosPedidos';

/** Competência da lista de rotinas. */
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

/** D526 — sobe conforme a equipe marca os passos da empresa em Minhas atividades. */
function AndamentoDoMes({ andamento, mes }: { andamento: NonNullable<Dashboard['andamento']>; mes: string }) {
  const { percentual, frase } = andamento;
  return (
    <section className="sombra-suave rounded-2xl border border-borda bg-bloco px-4 py-3.5" aria-labelledby="titulo-andamento" data-testid="andamento-do-mes">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="titulo-andamento" className="font-medium text-texto">
          Andamento de {mes}
        </h2>
        <span className="text-lg font-semibold text-texto tabular-nums" data-testid="andamento-percentual">
          {percentual}%
        </span>
      </div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-borda" role="progressbar" aria-labelledby="titulo-andamento" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentual} aria-valuetext={`${percentual}%: ${frase}`}>
        <div className={`h-full rounded-full transition-[width] duration-700 motion-reduce:transition-none ${percentual === 100 ? 'bg-sucesso-solido' : 'bg-foco'}`} style={{ width: `${percentual}%` }} />
      </div>
      <p className="mt-2 text-sm text-texto-secundario">{frase}</p>
    </section>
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
 * Início do cliente (D524): o aviso dos documentos que a equipe pediu e um resumo em cartões. Cada
 * número sai da função que monta a lista de destino (shared/inicioCliente.ts), por isso batem. As guias ficam em Documentos.
 */
export function InicioCliente() {
  const { empresaId = '' } = useParams();
  const [params] = useSearchParams();
  const { sessao } = useAuth();
  const empresa = sessao?.empresas.find((e) => e.id === empresaId);
  const { data, isLoading, error, refetch } = useDashboardCliente(empresaId, lerCompetencia(params.get('competencia')));

  if (!empresa) return <EmpresaSemAcesso />;
  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;

  const caps = empresa.capacidades;
  const veEntregas = caps.includes('entrega.visualizar');
  const vePedidos = caps.includes('documento.visualizar');
  // Bloco 8.6 — documentos novos (todas as competências), só para quem vê entregas
  const novos = veEntregas ? (data.resumo.documentosNovos ?? 0) : 0;
  const comp = data.competencia;
  const contagem = contarRotinasPorFiltro(data.rotinas);
  const guias = guiasParaPagar(data);
  const prazos = proximosPrazos(data.painel);
  const paraConfirmar = data.rotinas.filter((r) => dependeDeVoce(r) && r.etapaCliente.etapa === 'GUIA_DISPONIVEL').length;

  // O apoio diz o escopo de cada número: os cartões têm escopos diferentes e não se somam
  const cartoes: Cartao[] = [];
  if (veEntregas)
    cartoes.push({
      testid: 'inicio-cartao-guias',
      para: urlGuiasParaPagar(empresaId),
      rotulo: 'Guias para pagar',
      valor: guias.total,
      apoio: guias.vencidas > 0 ? `${guias.vencidas} ${guias.vencidas === 1 ? 'vencida, aguarde a nova' : 'vencidas, aguarde as novas'}` : 'Todos os meses',
      cor: guias.vencidas > 0 ? 'vermelho' : 'azul',
    });
  if (caps.includes('calendario.visualizar'))
    cartoes.push({
      testid: 'inicio-cartao-prazos',
      para: urlProximosPrazos(empresaId),
      rotulo: 'Próximos prazos',
      valor: prazos.total,
      apoio: prazos.vencidos > 0 ? `${prazos.vencidos} ${prazos.vencidos === 1 ? 'vencido' : 'vencidos'}` : 'Em 30 dias',
      cor: prazos.vencidos > 0 ? 'vermelho' : 'indigo',
    });
  if (comp) cartoes.push({ testid: 'inicio-cartao-em-dia', para: urlRotinasCliente(empresaId, 'em-dia', comp.chave), rotulo: 'Em dia', valor: contagem['em-dia'], apoio: `De ${contagem.todas} rotinas em ${comp.rotulo}`, cor: 'verde' });

  return (
    <>
      <CabecalhoPagina
        titulo="Meu Acompanhamento Fiscal"
        subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
        acoes={
          novos > 0 && (
            <Link
              to={urlGuiasDocumentos(empresaId)}
              className="inline-flex items-center gap-1.5 rounded-full border border-info-borda bg-info-fundo px-3 py-1 text-sm font-medium text-info hover:underline max-md:min-h-11"
              data-testid="contador-documentos-novos"
              title="Documentos disponibilizados pelo escritório que você ainda não abriu"
            >
              <BellDot className="h-4 w-4" aria-hidden /> {textoDocumentosNovos(novos)}
            </Link>
          )
        }
      />

      {!comp ? (
        <SemRotinas painel={data} />
      ) : (
        <div className="space-y-4">
          {vePedidos && <DocumentosPedidos empresaId={empresaId} podeEnviar={caps.includes('documento.enviar')} />}

          {data.andamento && <AndamentoDoMes andamento={data.andamento} mes={comp.rotulo} />}

          {/* 2 por linha até o tablet, uma linha só no computador; com 3, o último ocupa a linha no celular */}
          <div className={`grid grid-cols-2 gap-3 ${cartoes.length === 3 ? 'lg:grid-cols-3' : ''}`} data-testid="inicio-cartoes">
            {cartoes.map((c, i) => (
              <div key={c.testid} className={cartoes.length % 2 === 1 && i === cartoes.length - 1 ? 'min-w-0 max-lg:col-span-2' : 'min-w-0'}>
                <CartaoIndicador {...c} />
              </div>
            ))}
          </div>

          {paraConfirmar > 0 && (
            <Link to={urlRotinasCliente(empresaId, 'GUIA_DISPONIVEL', comp.chave)} className="sombra-suave flex min-h-12 items-center gap-3 rounded-2xl border border-borda bg-bloco px-4 py-3 text-sm text-texto hover:bg-superficie-elevada" data-testid="inicio-confirmar">
              <CircleCheck className="h-5 w-5 shrink-0 text-destaque" aria-hidden />
              <span className="flex-1">
                Confirme que recebeu {paraConfirmar === 1 ? 'a guia de 1 rotina' : `as guias de ${paraConfirmar} rotinas`} de {comp.rotulo}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-detalhe" aria-hidden />
            </Link>
          )}

          <Link to={urlRotinasCliente(empresaId, 'todas', comp.chave)} className="flex min-h-11 items-center justify-center gap-1 text-sm link" data-testid="inicio-ver-todos">
            Ver as rotinas de {comp.rotulo} ({contagem.todas}) <ChevronRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      )}
    </>
  );
}
