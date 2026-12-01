import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, List } from 'lucide-react';
import { formatarData, formatarMoeda } from '../lib/formato';
import { Botao, cx, EstadoVazio } from './ui';
import { BadgeAtrasada, BadgeStatusRotina } from './status';

export interface EventoCalendario {
  data: string;
  tipo: 'VENCIMENTO' | 'PRAZO_DOCUMENTOS' | 'PRAZO_INTERNO' | 'ENTREGA_DISPONIVEL' | 'GUIA_VENCE';
  titulo: string;
  rotinaId: string;
  empresa?: { id: string; razaoSocial: string };
  status: string;
  concluido: boolean;
  atraso: 'CLIENTE' | 'INTERNO' | null;
  valorCentavos?: number | null;
}

// Identidade do tipo de evento: marcador colorido + texto (a cor nunca carrega o significado sozinha).
// Três cores (slots 1–3 da paleta validada, seguros em todos os pares para daltonismo):
// vencimento = azul · prazos = laranja · guias = verde-água.
export const TIPOS_EVENTO: Record<EventoCalendario['tipo'], { rotulo: string; cor: string }> = {
  VENCIMENTO: { rotulo: 'Vencimento fiscal', cor: '#257de0' },
  PRAZO_DOCUMENTOS: { rotulo: 'Prazo para enviar documentos', cor: '#f47230' },
  PRAZO_INTERNO: { rotulo: 'Prazo interno', cor: '#f47230' },
  ENTREGA_DISPONIVEL: { rotulo: 'Guia disponibilizada', cor: '#00b894' },
  GUIA_VENCE: { rotulo: 'Vencimento da guia', cor: '#00b894' },
};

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
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-1">
          <Botao variante="secundario" tamanho="sm" aria-label="Mês anterior" onClick={() => aoMover(-1)} icone={<ChevronLeft className="h-4 w-4" />} />
          <h2 className="min-w-40 text-center font-semibold text-slate-800">
            {MESES[mes - 1]} de {ano}
          </h2>
          <Botao variante="secundario" tamanho="sm" aria-label="Próximo mês" onClick={() => aoMover(1)} icone={<ChevronRight className="h-4 w-4" />} />
          <Botao variante="fantasma" tamanho="sm" onClick={aoHoje}>
            Hoje
          </Botao>
          {carregando && <span className="ml-2 text-xs text-slate-400">carregando...</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {extraCabecalho}
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5" role="group" aria-label="Visualização">
            <button type="button" aria-pressed={visao === 'mes'} onClick={() => setVisao('mes')} className={cx('inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium', visao === 'mes' ? 'bg-marca-700 text-white' : 'text-slate-600')}>
              <CalendarDays className="h-3.5 w-3.5" /> Mês
            </button>
            <button type="button" aria-pressed={visao === 'lista'} onClick={() => setVisao('lista')} className={cx('inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium', visao === 'lista' ? 'bg-marca-700 text-white' : 'text-slate-600')}>
              <List className="h-3.5 w-3.5" /> Lista
            </button>
          </div>
        </div>
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 border-b border-slate-100 px-4 py-2 text-xs text-slate-600" aria-label="Legenda">
        {[...new Set(tiposVisiveis.map((t) => TIPOS_EVENTO[t].cor))].map((cor) => (
          <li key={cor} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: cor }} aria-hidden />
            {tiposVisiveis.filter((t) => TIPOS_EVENTO[t].cor === cor).map((t) => TIPOS_EVENTO[t].rotulo).join(' / ')}
          </li>
        ))}
        <li className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-red-600" aria-hidden /> Atrasado
        </li>
      </ul>

      {visao === 'mes' ? (
        <div className="overflow-x-auto">
          <div className="grid min-w-[720px] grid-cols-7">
            {DIAS_SEMANA.map((d) => (
              <div key={d} className="border-b border-slate-100 bg-slate-50 px-2 py-1.5 text-xs font-semibold text-slate-500 uppercase">
                {d}
              </div>
            ))}
            {dias.map((d) => {
              const k = iso(d);
              const doDia = porDia.get(k) ?? [];
              const foraDoMes = d.getUTCMonth() + 1 !== mes;
              return (
                <div key={k} className={cx('min-h-28 border-r border-b border-slate-100 p-1.5', foraDoMes && 'bg-slate-50/70')}>
                  <p className={cx('mb-1 text-xs font-medium', k === hojeIso ? 'inline-flex h-5 w-5 items-center justify-center rounded-full bg-marca-700 text-white' : foraDoMes ? 'text-slate-300' : 'text-slate-600')}>{d.getUTCDate()}</p>
                  <ul className="space-y-0.5">
                    {doDia.slice(0, 4).map((e, i) => (
                      <li key={`${e.rotinaId}-${e.tipo}-${i}`}>
                        <Link
                          to={linkDoEvento(e)}
                          title={`${TIPOS_EVENTO[e.tipo].rotulo}: ${e.empresa ? `${e.empresa.razaoSocial} — ` : ''}${e.titulo}`}
                          className={cx('flex items-center gap-1 truncate rounded px-1 py-0.5 text-[11px] leading-tight text-slate-700 hover:bg-slate-100', e.concluido && 'text-slate-400 line-through')}
                        >
                          <span className={cx('h-2 w-2 shrink-0 rounded-full', e.atraso && 'ring-2 ring-red-600')} style={{ background: TIPOS_EVENTO[e.tipo].cor }} aria-hidden />
                          <span className="truncate">{e.empresa ? `${e.tipo === 'PRAZO_INTERNO' ? 'Prazo: ' : 'Venc.: '}${e.empresa.razaoSocial}` : e.titulo}</span>
                        </Link>
                      </li>
                    ))}
                    {doDia.length > 4 && <li className="px-1 text-[11px] text-slate-500">+{doDia.length - 4} evento(s)</li>}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      ) : doMes.length === 0 ? (
        <EstadoVazio icone={<CalendarDays className="h-10 w-10" />} titulo="Nada agendado neste mês" />
      ) : (
        <ul className="divide-y divide-slate-100">
          {[...new Set(doMes.map((e) => e.data.slice(0, 10)))].map((dia) => (
            <li key={dia} className="px-4 py-3">
              <p className={cx('mb-1 text-sm font-semibold', dia === hojeIso ? 'text-marca-700' : 'text-slate-800')}>
                {formatarData(dia + 'T00:00:00Z')} {dia === hojeIso && '(hoje)'}
              </p>
              <ul className="space-y-1">
                {porDia.get(dia)!.map((e, i) => (
                  <li key={`${e.rotinaId}-${e.tipo}-${i}`} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: TIPOS_EVENTO[e.tipo].cor }} aria-hidden />
                    <span className="text-xs text-slate-500">{TIPOS_EVENTO[e.tipo].rotulo}</span>
                    <Link to={linkDoEvento(e)} className={cx('link', e.concluido && 'text-slate-400 line-through')}>
                      {e.empresa ? `${e.empresa.razaoSocial} — ` : ''}
                      {e.titulo}
                    </Link>
                    {e.valorCentavos != null && <span className="text-xs text-slate-600">{formatarMoeda(e.valorCentavos)}</span>}
                    <BadgeStatusRotina status={e.status} />
                    <BadgeAtrasada motivo={e.atraso} />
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
