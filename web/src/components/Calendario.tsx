import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, List, TriangleAlert, X } from 'lucide-react';
import { ROTULO_ORIGEM_DATA_RECOMENDADA, type AlertaVencimento } from '@shared/dominio';
import { siglaGrupo, type GrupoComNumero } from '@shared/grupo';
import { formatarData, formatarMoeda } from '../lib/formato';
import { AreaRolagemHorizontal, Badge, Botao, cx, Dica, EstadoVazio } from './ui';
import { MarcaGrupo } from './grupo';
import { BadgeAtrasada, BadgeEtapa, BadgeEtapaDoCliente } from './status';
import { BotaoVerMais } from './verMais';
import { SERIE } from '../lib/tema';

export interface EventoCalendario {
  data: string;
  tipo: 'VENCIMENTO' | 'PRAZO_DOCUMENTOS' | 'PRAZO_INTERNO' | 'ENTREGA_DISPONIVEL' | 'GUIA_VENCE' | 'DATA_RECOMENDADA';
  titulo: string;
  rotinaId: string;
  /** `grupo`: D314, só no calendário da equipe */
  empresa?: { id: string; razaoSocial: string; grupo?: GrupoComNumero | null };
  status: string;
  concluido: boolean;
  atraso: 'CLIENTE' | 'INTERNO' | null;
  valorCentavos?: number | null;
  /** Etapa real (equipe) ou, no calendário do cliente, o passo do cliente (Enviar documentos, Escritório trabalhando...) */
  etapa?: string;
  /** Somente no calendário interno: vencimento em fim de semana/feriado */
  alerta?: AlertaVencimento | null;
  origem?: keyof typeof ROTULO_ORIGEM_DATA_RECOMENDADA | null;
  naoAtendida?: boolean;
}

// Identidade do tipo de evento: marcador colorido + forma + texto (a cor nunca carrega o significado sozinha).
// Três cores (slots 1–3 das séries, separadas em todos os pares para daltonismo e visão normal, D326; valores em
// index.css, por tema): vencimento = azul escuro · prazos = dourado · guias = azul-claro.
// A data recomendada é um prazo (dourado) e se distingue pela FORMA (losango) e pelo rótulo "Rec.:",
// para não colocar uma 4ª cor que falharia na separação para daltonismo.
export const TIPOS_EVENTO: Record<EventoCalendario['tipo'], { rotulo: string; cor: string; curto: string; losango?: boolean }> = {
  VENCIMENTO: { rotulo: 'Vencimento fiscal', cor: SERIE[0], curto: 'Venc.' },
  PRAZO_DOCUMENTOS: { rotulo: 'Prazo para enviar documentos', cor: SERIE[1], curto: 'Docs' },
  PRAZO_INTERNO: { rotulo: 'Prazo interno', cor: SERIE[1], curto: 'Prazo' },
  DATA_RECOMENDADA: { rotulo: 'Data recomendada de entrega', cor: SERIE[1], curto: 'Rec.', losango: true },
  ENTREGA_DISPONIVEL: { rotulo: 'Guia disponibilizada', cor: SERIE[2], curto: 'Disp.' },
  GUIA_VENCE: { rotulo: 'Vencimento da guia', cor: SERIE[2], curto: 'Guia' },
};

function Marcador({ tipo, atraso, tamanho = 'sm' }: { tipo: EventoCalendario['tipo']; atraso?: boolean; tamanho?: 'sm' | 'md' }) {
  const t = TIPOS_EVENTO[tipo];
  return (
    <span
      className={cx('shrink-0', tamanho === 'sm' ? 'h-2 w-2' : 'h-2.5 w-2.5', t.losango ? 'rotate-45 rounded-[1px]' : 'rounded-full', atraso && 'ring-2 ring-perigo-faixa')}
      style={{ background: t.cor }}
      aria-hidden
    />
  );
}

