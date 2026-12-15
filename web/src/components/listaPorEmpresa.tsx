import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, Info, TriangleAlert } from 'lucide-react';
import { ROTULO_GRAVIDADE, ROTULO_REGIME, ROTULO_STATUS_ROTINA, type Gravidade, type Regime, type StatusRotina } from '@shared/dominio';
import { ROTULO_ETAPA, type Etapa } from '@shared/etapa';
import { resumoEmpresa, statusPrincipal } from '@shared/statusPrincipal';
import { formatarCnpj, formatarData } from '../lib/formato';
import type { LinhaPainel } from '../lib/tiposRotinas';
import { Badge, Botao, cx, Dica, TabelaResponsiva } from './ui';
import { MarcaGrupo } from './grupo';

/**
 * Ajustes do supervisor (item 2) — painel por empresa e UM status por rotina.
 * Cada rotina mostra só o status principal (Atrasada > Divergência > Depende do cliente > Em andamento > Disponível >
 * Concluída); o resto (status interno, etapa, divergências, atraso, guia aguardando conferência, documentos...) fica
 * em "Detalhes", na própria linha, e na tela da rotina.
 */

/** Data de hoje (Brasília) em "AAAA-MM-DD", para o resumo da empresa. */
export function hojeIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** O status principal da rotina (um selo só). */
export function SeloStatusPrincipal({ linha }: { linha: LinhaPainel }) {
  const s = statusPrincipal({ ...linha, atraso: linha.atraso ?? null });
  return (
    <Badge cor={s.cor} titulo={s.chave === 'ATRASADA' ? (linha.atraso === 'CLIENTE' ? 'Atrasada por documentação do cliente' : 'Atrasada internamente') : undefined}>
      <span data-testid="status-principal">{s.rotulo}</span>
    </Badge>
  );
}

/** Tudo o que saiu da linha: aparece ao tocar no "i" (e continua na tela da rotina). */
export function detalhesDaRotina(l: LinhaPainel): string[] {
  const d: string[] = [`Status: ${ROTULO_STATUS_ROTINA[l.status as StatusRotina] ?? l.status}`];
  if (l.etapa) d.push(`Etapa: ${ROTULO_ETAPA[l.etapa as Etapa] ?? l.etapa}`);
  if (l.atraso) d.push(l.atraso === 'CLIENTE' ? 'Atrasada por documentação do cliente' : 'Atrasada internamente');
  if (l.divergenciasAbertas > 0) d.push(`${l.divergenciasAbertas} divergência(s) aberta(s) — a mais grave: ${ROTULO_GRAVIDADE[l.divergenciaMaisGrave as Gravidade] ?? '—'}`);
  if (l.documentosPendentes) d.push(`${l.documentosPendentes} documento(s) pendente(s) do cliente`);
  if (l.documentosEmAnalise) d.push(`${l.documentosEmAnalise} documento(s) para analisar`);
  if (l.aguardandoConferencia) d.push('Guia importada aguardando conferência');
  if (l.prontasParaEnvio > 0) d.push(`${l.prontasParaEnvio} documento(s) pronto(s) para publicar`);
  if (l.dataRecomendada) d.push(`Data recomendada: ${formatarData(l.dataRecomendada)}${l.dataRecomendadaOrigem === 'PREFERENCIA' ? ' (preferência da empresa)' : ''}`);
  if (l.recomendadaNaoAtendida) d.push('Preferência de entrega não atendida');
  if (l.semMovimento) d.push(`Empresa sem movimento há ${l.semMovimento.meses} meses`);
  return d;
}

export function DetalhesRotina({ linha }: { linha: LinhaPainel }) {
  const itens = detalhesDaRotina(linha);
  return (
    <Dica
      rotulo={`Detalhes de ${linha.empresa.razaoSocial} — ${linha.rotina.nome}`}
      className="text-texto-secundario"
      texto={
        <span className="block space-y-0.5 text-left" data-testid="detalhes-rotina">
          {itens.map((t) => (
            <span key={t} className="block">
              {t}
            </span>
          ))}
        </span>
      }
    >
      <Info className="h-4 w-4" aria-hidden />
    </Dica>
  );
}

function Vencimento({ l }: { l: LinhaPainel }) {
  return (
    <>
      {formatarData(l.vencimentoFiscal)}
      {l.alertaVencimento && (
        <span className="ml-1 inline-flex align-middle text-atencao" data-testid="alerta-vencimento">
          <Dica aoPassar texto={l.alertaVencimento.mensagem} rotulo={`Alerta de vencimento: ${l.alertaVencimento.mensagem}`}>
            <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
          </Dica>
        </span>
      )}
    </>
  );
}

