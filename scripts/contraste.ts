/* eslint-disable no-console */
/**
 * Validação de contraste do tema (Bloco 8.1) — npm run contraste [-- --markdown]
 *
 * Lê os tokens de cor de web/src/index.css (@theme) e as cores das séries de web/src/lib/tema.ts
 * e confere cada par usado nas telas:
 *  - texto sobre fundo: WCAG AA, mínimo 4,5:1;
 *  - bordas de campos, foco, marcadores e séries de gráfico (elementos não textuais): mínimo 3:1.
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

export interface ResultadoPar extends Par {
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

/** Cores das séries (SERIE = ['#..', ...]) de lib/tema.ts. */
export function lerSeries(ts: string): string[] {
  const m = ts.match(/export const SERIE = \[([^\]]+)\]/);
  return m ? [...m[1].matchAll(/#[0-9a-fA-F]{6}/g)].map((x) => x[0].toLowerCase()) : [];
}

const PLANOS = ['fundo', 'superficie', 'superficie-elevada'];
const STATUS = ['sucesso', 'atencao', 'perigo', 'info', 'andamento'];

export function paresDoTema(series: string[]): Par[] {
  const pares: Par[] = [];
  for (const fundo of PLANOS) {
    pares.push({ frente: 'texto', fundo, minimo: 4.5, uso: 'títulos e texto principal' });
    pares.push({ frente: 'texto-secundario', fundo, minimo: 4.5, uso: 'texto secundário, cabeçalho de tabela' });
    pares.push({ frente: 'texto-terciario', fundo, minimo: 4.5, uso: 'texto de apoio, placeholder, "—"' });
    pares.push({ frente: 'destaque', fundo, minimo: 4.5, uso: 'links e ações' });
  }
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
  pares.push({ frente: 'destaque', fundo: 'superficie', minimo: 3, uso: 'contorno de foco' });
  series.forEach((cor, i) => {
    for (const fundo of PLANOS) pares.push({ frente: cor, fundo, minimo: 3, uso: `série ${i + 1} (gráficos e calendário)` });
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

/** Lê os arquivos do tema a partir da raiz do projeto e verifica todos os pares. */
export function verificarTemaDoProjeto(raiz = process.cwd()) {
  const tokens = lerTokens(fs.readFileSync(path.join(raiz, 'web', 'src', 'index.css'), 'utf8'));
  const series = lerSeries(fs.readFileSync(path.join(raiz, 'web', 'src', 'lib', 'tema.ts'), 'utf8'));
  return verificarContraste(tokens, paresDoTema(series));
}

function principal() {
  const resultado = verificarTemaDoProjeto();
  const falhas = resultado.filter((r) => !r.ok);
  if (process.argv.includes('--markdown')) {
    console.log('| Frente | Fundo | Razão | Mínimo | Uso |\n|---|---|---|---|---|');
    for (const r of resultado)
      console.log(`| ${r.frente.startsWith('#') ? r.corFrente : `${r.frente} \`${r.corFrente}\``} | ${r.fundo} \`${r.corFundo}\` | ${r.razao.toFixed(2).replace('.', ',')}:1 | ${String(r.minimo).replace('.', ',')}:1 | ${r.uso} |`);
  } else {
    console.table(resultado.map((r) => ({ frente: r.frente, fundo: r.fundo, razao: r.razao, minimo: r.minimo, resultado: r.ok ? 'ok' : 'FALHA' })));
  }
  console.log(`${resultado.length} pares verificados; ${falhas.length} abaixo do mínimo.`);
  if (falhas.length) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) principal();
