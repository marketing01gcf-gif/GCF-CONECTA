import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { apiComo, entrar } from './apoio';

/**
 * Fiscal no celular (docs/CELULAR_GESTOR.md, seção "Fiscal") — o levantamento e os prints ANTES e DEPOIS das telas do
 * Fiscal. Vão para e2e/prints-ui/fiscal-celular/<antes|depois>/ (fora do git): PRINTS_UI=antes grava em "antes"; sem a
 * variável, em "depois".
 * - Prints a 390 px, nos dois temas, de cada tela (página inteira) e da primeira tela como aparece no aparelho.
 * - Medidas em 360, 390, 414 e 740 px (deitado): altura da página, rolagem lateral (da página e de dentro dela), alvos
 *   menores que 44 px, campos com letra menor que 16 px, tabelas e o salto ao carregar (CLS, com as respostas atrasadas).
 *   Ficam em medidas.json, na mesma pasta. As regras são conferidas no roteiro 55. Dados SINTÉTICOS do seed.
 */
const FASE = process.env.PRINTS_UI === 'antes' ? 'antes' : 'depois';
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', 'fiscal-celular', FASE);
const FISCAL = 'fiscal1@gcf.local';

async function escolher() {
  const api = await apiComo(FISCAL);
  const painel = (await (await api.get('/api/interno/painel?porPagina=100')).json()) as { itens: { id: string; status: string; empresa: { id: string } }[] };
  await api.dispose();
  const rotina = painel.itens.find((i) => i.status === 'DOCUMENTOS_EM_ANALISE') ?? painel.itens.find((i) => i.status === 'EM_ANDAMENTO') ?? painel.itens[0];
  return { rotinaId: rotina.id, empresaId: rotina.empresa.id };
}

function telas(rotinaId: string, empresaId: string): [string, string][] {
  return [
    ['01-minhas-atividades', '/interno/minha-carteira'],
    ['02-painel', '/interno/painel'],
    ['03-rotina', `/interno/rotinas/${rotinaId}`],
    ['04-analise-de-documentos', '/interno/documentos'],
    ['05-por-tributacao', '/interno/documentos?aba=tributacao'],
    ['06-conferencia', '/interno/conferencia'],
    ['07-divergencias', '/interno/divergencias'],
    ['08-empresas', '/interno/empresas'],
    ['09-ficha-da-empresa', `/interno/empresas/${empresaId}`],
    ['10-calendario', '/interno/calendario'],
    ['11-notificacoes', '/notificacoes'],
    ['12-meu-perfil', '/perfil'],
  ];
}