const rotuloAlerta = (a: AlertaVencimento) => (a.tipo === 'FERIADO' ? 'Feriado' : 'Fim de semana');

/**
 * D312 — o ⚠ do vencimento é um botão: a explicação abre ao passar o mouse, ao tocar e pelo foco do teclado.
 * Ao lado do ícone, o motivo curto ("Feriado", "Fim de semana").
 */
function SinalAlerta({ alerta }: { alerta?: AlertaVencimento | null }) {
  if (!alerta) return null;
  return (
    <span className="inline-flex shrink-0 text-atencao" data-testid="alerta-vencimento">
      <Dica aoPassar texto={alerta.mensagem} rotulo={`Alerta de vencimento: ${alerta.mensagem}`}>
        <span className="inline-flex items-center gap-1 px-1 text-xs font-medium">
          <TriangleAlert className="h-3.5 w-3.5" aria-hidden /> {rotuloAlerta(alerta)}
        </span>
      </Dica>
    </span>
  );
}

/**
 * O ⚠ na grade do mês: um por dia, no canto, com os motivos daquele dia (o feriado pode valer só para parte das empresas).
 * No celular a célula é estreita demais para dois alvos de toque: o ⚠ só sinaliza e a explicação está no dia aberto.
 */
function SinalAlertaDoDia({ eventos }: { eventos: EventoCalendario[] }) {
  const comAlerta = eventos.filter((e) => e.alerta);
  if (comAlerta.length === 0) return null;
  const mensagens = [...new Set(comAlerta.map((e) => e.alerta!.mensagem))];
  const quantos = `${comAlerta.length} ${comAlerta.length === 1 ? 'vencimento' : 'vencimentos'} neste dia`;
  return (
    <>
      <TriangleAlert className="pointer-events-none absolute top-2 right-1.5 z-10 h-3.5 w-3.5 text-atencao md:hidden" aria-hidden />
      <span className="absolute top-0.5 right-0.5 z-10 hidden text-atencao md:inline-flex" data-testid="alerta-vencimento">
        <Dica
          aoPassar
          rotulo={`Alerta de vencimento: ${mensagens.join(' ')}`}
          texto={
            <span className="block space-y-1">
              {mensagens.map((m) => (
                <span key={m} className="block">
                  {m}
                </span>
              ))}
              <span className="block text-texto-secundario">{quantos}</span>
            </span>
          }
        >
          <TriangleAlert className="m-1 h-3.5 w-3.5" aria-hidden />
        </Dica>
      </span>
    </>
  );
}

const DIAS_NA_LISTA_CURTA = 5;
const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const iso = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

/** Texto curto do evento na célula do dia (cortado com reticências). O grupo vai na frente para não ser cortado. */
const textoCurto = (e: EventoCalendario) =>
  e.empresa ? `${TIPOS_EVENTO[e.tipo].curto}: ${e.empresa.grupo?.numero ? `${siglaGrupo(e.empresa.grupo)} · ` : ''}${e.empresa.razaoSocial}` : e.titulo;

/** Uma linha de evento, igual na lista do mês e no dia aberto: tipo, empresa e rotina, valor, etapa e alertas. */
function LinhaEvento({ e, linkDoEvento, etapaDoCliente, testidLink }: { e: EventoCalendario; linkDoEvento: (e: EventoCalendario) => string; etapaDoCliente?: boolean; testidLink?: string }) {
  return (
    <>
      <Marcador tipo={e.tipo} tamanho="md" atraso={!!e.atraso} />
      <span className="text-xs text-texto-secundario">{TIPOS_EVENTO[e.tipo].rotulo}</span>
      <MarcaGrupo grupo={e.empresa?.grupo} />
      <Link to={linkDoEvento(e)} className="link min-w-0 [overflow-wrap:anywhere]" data-testid={testidLink}>
        {e.empresa ? `${e.empresa.razaoSocial} — ` : ''}
        {e.titulo}
      </Link>
      {e.valorCentavos != null && <span className="text-xs text-texto-secundario">{formatarMoeda(e.valorCentavos)}</span>}
      {etapaDoCliente ? <BadgeEtapaDoCliente etapa={e.etapa} /> : <BadgeEtapa etapa={e.etapa} />}
      {e.tipo === 'DATA_RECOMENDADA' && e.origem && <span className="text-xs text-texto-secundario">({ROTULO_ORIGEM_DATA_RECOMENDADA[e.origem]})</span>}
      {e.naoAtendida && <Badge cor="ambar">Preferência não atendida</Badge>}
      <BadgeAtrasada motivo={e.atraso} />
      <SinalAlerta alerta={e.alerta} />
    </>
  );
}

