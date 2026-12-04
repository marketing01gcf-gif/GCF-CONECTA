import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, List, TriangleAlert } from 'lucide-react';
import { ROTULO_ORIGEM_DATA_RECOMENDADA, type AlertaVencimento } from '@shared/dominio';
import { formatarData, formatarMoeda } from '../lib/formato';
import { AreaRolagemHorizontal, Badge, Botao, cx, EstadoVazio } from './ui';
import { BadgeAtrasada, BadgeEtapa, BadgeEtapaDoCliente } from './status';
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

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const iso = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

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
}) {
  const [visao, setVisao] = useState<'mes' | 'lista'>(() => (typeof window !== 'undefined' && window.innerWidth < 768 ? 'lista' : 'mes'));
  const { inicio, fim } = periodoDaGrade(ano, mes);
  const porDia = useMemo(() => {
    const m = new Map<string, EventoCalendario[]>();
    for (const e of eventos) {
      const k = e.data.slice(0, 10);
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return m;
  }, [eventos]);
  const hojeIso = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  const dias: Date[] = [];
  for (let t = inicio.getTime(); t <= fim.getTime(); t += 864e5) dias.push(new Date(t));
  const doMes = eventos.filter((e) => Number(e.data.slice(5, 7)) === mes && Number(e.data.slice(0, 4)) === ano);

  return (
    <div className="rounded-xl border border-borda bg-superficie">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-3">
        <div className="flex items-center gap-1">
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
              return (
                <div key={k} className={cx('min-h-28 border-r border-b border-borda p-1.5', foraDoMes && 'bg-superficie-elevada/70')}>
                  <p className={cx('mb-1 text-xs font-medium', k === hojeIso ? 'inline-flex h-5 w-5 items-center justify-center rounded-full bg-destaque text-sobre-destaque' : foraDoMes ? 'text-texto-terciario' : 'text-texto-secundario')}>{d.getUTCDate()}</p>
                  <ul className="space-y-0.5">
                    {doDia.slice(0, 4).map((e, i) => (
                      <li key={`${e.rotinaId}-${e.tipo}-${i}`}>
                        <Link
                          to={linkDoEvento(e)}
                          title={[`${TIPOS_EVENTO[e.tipo].rotulo}: ${e.empresa ? `${e.empresa.razaoSocial} — ` : ''}${e.titulo}`, e.alerta?.mensagem].filter(Boolean).join('\n')}
                          className={cx('flex items-center gap-1 truncate rounded px-1 py-0.5 text-[11px] leading-tight text-texto hover:bg-superficie-elevada', e.concluido && 'text-texto-terciario line-through')}
                        >
                          <Marcador tipo={e.tipo} atraso={!!e.atraso} />
                          <span className="truncate">{e.empresa ? `${TIPOS_EVENTO[e.tipo].curto}: ${e.empresa.razaoSocial}` : e.titulo}</span>
                          <SinalAlerta alerta={e.alerta} />
                        </Link>
                      </li>
                    ))}
                    {doDia.length > 4 && <li className="px-1 text-[11px] text-texto-secundario">+{doDia.length - 4} evento(s)</li>}
                  </ul>
                </div>
              );
            })}
          </div>
        </AreaRolagemHorizontal>
      ) : doMes.length === 0 ? (
        <EstadoVazio icone={<CalendarDays className="h-10 w-10" />} titulo="Nada agendado neste mês" />
      ) : (
        <ul className="divide-y divide-borda">
          {[...new Set(doMes.map((e) => e.data.slice(0, 10)))].map((dia) => (
            <li key={dia} className="px-4 py-3">
              <p className={cx('mb-1 text-sm font-semibold', dia === hojeIso ? 'text-destaque' : 'text-texto')}>
                {formatarData(dia + 'T00:00:00Z')} {dia === hojeIso && '(hoje)'}
              </p>
              <ul className="space-y-1">
                {porDia.get(dia)!.map((e, i) => (
                  <li key={`${e.rotinaId}-${e.tipo}-${i}`} className="flex flex-wrap items-center gap-2 text-sm" data-testid="evento-calendario">
                    <Marcador tipo={e.tipo} tamanho="md" />
                    <span className="text-xs text-texto-secundario">{TIPOS_EVENTO[e.tipo].rotulo}</span>
                    <Link to={linkDoEvento(e)} className={cx('link', e.concluido && 'text-texto-terciario line-through')}>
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
      )}
    </div>
  );
}
