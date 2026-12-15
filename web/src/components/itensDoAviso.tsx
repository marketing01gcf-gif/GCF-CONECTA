import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Building2, CalendarClock } from 'lucide-react';
import { ROTULO_TIPO_DIVERGENCIA, nomeComNumero, type TipoDivergencia } from '@shared/dominio';
import { api, qs } from '../lib/api';
import { useAuth } from '../auth/AuthContext';
import type { Notificacao } from '../lib/tipos';
import { Badge, cx, type CorBadge } from './ui';
import type { Divergencia } from './divergencias';

/**
 * Notificações com uma linha por item ("• Empresa — Tributo MM/AAAA: mensagem", como as de divergência crítica)
 * viram cartões agrupados por empresa, um por rotina. O texto vem do servidor e não muda; aqui só se organiza.
 * Se alguma linha "• " fugir do formato, a mensagem aparece como texto corrido (como antes).
 */

interface ItemLido {
  razaoSocial: string;
  rotina: string;
  competencia: string;
  mensagem: string;
}

interface AvisoLido {
  itens: ItemLido[];
  /** "… e mais N." — vira nota no fim */
  nota: string | null;
}

const FORMATO_ITEM = /^•\s+(.+?) — (.+?) (\d{2}\/\d{4}): (.+)$/;

/** Lê a mensagem em itens; `null` quando não segue o formato (aí o texto aparece como está). */
export function lerItensDoAviso(mensagem: string): AvisoLido | null {
  const linhas = mensagem
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const itens: ItemLido[] = [];
  let nota: string | null = null;
  for (const l of linhas) {
    if (l.startsWith('•')) {
      const m = FORMATO_ITEM.exec(l);
      if (!m) return null;
      itens.push({ razaoSocial: m[1].trim(), rotina: m[2].trim(), competencia: m[3], mensagem: m[4].trim() });
    } else if (/^(…|\.\.\.)\s*e mais \d+/i.test(l) && nota === null) {
      nota = l;
    } else {
      return null; // linha solta fora do formato: melhor mostrar o texto inteiro
    }
  }
  return itens.length > 0 ? { itens, nota } : null;
}

const RE_DATA = /\d{2}\/\d{2}\/\d{4}/;

/** Primeira frase, sem "Divergência encontrada: " e sem a data entre parênteses. */
export function fraseCurta(mensagem: string): string {
  const primeira = /^(.+?\.)(?=\s|$)/.exec(mensagem)?.[1] ?? mensagem;
  let f = primeira
    .replace(/^Divergência encontrada:\s*/i, '')
    .replace(/\s*\([^()]*\d{2}\/\d{2}\/\d{4}[^()]*\)/g, '')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();
  if (f) f = f.charAt(0).toUpperCase() + f.slice(1);
  return f;
}

/** Data em linha própria: "Entrega recomendada: …", "Prazo interno: …" ou o vencimento da guia. */
export function dataDoItem(mensagem: string): { rotulo: string; data: string } | null {
  const recomendada = /data recomendada de entrega\D*?(\d{2}\/\d{2}\/\d{4})/i.exec(mensagem);
  if (recomendada) return { rotulo: 'Entrega recomendada', data: recomendada[1] };
  const interno = /prazo interno de entrega\D*?(\d{2}\/\d{2}\/\d{4})/i.exec(mensagem);
  if (interno) return { rotulo: 'Prazo interno', data: interno[1] };
  const guia = /venceu em (\d{2}\/\d{2}\/\d{4})/i.exec(mensagem);
  if (guia && RE_DATA.test(guia[1])) return { rotulo: 'Vencimento da guia', data: guia[1] };
  return null;
}

/** Sem o tipo oficial (divergência não encontrada na lista), deduz pelo texto gerado em divergencias.service.ts. */
export function deduzirTipo(mensagem: string): TipoDivergencia | null {
  if (/venceu sem documento/i.test(mensagem)) return 'ENTREGA_ATRASADA';
  if (/^Divergência encontrada/i.test(mensagem)) return 'CONCLUIDO_SEM_EVIDENCIA';
  if (/já foi identificado no novo gestor/i.test(mensagem)) return 'EVIDENCIA_SEM_CONCLUSAO';
  if (/sem pagamento informado/i.test(mensagem)) return 'PAGAMENTO_NAO_INFORMADO';
  if (/Confira na área de conferência\.?$/i.test(mensagem)) return 'DOCUMENTO_INCOMPATIVEL';
  return null;
}

