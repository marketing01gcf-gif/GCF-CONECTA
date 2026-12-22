import { extractText, getDocumentProxy } from 'unpdf';
import { cnpjValido, normalizarCnpj, ocultarCnpj } from '../../../../shared/cnpj';
import { rotuloCompetencia } from '../../../../shared/dominio';

/**
 * Leitura do conteúdo de PDFs (Bloco 4.2) — CONFERÊNCIA, não prova.
 *
 * Procura no texto do PDF o CNPJ, o período de apuração e, quando possível, o vencimento,
 * o valor e o número do documento. Os campos são localizados PERTO DOS RÓTULOS (layout do
 * DAS: "Período de Apuração", "Data de Vencimento", "Número do Documento", "Valor Total do
 * Documento"), para não confundir com os valores da composição por tributo.
 * Sem texto extraível (ex.: PDF escaneado) a identificação segue só pelo nome do arquivo.
 */

export interface CamposLidos {
  /** CNPJs completos encontrados (14 caracteres, normalizados) */
  cnpjs: string[];
  /** CNPJs básicos (8 dígitos), quando não há CNPJ completo */
  cnpjsBasicos: string[];
  periodo: { ano: number; mes: number } | null;
  /**
   * D503 — o mês quando ele não está no formato do DAS: data inteira no período de apuração (DARF) ou outro nome para o campo
   * ("Competência", "Referência"). Fica à parte porque a importação em lote decide só por `periodo`; quem usa é a verificação
   * dos arquivos da apuração.
   */
  periodoDaGuia?: { ano: number; mes: number } | null;
  /** AAAA-MM-DD */
  vencimento: string | null;
  valorCentavos: number | null;
  numeroDocumento: string | null;
}

export interface LeituraDocumento extends CamposLidos {
  /** D521 — que documento é, pelo título dele; null quando não dá para dizer */
  documento?: 'GUIA' | 'RECIBO' | 'EXTRATO' | 'DECLARACAO' | null;
  textoDisponivel: boolean;
  paginas: number;
  erro?: string;
}

const MESES: Record<string, number> = {
  janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
  jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
};

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Trecho do texto logo depois do rótulo (até `janela` caracteres). */
function aposRotulo(texto: string, rotulo: RegExp, janela = 220): string[] {
  const trechos: string[] = [];
  const re = new RegExp(rotulo.source, rotulo.flags.includes('g') ? rotulo.flags : rotulo.flags + 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) trechos.push(texto.slice(m.index + m[0].length, m.index + m[0].length + janela));
  return trechos;
}

