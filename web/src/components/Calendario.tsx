import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, List, TriangleAlert } from 'lucide-react';
import { ROTULO_ORIGEM_DATA_RECOMENDADA, type AlertaVencimento } from '@shared/dominio';
import { formatarData, formatarMoeda } from '../lib/formato';
import { AreaRolagemHorizontal, Badge, Botao, cx, EstadoVazio } from './ui';
import { BadgeAtrasada, BadgeEtapa, BadgeEtapaDoCliente } from './status';
import { BotaoVerMais } from './verMais';
import { SERIE } from '../lib/tema';

export interface EventoCalendario {
  data: string;
  tipo: 'VENCIMENTO' | 'PRAZO_DOCUMENTOS' | 'PRAZO_INTERNO' | 'ENTREGA_DISPONIVEL' | 'GUIA_VENCE' | 'DATA_RECOMENDADA';
  titulo: string;
  rotinaId: string;
  empresa?: { id: string; razaoSocial: string };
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
// Três cores (slots 1–3 da paleta validada, seguros em todos os pares para daltonismo; degraus do
// tema escuro em lib/tema.ts): vencimento = azul · prazos = laranja · guias = verde-água.
// A data recomendada é um prazo (laranja) e se distingue pela FORMA (losango) e pelo rótulo "Rec.:",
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
      className={cx('shrink-0', tamanho === 'sm' ? 'h-2 w-2' : 'h-2.5 w-2.5', t.losango ? 'rotate-45 rounded-[1px]' : 'rounded-full', atraso && 'ring-2 ring-perigo-solido')}
      style={{ background: t.cor }}
      aria-hidden
    />
  );
}

function SinalAlerta({ alerta }: { alerta?: AlertaVencimento | null }) {
  if (!alerta) return null;
  return (
    <span title={alerta.mensagem} className="inline-flex shrink-0 text-atencao" data-testid="alerta-vencimento">
      <TriangleAlert className="h-3 w-3" aria-label={alerta.mensagem} />
    </span>
  );
}

const DIAS_NA_LISTA_CURTA = 5;
const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const iso = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

/** Texto curto do evento na célula do dia (cortado com reticências). */
const textoCurto = (e: EventoCalendario) => (e.empresa ? `${TIPOS_EVENTO[e.tipo].curto}: ${e.empresa.razaoSocial}` : e.titulo);
/** Texto inteiro do evento no cartão do dia (D269). */
const textoCompleto = (e: EventoCalendario) => `${TIPOS_EVENTO[e.tipo].curto}: ${e.empresa ? `${e.empresa.razaoSocial} — ` : ''}${e.titulo}`;

/** Onde o cartão do dia aparece: sobre o dia, um pouco maior, sempre dentro da tela (posição fixa: a grade não se mexe). */
interface PosicaoCartao {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

function posicionarCartao(el: HTMLElement): PosicaoCartao {
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(Math.max(r.width * 1.6, 260), 380, vw - 16);
  const left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), vw - width - 8);
  const abaixo = vh - r.top - 8;
  // Perto do rodapé da tela, o cartão cresce para cima (preso ao fim do dia)
  if (abaixo >= 240) return { left, width, top: Math.max(8, r.top - 6), maxHeight: abaixo };
  return { left, width, bottom: Math.max(8, vh - r.bottom - 6), maxHeight: Math.max(200, r.bottom - 8) };
}

/**
 * D269 — cartão flutuante do dia: TODOS os eventos (pendentes: os concluídos não aparecem no calendário), sem cortar o
 * texto, com as mesmas cores e marcadores. O clique no evento abre a rotina. Fica DENTRO da célula no DOM (o Tab segue do dia para os eventos),
 * mas com posição fixa (não empurra a grade nem cria rolagem lateral).
 */
