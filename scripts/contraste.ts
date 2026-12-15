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
 *    (cor "particula" opaca embaixo do véu da cor "fundo").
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
 * Textos fora do cartão nas telas públicas, sobre o pior caso da rede: "particula" opaca sob o véu (com margem).
 * Logo: no escuro, o selo claro contra o fundo; no claro (selo branco), o contorno do selo (borda-campo).
 */
export function paresTelaPublica(tokens: Record<string, string>, veu: number, tema: NomeTema = 'escuro'): Par[] {
  const efetivo = Math.max(0, veu - MARGEM_VEU);
  const piorCaso = misturar(tokens.fundo, tokens.particula, efetivo);
  const uso = `tela pública, fora do cartão (pior caso: rede opaca sob véu de ${Math.round(efetivo * 100)}%)`;
  return [
    { frente: 'destaque-texto', fundo: piorCaso, minimo: 4.5, uso: `${uso} — nome do portal, links` },
    { frente: 'texto-secundario', fundo: piorCaso, minimo: 4.5, uso: `${uso} — subtítulo, rodapé e termo de uso` },
    tema === 'claro'
      ? { frente: 'borda-campo', fundo: piorCaso, minimo: 3, uso: `${uso} — contorno do selo da logo` }
      : { frente: 'selo-marca', fundo: piorCaso, minimo: 3, uso: `${uso} — selo claro da logo` },
  ];
}

const PLANOS = ['fundo', 'superficie', 'superficie-elevada'];
const STATUS = ['sucesso', 'atencao', 'perigo', 'info', 'andamento'];