/**
 * D312 — o dia aberto: um painel na largura toda, logo abaixo da semana, com TODOS os eventos pendentes do dia. Abre e
 * fecha no clique (mouse, toque ou Enter) no dia; Esc ou "Fechar" também fecham. No DOM vem logo depois do dia, então o
 * Tab segue do dia para os eventos.
 */
function PainelDoDia({
  id,
  rotulo,
  eventos,
  ordem,
  linkDoEvento,
  etapaDoCliente,
  aoFechar,
}: {
  id: string;
  rotulo: string;
  eventos: EventoCalendario[];
  ordem: number;
  linkDoEvento: (e: EventoCalendario) => string;
  etapaDoCliente?: boolean;
  aoFechar: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Última semana do mês ou celular: traz o painel para a tela, sem mexer se ele já aparece inteiro
  // Com chaves: no Chrome recente o scrollIntoView devolve uma Promise, que o React tomaria por função de limpeza (erro ao fechar)
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <div ref={ref} id={id} role="region" aria-label={`Eventos de ${rotulo}`} data-testid="painel-dia" style={{ order: ordem }} className="painel-dia col-span-7 scroll-mt-20 scroll-mb-24 border-b border-borda border-l-[3px] border-l-destaque-texto bg-destaque-suave/40">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 sm:px-4">
        <h3 className="text-sm font-semibold text-texto">
          {rotulo} <span className="font-normal text-texto-secundario">· {eventos.length === 1 ? '1 evento' : `${eventos.length} eventos`}</span>
        </h3>
        <Botao variante="fantasma" tamanho="sm" onClick={aoFechar} icone={<X className="h-4 w-4" />} data-testid="fechar-dia">
          Fechar
        </Botao>
      </div>
      <ul className="divide-y divide-borda border-t border-borda bg-superficie">
        {eventos.map((e, i) => (
          <li key={`${e.rotinaId}-${e.tipo}-${i}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-sm sm:px-4" data-testid="evento-do-dia">
            <LinhaEvento e={e} linkDoEvento={linkDoEvento} etapaDoCliente={etapaDoCliente} testidLink="evento-dia-completo" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Período (de/até) que cobre a grade do mês (semanas completas). */
export function periodoDaGrade(ano: number, mes: number) {
  const primeiro = new Date(Date.UTC(ano, mes - 1, 1));
  const inicio = new Date(primeiro.getTime() - primeiro.getUTCDay() * 864e5);
  const ultimo = new Date(Date.UTC(ano, mes, 0));
  const fim = new Date(ultimo.getTime() + (6 - ultimo.getUTCDay()) * 864e5);
  return { de: iso(inicio), ate: iso(fim), inicio, fim };
}

export function useMesCalendario() {
  const hoje = new Date();
  const [ref, setRef] = useState({ ano: hoje.getFullYear(), mes: hoje.getMonth() + 1 });
  const mover = (delta: number) =>
    setRef((r) => {
      const t = r.ano * 12 + (r.mes - 1) + delta;
      return { ano: Math.floor(t / 12), mes: (t % 12) + 1 };
    });
  return { ...ref, mover, hoje: () => setRef({ ano: hoje.getFullYear(), mes: hoje.getMonth() + 1 }) };
}

export function Calendario({
  ano,
  mes,
  eventos,
  aoMover,
  aoHoje,
  linkDoEvento,
  carregando,
  tiposVisiveis,
  extraCabecalho,
  etapaDoCliente,
  listaCurta = false,
}: {
  ano: number;
  mes: number;
  eventos: EventoCalendario[];
  aoMover: (delta: number) => void;
  aoHoje: () => void;
  linkDoEvento: (e: EventoCalendario) => string;
  carregando?: boolean;
  tiposVisiveis: EventoCalendario['tipo'][];
  extraCabecalho?: ReactNode;
  /** Mostra o passo do cliente ("Enviar documentos", "Escritório trabalhando"...) em vez da etapa real interna */
  etapaDoCliente?: boolean;
  /** D305 — lista da gestão: só os próximos dias com eventos; o mês inteiro abre no botão */
  listaCurta?: boolean;
}) {
  const [mesInteiro, setMesInteiro] = useState(false);
  const [visao, setVisao] = useState<'mes' | 'lista'>(() => (typeof window !== 'undefined' && window.innerWidth < 768 ? 'lista' : 'mes'));
  const { inicio, fim } = periodoDaGrade(ano, mes);
  // Ajustes de 10/12 (revisão das telas), item 4: os eventos concluídos não aparecem em lugar nenhum do calendário (prévia, "+N",
  // cartão do dia, lista e contagens), para a equipe e para o cliente. Daqui para baixo, só "visiveis".
  const visiveis = useMemo(() => eventos.filter((e) => !e.concluido), [eventos]);
  const porDia = useMemo(() => {
    const m = new Map<string, EventoCalendario[]>();
    for (const e of visiveis) {
      const k = e.data.slice(0, 10);
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return m;
  }, [visiveis]);
  const hojeIso = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  const dias: Date[] = [];
  for (let t = inicio.getTime(); t <= fim.getTime(); t += 864e5) dias.push(new Date(t));
  const doMes = visiveis.filter((e) => Number(e.data.slice(5, 7)) === mes && Number(e.data.slice(0, 4)) === ano);

  // Lista curta: de hoje em diante (em outro mês, desde o começo). Se não sobrar nenhum dia, mostra o mês inteiro
  const diasDaLista = [...new Set(doMes.map((e) => e.data.slice(0, 10)))];
  const aPartirDeHoje = diasDaLista.some((d) => d >= hojeIso) ? diasDaLista.filter((d) => d >= hojeIso) : diasDaLista;
  const diasCurtos = listaCurta && !mesInteiro ? aPartirDeHoje.slice(0, DIAS_NA_LISTA_CURTA) : diasDaLista;

  // D312 — um dia aberto por vez. Clicar no mesmo dia, "Fechar" ou Esc fecham, e o foco volta para o dia
  const [diaAberto, setDiaAberto] = useState<string | null>(null);
  const fecharDia = useCallback(() => {
    (document.querySelector(`[data-testid="dia-calendario"][data-dia="${diaAberto}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
    setDiaAberto(null);
  }, [diaAberto]);
  useEffect(() => {
    if (!diaAberto) return;
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && fecharDia();
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [diaAberto, fecharDia]);
  // Trocar de mês ou de visão fecha o dia
  useEffect(() => setDiaAberto(null), [ano, mes, visao]);

  return (
    <div className="sombra-suave rounded-2xl border border-borda bg-superficie">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-3">
        {/* D293: quebra a linha no celular — o "carregando..." passava da largura da tela (rolagem lateral) enquanto o mês carregava */}
        <div className="flex flex-wrap items-center gap-1">
          <Botao variante="secundario" tamanho="sm" aria-label="Mês anterior" onClick={() => aoMover(-1)} icone={<ChevronLeft className="h-4 w-4" />} />
          <h2 className="min-w-40 text-center font-semibold text-texto">
            {MESES[mes - 1]} de {ano}
          </h2>
          <Botao variante="secundario" tamanho="sm" aria-label="Próximo mês" onClick={() => aoMover(1)} icone={<ChevronRight className="h-4 w-4" />} />
          <Botao variante="fantasma" tamanho="sm" onClick={aoHoje}>
            Hoje
          </Botao>
          {carregando && <span className="ml-2 text-xs text-texto-terciario">carregando...</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {extraCabecalho}
          <div className="inline-flex rounded-lg border border-borda p-0.5" role="group" aria-label="Visualização">
            <button type="button" aria-pressed={visao === 'mes'} onClick={() => setVisao('mes')} className={cx('inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium', visao === 'mes' ? 'bg-destaque text-sobre-destaque' : 'text-texto-secundario')}>
              <CalendarDays className="h-3.5 w-3.5" /> Mês
            </button>
            <button type="button" aria-pressed={visao === 'lista'} onClick={() => setVisao('lista')} className={cx('inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium', visao === 'lista' ? 'bg-destaque text-sobre-destaque' : 'text-texto-secundario')}>
              <List className="h-3.5 w-3.5" /> Lista
            </button>
          </div>
        </div>
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 border-b border-borda px-4 py-2 text-xs text-texto-secundario" aria-label="Legenda">
        {[...new Set(tiposVisiveis.map((t) => `${TIPOS_EVENTO[t].cor}|${TIPOS_EVENTO[t].losango ? 1 : 0}`))].map((grupo) => {
          const tipos = tiposVisiveis.filter((t) => `${TIPOS_EVENTO[t].cor}|${TIPOS_EVENTO[t].losango ? 1 : 0}` === grupo);
          return (
            <li key={grupo} className="inline-flex items-center gap-1.5">
              <Marcador tipo={tipos[0]} tamanho="md" />
              {tipos.map((t) => TIPOS_EVENTO[t].rotulo).join(' / ')}
            </li>
          );
        })}
        <li className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-perigo-solido" aria-hidden /> Atrasado
        </li>
        {tiposVisiveis.includes('DATA_RECOMENDADA') && (
          <li className="inline-flex items-center gap-1.5">
            <TriangleAlert className="h-3 w-3 text-atencao" aria-hidden /> Vencimento em fim de semana ou feriado (conferir)
          </li>
        )}
      </ul>

      {visao === 'mes' ? (
        <AreaRolagemHorizontal>
          {/* No celular a grade cabe na tela: cada dia mostra o número, um marcador por evento e "+N" */}
          <div className="grid grid-cols-7 md:min-w-[720px]">
            {DIAS_SEMANA.map((d) => (
              <div key={d} style={{ order: -1 }} className="border-b border-borda bg-superficie-elevada py-1.5 text-center text-xs font-semibold text-texto-secundario uppercase md:px-2 md:text-left">
                {d}
              </div>
            ))}
            {dias.map((d, i) => {
              const k = iso(d);
              const doDia = porDia.get(k) ?? [];
              const foraDoMes = d.getUTCMonth() + 1 !== mes;
              const rotuloDia = `${d.getUTCDate()} de ${MESES[d.getUTCMonth()].toLowerCase()}`;
              const aberto = diaAberto === k && doDia.length > 0;
              // A ordem visual põe o painel depois da semana inteira, sem tirá-lo de perto do dia no DOM
              const semana = Math.floor(i / 7) * 10;
              return (
                <Fragment key={k}>
                  <div style={{ order: semana + (i % 7) }} className={cx('relative min-h-18 min-w-0 border-r border-b border-borda p-1 md:min-h-28 md:p-1.5', foraDoMes && 'bg-superficie-elevada/70', aberto && 'bg-destaque-suave')}>
                    <SinalAlertaDoDia eventos={doDia} />
                    {/* O dia inteiro é o alvo: abre (e fecha) a lista completa */}
                    {doDia.length > 0 && (
                      <button
                        type="button"
                        className={cx('absolute inset-0 z-0 h-full w-full cursor-pointer rounded-none hover:bg-destaque-suave/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco', aberto && 'shadow-[inset_0_0_0_2px_var(--color-foco)]')}
                        aria-label={`${rotuloDia}: ${doDia.length === 1 ? '1 evento' : `${doDia.length} eventos`}${doDia.some((e) => e.alerta) ? ', com alerta de vencimento' : ''}. ${aberto ? 'Fechar' : 'Ver todos'}`}
                        aria-expanded={aberto}
                        aria-controls={aberto ? `painel-dia-${k}` : undefined}
                        onClick={() => (aberto ? fecharDia() : setDiaAberto(k))}
                        data-testid="dia-calendario"
                        data-dia={k}
                      />
                    )}
                    <div className="pointer-events-none relative" aria-hidden={doDia.length > 0 || undefined}>
                      <p className={cx('mb-1 text-xs font-medium', k === hojeIso ? 'inline-flex h-5 w-5 items-center justify-center rounded-full bg-destaque text-sobre-destaque' : foraDoMes ? 'text-texto-terciario' : 'text-texto-secundario')}>{d.getUTCDate()}</p>
                      <ul className="flex flex-wrap items-center gap-1 md:block md:space-y-0.5">
                        {doDia.slice(0, 4).map((e, n) => (
                          <li key={`${e.rotinaId}-${e.tipo}-${n}`} className="flex min-w-0 items-center gap-1 text-[11px] leading-tight text-texto md:rounded md:px-1 md:py-0.5" data-testid="evento-dia-previa">
                            <Marcador tipo={e.tipo} atraso={!!e.atraso} />
                            <span className="hidden truncate md:inline">{textoCurto(e)}</span>
                          </li>
                        ))}
                        {doDia.length > 4 && (
                          <li className="text-[11px] text-texto-secundario md:px-1">
                            +{doDia.length - 4}
                            <span className="hidden md:inline"> evento(s)</span>
                          </li>
                        )}
                      </ul>
                    </div>
                  </div>
                  {aberto && <PainelDoDia id={`painel-dia-${k}`} rotulo={rotuloDia} eventos={doDia} ordem={semana + 9} linkDoEvento={linkDoEvento} etapaDoCliente={etapaDoCliente} aoFechar={fecharDia} />}
                </Fragment>
              );
            })}
          </div>
        </AreaRolagemHorizontal>
      ) : doMes.length === 0 ? (
        <EstadoVazio icone={<CalendarDays className="h-10 w-10" />} titulo="Nada agendado neste mês" descricao="Nada por aqui — use as setas no topo para ver outro mês." />
      ) : (
        <>
          <ul className="divide-y divide-borda">
            {diasCurtos.map((dia) => (
              <li key={dia} className="px-4 py-3">
                <p className={cx('mb-1 text-sm font-semibold', dia === hojeIso ? 'text-destaque' : 'text-texto')}>
                  {formatarData(dia + 'T00:00:00Z')} {dia === hojeIso && '(hoje)'}
                </p>
                <ul className="space-y-1">
                  {porDia.get(dia)!.map((e, i) => (
                    <li key={`${e.rotinaId}-${e.tipo}-${i}`} className="flex flex-wrap items-center gap-2 text-sm" data-testid="evento-calendario">
                      <LinhaEvento e={e} linkDoEvento={linkDoEvento} etapaDoCliente={etapaDoCliente} />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {listaCurta && (mesInteiro || diasCurtos.length < diasDaLista.length) && (
            <div className="border-t border-borda px-2 py-1">
              <BotaoVerMais aberto={mesInteiro} aoClicar={() => setMesInteiro(!mesInteiro)} rotulo={`Ver o mês inteiro (${diasDaLista.length} dias)`} testid="ver-mais-calendario" />
            </div>
          )}
        </>
      )}
    </div>
  );
}