const COR_TIPO: Record<TipoDivergencia, CorBadge> = {
  ENTREGA_ATRASADA: 'vermelho',
  CONCLUIDO_SEM_EVIDENCIA: 'ambar',
  DOCUMENTO_INCOMPATIVEL: 'ambar',
  PAGAMENTO_NAO_INFORMADO: 'ambar',
  EVIDENCIA_SEM_CONCLUSAO: 'azul',
};

const ehDivergenciaCritica = (n: Pick<Notificacao, 'tipo' | 'titulo'>) => n.tipo === 'DIVERGENCIA_CRITICA' || /diverg[êe]ncias? cr[íi]ticas?/i.test(n.titulo);

type DivergenciaComNumero = Divergencia & { empresa: Divergencia['empresa'] & { numero?: string | null } };

const chaveRotina = (razaoSocial: string, rotina: string, competencia: string) => `${razaoSocial}|${rotina}|${competencia}`;

interface Enriquecimento {
  porItem: Map<string, DivergenciaComNumero>;
  porRotina: Map<string, DivergenciaComNumero>;
}

/**
 * Só para a EQUIPE: uma consulta (por janela/página) à lista de divergências críticas — a mesma da tela
 * Divergências, que já respeita a carteira do Fiscal — para achar o id da rotina, o número da empresa e o tipo.
 * Cliente nunca chama /api/interno.
 */
export function useEnriquecimentoDoAviso(notificacoes: Pick<Notificacao, 'tipo' | 'titulo'>[]): Enriquecimento | null {
  const { sessao, tem } = useAuth();
  const interno = !!sessao && sessao.usuario.tipo !== 'EXTERNO' && tem('divergencia.resolver');
  const precisa = interno && notificacoes.some(ehDivergenciaCritica);
  const { data } = useQuery({
    queryKey: ['interno', 'divergencias', 'para-avisos'],
    queryFn: () => api.get<{ itens: DivergenciaComNumero[] }>(`/interno/divergencias${qs({ status: 'ABERTA', gravidade: 'CRITICA', pagina: 1, porPagina: 100 })}`, { passiva: true }),
    enabled: precisa,
    staleTime: 60_000,
    retry: false,
  });
  return useMemo(() => {
    if (!precisa || !data) return null;
    const porItem = new Map<string, DivergenciaComNumero>();
    const porRotina = new Map<string, DivergenciaComNumero>();
    for (const d of data.itens) {
      const k = chaveRotina(d.empresa.razaoSocial, d.rotina.nome, d.rotina.competencia);
      if (!porRotina.has(k)) porRotina.set(k, d);
      porItem.set(`${k}|${d.mensagem}`, d);
    }
    return { porItem, porRotina };
  }, [precisa, data]);
}

interface Problema {
  rotulo: string;
  cor: CorBadge;
  frase: string;
  data: { rotulo: string; data: string } | null;
}

interface CartaoRotina {
  chave: string;
  rotina: string;
  competencia: string;
  rotinaId: string | null;
  problemas: Problema[];
}

interface GrupoEmpresa {
  razaoSocial: string;
  numero: string | null;
  cartoes: CartaoRotina[];
}

function agrupar(itens: ItemLido[], enr: Enriquecimento | null): GrupoEmpresa[] {
  const grupos = new Map<string, GrupoEmpresa>();
  for (const it of itens) {
    const k = chaveRotina(it.razaoSocial, it.rotina, it.competencia);
    const exata = enr?.porItem.get(`${k}|${it.mensagem}`) ?? null;
    const daRotina = exata ?? enr?.porRotina.get(k) ?? null;
    let g = grupos.get(it.razaoSocial);
    if (!g) {
      g = { razaoSocial: it.razaoSocial, numero: null, cartoes: [] };
      grupos.set(it.razaoSocial, g);
    }
    if (!g.numero && daRotina?.empresa.numero) g.numero = daRotina.empresa.numero;
    let c = g.cartoes.find((x) => x.chave === k);
    if (!c) {
      c = { chave: k, rotina: it.rotina, competencia: it.competencia, rotinaId: null, problemas: [] };
      g.cartoes.push(c);
    }
    if (!c.rotinaId && daRotina) c.rotinaId = daRotina.rotina.id;
    const tipo = (exata?.tipo as TipoDivergencia | undefined) ?? deduzirTipo(it.mensagem);
    c.problemas.push({
      rotulo: tipo ? (ROTULO_TIPO_DIVERGENCIA[tipo] ?? tipo) : 'Divergência',
      cor: tipo ? (COR_TIPO[tipo] ?? 'ambar') : 'ambar',
      frase: fraseCurta(it.mensagem),
      data: dataDoItem(it.mensagem),
    });
  }
  return [...grupos.values()];
}

