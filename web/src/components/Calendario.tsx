import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type ReactNode, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, List, TriangleAlert, X } from 'lucide-react';
import { ROTULO_ORIGEM_DATA_RECOMENDADA, type AlertaVencimento } from '@shared/dominio';
import { ROTULO_ETAPA, type Etapa } from '@shared/etapa';
import { ROTULO_ETAPA_DO_CLIENTE, type EtapaDoCliente } from '@shared/etapaCliente';
import { siglaGrupo, type GrupoComNumero } from '@shared/grupo';
import { formatarData, formatarMoeda } from '../lib/formato';
import { useCelular } from '../lib/useCelular';
import { useCelularDaGestao } from '../lib/celularDaGestao';
import { AreaRolagemHorizontal, Badge, Botao, cx, Dica, EstadoVazio, Gaveta } from './ui';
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

/** Uma linha da visão "Lista" do mês: tipo, empresa e rotina, valor, etapa e alertas. */
function LinhaEvento({ e, linkDoEvento, etapaDoCliente }: { e: EventoCalendario; linkDoEvento: (e: EventoCalendario) => string; etapaDoCliente?: boolean }) {
  return (
    <>
      <Marcador tipo={e.tipo} tamanho="md" atraso={!!e.atraso} />
      <span className="text-xs text-texto-secundario">{TIPOS_EVENTO[e.tipo].rotulo}</span>
      <MarcaGrupo grupo={e.empresa?.grupo} />
      <Link to={linkDoEvento(e)} className="link min-w-0 [overflow-wrap:anywhere]">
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

// ─────────── O dia aberto (D334) ───────────

/** Grupos do dia aberto, na ordem em que aparecem (os do cliente têm outros tipos de evento). */
const GRUPOS_DO_DIA: { tipo: EventoCalendario['tipo']; titulo: string }[] = [
  { tipo: 'VENCIMENTO', titulo: 'Vencimentos' },
  { tipo: 'PRAZO_INTERNO', titulo: 'Prazos internos' },
  { tipo: 'DATA_RECOMENDADA', titulo: 'Datas recomendadas' },
  { tipo: 'PRAZO_DOCUMENTOS', titulo: 'Documentos a enviar' },
  { tipo: 'GUIA_VENCE', titulo: 'Vencimentos de guias' },
  { tipo: 'ENTREGA_DISPONIVEL', titulo: 'Guias disponibilizadas' },
];

/** A situação num texto só, o que mais importa primeiro: atraso, preferência não atendida ou a etapa. */
function situacaoCurta(e: EventoCalendario, etapaDoCliente?: boolean): { texto: string; atrasada?: boolean } | null {
  if (e.atraso) return { texto: e.atraso === 'CLIENTE' ? 'Atrasada (documentação)' : 'Atrasada', atrasada: true };
  if (e.naoAtendida) return { texto: 'Preferência não atendida' };
  // No prazo de documentos do cliente, o próprio título já diz "Enviar…"
  if (!e.etapa || e.tipo === 'PRAZO_DOCUMENTOS') return null;
  // "Documento pronto (aguardando envio)" → "Documento pronto": na linha compacta vai só o essencial
  return { texto: ((etapaDoCliente ? ROTULO_ETAPA_DO_CLIENTE[e.etapa as EtapaDoCliente] : ROTULO_ETAPA[e.etapa as Etapa]) ?? e.etapa).replace(/ \(.+\)$/, '') };
}

/** Uma linha por evento, no estilo das linhas do próprio dia: marcador, tipo curto, empresa e rotina (sem cortar) e a situação discreta. */
function EventoDoDia({ e, linkDoEvento, etapaDoCliente, comAlerta, testid = 'evento-do-dia' }: { e: EventoCalendario; linkDoEvento: (e: EventoCalendario) => string; etapaDoCliente?: boolean; comAlerta: boolean; testid?: string }) {
  const situacao = situacaoCurta(e, etapaDoCliente);
  const complemento = [e.valorCentavos != null && formatarMoeda(e.valorCentavos), e.tipo === 'DATA_RECOMENDADA' && e.origem && ROTULO_ORIGEM_DATA_RECOMENDADA[e.origem]].filter(Boolean);
  return (
    // A linha inteira abre a rotina (o link se estende até as bordas dela); só o ⚠ fica por cima
    <li className="relative flex min-h-11 items-center gap-2 rounded-md px-1.5 py-1 text-xs leading-5 hover:bg-linha-empresa-hover pointer-fine:min-h-0" data-testid={testid}>
      {/* O marcador acompanha a primeira linha do texto */}
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <span className="flex h-5 shrink-0 items-center">
          <Marcador tipo={e.tipo} atraso={!!e.atraso} />
        </span>
        <span className="min-w-0 flex-1 text-texto-secundario [overflow-wrap:anywhere]">
          {TIPOS_EVENTO[e.tipo].curto}{' '}
          {e.empresa?.grupo && <span title={e.empresa.grupo.nome}>{siglaGrupo(e.empresa.grupo)} · </span>}
          <Link to={linkDoEvento(e)} className="font-medium text-texto after:absolute after:inset-0 after:rounded-md hover:underline" data-testid="evento-dia-completo">
            {e.empresa ? `${e.empresa.razaoSocial} — ` : ''}
            {e.titulo}
          </Link>
          {complemento.map((c) => (
            <span key={c as string}>{'\u00a0· '}{c}</span>
          ))}
          {situacao && (
            <span data-testid="situacao-evento">
              {'\u00a0· '}
              <span className={cx(situacao.atrasada && 'font-medium text-perigo')}>{situacao.texto}</span>
            </span>
          )}
        </span>
      </div>
      {comAlerta && (
        <span className="relative z-10 flex">
          <SinalAlerta alerta={e.alerta} />
        </span>
      )}
    </li>
  );
}

/** Conteúdo do dia aberto, igual no cartão (computador e tablet) e na folha (celular): data, "Fechar" e os eventos por tipo. */
function ConteudoDoDia({ rotulo, eventos, linkDoEvento, etapaDoCliente, aoFechar }: { rotulo: string; eventos: EventoCalendario[]; linkDoEvento: (e: EventoCalendario) => string; etapaDoCliente?: boolean; aoFechar: () => void }) {
  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-borda py-1 pr-1.5 pl-3">
        <h3 className="subtitulo">
          {rotulo} <span className="font-normal text-texto-secundario">· {eventos.length === 1 ? '1 evento' : `${eventos.length} eventos`}</span>
        </h3>
        <button type="button" onClick={() => aoFechar()} className="inline-flex shrink-0 items-center justify-center rounded-md p-1.5 text-texto-secundario hover:bg-superficie-elevada hover:text-texto" aria-label="Fechar" data-testid="fechar-dia">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-1.5 py-2" data-testid="eventos-do-dia">
        {GRUPOS_DO_DIA.map(({ tipo, titulo }) => {
          const doGrupo = eventos.filter((e) => e.tipo === tipo);
          if (doGrupo.length === 0) return null;
          // O mesmo ⚠ em todos os vencimentos do dia aparece uma vez só, no título do grupo
          const mensagens = new Set(doGrupo.map((e) => e.alerta?.mensagem ?? ''));
          const alertaDoGrupo = mensagens.size === 1 ? doGrupo[0].alerta : null;
          return (
            <section key={tipo} aria-label={titulo} data-testid="grupo-do-dia">
              <div className="flex items-center justify-between gap-2 px-1.5">
                <p className="text-xs font-semibold text-texto-secundario">
                  {titulo} <span className="font-normal">({doGrupo.length})</span>
                </p>
                <SinalAlerta alerta={alertaDoGrupo} />
              </div>
              <ul className="mt-0.5">
                {doGrupo.map((e, i) => (
                  <EventoDoDia key={`${e.rotinaId}-${e.tipo}-${i}`} e={e} linkDoEvento={linkDoEvento} etapaDoCliente={etapaDoCliente} comAlerta={!alertaDoGrupo && !!e.alerta} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}

const LARGURA_DO_CARTAO = 360;
const ALTURA_MAXIMA_DO_CARTAO = 440;
/** Com esta altura livre abaixo do dia, o cartão desce a partir dele; com menos, cresce para cima */
const ALTURA_CONFORTAVEL = 300;
/** Barra do topo (3.5rem) e uma folga até as bordas da tela */
const TOPO_DA_TELA = 56;
const FOLGA = 12;

/**
 * D334 — o cartão flutuante do dia: abre por cima do calendário, preso ao dia clicado (acompanha a rolagem da página), e
 * rola por dentro. Alinha com o dia pela esquerda ou, na metade direita do mês, pela direita; perto do rodapé da tela,
 * cresce para cima. A grade não se mexe. Fecha no clique fora, no X, com Esc ou quando o Tab sai dele. Clicar em outro dia
 * troca o cartão de lugar.
 */
function CartaoDoDia({ id, dia, rotulo, calendario, aoFechar, children }: { id: string; dia: string; rotulo: string; calendario: RefObject<HTMLDivElement | null>; aoFechar: (devolverFoco: boolean) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [estilo, setEstilo] = useState<CSSProperties>({ opacity: 0, width: LARGURA_DO_CARTAO });
  const posicionar = useCallback(() => {
    const caixa = calendario.current?.getBoundingClientRect();
    const celula = celulaDoDia(dia)?.getBoundingClientRect();
    if (!caixa || !celula || !ref.current) return;
    const largura = Math.min(LARGURA_DO_CARTAO, caixa.width - 2 * FOLGA);
    const aDireita = celula.left + celula.width / 2 > caixa.left + caixa.width / 2;
    const esquerda = Math.min(Math.max((aDireita ? celula.right - largura : celula.left) - caixa.left, FOLGA), caixa.width - largura - FOLGA);
    const topo = Math.max(celula.top, TOPO_DA_TELA + FOLGA);
    const base = Math.min(celula.bottom, window.innerHeight - FOLGA);
    const [abaixo, acima] = [window.innerHeight - FOLGA - topo, base - TOPO_DA_TELA - FOLGA];
    const conteudo = [...ref.current.children].reduce((soma, filho) => soma + filho.scrollHeight, 2);
    const paraCima = abaixo < Math.min(conteudo, ALTURA_CONFORTAVEL) && acima > abaixo;
    setEstilo({
      width: largura,
      left: esquerda,
      maxHeight: Math.min(ALTURA_MAXIMA_DO_CARTAO, Math.max(200, paraCima ? acima : abaixo)),
      ...(paraCima ? { bottom: caixa.bottom - base } : { top: topo - caixa.top }),
    });
  }, [calendario, dia]);
  useLayoutEffect(posicionar, [posicionar]);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    window.addEventListener('resize', posicionar);
    const fora = (e: MouseEvent | TouchEvent) => {
      const alvo = e.target as Element;
      // No dia, quem decide é o clique dele (fecha o mesmo dia ou abre o outro)
      if (!ref.current?.contains(alvo) && !alvo.closest('[data-dia]')) aoFechar(false);
    };
    document.addEventListener('mousedown', fora);
    document.addEventListener('touchstart', fora, { passive: true });
    return () => {
      window.removeEventListener('resize', posicionar);
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('touchstart', fora);
    };
  }, [posicionar, aoFechar]);
  const aoSairOFoco = (e: FocusEvent<HTMLDivElement>) => {
    const para = e.relatedTarget;
    if (para && !e.currentTarget.contains(para) && !para.closest('[data-dia]')) aoFechar(false);
  };
  return (
    <div
      ref={ref}
      id={id}
      role="dialog"
      aria-label={`Eventos de ${rotulo}`}
      tabIndex={-1}
      style={estilo}
      onBlur={aoSairOFoco}
      // O cartão abre sob o ponteiro: o segundo clique de um duplo clique no dia não pode abrir uma rotina sem querer
      onClickCapture={(e) => e.detail > 1 && e.preventDefault()}
      className="surgir absolute z-20 flex flex-col rounded-xl border border-borda-forte bg-superficie shadow-lg outline-none"
      data-testid="painel-dia"
    >
      {children}
    </div>
  );
}

const celulaDoDia = (dia: string) => document.querySelector<HTMLElement>(`[data-testid="dia-calendario"][data-dia="${dia}"]`);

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

  // D334 — um dia aberto por vez: cartão preso ao dia ou, no celular, folha que sobe de baixo. No X e no Esc, o foco volta ao dia
  const [diaAberto, setDiaAberto] = useState<string | null>(null);
  const celular = useCelular();
  const calendario = useRef<HTMLDivElement>(null);
  const fecharDia = useCallback(
    (devolverFoco = true) => {
      if (devolverFoco && diaAberto) celulaDoDia(diaAberto)?.focus({ preventScroll: true });
      setDiaAberto(null);
    },
    [diaAberto],
  );
  useEffect(() => {
    // Na folha do celular, quem cuida do Esc é a própria folha
    if (!diaAberto || celular) return;
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && fecharDia();
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [diaAberto, celular, fecharDia]);
  // Trocar de mês ou de visão fecha o dia
  useEffect(() => setDiaAberto(null), [ano, mes, visao]);
  const eventosDoDia = (diaAberto && porDia.get(diaAberto)) || [];
  const rotuloDoDia = (k: string) => `${Number(k.slice(8, 10))} de ${MESES[Number(k.slice(5, 7)) - 1].toLowerCase()}`;
  const conteudoDoDia = diaAberto && eventosDoDia.length > 0 && <ConteudoDoDia rotulo={rotuloDoDia(diaAberto)} eventos={eventosDoDia} linkDoEvento={linkDoEvento} etapaDoCliente={etapaDoCliente} aoFechar={fecharDia} />;
  // D338 — celular da gestão (o cliente e o Fiscal não mudam): legenda recolhida e uma linha por evento na lista
  const celularDaGestao = useCelularDaGestao();
  const legenda = (
    <ul className={cx('flex flex-wrap gap-x-4 gap-y-1 text-xs text-texto-secundario', celularDaGestao ? 'pb-3' : 'border-b border-borda px-4 py-2')} aria-label="Legenda">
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
  );

  return (
    <div ref={calendario} className="sombra-suave relative rounded-2xl border border-borda bg-bloco">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-3">
        {/* D293: quebra a linha no celular — o "carregando..." passava da largura da tela (rolagem lateral) enquanto o mês carregava */}
        <div className="flex flex-wrap items-center gap-1">
          <Botao variante="secundario" tamanho="sm" aria-label="Mês anterior" onClick={() => aoMover(-1)} icone={<ChevronLeft className="h-4 w-4" />} />
          <h2 className="titulo-secao min-w-40 text-center">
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

      {celularDaGestao ? (
        // D338 — no celular a legenda fica recolhida: na lista, cada evento já diz o tipo por extenso ("Venc.", "Prazo", "Rec.")
        <details className="border-b border-borda px-4 text-xs text-texto-secundario" data-testid="legenda-calendario">
          <summary className="flex cursor-pointer items-center font-medium">Legenda</summary>
          {legenda}
        </details>
      ) : (
        legenda
      )}

      {diaAberto &&
        conteudoDoDia &&
        (celular ? (
          <Gaveta aberto aoFechar={fecharDia} rotulo={`Eventos de ${rotuloDoDia(diaAberto)}`} lado="baixo" testid="painel-dia">
            {conteudoDoDia}
          </Gaveta>
        ) : (
          <CartaoDoDia key={diaAberto} id={`painel-dia-${diaAberto}`} dia={diaAberto} rotulo={rotuloDoDia(diaAberto)} calendario={calendario} aoFechar={fecharDia}>
            {conteudoDoDia}
          </CartaoDoDia>
        ))}

      {visao === 'mes' ? (
        <AreaRolagemHorizontal>
          {/* No celular a grade cabe na tela: cada dia mostra o número, um marcador por evento e "+N" */}
          <div className="grid grid-cols-7 md:min-w-[720px]">
            {DIAS_SEMANA.map((d) => (
              <div key={d} className="dia-semana border-b border-borda bg-cabecalho-tabela py-1.5 text-center text-xs font-semibold text-texto-secundario md:px-2 md:text-left">
                {d}
              </div>
            ))}
            {dias.map((d, i) => {
              const k = iso(d);
              const doDia = porDia.get(k) ?? [];
              const foraDoMes = d.getUTCMonth() + 1 !== mes;
              const fimDeSemana = i % 7 === 0 || i % 7 === 6;
              const rotuloDia = rotuloDoDia(k);
              const aberto = diaAberto === k && doDia.length > 0;
              return (
                <div
                  key={k}
                  className={cx(
                    'relative min-h-18 min-w-0 border-r border-b border-borda p-1 md:min-h-28 md:p-1.5',
                    aberto ? 'bg-destaque-suave' : foraDoMes || fimDeSemana ? 'dia-apagado' : 'branco-no-claro',
                    foraDoMes && !aberto && 'bg-superficie-elevada/70',
                    k === hojeIso && 'dia-hoje',
                  )}
                >
                  <SinalAlertaDoDia eventos={doDia} />
                  {/* O dia inteiro é o alvo: abre (e fecha) a lista completa */}
                  {doDia.length > 0 && (
                    <button
                      type="button"
                      className={cx('absolute inset-0 z-0 h-full w-full cursor-pointer rounded-none hover:bg-destaque-suave/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco', aberto && 'shadow-[inset_0_0_0_2px_var(--color-foco)]')}
                      aria-label={`${rotuloDia}: ${doDia.length === 1 ? '1 evento' : `${doDia.length} eventos`}${doDia.some((e) => e.alerta) ? ', com alerta de vencimento' : ''}. ${aberto ? 'Fechar' : 'Ver todos'}`}
                      aria-haspopup="dialog"
                      aria-expanded={aberto}
                      aria-controls={aberto && !celular ? `painel-dia-${k}` : undefined}
                      onClick={() => (aberto ? fecharDia() : setDiaAberto(k))}
                      data-testid="dia-calendario"
                      data-dia={k}
                    />
                  )}
                  <div className="pointer-events-none relative" aria-hidden={doDia.length > 0 || undefined}>
                    <p className={cx('mb-1 text-xs font-medium', k === hojeIso ? 'numero-hoje inline-flex h-5 w-5 items-center justify-center rounded-full bg-destaque text-sobre-destaque' : foraDoMes ? 'text-texto-terciario' : 'text-texto-secundario')}>{d.getUTCDate()}</p>
                    <ul className="flex flex-wrap items-center gap-1 md:block md:space-y-0.5">
                      {doDia.slice(0, 4).map((e, n) => (
                        <li key={`${e.rotinaId}-${e.tipo}-${n}`} className="flex min-w-0 items-center gap-1 text-xs leading-tight text-texto md:rounded md:px-1 md:py-0.5" data-testid="evento-dia-previa">
                          <Marcador tipo={e.tipo} atraso={!!e.atraso} />
                          <span className="hidden truncate md:inline">{textoCurto(e)}</span>
                        </li>
                      ))}
                      {doDia.length > 4 && (
                        <li className="text-xs text-texto-secundario md:px-1">
                          +{doDia.length - 4}
                          <span className="hidden md:inline"> evento(s)</span>
                        </li>
                      )}
                    </ul>
                  </div>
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
              <li key={dia} className={celularDaGestao ? 'px-2.5 py-2' : 'px-4 py-3'}>
                <p className={cx('mb-1 text-sm font-semibold', dia === hojeIso ? 'text-destaque' : 'text-texto', celularDaGestao && 'px-1.5')}>
                  {formatarData(dia + 'T00:00:00Z')} {dia === hojeIso && '(hoje)'}
                </p>
                {celularDaGestao ? (
                  <ul>
                    {porDia.get(dia)!.map((e, i) => (
                      <EventoDoDia key={`${e.rotinaId}-${e.tipo}-${i}`} e={e} linkDoEvento={linkDoEvento} etapaDoCliente={etapaDoCliente} comAlerta={!!e.alerta} testid="evento-calendario" />
                    ))}
                  </ul>
                ) : (
                  <ul className="space-y-1">
                    {porDia.get(dia)!.map((e, i) => (
                      <li key={`${e.rotinaId}-${e.tipo}-${i}`} className="flex flex-wrap items-center gap-2 text-sm" data-testid="evento-calendario">
                        <LinhaEvento e={e} linkDoEvento={linkDoEvento} etapaDoCliente={etapaDoCliente} />
                      </li>
                    ))}
                  </ul>
                )}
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
