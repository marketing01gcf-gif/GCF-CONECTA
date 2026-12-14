/* eslint-disable no-console */
/**
 * Validação de contraste dos temas (Bloco 8.1; tema claro: ajustes do supervisor, item 9) — npm run contraste [-- --markdown]
 *
 * Lê os tokens de cor de web/src/index.css nos DOIS temas — escuro (@theme e :root) e claro (bloco
 * html[data-tema='claro'], que sobrepõe o escuro) —, as séries (--color-serie-N) e o véu das telas públicas
 * (web/src/lib/tema.ts) e confere cada par usado nas telas, em cada tema:
 *  - texto sobre fundo: WCAG AA, mínimo 4,5:1;
 *  - bordas de campos, foco, marcadores e séries de gráfico (elementos não textuais): mínimo 3:1;
 *  - telas públicas: os textos fora do cartão contra o pior caso da rede de partículas
 *    (cor "destaque" opaca embaixo do véu da cor "fundo").
 * Sai com código 1 se algum par ficar abaixo. --markdown imprime a tabela para o DECISOES.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export interface Par {
  frente: string;
  fundo: string;
  minimo: 4.5 | 3;
  uso: string;
}

export type NomeTema = 'escuro' | 'claro';

export interface ResultadoPar extends Par {
  tema?: NomeTema;
  corFrente: string;
  corFundo: string;
  razao: number;
  ok: boolean;
}

const canal = (c: number) => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/** Luminância relativa (WCAG 2.x) de uma cor #rrggbb. */
export function luminancia(hex: string) {
  const n = parseInt(hex.replace('#', ''), 16);
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}

/** Razão de contraste WCAG entre duas cores (1 a 21). */
export function razaoContraste(a: string, b: string) {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (escuro + 0.05);
}

/** Tokens "--color-<nome>: #hex" do bloco @theme. */
export function lerTokens(css: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const m of css.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) tokens[m[1]] = m[2].toLowerCase();
  return tokens;
}

/** Blocos do tema claro: `html[data-tema='claro'] { ... }` (sem chaves aninhadas). */
const BLOCO_CLARO = /html\[data-tema=['"]claro['"]\]\s*\{([^}]*)\}/g;

/** Tokens dos dois temas: o escuro é o padrão (fora dos blocos do claro); o claro sobrepõe o escuro. */
export function lerTemas(css: string): Record<NomeTema, Record<string, string>> {
  const escuro = lerTokens(css.replace(BLOCO_CLARO, ''));
  const claro = { ...escuro };
  for (const m of css.matchAll(BLOCO_CLARO)) Object.assign(claro, lerTokens(m[1]));
  return { escuro, claro };
}

/** Nomes das séries de gráfico (serie-1, serie-2...), na ordem. */
export function nomesSeries(tokens: Record<string, string>): string[] {
  return Object.keys(tokens)
    .filter((n) => /^serie-\d+$/.test(n))
    .sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)));
}

/** Mistura (composição "source-over" em sRGB): a cor de cima com opacidade `alfa` sobre a de baixo. */
export function misturar(cima: string, baixo: string, alfa: number) {
  const rgb = (h: string) => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const [c, b] = [rgb(cima), rgb(baixo)];
  return '#' + c.map((v, i) => Math.round(v * alfa + b[i] * (1 - alfa)).toString(16).padStart(2, '0')).join('');
}

/** Opacidade do véu das telas públicas (VEU_TELA_PUBLICA = 0.85) de lib/tema.ts. */
export function lerVeu(ts: string): number | null {
  const m = ts.match(/export const VEU_TELA_PUBLICA = ([0-9.]+)/);
  return m ? Number(m[1]) : null;
}

/** Margem de segurança sobre a opacidade do véu (o esmaecimento fica fora do conteúdo, mas a conta não depende disso). */
export const MARGEM_VEU = 0.05;

/**
 * Textos fora do cartão nas telas públicas, sobre o pior caso da rede: "destaque" opaco sob o véu (com margem).
 * Logo: no escuro, o selo claro contra o fundo; no claro (selo branco), o contorno do selo (borda-forte).
 */