const RE_PERIODO_EXTENSO = /\b(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\s*[/\-.]\s*(\d{4})\b/i;
const RE_PERIODO_NUMERICO = /(?<![\d/])(0[1-9]|1[0-2])\s*\/\s*(20\d{2})\b/;
const RE_DATA = /\b(\d{2})\/(\d{2})\/(\d{4})\b/;
const RE_MOEDA = /(?<![\d,])(\d{1,3}(?:\.\d{3})*,\d{2})(?![\d,])/;
const RE_NUMERO_DAS = /\b\d{2}\.\d{2}\.\d{5}\.\d{7}-\d\b/;
const RE_NUMERO_GENERICO = /\b\d[\d.]{9,}-\d\b/;

function lerPeriodo(trecho: string): { ano: number; mes: number } | null {
  const t = semAcento(trecho);
  const e = RE_PERIODO_EXTENSO.exec(t);
  const n = RE_PERIODO_NUMERICO.exec(t);
  // O que aparecer primeiro no trecho
  const candidatos = [e && { i: e.index, ano: Number(e[2]), mes: MESES[e[1].toLowerCase()] }, n && { i: n.index, ano: Number(n[2]), mes: Number(n[1]) }].filter(
    (x): x is { i: number; ano: number; mes: number } => !!x && x.mes >= 1 && x.mes <= 12,
  );
  candidatos.sort((a, b) => a.i - b.i);
  return candidatos[0] ? { ano: candidatos[0].ano, mes: candidatos[0].mes } : null;
}

function lerData(trecho: string): string | null {
  const m = RE_DATA.exec(trecho);
  if (!m) return null;
  const [d, mes, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const data = new Date(Date.UTC(a, mes - 1, d));
  if (data.getUTCDate() !== d || data.getUTCMonth() !== mes - 1) return null;
  return data.toISOString().slice(0, 10);
}

function lerMoeda(trecho: string): number | null {
  const m = RE_MOEDA.exec(trecho);
  if (!m) return null;
  return Math.round(Number(m[1].replace(/\./g, '').replace(',', '.')) * 100);
}

/** Extrai os campos de um texto já obtido do PDF (função pura). */
export function lerCampos(texto: string): CamposLidos {
  const t = texto.normalize('NFC');
  const cnpjs = new Set<string>();
  for (const m of t.matchAll(/\b([0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2})\b/g)) {
    const c = normalizarCnpj(m[1]);
    if (cnpjValido(c)) cnpjs.add(c);
  }
  for (const trecho of aposRotulo(t, /CNPJ\s*:?/i, 60)) {
    const m = /^\s*(\d{14})\b/.exec(trecho);
    if (m && cnpjValido(m[1])) cnpjs.add(m[1]);
  }
  const basicos = new Set<string>();
  if (cnpjs.size === 0) for (const m of t.matchAll(/\b(\d{2}\.\d{3}\.\d{3})\b(?!\/)/g)) basicos.add(m[1].replace(/\D/g, ''));

  // Período de apuração: perto do rótulo; senão, um único período no documento inteiro
  let periodo: CamposLidos['periodo'] = null;
  for (const trecho of [...aposRotulo(t, /Per[ií]odo\s+de\s+Apura[cç][aã]o\s*:?/i), ...aposRotulo(t, /\bPA\s*:/, 40)]) {
    periodo = lerPeriodo(trecho);
    if (periodo) break;
  }
  if (!periodo) {
    const unicos = new Set([...semAcento(t).matchAll(new RegExp(RE_PERIODO_EXTENSO.source, 'gi'))].map((m) => `${m[2]}-${MESES[m[1].toLowerCase()]}`));
    if (unicos.size === 1) {
      const [a, m] = [...unicos][0].split('-').map(Number);
      periodo = { ano: a, mes: m };
    }
  }

  let vencimento: string | null = null;
  for (const trecho of [...aposRotulo(t, /Data\s+de\s+Vencimento\s*:?/i), ...aposRotulo(t, /Pagar\s+(?:este\s+documento\s+)?at[eé]\s*:?/i, 80), ...aposRotulo(t, /\bVencimento\s*:?/i, 80)]) {
    vencimento = lerData(trecho);
    if (vencimento) break;
  }

  let valorCentavos: number | null = null;
  for (const trecho of [...aposRotulo(t, /Valor\s+Total\s+do\s+Documento\s*:?/i), ...aposRotulo(t, /Total\s+a\s+Pagar\s*:?/i, 80), ...aposRotulo(t, /Valor\s+do\s+Documento\s*:?/i, 80)]) {
    valorCentavos = lerMoeda(trecho);
    if (valorCentavos !== null) break;
  }

  // Guias que não são o DAS usam outros nomes; em último caso, o valor que está no código de barras
  if (valorCentavos === null) for (const trecho of [...aposRotulo(t, /Total\s+a\s+Recolher\s*:?/i, 80), ...aposRotulo(t, /Valor\s+a\s+(?:Pagar|Recolher)\s*:?/i, 80)]) {
    valorCentavos = lerMoeda(trecho);
    if (valorCentavos !== null) break;
  }
  valorCentavos ??= valorDoCodigoDeBarras(t);

  let numeroDocumento: string | null = null;
  for (const trecho of aposRotulo(t, /N[uú]mero\s+do\s+Documento\s*:?/i)) {
    const m = RE_NUMERO_DAS.exec(trecho) ?? RE_NUMERO_GENERICO.exec(trecho);
    if (m) {
      numeroDocumento = m[0];
      break;
    }
  }
  if (!numeroDocumento) numeroDocumento = RE_NUMERO_DAS.exec(t)?.[0] ?? null;

  return { cnpjs: [...cnpjs], cnpjsBasicos: [...basicos], periodo, periodoDaGuia: periodo ?? lerPeriodoDaGuia(t, vencimento), vencimento, valorCentavos, numeroDocumento };
}

/**
 * D521 — valor no código de barras das guias de arrecadação (DAS, DARF, DAE, ISS): 48 números em 4 blocos de 11 mais o
 * dígito de cada bloco. Só vale com os 4 dígitos certos e quando o código diz que traz o valor em reais (3º número 6 ou 8).
 */
export function valorDoCodigoDeBarras(t: string): number | null {
  for (const m of t.matchAll(/(?<!\d)8(?:[ .-]*\d){47}(?!\d)/g)) {
    const n = m[0].replace(/\D/g, '');
    if (n[2] !== '6' && n[2] !== '8') continue;
    const blocos = [0, 12, 24, 36].map((i) => n.slice(i, i + 12));
    const digito = n[2] === '6' ? digitoModulo10 : digitoModulo11;
    if (!blocos.every((b) => digito(b.slice(0, 11)) === Number(b[11]))) continue;
    const valor = Number(blocos.map((b) => b.slice(0, 11)).join('').slice(4, 15));
    if (valor > 0) return valor;
  }
  return null;
}

function digitoModulo10(bloco: string) {
  const soma = [...bloco].reverse().reduce((s, c, i) => {
    const v = Number(c) * (i % 2 === 0 ? 2 : 1);
    return s + (v > 9 ? v - 9 : v);
  }, 0);
  return (10 - (soma % 10)) % 10;
}

function digitoModulo11(bloco: string) {
  const resto = [...bloco].reverse().reduce((s, c, i) => s + Number(c) * (2 + (i % 8)), 0) % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** D521 — que documento é, pelo começo do texto: o título vem no alto, e o corpo cita os outros (o recibo fala da declaração). */
export function documentoPeloTexto(texto: string): LeituraDocumento['documento'] {
  const t = semAcento(texto.normalize('NFC')).slice(0, 600);
  const nomes = [
    ['RECIBO', /\brecibo\b/i],
    ['EXTRATO', /\bextrato\b/i],
    ['GUIA', /documento\s+(?:unico\s+)?de\s+arrecadacao|guia\s+(?:de|nacional|para)\b|\b(?:DARF|GNRE|DARE|GARE)\b/i],
    ['DECLARACAO', /\bdeclaracao\b/i],
  ] as const;
  const achados = nomes.map(([nome, re]) => ({ nome, i: t.search(re) })).filter((x) => x.i >= 0);
  return achados.sort((a, b) => a.i - b.i)[0]?.nome ?? null;
}

/** O mês de guias que não são o DAS. A data do vencimento, que costuma vir ao lado, nunca é tomada como período. */
function lerPeriodoDaGuia(t: string, vencimento: string | null): CamposLidos['periodo'] {
  for (const trecho of aposRotulo(t, /Per[ií]odo\s+de\s+Apura[cç][aã]o\s*:?/i, 120)) {
    for (const m of trecho.matchAll(new RegExp(RE_DATA.source, 'g'))) {
      const data = lerData(m[0]);
      if (data && data !== vencimento) return { ano: Number(data.slice(0, 4)), mes: Number(data.slice(5, 7)) };
    }
  }
  for (const trecho of aposRotulo(t, /(?:Compet[eê]ncia|Refer[eê]ncia|Per[ií]odo)\s*:?/i, 40)) {
    const periodo = lerPeriodo(trecho);
    if (periodo) return periodo;
  }
  return null;
}

/** Texto das primeiras páginas do PDF (com limite de tempo: o arquivo vem de fora). */
export async function extrairTextoPdf(conteudo: Buffer, opcoes: { maxPaginas?: number; timeoutMs?: number } = {}): Promise<{ texto: string; paginas: number } | { erro: string }> {
  const maxPaginas = opcoes.maxPaginas ?? 3;
  const tarefa = (async () => {
    const pdf = await getDocumentProxy(new Uint8Array(conteudo));
    try {
      const { text } = await extractText(pdf, { mergePages: false });
      return { texto: (text as string[]).slice(0, maxPaginas).join('\n'), paginas: pdf.numPages };
    } finally {
      const liberar = (pdf as unknown as { destroy?: () => Promise<void> }).destroy;
      if (typeof liberar === 'function') await liberar.call(pdf).catch(() => undefined);
    }
  })();
  let timer: NodeJS.Timeout | undefined;
  const limite = new Promise<{ erro: string }>((resolve) => {
    timer = setTimeout(() => resolve({ erro: 'Tempo de leitura do PDF esgotado' }), opcoes.timeoutMs ?? 10_000);
  });
  try {
    return await Promise.race([tarefa, limite]);
  } catch (e) {
    return { erro: `PDF ilegível: ${(e as Error).message?.slice(0, 120) ?? 'erro desconhecido'}` };
  } finally {
    clearTimeout(timer);
  }
}

/** Lê o documento (somente PDF). Outros formatos: sem leitura de conteúdo. */
export async function lerDocumento(conteudo: Buffer, extensao: string): Promise<LeituraDocumento> {
  const vazio: LeituraDocumento = { textoDisponivel: false, paginas: 0, cnpjs: [], cnpjsBasicos: [], periodo: null, vencimento: null, valorCentavos: null, numeroDocumento: null };
  if (extensao !== 'pdf') return vazio;
  const r = await extrairTextoPdf(conteudo);
  if ('erro' in r) return { ...vazio, erro: r.erro };
  const texto = r.texto.replace(/\s+/g, (s) => (s.includes('\n') ? '\n' : ' ')).trim();
  if (texto.replace(/\s/g, '').length < 20) return { ...vazio, paginas: r.paginas };
  return { ...lerCampos(texto), documento: documentoPeloTexto(texto), textoDisponivel: true, paginas: r.paginas };
}

export type ResultadoConferencia = 'CONTEUDO' | 'PARCIAL' | 'APENAS_NOME';

export interface Conferencia {
  resultado: ResultadoConferencia;
  confirmados: string[];
  naoEncontrados: string[];
  /** Conteúdo contradiz o nome do arquivo → vai para a conferência como DOCUMENTO_INCOMPATIVEL */
  contradicoes: string[];
}

/** Confere o que foi lido com o que o nome/caminho do arquivo indica. */
export function conferirConteudo(l: LeituraDocumento, esperado: { cnpj: string; ano: number; mes: number }): Conferencia {
  if (!l.textoDisponivel) return { resultado: 'APENAS_NOME', confirmados: [], naoEncontrados: ['texto do PDF'], contradicoes: [] };
  const confirmados: string[] = [];
  const naoEncontrados: string[] = [];
  const contradicoes: string[] = [];

  if (l.cnpjs.length) {
    if (l.cnpjs.includes(esperado.cnpj)) confirmados.push('CNPJ');
    else contradicoes.push(`O documento traz o CNPJ ${l.cnpjs.map(ocultarCnpj).join(', ')}, mas o nome do arquivo indica ${ocultarCnpj(esperado.cnpj)}.`);
  } else if (l.cnpjsBasicos.length) {
    if (l.cnpjsBasicos.includes(esperado.cnpj.slice(0, 8))) confirmados.push('CNPJ (raiz)');
    else naoEncontrados.push('CNPJ');
  } else naoEncontrados.push('CNPJ');

  if (l.periodo) {
    if (l.periodo.ano === esperado.ano && l.periodo.mes === esperado.mes) confirmados.push('período de apuração');
    else contradicoes.push(`O documento é do período ${rotuloCompetencia(l.periodo)}, mas o nome do arquivo indica ${rotuloCompetencia(esperado)}.`);
  } else naoEncontrados.push('período de apuração');

  const cnpjOk = confirmados.some((c) => c.startsWith('CNPJ'));
  const resultado: ResultadoConferencia = cnpjOk && confirmados.includes('período de apuração') ? 'CONTEUDO' : confirmados.length ? 'PARCIAL' : 'APENAS_NOME';
  return { resultado, confirmados, naoEncontrados, contradicoes };
}