async function abrir(browser: Browser, largura: number, altura: number, tema: 'claro' | 'escuro' = 'claro', cls = false) {
  const contexto = await browser.newContext({ viewport: { width: largura, height: altura }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', locale: 'pt-BR', timezoneId: 'America/Fortaleza', reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
  if (cls) await page.addInitScript('window.__pulos = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__pulos += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch (e) {}');
  await entrar(page, FISCAL);
  return page;
}

async function esperarCarregar(page: Page) {
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

async function printTela(page: Page, nome: string, telaInteira = true) {
  fs.mkdirSync(PASTA, { recursive: true });
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.evaluate('window.scrollTo(0, 0)');
  await page.screenshot({ path: path.join(PASTA, `${nome}.png`), fullPage: telaInteira, animations: 'disabled' });
}

/** As mesmas medidas do roteiro 50 (gestora), mais a altura da página e o que há no topo. */
const MEDIR = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden="true"]'); };
  const nome = (el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('data-testid') || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 40);
  const doc = document.documentElement;
  const rolagemInterna = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || !['auto', 'scroll'].includes(getComputedStyle(el).overflowX)) continue;
    if (el.scrollWidth > el.clientWidth + 3) rolagemInterna.push((el.getAttribute('data-testid') || el.className || el.tagName).toString().slice(0, 50));
  }
  const alvosPequenos = [];
  for (const el of document.querySelectorAll('button, a[href], select, summary, [role=button], [role=tab], input:not([type=hidden]), textarea')) {
    if (!vis(el)) continue;
    const alvo = el.matches('input[type=checkbox], input[type=radio]') ? el.closest('label') || el : el;
    const r = alvo.getBoundingClientRect();
    let w = r.width, h = r.height;
    const depois = getComputedStyle(alvo, '::after');
    if (depois.content !== 'none' && depois.position === 'absolute') {
      let bloco = alvo;
      while (bloco && getComputedStyle(bloco).position === 'static') bloco = bloco.parentElement;
      const b = (bloco || alvo).getBoundingClientRect();
      const n = (v) => parseFloat(v) || 0;
      w = Math.max(w, b.width - n(depois.left) - n(depois.right));
      h = Math.max(h, b.height - n(depois.top) - n(depois.bottom));
    }
    if (h < 43.5 || (!el.matches('input, select, textarea') && w < 43.5)) alvosPequenos.push(nome(el) + ' ' + Math.round(w) + 'x' + Math.round(h));
  }
  const camposPequenos = [];
  for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea')) {
    if (vis(el) && parseFloat(getComputedStyle(el).fontSize) < 16) camposPequenos.push(nome(el));
  }
  const topo = document.querySelector('header');
  const barra = document.querySelector('.barra-inferior');
  return {
    altura: doc.scrollHeight,
    rolagemDaPagina: doc.scrollWidth - doc.clientWidth,
    rolagemInterna,
    alvosPequenos: [...new Set(alvosPequenos)],
    camposPequenos: [...new Set(camposPequenos)],
    tituloNoTopo: !!document.querySelector('[data-testid="titulo-do-topo"] h1'),
    alturaDoTopo: topo ? Math.round(topo.getBoundingClientRect().height) : 0,
    alturaDaBarra: barra && vis(barra) ? Math.round(barra.getBoundingClientRect().height) : 0,
    tabelas: [...document.querySelectorAll('table')].filter((t) => vis(t)).length,
    tabelasForaDosCartoes: [...document.querySelectorAll('table.tabela')].filter((t) => vis(t) && !t.closest('.cartoes-celular')).length,
    abas: [...document.querySelectorAll('[role=tablist]')].filter((t) => vis(t)).map((t) => t.querySelectorAll('[role=tab]').length),
  };
})()`;

for (const tema of ['claro', 'escuro'] as const)
  test(`telas do Fiscal no celular (390 px, tema ${tema})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const { rotinaId, empresaId } = await escolher();
    const page = await abrir(browser, 390, 844, tema);
    for (const [nome, endereco] of telas(rotinaId, empresaId)) {
      await page.goto(endereco);
      await esperarCarregar(page);
      await printTela(page, `${nome}-${tema}`);
    }
    // A primeira tela como aparece no aparelho e os filtros do Painel abertos
    await page.goto('/interno/minha-carteira');
    await esperarCarregar(page);
    await printTela(page, `00-minhas-atividades-como-no-aparelho-${tema}`, false);
    await page.goto('/interno/painel');
    await esperarCarregar(page);
    const filtros = page.getByTestId('botao-filtros').or(page.getByRole('button', { name: /^Filtros/ })).first();
    if (await filtros.count()) {
      await filtros.click();
      await page.waitForTimeout(300);
      await printTela(page, `13-filtros-do-painel-${tema}`, false);
    }
    await page.context().close();
  });

test('levantamento: medidas das telas do Fiscal em 360, 390, 414 e 740 px (deitado)', async ({ browser }) => {
  test.setTimeout(600_000);
  const { rotinaId, empresaId } = await escolher();
  const medidas: Record<string, Record<string, unknown>> = {};
  for (const [largura, altura] of [
    [360, 780],
    [390, 844],
    [414, 896],
    [740, 360],
  ] as const) {
    const page = await abrir(browser, largura, altura);
    for (const [nome, endereco] of telas(rotinaId, empresaId)) {
      await page.goto(endereco);
      await esperarCarregar(page);
      (medidas[nome] ??= {})[`${largura}`] = await page.evaluate(MEDIR);
    }
    await page.context().close();
  }
  // Salto ao carregar (CLS) a 390 px, com as respostas da API atrasadas em 0,8 s (como no roteiro 50)
  const page = await abrir(browser, 390, 844, 'claro', true);
  await page.route('**/api/interno/**', async (rota) => {
    await new Promise((r) => setTimeout(r, 800));
    await rota.continue();
  });
  for (const [nome, endereco] of telas(rotinaId, empresaId)) {
    await page.goto(endereco);
    await esperarCarregar(page);
    await page.waitForTimeout(300);
    (medidas[nome] ??= {}).cls = Math.round(((await page.evaluate('window.__pulos')) as number) * 1000) / 1000;
  }
  await page.context().close();
  fs.mkdirSync(PASTA, { recursive: true });
  fs.writeFileSync(path.join(PASTA, 'medidas.json'), JSON.stringify(medidas, null, 2));
});