export function paresTelaPublica(tokens: Record<string, string>, veu: number, tema: NomeTema = 'escuro'): Par[] {
  const efetivo = Math.max(0, veu - MARGEM_VEU);
  const piorCaso = misturar(tokens.fundo, tokens.destaque, efetivo);
  const uso = `tela pública, fora do cartão (pior caso: rede opaca sob véu de ${Math.round(efetivo * 100)}%)`;
  return [
    { frente: 'destaque', fundo: piorCaso, minimo: 4.5, uso: `${uso} — nome do portal, links` },
    { frente: 'texto-secundario', fundo: piorCaso, minimo: 4.5, uso: `${uso} — subtítulo e rodapé` },
    { frente: 'texto-terciario', fundo: piorCaso, minimo: 4.5, uso: `${uso} — termo de uso` },
    tema === 'claro'
      ? { frente: 'borda-forte', fundo: piorCaso, minimo: 3, uso: `${uso} — contorno do selo da logo` }
      : { frente: 'selo-marca', fundo: piorCaso, minimo: 3, uso: `${uso} — selo claro da logo` },
  ];
}

const PLANOS = ['fundo', 'superficie', 'superficie-elevada'];
const STATUS = ['sucesso', 'atencao', 'perigo', 'info', 'andamento'];

export function paresDoTema(series: string[], tema: NomeTema = 'escuro'): Par[] {
  const pares: Par[] = [];
  for (const fundo of PLANOS) {
    pares.push({ frente: 'texto', fundo, minimo: 4.5, uso: 'títulos e texto principal' });
    pares.push({ frente: 'texto-secundario', fundo, minimo: 4.5, uso: 'texto secundário, cabeçalho de tabela' });
    pares.push({ frente: 'texto-terciario', fundo, minimo: 4.5, uso: 'texto de apoio, placeholder, "—"' });
    pares.push({ frente: 'destaque', fundo, minimo: 4.5, uso: 'links e ações' });
  }
  // D282 — CNPJ · regime na linha da empresa (classe .dado-empresa), sobre os planos e na linha selecionada
  for (const fundo of [...PLANOS, 'destaque-suave']) pares.push({ frente: 'texto-dado', fundo, minimo: 4.5, uso: 'CNPJ e regime da empresa' });
  pares.push({ frente: 'destaque-hover', fundo: 'superficie', minimo: 4.5, uso: 'link em foco/hover' });
  pares.push({ frente: 'destaque', fundo: 'destaque-suave', minimo: 4.5, uso: 'item de menu ativo, selo da marca' });
  pares.push({ frente: 'texto', fundo: 'destaque-suave', minimo: 4.5, uso: 'linha/opção selecionada' });
  pares.push({ frente: 'texto-secundario', fundo: 'destaque-suave', minimo: 4.5, uso: 'texto secundário em seleção' });
  pares.push({ frente: 'sobre-destaque', fundo: 'destaque', minimo: 4.5, uso: 'botão primário, dia de hoje' });
  pares.push({ frente: 'sobre-destaque', fundo: 'destaque-hover', minimo: 4.5, uso: 'botão primário (hover)' });
  for (const s of STATUS) {
    pares.push({ frente: s, fundo: `${s}-fundo`, minimo: 4.5, uso: `selo e ícone de ${s}` });
    pares.push({ frente: s, fundo: 'superficie', minimo: 4.5, uso: `texto de ${s} em cartão` });
    pares.push({ frente: s, fundo: 'superficie-elevada', minimo: 4.5, uso: `texto de ${s} em área elevada` });
    pares.push({ frente: 'texto', fundo: `${s}-fundo`, minimo: 4.5, uso: `texto de aviso (${s})` });
    pares.push({ frente: 'texto-secundario', fundo: `${s}-fundo`, minimo: 4.5, uso: `texto secundário em linha de ${s}` });
    pares.push({ frente: 'sobre-destaque', fundo: `${s}-solido`, minimo: 4.5, uso: `botão/aviso sólido (${s})` });
    pares.push({ frente: `${s}-solido`, fundo: 'superficie', minimo: 3, uso: `marcador de ${s}` });
  }
  for (const fundo of PLANOS) pares.push({ frente: 'borda-forte', fundo, minimo: 3, uso: 'borda de campo, chave liga/desliga' });
  // Logo (<LogoGCF>): no escuro, o selo claro destaca a marca; no claro, o selo branco ganha contorno (borda-forte)
  for (const fundo of PLANOS)
    pares.push(
      tema === 'claro'
        ? { frente: 'borda-forte', fundo, minimo: 3, uso: 'contorno do selo da logo' }
        : { frente: 'selo-marca', fundo, minimo: 3, uso: 'selo claro da logo (menu, cabeçalho, carregamento, erro)' },
    );
  if (tema === 'claro') pares.push({ frente: 'borda-forte', fundo: 'selo-marca', minimo: 3, uso: 'contorno do selo da logo (lado de dentro)' });
  pares.push({ frente: 'destaque', fundo: 'superficie', minimo: 3, uso: 'contorno de foco' });
  // Cabeçalho das tabelas (.tabela th)
  pares.push({ frente: 'texto-secundario', fundo: 'cabecalho-tabela', minimo: 4.5, uso: 'cabeçalho de tabela' });
  pares.push({ frente: 'texto', fundo: 'cabecalho-tabela', minimo: 4.5, uso: 'texto no cabeçalho de tabela' });
  pares.push({ frente: 'destaque', fundo: 'cabecalho-tabela', minimo: 4.5, uso: 'link/ação no cabeçalho de tabela' });
  pares.push({ frente: 'borda-forte', fundo: 'cabecalho-tabela', minimo: 3, uso: 'caixa de seleção no cabeçalho de tabela' });
  // Sub-linhas das tabelas que expandem (rotinas abertas debaixo da empresa), parada e com o mouse em cima
  for (const fundo of ['subnivel', 'subnivel-hover']) {
    const estado = fundo === 'subnivel' ? 'sub-linha' : 'sub-linha (hover)';
    pares.push({ frente: 'texto', fundo, minimo: 4.5, uso: `${estado}: datas e responsável` });
    pares.push({ frente: 'texto-secundario', fundo, minimo: 4.5, uso: `${estado}: competência, ícone de detalhes` });
    pares.push({ frente: 'texto-terciario', fundo, minimo: 4.5, uso: `${estado}: "—" sem responsável` });
    pares.push({ frente: 'destaque', fundo, minimo: 4.5, uso: `${estado}: link da rotina` });
    pares.push({ frente: 'destaque-hover', fundo, minimo: 4.5, uso: `${estado}: link da rotina (hover)` });
    pares.push({ frente: 'destaque', fundo, minimo: 3, uso: `${estado}: barra de destaque à esquerda` });
    pares.push({ frente: 'atencao', fundo, minimo: 3, uso: `${estado}: ícone de alerta de vencimento` });
    pares.push({ frente: 'borda-forte', fundo, minimo: 3, uso: `${estado}: caixa de seleção` });
  }
  // D294 — menu lateral (fundo próprio), com o mouse em cima e o item ativo
  for (const fundo of ['menu', 'menu-hover']) {
    pares.push({ frente: 'texto-secundario', fundo, minimo: 4.5, uso: `item do menu (${fundo})` });
    pares.push({ frente: 'texto', fundo, minimo: 4.5, uso: `item do menu, nome da conta (${fundo})` });
    pares.push({ frente: 'destaque', fundo, minimo: 4.5, uso: `link no menu (${fundo})` });
  }
  pares.push({ frente: 'destaque', fundo: 'menu-ativo', minimo: 4.5, uso: 'item ativo do menu (texto e ícone)' });
  pares.push({ frente: 'borda-forte', fundo: 'menu', minimo: 3, uso: 'contorno do selo da logo / "Em breve" no menu' });
  // D300 — área de gestão: cabeçalho dos cartões e seção "Ver mais" aberta no azul do cabeçalho de tabela, com os textos
  // de estado, o total e os links que vão nele; folha e gaveta do menu na cor do menu lateral
  pares.push({ frente: 'texto-terciario', fundo: 'cabecalho-tabela', minimo: 4.5, uso: 'gestão: "—" e texto de apoio no cabeçalho do cartão' });
  pares.push({ frente: 'destaque-hover', fundo: 'cabecalho-tabela', minimo: 4.5, uso: 'gestão: link no cabeçalho do cartão (hover)' });
  pares.push({ frente: 'destaque', fundo: 'cabecalho-tabela', minimo: 3, uso: 'gestão: contorno de foco na seção "Ver mais" aberta' });
  for (const s of STATUS) pares.push({ frente: s, fundo: 'cabecalho-tabela', minimo: 4.5, uso: `gestão: texto de ${s} no cabeçalho do cartão` });
  for (const fundo of ['menu', 'menu-hover']) pares.push({ frente: 'texto-terciario', fundo, minimo: 4.5, uso: `gestão: "Em breve" no menu (${fundo})` });
  // D294 — linha da empresa (só no tema claro tem fundo próprio)
  if (tema === 'claro') {
    for (const fundo of ['linha-empresa', 'linha-empresa-hover']) {
      const estado = fundo === 'linha-empresa' ? 'linha da empresa' : 'linha da empresa (hover)';
      pares.push({ frente: 'texto', fundo, minimo: 4.5, uso: `${estado}: nome` });
      pares.push({ frente: 'texto-dado', fundo, minimo: 4.5, uso: `${estado}: CNPJ · regime` });
      pares.push({ frente: 'texto-secundario', fundo, minimo: 4.5, uso: `${estado}: resumo e ícones` });
      pares.push({ frente: 'texto-terciario', fundo, minimo: 4.5, uso: `${estado}: "—"` });
      pares.push({ frente: 'destaque', fundo, minimo: 4.5, uso: `${estado}: abrir a empresa` });
      for (const s of STATUS) pares.push({ frente: s, fundo, minimo: 4.5, uso: `${estado}: selo de ${s}` });
      pares.push({ frente: 'borda-forte', fundo, minimo: 3, uso: `${estado}: caixa de seleção` });
    }
  }
  series.forEach((serie, i) => {
    for (const fundo of PLANOS) pares.push({ frente: serie, fundo, minimo: 3, uso: `série ${i + 1} (gráficos e calendário)` });
  });
  return pares;
}

