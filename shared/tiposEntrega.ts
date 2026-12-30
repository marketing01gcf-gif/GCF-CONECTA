import { REGIMES, REGIMES_ATENDIDOS, ROTULO_REGIME, ROTULO_TIPO_ENTREGA, chaveCompetencia, parseCompetencia, rotuloCompetencia, type CompetenciaRef, type Regime, type TipoEntrega } from './dominio';

/**
 * D506 — o que a equipe envia ao cliente, por tributação.
 *
 * A lista fica no cadastro "Tipos de entrega" (só o Administrador, D533), no banco; aqui só ficam as regras de quem
 * aparece para quem, usadas pelo servidor e pelas telas. A lista de partida está em
 * `server/src/modules/entregas/tiposEntrega.service.ts`.
 */

/** A rotina de parcelamento tem a própria lista, seja qual for a tributação da empresa. */
export const CODIGO_ROTINA_PARCELAMENTO = 'PARCELAMENTO';

export const TRIBUTACOES_ENTREGA = [...REGIMES, 'PARCELAMENTO'] as const;
export type TributacaoEntrega = (typeof TRIBUTACOES_ENTREGA)[number];

export const ROTULO_TRIBUTACAO_ENTREGA: Record<TributacaoEntrega, string> = { ...ROTULO_REGIME, PARCELAMENTO: 'Parcelamento' };

/**
 * D560 — o que a tela "Tipos de entrega" oferece: sem o MEI, que o GCF não atende. O servidor continua com a lista inteira,
 * e o que já está gravado para o MEI fica como está.
 */
export const TRIBUTACOES_ENTREGA_ATENDIDAS = [...REGIMES_ATENDIDOS, 'PARCELAMENTO'] as const satisfies readonly TributacaoEntrega[];

export const tributacaoEntregaAtendida = (t: string): boolean => (TRIBUTACOES_ENTREGA_ATENDIDAS as readonly string[]).includes(t);

/** O tipo aparece no cadastro quando serve a alguma tributação atendida: a "DAS-MEI", só do MEI, fica guardada e fora da lista. */
export const tipoDeTributacaoAtendida = (t: { tributacoes: readonly string[] }) => t.tributacoes.some(tributacaoEntregaAtendida);

export interface TipoDocumentoEntrega {
  id: string;
  nome: string;
  /** O que o documento é para o sistema: só GUIA tem pagamento, comprovante e substituição. Liga o tipo à lista da apuração (D408) */
  natureza: TipoEntrega;
  tributacoes: TributacaoEntrega[];
  ordem: number;
  ativo: boolean;
  /** D537 — primeira e última competência em que o tipo vale ("AAAA-MM"); null = sem limite */
  competenciaDe: string | null;
  competenciaAte: string | null;
}

type Vigencia = Pick<TipoDocumentoEntrega, 'competenciaDe' | 'competenciaAte'>;

/**
 * D537 — o tipo vale na competência da ROTINA; o dia de hoje e o vencimento da guia não contam: a guia de 12/2026, que
 * vence em janeiro, ainda é PIS e COFINS. "AAAA-MM" compara certo como texto.
 */
export const valeNaCompetencia = (t: Vigencia, competencia: CompetenciaRef) => {
  const c = chaveCompetencia(competencia);
  return (!t.competenciaDe || c >= t.competenciaDe) && (!t.competenciaAte || c <= t.competenciaAte);
};

/** "até 12/2026", "a partir de 01/2027", "de 10/2026 a 11/2026"; null quando vale sempre. */
export function rotuloVigencia({ competenciaDe, competenciaAte }: Vigencia): string | null {
  const rotulo = (c: string) => rotuloCompetencia(parseCompetencia(c)!);
  if (competenciaDe && competenciaAte) return competenciaDe === competenciaAte ? `só em ${rotulo(competenciaDe)}` : `de ${rotulo(competenciaDe)} a ${rotulo(competenciaAte)}`;
  if (competenciaDe) return `a partir de ${rotulo(competenciaDe)}`;
  return competenciaAte ? `até ${rotulo(competenciaAte)}` : null;
}

/** Qual lista vale para a rotina: a de parcelamento ou a da tributação da empresa. */
export const tributacaoDaRotina = (r: { codigoRotina: string; regime: string }): TributacaoEntrega =>
  r.codigoRotina === CODIGO_ROTINA_PARCELAMENTO ? 'PARCELAMENTO' : (r.regime as Regime);

/** Serve a todas as tributações ("Guia" e "Outro documento"): fica no fim da lista, em "Outros". */
export const ehTipoGeral = (t: Pick<TipoDocumentoEntrega, 'tributacoes'>) => REGIMES.every((r) => t.tributacoes.includes(r));

const compararTipos = (a: TipoDocumentoEntrega, b: TipoDocumentoEntrega) => Number(ehTipoGeral(a)) - Number(ehTipoGeral(b)) || a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR');

export const ordenarTiposEntrega = (tipos: TipoDocumentoEntrega[]) => [...tipos].sort(compararTipos);

/** Os tipos oferecidos ao publicar: os ativos da tributação que valem na competência da rotina, na ordem do cadastro, e os gerais no fim. */
export const tiposOferecidos = (tipos: TipoDocumentoEntrega[], tributacao: TributacaoEntrega, competencia: CompetenciaRef) =>
  ordenarTiposEntrega(tipos.filter((t) => t.ativo && t.tributacoes.includes(tributacao) && valeNaCompetencia(t, competencia)));

/** Nome do tipo nas telas: o do cadastro, gravado na entrega; nas entregas antigas, o tipo antigo (Guia, Recibo...). */
export const nomeTipoEntrega = (e: { tipo: string; tipoNome?: string | null }) => e.tipoNome ?? ROTULO_TIPO_ENTREGA[e.tipo as TipoEntrega] ?? 'Documento';

const palavras = (s: string) =>
  new Set(
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .split(/[^A-Z0-9]+/)
      .filter((p) => p.length >= 3),
  );

/**
 * D507 — o tipo que já vem escolhido ao publicar: a guia com mais palavras em comum com a rotina ("ICMS" em "Guia ICMS",
 * "DAS" em "Simples Nacional / DAS"). Em empate (ex.: só a palavra "Guia") ou sem nenhuma parecida, a guia geral; sem guia
 * geral (parcelamento), nada vem escolhido: melhor perguntar do que mandar ao cliente o nome errado.
 * D538 — rotina que ainda se chama PIS ou COFINS em 2027 é a da CBS. Antes disso não muda nada: a CBS não está na lista.
 */
export function sugerirTipoEntrega(oferecidos: TipoDocumentoEntrega[], nomeRotina: string): TipoDocumentoEntrega | null {
  const guias = oferecidos.filter((t) => t.natureza === 'GUIA');
  const daRotina = palavras(nomeRotina);
  if (daRotina.has('PIS') || daRotina.has('COFINS')) daRotina.add('CBS');
  const [melhor, segunda] = guias
    .map((tipo) => ({ tipo, pontos: [...palavras(tipo.nome)].filter((p) => daRotina.has(p)).length }))
    .sort((a, b) => b.pontos - a.pontos);
  if (melhor && melhor.pontos > (segunda?.pontos ?? 0)) return melhor.tipo;
  return guias.find(ehTipoGeral) ?? null;
}
