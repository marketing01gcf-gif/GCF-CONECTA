import type { ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { BellDot, CalendarClock, CheckCircle2, ChevronRight, CircleAlert, ListChecks, Wallet } from 'lucide-react';
import { textoDocumentosNovos } from '@shared/dominio';
import { useAuth } from '../../auth/AuthContext';
import { Botao, CabecalhoPagina, Carregando, cx, EstadoErro, EstadoVazio } from '../../components/ui';
import { SubtituloEmpresaCliente } from '../../components/empresaCliente';
import { ItemDependeDeVoce, useConfirmarRecebimento } from '../../components/cliente/CartaoRotinaCliente';
import {
  contarRotinasPorFiltro,
  guiasParaPagar,
  lerCompetencia,
  proximosPrazos,
  rotinasDoFiltro,
  urlGuiasDocumentos,
  urlGuiasParaPagar,
  urlProximosPrazos,
  urlRotinasCliente,
  useDashboardCliente,
} from '../../lib/filtrosInicioCliente';

/** Cores dos cartões: as do Início de hoje (CORES_CARTAO do Dashboard.tsx), só tokens já validados no `npm run contraste`. */
const CORES_CARTAO = {
  verde: 'text-sucesso bg-sucesso-fundo ring-sucesso-borda',
  indigo: 'text-andamento bg-andamento-fundo ring-andamento-borda',
  ambar: 'text-atencao bg-atencao-fundo ring-atencao-borda',
  vermelho: 'text-perigo bg-perigo-fundo ring-perigo-borda',
  azul: 'text-info bg-info-fundo ring-info-borda',
} as const;

/** A partir de lg, uma coluna por cartão (4; 3 para quem não vê guias). Abaixo disso, 2 por linha. */
const COLUNAS_LG: Record<number, string> = { 1: 'lg:grid-cols-1', 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4' };

/** Quantos itens do "Depende de você" aparecem no Início (os primeiros da MESMA lista da tela Rotinas). */
const MAXIMO_DEPENDE = 3;

const textoVencidas = (n: number) => `${n} ${n === 1 ? 'vencida' : 'vencidas'}`;
const textoVencidos = (n: number) => `${n} ${n === 1 ? 'vencido' : 'vencidos'}`;

interface DadosCartao {
  testid: string;
  para: string;
  rotulo: string;
  valor: number;
  /** Escopo do número, em poucas palavras (os cartões têm escopos diferentes e não se somam) */
  legenda: string;
  sublinha?: string;
  icone: ReactNode;
  cor: keyof typeof CORES_CARTAO;
}

/**
 * Início do cliente (substitui o Dashboard): a empresa, a competência e 4 cartões que levam às listas completas —
 * "Depende de você" e "Em dia / concluídas" (tela Rotinas, nesta competência), "Guias para pagar" (Documentos › Guias,
 * todas as competências) e "Próximos prazos" (Calendário, 30 dias) —, mais os 3 primeiros do "Depende de você".
 * Mesma consulta e mesma chave de cache do Início antigo; cada número sai da mesma função que monta a lista de destino
 * (lib/filtrosInicioCliente), por isso batem. As listas longas ficam nas telas próprias.
 */
export function InicioCliente() {
  const { empresaId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const competencia = lerCompetencia(params.get('competencia'));
  const { sessao } = useAuth();
  const empresa = sessao?.empresas.find((e) => e.id === empresaId);
  const { data, isLoading, error, refetch } = useDashboardCliente(empresaId, competencia);
  const confirmar = useConfirmarRecebimento(empresaId);

  if (!empresa) return <EstadoVazio titulo="Empresa não encontrada" descricao="Você não tem acesso a esta empresa ou o acesso foi revogado." acao={<Link to="/"><Botao>Voltar</Botao></Link>} />;
  if (isLoading) return <Carregando />;
  if (error || !data) return <EstadoErro erro={error} tentarNovamente={refetch} />;

  const caps = empresa.capacidades;
  const podeEnviarDocumentos = caps.includes('documento.enviar');
  const veEntregas = caps.includes('entrega.visualizar');
  const veCalendario = caps.includes('calendario.visualizar');
  // Bloco 8.6 — documentos novos (todas as competências), só para quem vê entregas
  const novos = veEntregas ? (data.resumo.documentosNovos ?? 0) : 0;
  const comp = data.competencia;

  const cabecalho = (
    <CabecalhoPagina
      titulo="Meu Acompanhamento Fiscal"
      subtitulo={<SubtituloEmpresaCliente empresaId={empresaId} />}
      acoes={
        <>
          {novos > 0 && (
            <Link
              to={urlGuiasDocumentos(empresaId)}
              className="inline-flex items-center gap-1.5 rounded-full border border-info-borda bg-info-fundo px-3 py-1 text-sm font-medium text-info hover:underline"
              data-testid="contador-documentos-novos"
              title="Documentos disponibilizados pelo escritório que você ainda não abriu"
            >
              <BellDot className="h-4 w-4" aria-hidden /> {textoDocumentosNovos(novos)}
            </Link>
          )}
          {data.competencias.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-texto-secundario">
              Competência
              <select className="campo-input w-32" value={comp?.chave ?? ''} onChange={(e) => setParams({ competencia: e.target.value })}>
                {!comp && <option value="">Escolha</option>}
                {data.competencias.map((c) => (
                  <option key={c.chave} value={c.chave}>
                    {c.rotulo}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      }
    />
  );

  if (!comp) {
    return (
      <>
        {cabecalho}
        <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
          {data.competencias.length > 0 ? (
            <EstadoVazio icone={<ListChecks className="h-10 w-10" />} titulo="Nenhuma rotina nesta competência" descricao="Nada por aqui — escolha outra competência acima." />
          ) : (
            <EstadoVazio icone={<ListChecks className="h-10 w-10" />} titulo="Ainda não há rotinas para esta empresa" descricao="Assim que o escritório programar as rotinas da competência, elas aparecerão aqui." />
          )}
        </div>
      </>
    );
  }

  const contagem = contarRotinasPorFiltro(data.rotinas);
  const dependentes = rotinasDoFiltro(data.rotinas, 'depende');
  const guias = guiasParaPagar(data);
  const prazos = proximosPrazos(data.painel);
  const legendaCompetencia = `Competência ${comp.rotulo}`;

  const cartoes: DadosCartao[] = [
    {
      testid: 'inicio-cartao-depende',
      para: urlRotinasCliente(empresaId, 'depende', comp.chave),
      rotulo: 'Depende de você',
      valor: contagem.depende,
      legenda: legendaCompetencia,
      icone: <CircleAlert />,
      cor: 'ambar',
    },
  ];
  // Guias e pagamentos só para quem vê entregas (o Administrativo não vê guias)
  if (veEntregas) {
    cartoes.push({
      testid: 'inicio-cartao-guias',
      para: urlGuiasParaPagar(empresaId),
      rotulo: 'Guias para pagar',
      valor: guias.total,
      legenda: 'Todas as competências',
      sublinha: guias.vencidas > 0 ? textoVencidas(guias.vencidas) : undefined,
      icone: <Wallet />,
      cor: guias.vencidas > 0 ? 'vermelho' : 'azul',
    });
  }
  if (veCalendario) {
    cartoes.push({
      testid: 'inicio-cartao-prazos',
      para: urlProximosPrazos(empresaId),
      rotulo: 'Próximos prazos',
      valor: prazos.total,
      legenda: 'Próximos 30 dias',
      sublinha: prazos.vencidos > 0 ? textoVencidos(prazos.vencidos) : undefined,
      icone: <CalendarClock />,
      cor: 'indigo',
    });
  }
  cartoes.push({
    testid: 'inicio-cartao-em-dia',
    para: urlRotinasCliente(empresaId, 'em-dia', comp.chave),
    rotulo: 'Em dia / concluídas',
    valor: contagem['em-dia'],
    legenda: legendaCompetencia,
    icone: <CheckCircle2 />,
    cor: 'verde',
  });

  return (
    <>
      {cabecalho}

      {/* 2 por linha até o tablet; uma linha só a partir de lg. Número ímpar de cartões: o último ocupa a linha toda no celular */}
      <section aria-label="Resumo da empresa" className={cx('mb-5 grid grid-cols-2 gap-3', COLUNAS_LG[cartoes.length])} data-testid="inicio-cartoes">
        {cartoes.map((c, i) => (
          <CartaoInicio key={c.testid} c={c} largo={cartoes.length % 2 === 1 && i === cartoes.length - 1} />
        ))}
      </section>

      <section
        className={cx('sombra-suave rounded-2xl border bg-superficie', dependentes.length > 0 ? 'border-atencao-borda' : 'border-borda')}
        data-testid="inicio-depende"
        aria-labelledby="titulo-inicio-depende"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-borda px-4 py-3">
          <h2 id="titulo-inicio-depende" className="flex items-center gap-2 font-semibold text-texto">
            <CircleAlert className={cx('h-5 w-5', dependentes.length > 0 ? 'text-atencao' : 'text-texto-terciario')} aria-hidden /> Depende de você
          </h2>
          <span className="text-xs text-texto-secundario">{legendaCompetencia}</span>
        </div>
        {dependentes.length === 0 ? (
          <p className="px-4 py-5 text-sm text-texto-secundario" data-testid="inicio-depende-vazio">
            Nada depende de você nesta competência.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-borda">
              {dependentes.slice(0, MAXIMO_DEPENDE).map((r) => (
                <ItemDependeDeVoce
                  key={r.id}
                  r={r}
                  empresaId={empresaId}
                  podeEnviarDocumentos={podeEnviarDocumentos}
                  confirmando={confirmar.isPending && confirmar.variables === r.id}
                  aoConfirmar={() => confirmar.mutate(r.id)}
                />
              ))}
            </ul>
            <Link
              to={urlRotinasCliente(empresaId, 'depende', comp.chave)}
              className="flex min-h-11 items-center justify-center gap-1 rounded-b-2xl border-t border-borda px-4 py-2.5 text-sm link"
              data-testid="inicio-ver-todos"
            >
              Ver todos ({dependentes.length}) <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </>
        )}
      </section>
    </>
  );
}

/** Cartão grande e clicável do Início: ícone, número, rótulo, sublinha opcional (ex.: vencidas) e o escopo do número. */
function CartaoInicio({ c, largo }: { c: DadosCartao; largo?: boolean }) {
  return (
    <Link
      to={c.para}
      data-testid={c.testid}
      aria-label={`${c.rotulo}: ${c.valor}${c.sublinha ? `, ${c.sublinha}` : ''}. ${c.legenda}.`}
      className={cx(
        'group flex h-full min-h-11 min-w-0 flex-col gap-1.5 sombra-suave rounded-2xl border border-borda bg-superficie p-3 text-left transition duration-150 hover:-translate-y-px hover:border-borda-forte hover:shadow-md sm:p-4',
        largo && 'col-span-2 lg:col-span-1',
      )}
    >
      <span className="mb-1 flex items-start justify-between gap-2">
        <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ring-1 [&_svg]:h-5 [&_svg]:w-5', CORES_CARTAO[c.cor])} aria-hidden>
          {c.icone}
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-texto-terciario transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
      </span>
      <span className="text-3xl leading-none font-bold text-texto tabular-nums sm:text-4xl" data-testid="inicio-numero">
        {c.valor}
      </span>
      <span className="text-sm font-semibold [overflow-wrap:anywhere] text-texto">{c.rotulo}</span>
      {c.sublinha && (
        <span className="text-xs font-semibold text-perigo" data-testid="inicio-sublinha">
          {c.sublinha}
        </span>
      )}
      <span className="mt-auto pt-1 text-xs text-texto-secundario">{c.legenda}</span>
    </Link>
  );
}