export function verificarContraste(tokens: Record<string, string>, pares: Par[]): ResultadoPar[] {
  return pares.map((p) => {
    const corFrente = p.frente.startsWith('#') ? p.frente : tokens[p.frente];
    const corFundo = p.fundo.startsWith('#') ? p.fundo : tokens[p.fundo];
    if (!corFrente || !corFundo) throw new Error(`Token não encontrado: ${!corFrente ? p.frente : p.fundo}`);
    const razao = Math.round(razaoContraste(corFrente, corFundo) * 100) / 100;
    return { ...p, corFrente, corFundo, razao, ok: razao >= p.minimo };
  });
}

/** Lê os arquivos do tema a partir da raiz do projeto e verifica todos os pares, nos dois temas. */
export function verificarTemaDoProjeto(raiz = process.cwd()): ResultadoPar[] {
  const temas = lerTemas(fs.readFileSync(path.join(raiz, 'web', 'src', 'index.css'), 'utf8'));
  const ts = fs.readFileSync(path.join(raiz, 'web', 'src', 'lib', 'tema.ts'), 'utf8');
  const veu = lerVeu(ts);
  if (veu === null) throw new Error('VEU_TELA_PUBLICA não encontrado em web/src/lib/tema.ts');
  return (['escuro', 'claro'] as const).flatMap((tema) => {
    const tokens = temas[tema];
    const series = nomesSeries(tokens);
    if (series.length === 0) throw new Error(`Séries (--color-serie-N) não encontradas no tema ${tema}`);
    return verificarContraste(tokens, [...paresDoTema(series, tema), ...paresTelaPublica(tokens, veu, tema)]).map((r) => ({ ...r, tema }));
  });
}

