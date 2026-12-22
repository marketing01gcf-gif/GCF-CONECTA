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
 * D333 — painel marinho das telas públicas: a logo e os textos sobre o pior caso da rede, "particula" opaca sob o véu (com
 * margem). Os textos fora do cartão ficam sobre o `fundo`, sem partículas: são os pares comuns de paresDoTema.
 */
export function paresTelaPublica(tokens: Record<string, string>, veu: number): Par[] {
  const efetivo = Math.max(0, veu - MARGEM_VEU);
  const piorCaso = misturar(tokens.menu, tokens.particula, efetivo);
  const uso = `tela pública, painel da marca (pior caso: rede opaca sob véu de ${Math.round(efetivo * 100)}%)`;
  return [
    { frente: 'sobre-menu-ativo', fundo: piorCaso, minimo: 4.5, uso: `${uso} — nome do sistema` },
    { frente: 'sobre-menu', fundo: piorCaso, minimo: 4.5, uso: `${uso} — frase e "Equipe GCF"` },
    { frente: 'selo-marca', fundo: piorCaso, minimo: 3, uso: `${uso} — selo claro da logo` },
  ];
}

/** D332 — `barra` (topo e barra de baixo do celular) e `bloco` (blocos de seção) têm tom próprio no tema claro. */
const PLANOS = ['fundo', 'superficie', 'superficie-elevada', 'barra', 'bloco'];
const STATUS = ['sucesso', 'atencao', 'perigo', 'info', 'andamento'];

/**
 * `destaque-texto` é a cor das classes text-destaque e .link, da aba ativa e dos marcadores da marca: no tema escuro, o
 * azul-aço do botão (`destaque`) não se separa do cartão, então ele só aparece como fundo de um texto branco (D326).
 * `atencao-faixa` (#F59E0B) fica de fora de propósito: é um detalhe pequeno (ponto ou faixa fina) sempre ao lado de um
 * texto ou número que já diz a mesma coisa; o texto de atenção usa `atencao`, que passa em AA.
 * `borda-campo` (#CFD5DD) no tema claro também fica de fora, a pedido (D332, D523): é a borda fina do sistema de ponto. O campo
 * não depende só dela: é branco sobre cinza, tem rótulo, texto ou seta que passam, e em foco ganha o contorno `foco`. Onde o contorno é o
 * único sinal (caixa de marcar, chave liga/desliga, área de soltar arquivo), vale `borda-controle`, que passa em 3:1.
 */