/** `destaque-texto` é a cor das classes text-destaque e .link (D308): o azul-aço do botão não passa em texto sobre o fundo. */
export function paresDoTema(series: string[], tema: NomeTema = 'escuro'): Par[] {
  const pares: Par[] = [];
  for (const fundo of PLANOS) {
    pares.push({ frente: 'texto', fundo, minimo: 4.5, uso: 'títulos e texto principal' });
    pares.push({ frente: 'texto-secundario', fundo, minimo: 4.5, uso: 'texto secundário, cabeçalho de tabela, rótulo em maiúsculas' });
    pares.push({ frente: 'texto-terciario', fundo, minimo: 4.5, uso: 'texto de apoio, placeholder, "—"' });
    pares.push({ frente: 'destaque-texto', fundo, minimo: 4.5, uso: 'links e ações' });
    pares.push({ frente: 'foco', fundo, minimo: 3, uso: 'contorno de foco' });
    pares.push({ frente: 'borda-campo', fundo, minimo: 3, uso: 'borda de campo, caixa de seleção, chave liga/desliga' });
  }
  // O terciário da paleta (#8397A8) não passa em texto: só ícone e detalhe ao lado de um texto, sobre a superfície
  pares.push({ frente: 'detalhe', fundo: 'superficie', minimo: 3, uso: 'ícone de detalhe ao lado do texto' });
  // D282 — CNPJ · regime na linha da empresa (classe .dado-empresa), sobre os planos e na linha selecionada
  for (const fundo of [...PLANOS, 'destaque-suave']) pares.push({ frente: 'texto-dado', fundo, minimo: 4.5, uso: 'CNPJ e regime da empresa' });
  pares.push({ frente: 'destaque-texto-hover', fundo: 'superficie', minimo: 4.5, uso: 'link em foco/hover' });
  pares.push({ frente: 'destaque-texto', fundo: 'destaque-suave', minimo: 4.5, uso: 'selo da marca, opção ativa' });
  pares.push({ frente: 'texto', fundo: 'destaque-suave', minimo: 4.5, uso: 'linha/opção selecionada' });
  pares.push({ frente: 'texto-secundario', fundo: 'destaque-suave', minimo: 4.5, uso: 'texto secundário em seleção' });
  pares.push({ frente: 'sobre-destaque', fundo: 'destaque', minimo: 4.5, uso: 'botão primário, dia de hoje' });
  pares.push({ frente: 'sobre-destaque', fundo: 'destaque-hover', minimo: 4.5, uso: 'botão primário (hover)' });
  pares.push({ frente: 'destaque', fundo: 'superficie', minimo: 3, uso: 'aba ativa, marcador na cor da marca' });
  for (const s of STATUS) {
    pares.push({ frente: s, fundo: `${s}-fundo`, minimo: 4.5, uso: `selo, ícone e número do cartão de ${s}` });
    pares.push({ frente: s, fundo: 'superficie', minimo: 4.5, uso: `texto de ${s} em cartão` });
    pares.push({ frente: s, fundo: 'superficie-elevada', minimo: 4.5, uso: `texto de ${s} em área elevada` });
    pares.push({ frente: 'texto', fundo: `${s}-fundo`, minimo: 4.5, uso: `texto de aviso (${s})` });
    pares.push({ frente: 'texto-secundario', fundo: `${s}-fundo`, minimo: 4.5, uso: `rótulo e apoio no cartão de ${s}` });
    pares.push({ frente: 'sobre-destaque', fundo: `${s}-solido`, minimo: 4.5, uso: `botão/aviso/barra sólida (${s})` });
    pares.push({ frente: `${s}-solido`, fundo: 'superficie', minimo: 3, uso: `marcador de ${s}` });
  }
  // D308 — apoio (verde-água): #68959C só em detalhe; texto pequeno no tom escuro; sobre o fundo claro vai o texto forte
  pares.push({ frente: 'apoio', fundo: 'superficie', minimo: 3, uso: 'apoio: barra de progresso e detalhe' });
  pares.push({ frente: 'apoio-texto', fundo: 'superficie', minimo: 4.5, uso: 'apoio: texto pequeno' });
  pares.push({ frente: 'texto', fundo: 'apoio-fundo', minimo: 4.5, uso: 'apoio: etiqueta e cartão de concluídas' });
  pares.push({ frente: 'texto-dado', fundo: 'apoio-fundo', minimo: 4.5, uso: 'apoio: rótulo do cartão de concluídas' });
  pares.push({ frente: 'sucesso', fundo: 'apoio-fundo', minimo: 3, uso: 'apoio: número grande do cartão de concluídas' });
  // Logo (<LogoGCF>): no escuro, o selo claro destaca a marca; no claro, o selo branco ganha contorno (borda-campo)
  for (const fundo of [...PLANOS, 'menu'])
    pares.push(
      tema === 'claro' && fundo !== 'menu'
        ? { frente: 'borda-campo', fundo, minimo: 3, uso: 'contorno do selo da logo' }
        : { frente: 'selo-marca', fundo, minimo: 3, uso: 'selo claro da logo (menu, cabeçalho, carregamento, erro)' },
    );
  if (tema === 'claro') pares.push({ frente: 'borda-campo', fundo: 'selo-marca', minimo: 3, uso: 'contorno do selo da logo (lado de dentro)' });
  // Cabeçalho das tabelas (.tabela th) e dos cartões, e seção "Ver mais" aberta
  pares.push({ frente: 'texto-secundario', fundo: 'cabecalho-tabela', minimo: 4.5, uso: 'cabeçalho de tabela' });
  pares.push({ frente: 'texto', fundo: 'cabecalho-tabela', minimo: 4.5, uso: 'título no cabeçalho do cartão' });
  pares.push({ frente: 'texto-terciario', fundo: 'cabecalho-tabela', minimo: 4.5, uso: '"—" e texto de apoio no cabeçalho do cartão' });
  pares.push({ frente: 'destaque-texto', fundo: 'cabecalho-tabela', minimo: 4.5, uso: 'link/ação no cabeçalho' });
  pares.push({ frente: 'destaque-texto-hover', fundo: 'cabecalho-tabela', minimo: 4.5, uso: 'link/ação no cabeçalho (hover)' });
  pares.push({ frente: 'foco', fundo: 'cabecalho-tabela', minimo: 3, uso: 'contorno de foco no cabeçalho' });
  pares.push({ frente: 'borda-campo', fundo: 'cabecalho-tabela', minimo: 3, uso: 'caixa de seleção no cabeçalho de tabela' });
  for (const s of STATUS) pares.push({ frente: s, fundo: 'cabecalho-tabela', minimo: 4.5, uso: `texto de ${s} no cabeçalho do cartão` });
  // Sub-linhas das tabelas que expandem (rotinas abertas debaixo da empresa), parada e com o mouse em cima
  for (const fundo of ['subnivel', 'subnivel-hover']) {
    const estado = fundo === 'subnivel' ? 'sub-linha' : 'sub-linha (hover)';
    pares.push({ frente: 'texto', fundo, minimo: 4.5, uso: `${estado}: datas e responsável` });
    pares.push({ frente: 'texto-secundario', fundo, minimo: 4.5, uso: `${estado}: competência, ícone de detalhes` });
    pares.push({ frente: 'texto-terciario', fundo, minimo: 4.5, uso: `${estado}: "—" sem responsável` });
    pares.push({ frente: 'destaque-texto', fundo, minimo: 4.5, uso: `${estado}: link da rotina` });
    pares.push({ frente: 'destaque-texto-hover', fundo, minimo: 4.5, uso: `${estado}: link da rotina (hover)` });
    pares.push({ frente: 'destaque', fundo, minimo: 3, uso: `${estado}: barra de destaque à esquerda` });
    pares.push({ frente: 'atencao', fundo, minimo: 3, uso: `${estado}: ícone de alerta de vencimento` });
    pares.push({ frente: 'borda-campo', fundo, minimo: 3, uso: `${estado}: caixa de seleção` });
  }
  // D309 — menu lateral: texto branco no azul-aço, com o mouse em cima e no item ativo
  for (const fundo of ['menu', 'menu-hover']) pares.push({ frente: 'sobre-menu', fundo, minimo: 4.5, uso: `item, título de seção e foco no menu (${fundo})` });
  pares.push({ frente: 'sobre-menu-ativo', fundo: 'menu-ativo', minimo: 4.5, uso: 'item ativo do menu (texto e ícone)' });
  // Linha da empresa (listaPorEmpresa)
  for (const fundo of ['linha-empresa', 'linha-empresa-hover']) {
    const estado = fundo === 'linha-empresa' ? 'linha da empresa' : 'linha da empresa (hover)';
    pares.push({ frente: 'texto', fundo, minimo: 4.5, uso: `${estado}: nome` });
    pares.push({ frente: 'texto-dado', fundo, minimo: 4.5, uso: `${estado}: CNPJ · regime` });
    pares.push({ frente: 'texto-secundario', fundo, minimo: 4.5, uso: `${estado}: resumo e ícones` });
    pares.push({ frente: 'texto-terciario', fundo, minimo: 4.5, uso: `${estado}: "—"` });
    pares.push({ frente: 'destaque-texto', fundo, minimo: 4.5, uso: `${estado}: abrir a empresa` });
    for (const s of STATUS) pares.push({ frente: s, fundo, minimo: 4.5, uso: `${estado}: texto de ${s}` });
    pares.push({ frente: 'borda-campo', fundo, minimo: 3, uso: `${estado}: caixa de seleção` });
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