function principal() {
  const resultado = verificarTemaDoProjeto();
  const falhas = resultado.filter((r) => !r.ok);
  if (process.argv.includes('--markdown')) {
    console.log('| Tema | Frente | Fundo | Razão | Mínimo | Uso |\n|---|---|---|---|---|---|');
    for (const r of resultado)
      console.log(`| ${r.tema} | ${r.frente.startsWith('#') ? r.corFrente : `${r.frente} \`${r.corFrente}\``} | ${r.fundo.startsWith('#') ? `rede sob o véu (pior caso) \`${r.corFundo}\`` : `${r.fundo} \`${r.corFundo}\``} | ${r.razao.toFixed(2).replace('.', ',')}:1 | ${String(r.minimo).replace('.', ',')}:1 | ${r.uso} |`);
  } else {
    console.table(resultado.map((r) => ({ tema: r.tema, frente: r.frente, fundo: r.fundo, razao: r.razao, minimo: r.minimo, resultado: r.ok ? 'ok' : 'FALHA' })));
  }
  const porTema = (t: NomeTema) => resultado.filter((r) => r.tema === t).length;
  console.log(`${resultado.length} pares verificados (escuro: ${porTema('escuro')}; claro: ${porTema('claro')}); ${falhas.length} abaixo do mínimo.`);
  if (falhas.length) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) principal();