const COR_TEXTO_RESUMO = { vermelho: 'text-perigo', ambar: 'text-atencao', indigo: 'text-andamento', cinza: 'text-texto-secundario', azul: 'text-info', verde: 'text-sucesso' } as const;

export interface SelecaoRotinas {
  selecionadas: Set<string>;
  alternar: (id: string) => void;
}

/**
 * Tabela agrupada por empresa: uma linha por empresa (com o alerta resumido) que abre as rotinas dela.
 * `itens` chega ordenado por empresa (o servidor pagina por empresa). Sem `mostrarResponsavel`, a coluna sai (Fiscal).
 */
export function ListaPorEmpresa({
  itens,
  mostrarResponsavel,
  selecao,
  mostrarCompetencia,
  cabecalhoSelecao,
  titulo,
}: {
  itens: LinhaPainel[];
  mostrarResponsavel: boolean;
  selecao?: SelecaoRotinas;
  /** Lista com várias competências (faixa de vencimento): mostra a competência ao lado da rotina */
  mostrarCompetencia?: boolean;
  cabecalhoSelecao?: ReactNode;
  /** D298 — título na mesma linha de "Abrir todas" (Gestão do escritório) */
  titulo?: ReactNode;
}) {
  const grupos = useMemo(() => {
    const m = new Map<string, LinhaPainel[]>();
    for (const l of itens) m.set(l.empresa.id, [...(m.get(l.empresa.id) ?? []), l]);
    return [...m.values()];
  }, [itens]);
  // Poucas empresas na página (ex.: uma busca): já abertas. Muitas: fechadas, com "Abrir todas".
  // Quando a lista muda (busca, filtro, página), o padrão é recalculado para a lista nova.
  const padrao = () => new Set(grupos.length <= 3 ? grupos.map((g) => g[0].empresa.id) : []);
  const chaveLista = grupos.map((g) => g[0].empresa.id).join('|');
  const [abertas, setAbertas] = useState<Set<string>>(padrao);
  const [listaAnterior, setListaAnterior] = useState(chaveLista);
  if (listaAnterior !== chaveLista) {
    setListaAnterior(chaveLista);
    setAbertas(padrao());
  }
  const hoje = hojeIso();
  const colunas = (selecao ? 1 : 0) + (mostrarResponsavel ? 5 : 4);
  const alternar = (id: string) =>
    setAbertas((a) => {
      const n = new Set(a);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const todasAbertas = grupos.length > 0 && grupos.every((g) => abertas.has(g[0].empresa.id));

  return (
    <>
      <div className={titulo ? 'flex flex-wrap items-center justify-between gap-2 rounded-t-2xl border-b border-borda bg-cabecalho-tabela py-1.5 pr-3 pl-4' : 'flex justify-end border-b border-borda px-3 py-1.5'}>
        {titulo}
        <Botao tamanho="sm" variante="fantasma" onClick={() => setAbertas(todasAbertas ? new Set() : new Set(grupos.map((g) => g[0].empresa.id)))} data-testid="abrir-todas-empresas">
          {todasAbertas ? 'Fechar todas' : 'Abrir todas'}
        </Botao>
      </div>
      <TabelaResponsiva cabecalhoFixo>
        <table className="tabela">
          <thead>
            <tr>
              {selecao && <th className="w-8">{cabecalhoSelecao}</th>}
              <th>Empresa / rotina</th>
              {mostrarResponsavel && <th>Responsável</th>}
              <th>Prazo interno</th>
              <th>Vencimento</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {grupos.map((rotinas) => {
              const e = rotinas[0].empresa;
              const aberta = abertas.has(e.id);
              const resumo = resumoEmpresa(
                rotinas.map((l) => ({ ...l, atraso: l.atraso ?? null })),
                hoje,
              );
              return (
                <Fragment key={e.id}>
                  <tr className="linha-empresa bg-superficie-elevada/40" data-testid="linha-empresa">
                    {selecao && <td />}
                    <td colSpan={colunas - (selecao ? 1 : 0)}>
                      {/* D283: nome | CNPJ · regime | resumo, com divisor fino entre os blocos (some no começo de cada linha) */}
                      <div className="blocos-divididos" data-testid="blocos-empresa">
                        <div className="blocos-divididos-lista">
                          <span className="bloco-dividido">
                            <button
                              type="button"
                              className="-ml-1 inline-flex items-center gap-1 rounded text-left align-middle font-semibold text-texto hover:text-destaque"
                              aria-expanded={aberta}
                              onClick={() => alternar(e.id)}
                              data-testid="abrir-empresa"
                            >
                              {aberta ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />}
                              <NumeroEmpresa numero={e.numero} />
                              {e.razaoSocial}
                            </button>
                            <MarcaGrupo grupo={e.grupo} className="ml-1.5 align-middle" />
                          </span>
                          {/* D282: CNPJ e regime legíveis (classe compartilhada .dado-empresa), um pouco menos fortes que o nome */}
                          <span className="bloco-dividido dado-empresa break-words">
                            <span className="dado-empresa" data-testid="cnpj-empresa-painel">{formatarCnpj(e.cnpj)}</span>
                            <span className="dado-empresa" data-testid="regime-empresa-painel"> · {ROTULO_REGIME[e.regime as Regime] ?? e.regime}</span>
                          </span>
                          <span className={cx('bloco-dividido text-xs font-medium', COR_TEXTO_RESUMO[resumo.pior.cor])} data-testid="resumo-empresa">
                            {resumo.texto}
                            {/* "Sem movimento" é da empresa (não de uma rotina): entra no mesmo alerta resumido */}
                            {rotinas[0].semMovimento && ` · sem movimento há ${rotinas[0].semMovimento.meses} meses`}
                          </span>
                        </div>
                      </div>
                    </td>
                  </tr>
                  {aberta &&
                    rotinas.map((l) => (
                      // Sub-linha da empresa: fundo azul-acinzentado próprio e barra de destaque à esquerda (.linha-subnivel no index.css)
                      <tr key={l.id} className="linha-subnivel" data-testid="linha-rotina">
                        {selecao && (
                          <td>
                            {l.prontasParaEnvio > 0 && (
                              <input type="checkbox" aria-label={`Selecionar ${l.empresa.razaoSocial} — ${l.rotina.nome}`} checked={selecao.selecionadas.has(l.id)} onChange={() => selecao.alternar(l.id)} />
                            )}
                          </td>
                        )}
                        <td className="sm:pl-9">
                          <Link to={`/interno/rotinas/${l.id}`} className="link">
                            {l.rotina.nome}
                          </Link>
                          {mostrarCompetencia && <span className="text-xs text-texto-secundario"> · {l.competencia}</span>}
                        </td>
                        {mostrarResponsavel && <td>{l.responsavel?.nome ?? <span className="text-texto-terciario">—</span>}</td>}
                        <td className="whitespace-nowrap">{formatarData(l.prazoInterno)}</td>
                        <td className="whitespace-nowrap">
                          <Vencimento l={l} />
                        </td>
                        <td>
                          <span className="inline-flex items-center gap-1.5">
                            <SeloStatusPrincipal linha={l} />
                            <DetalhesRotina linha={l} />
                          </span>
                        </td>
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </TabelaResponsiva>
    </>
  );
}

/** D260 — "474 · " antes da razão social (sem número, nada). */
export function NumeroEmpresa({ numero }: { numero?: string | null }) {
  if (!numero) return null;
  return (
    <span className="font-mono text-texto-secundario" data-testid="numero-empresa-painel">
      {numero} ·{' '}
    </span>
  );
}

/** Linha da lista simples (sem agrupar): também com um status só e "Detalhes". */
export function CelulasRotinaSimples({ l, mostrarResponsavel }: { l: LinhaPainel; mostrarResponsavel: boolean }) {
  return (
    <>
      <td>
        <Link to={`/interno/rotinas/${l.id}`} className="link">
          <NumeroEmpresa numero={l.empresa.numero} />
          {l.empresa.razaoSocial}
        </Link>
        <MarcaGrupo grupo={l.empresa.grupo} className="ml-1.5" />
        <p className="dado-empresa break-words">
          <span className="dado-empresa" data-testid="cnpj-empresa-painel">{formatarCnpj(l.empresa.cnpj)}</span>
          <span className="dado-empresa" data-testid="regime-empresa-painel"> · {ROTULO_REGIME[l.empresa.regime as Regime] ?? l.empresa.regime}</span>
        </p>
      </td>
      <td>{l.rotina.nome}</td>
      {mostrarResponsavel && <td>{l.responsavel?.nome ?? <span className="text-texto-terciario">—</span>}</td>}
      <td className="whitespace-nowrap">{formatarData(l.prazoInterno)}</td>
      <td className="whitespace-nowrap">
        <Vencimento l={l} />
      </td>
      <td>
        <span className="inline-flex items-center gap-1.5">
          <SeloStatusPrincipal linha={l} />
          <DetalhesRotina linha={l} />
        </span>
      </td>
    </>
  );
}
