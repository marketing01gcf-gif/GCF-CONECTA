import { expect, test, type Page } from '@playwright/test';
import { entrar, print } from './apoio';
import { ADMIN, ANA, GESTORA, SUPERVISORA, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D523 — o visual do sistema de ponto em todas as telas: menu em tinta que recolhe, topo e barra do celular, indicadores na
 * bandeja, abas segmentadas e janela que sobe de baixo. Dados SINTÉTICOS do seed. Prints 529 a 540.
 */
const CLIENTE = 'responsavel@alfa.local';
const PC = { width: 1366, height: 900 };
const CELULAR = { width: 390, height: 844 };
const css = (page: Page, seletor: string, prop: string) => page.evaluate<string>(`getComputedStyle(document.querySelector(${JSON.stringify(seletor)}))[${JSON.stringify(prop)}]`);
const itensDaBarra = (page: Page) => page.getByTestId('barra-inferior').locator('[data-testid^="barra-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));

test.describe('D523 — visual do sistema de ponto', () => {
  test('letras, título e bandeja dos indicadores', async ({ page }) => {
    await page.setViewportSize(PC);
    await entrar(page, ANA);
    await esperarTela(page);
    expect(await css(page, 'body', 'fontFamily')).toMatch(/^"?Inter Variable/);
    expect(await css(page, '.titulo-pagina', 'fontFamily')).toMatch(/^"?DM Sans Variable/);
    expect(await page.evaluate('document.fonts.check("16px \'Inter Variable\'") && document.fonts.check("16px \'DM Sans Variable\'")')).toBe(true);
    const bandeja = page.locator('.grid:has(> .cartao-indicador, > div > .cartao-indicador)').first();
    await expect(bandeja).toHaveCSS('border-radius', '24px');
    await expect(bandeja.locator('.icone-quadro').first()).toBeVisible();
  });

  test('menu: recolhe, guarda a escolha, e o pé traz quem está usando', async ({ page }) => {
    await page.setViewportSize(PC);
    await entrar(page, ANA);
    await esperarTela(page);
    const menu = page.getByTestId('menu-lateral');
    await expect(menu.getByTestId('menu-usuario')).toContainText('Ana');
    await expect(menu.getByTestId('menu-usuario')).toContainText('Fiscal');
    expect(Math.round((await menu.boundingBox())!.width)).toBe(272);
    await page.getByTestId('recolher-menu').click();
    await expect.poll(async () => Math.round((await menu.boundingBox())!.width)).toBe(76);
    await page.reload();
    await esperarTela(page);
    await expect.poll(async () => Math.round((await menu.boundingBox())!.width)).toBe(76);
    // Recolhido, o nome continua para o leitor de tela, e o item abre a tela
    await menu.getByRole('link', { name: 'Calendário', exact: true }).click();
    await expect(page).toHaveURL(/\/interno\/calendario/);
    await semRolagemLateral(page, 'menu recolhido');
    await print(page, '529-menu-recolhido');
    await page.getByTestId('recolher-menu').click();
    await expect.poll(async () => Math.round((await menu.boundingBox())!.width)).toBe(272);
  });

  test('barra do celular: cinco itens na equipe, com o do meio em destaque; quatro no cliente', async ({ page }) => {
    await page.setViewportSize(CELULAR);
    const casos: [string, string[], string | null][] = [
      [ANA, ['barra-hoje', 'barra-empresas', 'barra-analise', 'barra-calendario', 'barra-menu'], 'barra-analise'],
      [SUPERVISORA, ['barra-hoje', 'barra-gestao', 'barra-analise', 'barra-calendario', 'barra-menu'], 'barra-analise'],
      [GESTORA, ['barra-gestao', 'barra-empresas', 'barra-calendario', 'barra-indicadores', 'barra-menu'], 'barra-calendario'],
      [ADMIN, ['barra-empresas', 'barra-usuarios', 'barra-acessos', 'barra-importar', 'barra-menu'], 'barra-acessos'],
      [CLIENTE, ['barra-inicio', 'barra-documentos', 'barra-calendario', 'barra-menu'], null],
    ];
    for (const [n, [email, itens, meio]] of casos.entries()) {
      await page.context().clearCookies();
      await entrar(page, email);
      await esperarTela(page);
      await expect.poll(() => itensDaBarra(page), email).toEqual(itens);
      await expect(page.locator('.icone-barra.disco')).toHaveCount(meio ? 1 : 0);
      if (meio) await expect(page.getByTestId(meio).locator('.icone-barra.disco')).toBeVisible();
      await semRolagemLateral(page, email);
      await print(page, `${530 + n}-celular-${n}`);
    }
  });

  test('celular: o topo é tinta; tela do menu mostra a marca e o título na página; tela aberta por outra, voltar e título no topo', async ({ page }) => {
    await page.setViewportSize(CELULAR);
    await entrar(page, ANA);
    await page.goto('/interno/empresas');
    await esperarTela(page);
    const topo = page.locator('.topo-app');
    await expect(topo.locator('.logo-do-topo')).toContainText('GCF Conecta');
    await expect(page.locator('main').getByRole('heading', { level: 1 })).toHaveText('Empresas');
    await page.locator('a.nome-empresa').first().click();
    await expect(topo.locator('.voltar-no-topo a')).toBeVisible();
    await expect(topo.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(topo.locator('.logo-do-topo')).toBeHidden();
  });

  test('janela: centrada no computador; no celular sobe de baixo, encostada no rodapé', async ({ page }) => {
    await page.setViewportSize(PC);
    await entrar(page, ANA);
    await esperarTela(page);
    await page.getByTestId('abrir-empresa').first().click();
    const janela = page.getByRole('dialog');
    await expect(janela).toBeVisible();
    await expect(janela).toHaveCSS('border-top-left-radius', '24px');
    await print(page, '535-janela-computador');
    await page.setViewportSize(CELULAR);
    await expect.poll(async () => { const c = (await janela.boundingBox())!; return Math.round(c.y + c.height); }).toBe(CELULAR.height);
    expect((await janela.boundingBox())!.y).toBeGreaterThan(0);
    expect((await janela.boundingBox())!.width).toBe(CELULAR.width);
    await print(page, '536-janela-celular');
  });

  test('tela de entrada: formulário e painel no computador; só o formulário no celular', async ({ page }) => {
    for (const [largura, altura, n] of [[1366, 900, 537], [390, 844, 538]] as const) {
      await page.setViewportSize({ width: largura, height: altura });
      await page.goto('/equipe/login');
      await expect(page.getByRole('img', { name: 'Grupo Conceito Fiscal' })).toBeVisible();
      await expect(page.locator('.painel-marca')).toBeVisible({ visible: largura >= 1024 });
      await semRolagemLateral(page, `login ${largura}`);
      await print(page, `${n}-entrada-${largura}`);
    }
  });

  test('tema escuro: mesmas formas, com as cores escuras', async ({ page }) => {
    await page.setViewportSize(PC);
    await entrar(page, GESTORA);
    await page.getByTestId('seletor-tema').click();
    await page.getByTestId('tema-escuro').click();
    await esperarTela(page);
    await expect.poll(() => css(page, 'body', 'backgroundColor')).toBe('rgb(10, 13, 18)');
    await print(page, '539-escuro-computador');
    await page.setViewportSize(CELULAR);
    await semRolagemLateral(page, 'escuro 390');
    await print(page, '540-escuro-celular');
  });
});
