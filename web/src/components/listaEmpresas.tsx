import { Fragment, useState, type MouseEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlarmClock, ChevronDown, ChevronRight, CircleCheck, CirclePause, Clock, Info, TriangleAlert, UserRound } from 'lucide-react';
import { ROTULO_REGIME, ROTULO_STATUS_ROTINA, type Regime, type StatusRotina } from '@shared/dominio';
import { ROTULO_ETAPA, type Etapa } from '@shared/etapa';
import { textoFaltamPedidos } from '@shared/etapaCliente';
import { mostrarProgressoApuracao, rotuloProgressoApuracao } from '@shared/apuracao';
import type { GrupoComNumero } from '@shared/grupo';
import { resumoEmpresa, statusPrincipal, type ResumoEmpresa } from '@shared/statusPrincipal';
import { quandoVence } from '@shared/urgencia';
import { formatarCnpj, formatarData, iniciais } from '../lib/formato';
import type { LinhaPainel } from '../lib/tiposRotinas';
import { Badge, Botao, classeBotao, cx, Dica } from './ui';
import { MarcaGrupo } from './grupo';
import { ProgressoApuracao } from './apuracao';

/**
 * Ajustes do supervisor (item 2) — painel por empresa e UM status por rotina.
 * Cada rotina mostra só o status principal (Atrasada > Depende do cliente > Em andamento > Guia disponível >
 * Recebimento confirmado > Pago; D357); o resto (status interno, etapa, atraso, guia aguardando conferência, documentos...) fica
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
  if (l.responsavel) d.push(`Responsável pela rotina: ${l.responsavel.nome}`);
  if (l.etapa) d.push(`Etapa: ${ROTULO_ETAPA[l.etapa as Etapa] ?? l.etapa}`);
  if (mostrarProgressoApuracao({ status: l.status, feitas: l.etapasApuracao })) d.push(`Linha do tempo da apuração: ${rotuloProgressoApuracao({ codigo: l.rotina.codigo, feitas: l.etapasApuracao })}`);
  if (l.atraso) d.push(l.atraso === 'CLIENTE' ? 'Atrasada por documentação do cliente' : 'Atrasada internamente');
  const opcionais = l.documentosOpcionaisPendentes ?? 0;
  const faltam = textoFaltamPedidos({ obrigatorios: (l.documentosPendentes ?? 0) - opcionais, opcionais });
  if (faltam) d.push(`Documentos do cliente: ${faltam.toLowerCase()}`);
  if (l.documentosEmAnalise) d.push(`${l.documentosEmAnalise} documento(s) para analisar`);
  if (l.aguardandoConferencia) d.push('Guia importada aguardando conferência');
  if (l.prontasParaEnvio > 0) d.push(`${l.prontasParaEnvio} documento(s) pronto(s) para publicar`);
  if (l.comprovantesAtrasados) d.push(`${l.comprovantesAtrasados} comprovante(s) atrasado(s)`);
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

/** D328 — uma empresa na lista, venha ela do Painel, da faixa de vencimentos ou de Empresas. */
export interface EmpresaDaLista {
  id: string;
  numero?: string | null;
  razaoSocial: string;
  cnpj: string;
  regime: string;
  grupo?: GrupoComNumero | null;
  inativa?: boolean;
  /** Nomes, o principal primeiro */
  responsaveis: string[];
  /** Responsável diferente do responsável do grupo, com autorização (Empresas) */
  excecao?: { motivo: string | null } | null;
  /** As rotinas que aparecem ao abrir a linha */
  rotinas: LinhaPainel[];
  /** Quantas rotinas a empresa tem ao todo, abertas ou não (padrão: as de `rotinas`) */
  totalRotinas?: number;
  semMovimento?: { meses: number } | null;
  /** Etiqueta própria da tela, antes das outras da coluna "Situação" (checklist, em Minhas atividades) */
  selo?: ReactNode;
  /** Outros dados da empresa, acima das rotinas ao abrir a linha (Empresas) */
  dados?: ReactNode;
}