/**
 * Corpo de uma notificação: cartões por empresa/rotina quando a mensagem segue o formato; senão, o texto.
 * `aoAbrirRotina`: chamado ao clicar em "Abrir rotina" (a janela ao entrar fecha, sem marcar como lida).
 */
export function ItensDoAviso({
  notificacao,
  enriquecimento,
  aoAbrirRotina,
  classeTexto,
}: {
  notificacao: Pick<Notificacao, 'mensagem'>;
  enriquecimento: Enriquecimento | null;
  aoAbrirRotina?: () => void;
  classeTexto?: string;
}) {
  const lido = useMemo(() => lerItensDoAviso(notificacao.mensagem), [notificacao.mensagem]);
  const grupos = useMemo(() => (lido ? agrupar(lido.itens, enriquecimento) : []), [lido, enriquecimento]);

  if (!lido) return <p className={cx('text-sm break-words whitespace-pre-line text-texto-secundario', classeTexto)}>{notificacao.mensagem}</p>;

  return (
    <div className="mt-2 flex min-w-0 flex-col gap-4">
      {grupos.map((g) => (
        <section key={g.razaoSocial} className="min-w-0" aria-label={`Empresa ${nomeComNumero(g)}`}>
          <h3 className="mb-2 flex min-w-0 items-start gap-1.5 text-sm font-semibold text-texto" data-testid="aviso-grupo-empresa">
            <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-texto-secundario" aria-hidden />
            <span className="min-w-0 break-words">
              {g.numero && <span className="font-mono text-texto-secundario">{g.numero} · </span>}
              {g.razaoSocial}
            </span>
          </h3>
          <ul className="flex flex-col gap-2">
            {g.cartoes.map((c) => (
              <li key={c.chave} className="min-w-0 rounded-lg border border-borda bg-superficie-elevada px-3 py-2.5" data-testid="aviso-cartao-rotina">
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                  <p className="min-w-0 text-sm font-semibold break-words text-texto">
                    {c.rotina} · <span className="tabular-nums">{c.competencia}</span>
                  </p>
                  {c.rotinaId && (
                    <Link
                      to={`/interno/rotinas/${c.rotinaId}`}
                      className="-my-2 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md px-2 text-sm font-medium text-destaque hover:underline"
                      onClick={aoAbrirRotina}
                      aria-label={`Abrir rotina ${c.rotina} ${c.competencia} de ${nomeComNumero(g)}`}
                      data-testid="aviso-abrir-rotina"
                    >
                      Abrir rotina
                      <ArrowRight className="h-4 w-4" aria-hidden />
                    </Link>
                  )}
                </div>
                <ul className="mt-1.5 flex flex-col gap-2">
                  {c.problemas.map((p, i) => (
                    <li key={i} className={cx('min-w-0', i > 0 && 'border-t border-borda pt-2')}>
                      <Badge cor={p.cor}>
                        <span data-testid="aviso-selo-tipo">{p.rotulo}</span>
                      </Badge>
                      <p className="mt-1 text-sm break-words text-texto-secundario">{p.frase}</p>
                      {p.data && (
                        <p className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-texto" data-testid="aviso-data-recomendada">
                          <CalendarClock className="h-4 w-4 shrink-0 text-texto-secundario" aria-hidden />
                          {p.data.rotulo}: <span className="tabular-nums">{p.data.data}</span>
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {lido.nota && <p className="text-sm text-texto-secundario">{lido.nota}</p>}
    </div>
  );
}