function CartaoDoDia({
  id,
  rotulo,
  eventos,
  posicao,
  linkDoEvento,
  aoEntrar,
  aoSair,
}: {
  id: string;
  rotulo: string;
  eventos: EventoCalendario[];
  posicao: PosicaoCartao;
  linkDoEvento: (e: EventoCalendario) => string;
  aoEntrar: () => void;
  aoSair: () => void;
}) {
  return (
    <div
      id={id}
      role="group"
      aria-label={`Eventos de ${rotulo}`}
      data-cartao-dia
      data-testid="cartao-dia"
      className="cartao-dia fixed z-40 flex flex-col overflow-hidden rounded-xl border border-borda-forte bg-superficie shadow-xl shadow-black/30"
      style={{ left: posicao.left, width: posicao.width, top: posicao.top, bottom: posicao.bottom, maxHeight: posicao.maxHeight }}
      onMouseEnter={aoEntrar}
      onMouseLeave={aoSair}
    >
      <p className="border-b border-borda px-3 py-2 text-xs font-semibold text-texto">
        {rotulo} · {eventos.length} evento(s)
      </p>
      <ul className="min-h-0 space-y-0.5 overflow-y-auto p-1.5">
        {eventos.map((e, i) => (
          <li key={`${e.rotinaId}-${e.tipo}-${i}`}>
            <Link
              to={linkDoEvento(e)}
              title={[TIPOS_EVENTO[e.tipo].rotulo, e.alerta?.mensagem].filter(Boolean).join('\n')}
              className="flex items-start gap-1.5 rounded-md px-1.5 py-1 text-xs leading-snug text-texto hover:bg-superficie-elevada"
              data-testid="evento-dia-completo"
            >
              <span className="mt-1 inline-flex">
                <Marcador tipo={e.tipo} atraso={!!e.atraso} />
              </span>
              <span className="min-w-0 break-words">{textoCompleto(e)}</span>
              <SinalAlerta alerta={e.alerta} />
            </Link>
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

  // D269 — cartão do dia (um por vez): abre ao passar o mouse, focar com o teclado ou tocar; fecha ao sair, com Esc,
  // ao rolar a tela ou ao mudar o tamanho da janela
  const [aberto, setAberto] = useState<{ dia: string; posicao: PosicaoCartao } | null>(null);
  const timer = useRef<number | null>(null);
  const abertoEm = useRef(0);
  // Depois do Esc o foco volta ao dia: esse foco não reabre o cartão
  const ignorarProximoFoco = useRef(false);
  const cancelarFechar = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const fechar = () => {
    cancelarFechar();
    setAberto(null);
  };
  const agendarFechar = () => {
    cancelarFechar();
    timer.current = window.setTimeout(() => setAberto(null), 150);
  };
  const abrir = (dia: string, el: HTMLElement) => {
    cancelarFechar();
    setAberto((atual) => {
      if (atual?.dia === dia) return atual;
      abertoEm.current = Date.now();
      return { dia, posicao: posicionarCartao(el) };
    });
  };
  // No toque, o mesmo gesto dispara "entrar", "focar" e "clicar": o clique logo depois de abrir não fecha
  const alternar = (dia: string, el: HTMLElement) => (aberto?.dia === dia && Date.now() - abertoEm.current > 400 ? fechar() : abrir(dia, el));
  useEffect(() => {
    if (!aberto) return;
    // Fechou com o foco dentro do cartão (rolagem ou janela): o foco volta para o dia, em vez de se perder
    const fecharDevolvendoFoco = () => {
      const ativo = document.activeElement;
      if (ativo && typeof ativo.closest === 'function' && ativo.closest('[data-cartao-dia]')) {
        ignorarProximoFoco.current = true;
        (document.querySelector(`[data-testid="dia-calendario"][data-dia="${aberto.dia}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
        ignorarProximoFoco.current = false;
      }
      setAberto(null);
    };
    const aoRolar = (ev: Event) => {
      const alvo = ev.target as Element | null;
      if (alvo && typeof alvo.closest === 'function' && alvo.closest('[data-cartao-dia]')) return; // rolagem dentro do cartão
      fecharDevolvendoFoco();
    };
    const aoRedimensionar = () => fecharDevolvendoFoco();
    window.addEventListener('scroll', aoRolar, true);
    window.addEventListener('resize', aoRedimensionar);
    return () => {
      window.removeEventListener('scroll', aoRolar, true);
      window.removeEventListener('resize', aoRedimensionar);
    };
  }, [aberto]);
  useEffect(() => () => cancelarFechar(), []);
  // Trocar de mês ou de visão fecha o cartão
  useEffect(() => setAberto(null), [ano, mes, visao]);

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
          <div className="grid min-w-[720px] grid-cols-7">
            {DIAS_SEMANA.map((d) => (
              <div key={d} className="border-b border-borda bg-superficie-elevada px-2 py-1.5 text-xs font-semibold text-texto-secundario uppercase">
                {d}
              </div>
            ))}
            {dias.map((d) => {
              const k = iso(d);
              const doDia = porDia.get(k) ?? [];
              const foraDoMes = d.getUTCMonth() + 1 !== mes;
              const rotuloDia = `${d.getUTCDate()} de ${MESES[d.getUTCMonth()].toLowerCase()}`;
              return (
                <div
                  key={k}
                  className={cx('relative min-h-28 border-r border-b border-borda p-1.5', foraDoMes && 'bg-superficie-elevada/70', aberto?.dia === k && 'bg-destaque-suave/40')}
                  onMouseLeave={() => doDia.length && agendarFechar()}
                  onBlur={(ev) => {
                    // Fecha quando o foco sai da célula e do cartão (o cartão está dentro da célula)
                    if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) fechar();
                  }}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Escape' && aberto?.dia === k) {
                      fechar();
                      ignorarProximoFoco.current = true;
                      (ev.currentTarget.querySelector('[data-testid="dia-calendario"]') as HTMLElement | null)?.focus();
                      ignorarProximoFoco.current = false;
                    }
                  }}
                >
                  {/* D269 — o dia inteiro é o alvo (mouse, teclado e toque): abre o cartão com todos os eventos */}
                  {doDia.length > 0 && (
                    <button
                      type="button"
                      className="absolute inset-0 z-0 h-full w-full cursor-pointer rounded-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-destaque"
                      aria-label={`${rotuloDia}: ${doDia.length} evento(s). Ver todos`}
                      aria-expanded={aberto?.dia === k}
                      aria-controls={aberto?.dia === k ? `cartao-dia-${k}` : undefined}
                      onMouseEnter={(ev) => abrir(k, ev.currentTarget)}
                      // Fechado pela rolagem com o mouse parado em cima: mexer o mouse reabre
                      onMouseMove={(ev) => aberto?.dia !== k && abrir(k, ev.currentTarget)}
                      onFocus={(ev) => !ignorarProximoFoco.current && abrir(k, ev.currentTarget)}
                      onClick={(ev) => alternar(k, ev.currentTarget)}
                      data-testid="dia-calendario"
                      data-dia={k}
                    />
                  )}
                  <div className="pointer-events-none relative" aria-hidden={doDia.length > 0 || undefined}>
                    <p className={cx('mb-1 text-xs font-medium', k === hojeIso ? 'inline-flex h-5 w-5 items-center justify-center rounded-full bg-destaque text-sobre-destaque' : foraDoMes ? 'text-texto-terciario' : 'text-texto-secundario')}>{d.getUTCDate()}</p>
                    <ul className="space-y-0.5">
                      {doDia.slice(0, 4).map((e, i) => (
                        <li
                          key={`${e.rotinaId}-${e.tipo}-${i}`}
                          className="flex items-center gap-1 truncate rounded px-1 py-0.5 text-[11px] leading-tight text-texto"
                          data-testid="evento-dia-previa"
                        >
                          <Marcador tipo={e.tipo} atraso={!!e.atraso} />
                          <span className="truncate">{textoCurto(e)}</span>
                          <SinalAlerta alerta={e.alerta} />
                        </li>
                      ))}
                      {doDia.length > 4 && <li className="px-1 text-[11px] text-texto-secundario">+{doDia.length - 4} evento(s)</li>}
                    </ul>
                  </div>
                  {aberto?.dia === k && (
                    <CartaoDoDia
                      id={`cartao-dia-${k}`}
                      rotulo={rotuloDia}
                      eventos={doDia}
                      posicao={aberto.posicao}
                      linkDoEvento={linkDoEvento}
                      aoEntrar={cancelarFechar}
                      aoSair={agendarFechar}
                    />
                  )}
                </div>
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
                      <Marcador tipo={e.tipo} tamanho="md" />
                      <span className="text-xs text-texto-secundario">{TIPOS_EVENTO[e.tipo].rotulo}</span>
                      <Link to={linkDoEvento(e)} className="link">
                        {e.empresa ? `${e.empresa.razaoSocial} — ` : ''}
                        {e.titulo}
                      </Link>
                      {e.valorCentavos != null && <span className="text-xs text-texto-secundario">{formatarMoeda(e.valorCentavos)}</span>}
                      {etapaDoCliente ? <BadgeEtapaDoCliente etapa={e.etapa} /> : <BadgeEtapa etapa={e.etapa} />}
                      {e.tipo === 'DATA_RECOMENDADA' && e.origem && <span className="text-xs text-texto-secundario">({ROTULO_ORIGEM_DATA_RECOMENDADA[e.origem]})</span>}
                      {e.naoAtendida && <Badge cor="ambar">Preferência não atendida</Badge>}
                      <BadgeAtrasada motivo={e.atraso} />
                      {e.alerta && (
                        <span className="inline-flex items-center gap-1 text-xs text-atencao" data-testid="alerta-vencimento">
                          <TriangleAlert className="h-3.5 w-3.5" aria-hidden /> {e.alerta.mensagem}
                        </span>
                      )}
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