/** Junta as rotinas por empresa, na ordem em que vieram (o servidor pagina por empresa). */
export function empresasDasRotinas(itens: LinhaPainel[]): EmpresaDaLista[] {
  const grupos = new Map<string, LinhaPainel[]>();
  for (const l of itens) {
    const rotinas = grupos.get(l.empresa.id);
    if (rotinas) rotinas.push(l);
    else grupos.set(l.empresa.id, [l]);
  }
  return [...grupos.values()].map((rotinas) => {
    const { empresa, semMovimento } = rotinas[0];
    // Quem responde pela rotina ou, sem responsável próprio, pela empresa (a regra do filtro "Responsável", D317)
    const nomes = rotinas.map((l) => (l.responsavel ?? empresa.responsavelFiscal)?.nome).filter((n): n is string => !!n);
    const principal = empresa.responsavelFiscal?.nome;
    return {
      ...empresa,
      responsaveis: [...new Set(principal && nomes.includes(principal) ? [principal, ...nomes] : nomes)],
      rotinas,
      semMovimento,
    };
  });
}

function Responsavel({ nomes, excecao }: { nomes: string[]; excecao?: EmpresaDaLista['excecao'] }) {
  if (nomes.length === 0) return <span className="text-texto-terciario">Sem responsável</span>;
  const [principal, ...outros] = nomes;
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-2" title={nomes.join(', ')}>
      <span className="iniciais" aria-hidden>
        {iniciais(principal)}
      </span>
      <span className="min-w-0">
        <span className="sr-only">{nomes.join(', ')}</span>
        <span className="block truncate font-medium" aria-hidden>
          {principal.trim().split(/\s+/)[0]}
          {outros.length > 0 && <span className="text-texto-secundario"> +{outros.length}</span>}
        </span>
        {excecao && (
          <Badge cor="ambar" titulo={excecao.motivo ?? undefined}>
            Exceção
          </Badge>
        )}
      </span>
    </span>
  );
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Etiquetas da coluna "Situação": só o que existe, cada uma com ícone e número. */
function Situacao({ empresa, resumo, parcial }: { empresa: EmpresaDaLista; resumo: ResumoEmpresa; parcial?: boolean }) {
  const total = empresa.totalRotinas ?? empresa.rotinas.length;
  const pendente = resumo.atrasadas + resumo.doCliente > 0;
  return (
    <span className="flex flex-wrap gap-1" data-testid="resumo-empresa">
      {empresa.selo}
      {resumo.atrasadas > 0 && (
        <Badge cor="vermelho">
          <AlarmClock aria-hidden /> {plural(resumo.atrasadas, 'atrasada', 'atrasadas')}
        </Badge>
      )}
      {resumo.doCliente > 0 && (
        <Badge cor="azul" titulo="Esperando documentos ou informações do cliente">
          <UserRound aria-hidden /> {resumo.doCliente} do cliente
        </Badge>
      )}
      {resumo.abertas > 0 && !pendente && (
        <Badge cor="contorno">
          <Clock aria-hidden /> {resumo.abertas} no prazo
        </Badge>
      )}
      {resumo.abertas === 0 && total === 0 && <Badge cor="contorno">Sem rotinas</Badge>}
      {resumo.abertas === 0 && total > 0 && (
        <Badge cor="verde">
          {/* Lista filtrada: pode haver rotina em aberto fora do filtro, então não dá para dizer "tudo" */}
          <CircleCheck aria-hidden /> {parcial ? `${total} com guia disponível` : 'Tudo com guia disponível'}
        </Badge>
      )}
      {empresa.semMovimento && (
        <Badge cor="contorno">
          <CirclePause aria-hidden /> sem movimento há {empresa.semMovimento.meses} meses
        </Badge>
      )}
    </span>
  );
}

function ProximoVencimento({ resumo }: { resumo: ResumoEmpresa }) {
  if (!resumo.proximoVencimento || resumo.dias === null)
    return (
      <span className="text-texto-terciario">
        <span aria-hidden>—</span>
        <span className="sr-only">Nada a vencer</span>
      </span>
    );
  return (
    <>
      <span className="block font-semibold whitespace-nowrap">{formatarData(resumo.proximoVencimento)}</span>{' '}
      <span className={cx('block text-xs whitespace-nowrap', resumo.dias < 0 ? 'font-medium text-perigo' : resumo.dias === 0 ? 'font-medium text-atencao' : 'text-texto-secundario')} data-testid="quando-vence">
        {quandoVence(resumo.dias)}
      </span>
    </>
  );
}

