import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, FileUp, Receipt, type LucideIcon } from 'lucide-react';
import { formatarMoeda } from '../../lib/formato';
import { MESES, periodoDaGrade, type EventoCalendario } from '../Calendario';
import { Botao, cx, Modal } from '../ui';

type Marca = 'documento' | 'guia' | 'atrasado';

/** Cor, ícone e nome juntos: a cor nunca carrega o significado sozinha. */
const MARCAS: Record<Marca, { rotulo: string; curto: string; icone: LucideIcon; cor: string }> = {
  documento: { rotulo: 'Documento para enviar', curto: 'Enviar', icone: FileUp, cor: 'bg-atencao-fundo text-atencao border-atencao-borda' },
  guia: { rotulo: 'Guia', curto: 'Guia', icone: Receipt, cor: 'bg-destaque-suave text-destaque border-destaque/40' },
  atrasado: { rotulo: 'Atrasado', curto: 'Atrasado', icone: FileUp, cor: 'bg-perigo-fundo text-perigo border-perigo-borda' },
};

const marcaDe = (e: EventoCalendario): Marca => (e.atraso ? 'atrasado' : e.tipo === 'PRAZO_DOCUMENTOS' ? 'documento' : 'guia');
const iconeDe = (e: EventoCalendario) => (e.tipo === 'PRAZO_DOCUMENTOS' ? FileUp : Receipt);
/** O que mais importa no dia dá a cor dele */
const marcaDoDia = (eventos: EventoCalendario[]): Marca => (['atrasado', 'documento', 'guia'] as const).find((m) => eventos.some((e) => marcaDe(e) === m))!;

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/**
 * D525 — calendário do cliente: só a visão de mês. O dia com algo fica preenchido, com ícone; tocar nele abre uma janela no
 * centro da tela, também no celular. O da equipe é outro componente (`Calendario`). Concluídos não aparecem.
 */
export function CalendarioDoCliente({ ano, mes, eventos, carregando, aoMover, aoHoje, linkDoEvento }: { ano: number; mes: number; eventos: EventoCalendario[]; carregando: boolean; aoMover: (delta: number) => void; aoHoje: () => void; linkDoEvento: (e: EventoCalendario) => string }) {
  const [diaAberto, setDiaAberto] = useState<string | null>(null);
  const porDia = new Map<string, EventoCalendario[]>();
  for (const e of eventos) if (!e.concluido) porDia.set(e.data.slice(0, 10), [...(porDia.get(e.data.slice(0, 10)) ?? []), e]);
  const { inicio, fim } = periodoDaGrade(ano, mes);
  const dias: Date[] = [];
  for (let t = inicio.getTime(); t <= fim.getTime(); t += 864e5) dias.push(new Date(t));
  const hoje = new Date().toLocaleDateString('sv-SE');
  const rotuloDoDia = (k: string) => `${Number(k.slice(8, 10))} de ${MESES[Number(k.slice(5, 7)) - 1].toLowerCase()}`;

  return (
    <div className="sombra-suave rounded-2xl border border-borda bg-bloco p-3 sm:p-5" data-testid="calendario-cliente">
      <div className="flex items-center gap-1">
        <h2 className="titulo-secao min-w-0 flex-1">
          {MESES[mes - 1]} de {ano}
        </h2>
        {carregando && <span className="text-xs text-texto-terciario">carregando...</span>}
        <Botao variante="fantasma" tamanho="sm" className="max-md:min-h-11" onClick={aoHoje}>
          Hoje
        </Botao>
        <Botao variante="secundario" tamanho="sm" className="max-md:min-h-11 max-md:min-w-11" aria-label="Mês anterior" onClick={() => aoMover(-1)} icone={<ChevronLeft className="h-4 w-4" />} />
        <Botao variante="secundario" tamanho="sm" className="max-md:min-h-11 max-md:min-w-11" aria-label="Próximo mês" onClick={() => aoMover(1)} icone={<ChevronRight className="h-4 w-4" />} />
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 sm:gap-1.5">
        {DIAS_SEMANA.map((d) => (
          <div key={d} className="py-1 text-center text-xs font-medium text-texto-secundario">
            {d}
          </div>
        ))}
        {dias.map((d) => {
          const k = d.toISOString().slice(0, 10);
          const doDia = porDia.get(k) ?? [];
          const foraDoMes = d.getUTCMonth() + 1 !== mes;
          const numero = (
            <span className={cx('inline-flex h-6 min-w-6 items-center justify-center rounded-full text-sm tabular-nums', k === hoje && 'bg-destaque font-semibold text-sobre-destaque')} aria-current={k === hoje ? 'date' : undefined}>
              {d.getUTCDate()}
            </span>
          );
          const caixa = 'flex h-14 w-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl sm:h-20';
          if (doDia.length === 0)
            return (
              <div key={k} className={cx(caixa, foraDoMes ? 'text-texto-terciario' : 'text-texto')}>
                {numero}
              </div>
            );
          const marca = MARCAS[marcaDoDia(doDia)];
          const Icone = iconeDe(doDia.find((e) => MARCAS[marcaDe(e)] === marca)!);
          return (
            <button
              key={k}
              type="button"
              className={cx(caixa, 'cursor-pointer border font-semibold hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco', marca.cor)}
              aria-label={`${rotuloDoDia(k)}: ${doDia.length === 1 ? '1 item' : `${doDia.length} itens`}, ${marca.rotulo.toLowerCase()}. Abrir`}
              aria-haspopup="dialog"
              onClick={() => setDiaAberto(k)}
              data-testid="dia-calendario"
              data-dia={k}
            >
              {numero}
              <span className="inline-flex max-w-full items-center gap-1 text-xs" aria-hidden>
                <Icone className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden truncate sm:inline">{marca.curto}</span>
                {doDia.length > 1 && <span>+{doDia.length - 1}</span>}
              </span>
            </button>
          );
        })}
      </div>

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-texto-secundario" aria-label="Legenda">
        {(Object.keys(MARCAS) as Marca[]).map((m) => (
          <li key={m} className="inline-flex items-center gap-1.5">
            <span className={cx('h-3 w-3 rounded border', MARCAS[m].cor)} aria-hidden /> {MARCAS[m].rotulo}
          </li>
        ))}
      </ul>

      <Modal aberto={!!diaAberto} aoFechar={() => setDiaAberto(null)} titulo={diaAberto ? rotuloDoDia(diaAberto) : ''} largura="sm" centralizada testid="painel-dia">
        <ul className="space-y-2">
          {((diaAberto && porDia.get(diaAberto)) || []).map((e, i) => {
            const Icone = iconeDe(e);
            return (
              <li key={`${e.rotinaId}-${e.tipo}-${i}`}>
                <Link to={linkDoEvento(e)} className="flex min-h-14 items-center gap-3 rounded-xl border border-borda px-3 py-2.5 hover:bg-superficie-elevada" data-testid="evento-dia-completo">
                  <span className={cx('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border', MARCAS[marcaDe(e)].cor)}>
                    <Icone className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-texto [overflow-wrap:anywhere]" data-testid="titulo-do-evento">
                      {e.titulo}
                    </span>
                    {/* O título já diz o que é ("Guia vence — …", "Enviar …") */}
                    {e.valorCentavos != null && <span className="block text-xs text-texto-secundario">{formatarMoeda(e.valorCentavos)}</span>}
                    {e.atraso && <span className="block text-xs font-medium text-perigo">Atrasado</span>}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-detalhe" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      </Modal>
    </div>
  );
}