export function paresDoTema(series: string[], tema: NomeTema = 'escuro'): Par[] {
  const pares: Par[] = [];
  for (const fundo of PLANOS) {
    pares.push({ frente: 'texto', fundo, minimo: 4.5, uso: 'títulos e texto principal' });
    pares.push({ frente: 'texto-secundario', fundo, minimo: 4.5, uso: 'texto secundário, cabeçalho de tabela, rótulo em maiúsculas' });
    pares.push({ frente: 'texto-terciario', fundo, minimo: 4.5, uso: 'texto de apoio, placeholder, "—"' });
    pares.push({ frente: 'destaque-texto', fundo, minimo: 4.5, uso: 'links e ações' });
    pares.push({ frente: 'foco', fundo, minimo: 3, uso: 'contorno de foco' });
    pares.push({ frente: 'borda-controle', fundo, minimo: 3, uso: 'caixa de seleção, chave liga/desliga, área de soltar arquivo' });
    if (tema === 'escuro') pares.push({ frente: 'borda-campo', fundo, minimo: 3, uso: 'borda de campo' });
  }
  // O azul-claro não passa em texto no tema claro: só ícone e detalhe ao lado de um texto, no cartão e no bloco
  for (const fundo of ['superficie', 'bloco']) pares.push({ frente: 'detalhe', fundo, minimo: 3, uso: 'ícone de detalhe ao lado do texto' });
  // D282 — CNPJ · regime ao lado do nome da empresa (classe .dado-empresa), sobre os planos e na linha selecionada
  for (const fundo of [...PLANOS, 'destaque-suave']) pares.push({ frente: 'texto-dado', fundo, minimo: 4.5, uso: 'CNPJ e regime da empresa (fichas e telas do cliente)' });
  pares.push({ frente: 'destaque-texto-hover', fundo: 'superficie', minimo: 4.5, uso: 'link em foco/hover' });
  pares.push({ frente: 'destaque-texto', fundo: 'destaque-suave', minimo: 4.5, uso: 'selo da marca, opção ativa' });
  pares.push({ frente: 'texto', fundo: 'destaque-suave', minimo: 4.5, uso: 'linha/opção selecionada' });
  pares.push({ frente: 'texto-secundario', fundo: 'destaque-suave', minimo: 4.5, uso: 'texto secundário em seleção' });
  pares.push({ frente: 'sobre-destaque', fundo: 'destaque', minimo: 4.5, uso: 'botão primário, dia de hoje' });
  pares.push({ frente: 'sobre-destaque', fundo: 'destaque-hover', minimo: 4.5, uso: 'botão primário (hover)' });
  // D333 — botão principal das telas públicas enquanto falta preencher
  pares.push({ frente: 'sobre-destaque-inativo', fundo: 'destaque-inativo', minimo: 4.5, uso: 'botão "Entrar" desabilitado' });
  for (const s of STATUS) {
    pares.push({ frente: s, fundo: `${s}-fundo`, minimo: 4.5, uso: `selo, etiqueta e ícone de ${s}` });
    for (const fundo of ['superficie', 'bloco', 'fundo']) pares.push({ frente: s, fundo, minimo: 4.5, uso: `texto de ${s} em cartão, bloco ou página` });
    pares.push({ frente: s, fundo: 'superficie-elevada', minimo: 4.5, uso: `texto de ${s} em área elevada` });
    pares.push({ frente: 'texto', fundo: `${s}-fundo`, minimo: 4.5, uso: `texto de aviso (${s})` });
    pares.push({ frente: 'texto-secundario', fundo: `${s}-fundo`, minimo: 4.5, uso: `texto de apoio em aviso (${s})` });
    pares.push({ frente: 'sobre-destaque', fundo: `${s}-solido`, minimo: 4.5, uso: `contador com texto branco (${s})` });
    if (s !== 'atencao') for (const fundo of ['superficie', 'bloco']) pares.push({ frente: `${s}-faixa`, fundo, minimo: 3, uso: `faixa fina e ponto de ${s}` });
  }
  // D326 — apoio (azul-claro): barra de progresso e etiqueta neutra (grupo da empresa, origem, "Padrão")
  for (const fundo of ['superficie', 'bloco']) {
    pares.push({ frente: 'apoio', fundo, minimo: 3, uso: 'apoio: barra de progresso e detalhe' });
    pares.push({ frente: 'apoio-texto', fundo, minimo: 4.5, uso: 'apoio: texto pequeno' });
  }
  pares.push({ frente: 'apoio-texto', fundo: 'apoio-fundo', minimo: 4.5, uso: 'apoio: etiqueta neutra' });
  // Logo (<LogoGCF>): no escuro, o selo claro destaca a marca; no claro, o selo branco ganha contorno (borda-controle)
  for (const fundo of [...PLANOS, 'menu'])
    pares.push(
      tema === 'claro' && fundo !== 'menu'
        ? { frente: 'borda-controle', fundo, minimo: 3, uso: 'contorno do selo da logo' }
        : { frente: 'selo-marca', fundo, minimo: 3, uso: 'selo claro da logo (menu, cabeçalho, carregamento, erro)' },
    );
  if (tema === 'claro') pares.push({ frente: 'borda-controle', fundo: 'selo-marca', minimo: 3, uso: 'contorno do selo da logo (lado de dentro)' });
  // Cabeçalho das tabelas (.tabela th): azul-névoa com texto em marinho. O cabeçalho dos cartões usa a superfície (D326)
  pares.push({ frente: 'texto', fundo: 'cabecalho-tabela', minimo: 4.5, uso: 'cabeçalho de tabela' });
  pares.push({ frente: 'destaque-texto', fundo: 'cabecalho-tabela', minimo: 4.5, uso: 'link/ação no cabeçalho' });
  pares.push({ frente: 'destaque-texto-hover', fundo: 'cabecalho-tabela', minimo: 4.5, uso: 'link/ação no cabeçalho (hover)' });
  pares.push({ frente: 'foco', fundo: 'cabecalho-tabela', minimo: 3, uso: 'contorno de foco no cabeçalho' });
  pares.push({ frente: 'borda-controle', fundo: 'cabecalho-tabela', minimo: 3, uso: 'caixa de seleção no cabeçalho de tabela' });
  // D328 — rotinas da empresa aberta (listaEmpresas), paradas e com o mouse em cima
  for (const fundo of ['subnivel', 'subnivel-hover']) {
    const estado = fundo === 'subnivel' ? 'rotina da empresa aberta' : 'rotina da empresa aberta (hover)';
    pares.push({ frente: 'texto', fundo, minimo: 4.5, uso: `${estado}: datas e dados da empresa` });
    pares.push({ frente: 'texto-secundario', fundo, minimo: 4.5, uso: `${estado}: cabeçalho, competência e ícone de detalhes` });
    pares.push({ frente: 'texto-terciario', fundo, minimo: 4.5, uso: `${estado}: "—"` });
    pares.push({ frente: 'destaque-texto', fundo, minimo: 4.5, uso: `${estado}: link da rotina` });
    pares.push({ frente: 'destaque-texto-hover', fundo, minimo: 4.5, uso: `${estado}: link da rotina (hover)` });
    pares.push({ frente: 'atencao', fundo, minimo: 3, uso: `${estado}: ícone de alerta de vencimento` });
    pares.push({ frente: 'borda-controle', fundo, minimo: 3, uso: `${estado}: caixa de seleção` });
  }
  // D326 — menu lateral: texto claro no marinho, com o mouse em cima e no item ativo, e a barrinha do item ativo
  for (const fundo of ['menu', 'menu-hover']) pares.push({ frente: 'sobre-menu', fundo, minimo: 4.5, uso: `item, título de seção e foco no menu (${fundo})` });
  pares.push({ frente: 'sobre-menu-ativo', fundo: 'menu-ativo', minimo: 4.5, uso: 'item ativo do menu (texto e ícone)' });
  // D523 — títulos de seção e perfil no cartão de quem usa; avatar; abas segmentadas na bandeja; barra do topo no celular
  for (const fundo of ['menu', 'menu-hover']) pares.push({ frente: 'sobre-menu-apoio', fundo, minimo: 4.5, uso: 'título de seção do menu e perfil de quem usa' });
  pares.push({ frente: 'sobre-menu-ativo', fundo: 'particula', minimo: 4.5, uso: 'iniciais de quem usa (menu e topo do celular)' });
  for (const frente of ['texto', 'texto-secundario']) pares.push({ frente, fundo: 'bandeja', minimo: 4.5, uso: 'abas segmentadas e bandeja dos indicadores' });
  pares.push({ frente: '#a3a7ab', fundo: 'menu', minimo: 4.5, uso: 'texto de apoio na barra do topo do celular' });
  pares.push({ frente: '#5cc4f2', fundo: 'menu', minimo: 4.5, uso: 'link e ícone na barra do topo do celular' });
  pares.push({ frente: 'menu-marca', fundo: 'menu', minimo: 4.5, uso: 'ícone e detalhe no menu' });
  pares.push({ frente: 'menu-marca', fundo: 'menu-ativo', minimo: 3, uso: 'barrinha do item ativo do menu' });
  // D328 — linha-cartão da empresa (listaEmpresas). As etiquetas têm fundo próprio (pares de STATUS, acima)
  for (const fundo of ['linha-empresa', 'linha-empresa-hover']) {
    const estado = fundo === 'linha-empresa' ? 'linha da empresa' : 'linha da empresa ou da tabela (hover)';
    pares.push({ frente: 'texto', fundo, minimo: 4.5, uso: `${estado}: nome, responsável e data` });
    pares.push({ frente: 'texto-secundario', fundo, minimo: 4.5, uso: `${estado}: CNPJ · regime, "em 2 dias" e etiqueta neutra` });
    pares.push({ frente: 'texto-terciario', fundo, minimo: 4.5, uso: `${estado}: "—"` });
    pares.push({ frente: 'destaque-texto', fundo, minimo: 4.5, uso: `${estado}: nome com o mouse em cima (link da ficha)` });
    for (const s of STATUS) pares.push({ frente: s, fundo, minimo: 4.5, uso: `${estado}: texto de ${s}` });
    pares.push({ frente: 'borda-controle', fundo, minimo: 3, uso: `${estado}: caixa de seleção` });
  }
  // D334/D523 — calendário: número de hoje num círculo de `destaque` e contorno do dia aberto
  pares.push({ frente: 'foco', fundo: 'destaque-suave', minimo: 3, uso: 'contorno do dia aberto no calendário' });
  // D340 — fila da Análise de documentos: a barrinha do documento escolhido, sobre o azul-névoa da seleção
  pares.push({ frente: 'selecao-marca', fundo: 'destaque-suave', minimo: 3, uso: 'barrinha do item escolhido na fila de documentos' });
  series.forEach((serie, i) => {
    pares.push({ frente: serie, fundo: 'linha-empresa-hover', minimo: 3, uso: `série ${i + 1} (marcador do evento com o mouse em cima, no dia aberto)` });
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
    return verificarContraste(tokens, [...paresDoTema(series, tema), ...paresTelaPublica(tokens, veu)]).map((r) => ({ ...r, tema }));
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