export interface Selecao {
  selecionadas: Set<string>;
  alternar: (id: string) => void;
}

/** As rotinas da empresa aberta: tabela simples; no celular, um bloco curto por rotina. */
function RotinasDaEmpresa({ rotinas, selecao, mostrarCompetencia }: { rotinas: LinhaPainel[]; selecao?: Selecao; mostrarCompetencia?: boolean }) {
  return (
    <table className="rotinas-empresa">
      <thead>
        <tr>
          {selecao && (
            <th className="w-9">
              <span className="sr-only">Selecionar</span>
            </th>
          )}
          <th>Rotina</th>
          <th className="w-[18%]">Prazo interno</th>
          <th className="w-[18%]">Vencimento</th>
          <th className="w-[24%]">Status</th>
        </tr>
      </thead>
      <tbody>
        {rotinas.map((l) => (
          <tr key={l.id} data-testid="linha-rotina">
            {selecao && (
              <td className="rotina-selecao">
                {l.prontasParaEnvio > 0 && (
                  <input type="checkbox" aria-label={`Selecionar ${l.empresa.razaoSocial} — ${l.rotina.nome}`} checked={selecao.selecionadas.has(l.id)} onChange={() => selecao.alternar(l.id)} />
                )}
              </td>
            )}
            <td className="rotina-nome">
              <Link to={`/interno/rotinas/${l.id}`} className="link">
                {l.rotina.nome}
              </Link>
              {mostrarCompetencia && <span className="text-xs text-texto-secundario"> · {l.competencia}</span>}
              <span className="block">
                <ProgressoApuracao codigo={l.rotina.codigo} feitas={l.etapasApuracao} status={l.status} />
              </span>
            </td>
            <td data-rotulo="Prazo interno" className="whitespace-nowrap">
              {formatarData(l.prazoInterno)}
            </td>
            <td data-rotulo="Vencimento" className="whitespace-nowrap">
              <Vencimento l={l} />
            </td>
            <td className="rotina-status">
              <span className="inline-flex items-center gap-1.5">
                <SeloStatusPrincipal linha={l} />
                <DetalhesRotina linha={l} />
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * D328 — a lista de empresas da equipe: Painel, Gestão ("Atrasadas e vencendo"), Minhas atividades e Empresas usam este
 * mesmo componente. Cada empresa é uma linha-cartão, em colunas que batem com o cabeçalho; a seta (ou um toque na linha)
 * abre as rotinas dela. No celular, cada empresa vira um cartão empilhado (.lista-empresas no index.css).
 * Sem `mostrarResponsavel`, a coluna sai (Fiscal, no Painel e em Minhas atividades).
 */
export function ListaEmpresas({
  empresas,
  mostrarResponsavel,
  titulo,
  acoes,
  abrirTodasEm,
  aoAbrir,
  linkFicha,
  parcial,
  mostrarCompetencia,
  selecaoRotinas,
  selecaoEmpresas,
  cabecalhoAntes,
}: {
  empresas: EmpresaDaLista[];
  mostrarResponsavel: boolean;
  /** Título ou total, na mesma linha de "Abrir todas" (D298) */
  titulo?: ReactNode;
  /** Controles da lista (ex.: marcar a página toda), antes de "Abrir todas" */
  acoes?: ReactNode;
  /** D335 — "Abrir todas no Painel", com os filtros da tela (Gestão do Gestor); o botão de abrir aqui mesmo vira "Expandir todas" */
  abrirTodasEm?: string;
  /** D519 — clicar na empresa abre a janela dela, em vez das rotinas embaixo da linha (Minhas atividades) */
  aoAbrir?: (empresa: EmpresaDaLista) => void;
  /** O nome da empresa leva à ficha dela (Empresas) */
  linkFicha?: boolean;
  /** A lista traz só parte das rotinas de cada empresa (há filtro de situação ou de rotina em uso) */
  parcial?: boolean;
  /** Lista com várias competências: mostra a competência ao lado da rotina */
  mostrarCompetencia?: boolean;
  /** Marcar rotinas com documento pronto, para publicar em lote */
  selecaoRotinas?: Selecao;
  /** Marcar empresas, para redistribuir a carteira */
  selecaoEmpresas?: Selecao | null;
  /** Título antes de uma empresa (o grupo empresarial, na lista agrupada) */
  cabecalhoAntes?: (indice: number) => ReactNode;
}) {
  // Poucas empresas na página (ex.: uma busca): já abertas. Muitas: fechadas, com "Abrir todas".
  // Quando a lista muda (busca, filtro, página), o padrão é recalculado para a lista nova.
  const padrao = () => new Set(empresas.length <= 3 ? empresas.map((e) => e.id) : []);
  const chaveLista = empresas.map((e) => e.id).join('|');
  const [abertas, setAbertas] = useState<Set<string>>(padrao);
  const [listaAnterior, setListaAnterior] = useState(chaveLista);
  if (listaAnterior !== chaveLista) {
    setListaAnterior(chaveLista);
    setAbertas(padrao());
  }
  const hoje = hojeIso();
  const colunas = 4 + (selecaoEmpresas ? 1 : 0) + (mostrarResponsavel ? 1 : 0);
  const todasAbertas = empresas.length > 0 && empresas.every((e) => abertas.has(e.id));
  const alternar = (id: string) =>
    setAbertas((a) => {
      const n = new Set(a);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  // A linha inteira abre; links, botões e caixas dentro dela continuam com a própria função (e dá para copiar o CNPJ)
  const tocarNaLinha = (ev: MouseEvent<HTMLElement>, e: EmpresaDaLista) => {
    if ((ev.target as HTMLElement).closest('a, button, input, label') || window.getSelection()?.toString()) return;
    if (aoAbrir) aoAbrir(e);
    else alternar(e.id);
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3 pb-2">
        {titulo && <div className="min-w-0">{titulo}</div>}
        <div className="acoes-da-lista ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
          {acoes}
          {abrirTodasEm && (
            <Link to={abrirTodasEm} className={classeBotao('fantasma', 'sm')} data-testid="abrir-todas-no-painel">
              Abrir todas no Painel
            </Link>
          )}
          {!aoAbrir && (
            <Botao tamanho="sm" variante="fantasma" onClick={() => setAbertas(todasAbertas ? new Set() : new Set(empresas.map((e) => e.id)))} data-testid="abrir-todas-empresas">
              {abrirTodasEm ? (todasAbertas ? 'Recolher todas' : 'Expandir todas') : todasAbertas ? 'Fechar todas' : 'Abrir todas'}
            </Botao>
          )}
        </div>
      </div>
      <div className="px-2 pb-2 sm:px-3 sm:pb-3">
        <table className="lista-empresas" data-testid="lista-empresas">
          <thead>
            <tr>
              {selecaoEmpresas && (
                <th className="w-10">
                  <span className="sr-only">Selecionar</span>
                </th>
              )}
              <th>Empresa</th>
              <th className="col-situacao">Situação</th>
              {mostrarResponsavel && <th className="col-responsavel">Responsável</th>}
              <th className="col-vencimento">Próximo vencimento</th>
              <th className="w-14">
                <span className="sr-only">Abrir</span>
              </th>
            </tr>
          </thead>
          {empresas.map((e, i) => {
            const aberta = !aoAbrir && abertas.has(e.id);
            const resumo = resumoEmpresa(
              e.rotinas.map((l) => ({ ...l, atraso: l.atraso ?? null })),
              hoje,
            );
            const antes = cabecalhoAntes?.(i);
            return (
              <Fragment key={e.id}>
                {antes && (
                  <tbody>
                    <tr className="linha-grupo" data-testid="cabecalho-grupo">
                      <td colSpan={colunas}>{antes}</td>
                    </tr>
                  </tbody>
                )}
                <tbody className="cartao-empresa">
                  <tr className={cx('linha-empresa', aberta && 'aberta')} onClick={(ev) => tocarNaLinha(ev, e)} data-testid="linha-empresa">
                    {selecaoEmpresas && (
                      <td className="celula-selecao">
                        <input type="checkbox" aria-label={`Selecionar ${e.razaoSocial}`} checked={selecaoEmpresas.selecionadas.has(e.id)} onChange={() => selecaoEmpresas.alternar(e.id)} />
                      </td>
                    )}
                    <td className="celula-empresa">
                      <span className="flex min-w-0 items-start gap-3">
                        <span className="numero-empresa" data-testid="numero-empresa" title={e.numero ? `Empresa nº ${e.numero}` : 'Sem número interno'}>
                          {e.numero ?? '—'}
                        </span>
                        <span className="min-w-0">
                          {linkFicha ? (
                            <Link to={`/interno/empresas/${e.id}`} className="nome-empresa underline-offset-2 hover:text-destaque hover:underline" data-testid="nome-empresa">
                              {e.razaoSocial}
                            </Link>
                          ) : (
                            <span className="nome-empresa" data-testid="nome-empresa">
                              {e.razaoSocial}
                            </span>
                          )}
                          {e.inativa && (
                            <Badge className="ml-2 align-middle">
                              Inativa
                            </Badge>
                          )}
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                            <span className="dado-empresa-menor">
                              <span className="whitespace-nowrap" data-testid="cnpj-empresa-painel">
                                {formatarCnpj(e.cnpj)}
                              </span>
                              <span data-testid="regime-empresa-painel"> · {ROTULO_REGIME[e.regime as Regime] ?? e.regime}</span>
                            </span>
                            {/* Na lista agrupada, o grupo já é o título (D521) */}
                            {!cabecalhoAntes && <MarcaGrupo grupo={e.grupo} />}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className="celula-situacao">
                      <Situacao empresa={e} resumo={resumo} parcial={parcial} />
                    </td>
                    {mostrarResponsavel && (
                      <td className="celula-responsavel" data-testid="responsavel-empresa">
                        <Responsavel nomes={e.responsaveis} excecao={e.excecao} />
                      </td>
                    )}
                    <td className="celula-vencimento" data-testid="vencimento-empresa">
                      <span className="rotulo-vencimento">Próximo vencimento</span>
                      <ProximoVencimento resumo={resumo} />
                    </td>
                    <td className="celula-seta">
                      {aoAbrir ? (
                        <button type="button" className="abrir-empresa" aria-haspopup="dialog" onClick={() => aoAbrir(e)} data-testid="abrir-empresa">
                          <span className="sr-only">Abrir {e.razaoSocial}</span>
                          <ChevronRight className="h-5 w-5" aria-hidden />
                        </button>
                      ) : (
                        <button type="button" className="abrir-empresa" aria-expanded={aberta} onClick={() => alternar(e.id)} data-testid="abrir-empresa">
                          <span className="sr-only">Rotinas de {e.razaoSocial}</span>
                          <ChevronDown className={cx('h-5 w-5 transition-transform duration-150', aberta && 'rotate-180')} aria-hidden />
                        </button>
                      )}
                    </td>
                  </tr>
                  {aberta && (
                    <tr className="rotinas-abertas" data-testid="detalhe-empresa">
                      <td colSpan={colunas}>
                        {e.dados}
                        {e.rotinas.length > 0 ? (
                          <RotinasDaEmpresa rotinas={e.rotinas} selecao={selecaoRotinas} mostrarCompetencia={mostrarCompetencia} />
                        ) : (
                          <p className="py-1 text-sm text-texto-secundario">{e.totalRotinas ? 'Nenhuma rotina em aberto.' : 'Esta empresa ainda não tem rotinas.'}</p>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </Fragment>
            );
          })}
        </table>
      </div>
    </>
  );
}

/** D260 — "474 · " antes da razão social (sem número, nada). */
export function NumeroEmpresa({ numero }: { numero?: string | null }) {
  if (!numero) return null;
  return (
    <span className="text-texto-secundario" data-testid="numero-empresa-painel">
      {numero} ·{' '}
    </span>
  );
}

/** Linha da lista simples (sem agrupar): também com um status só e "Detalhes". */
export function CelulasRotinaSimples({ l, mostrarResponsavel, mostrarCompetencia }: { l: LinhaPainel; mostrarResponsavel: boolean; mostrarCompetencia?: boolean }) {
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
      <td>
        {l.rotina.nome}
        {mostrarCompetencia && <span className="text-xs text-texto-secundario"> · {l.competencia}</span>}
        <span className="block">
          <ProgressoApuracao codigo={l.rotina.codigo} feitas={l.etapasApuracao} status={l.status} />
        </span>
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
    </>
  );
}
