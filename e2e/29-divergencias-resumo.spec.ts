import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';

/**
 * Ajustes depois da revisão das telas — itens 2 e 3:
 * - Divergências: cada uma aparece RESUMIDA numa linha (gravidade, empresa, rotina/competência, título e Resolver);
 *   a descrição e os detalhes aparecem ao clicar na linha ou na seta, e somem ao clicar de novo. O Resolver não
 *   alterna a linha. No celular, o mesmo no cartão, sem rolagem lateral.
 * - Painel: CNPJ e regime da linha da empresa mais visíveis (cor secundária, mesmo tamanho, CNPJ em fonte normal).
 * Dados SINTÉTICOS do seed; a lista é descoberta pela API (specs anteriores alteram os dados).
 */

/** Entra com a Ana (Fiscal); se a carteira dela não tiver divergência aberta, entra com o Administrador. */
async function entrarComDivergencias(page: Page) {
  const api = await apiComo('fiscal1@gcf.local');
  const total = (await (await api.get('/api/interno/divergencias?status=ABERTA&porPagina=1')).json()).total as number;
  await api.dispose();
  await entrar(page, total > 0 ? 'fiscal1@gcf.local' : 'admin@gcf.local');
  const totalVisto = (await (await page.request.get('/api/interno/divergencias?status=ABERTA&porPagina=1')).json()).total as number;
  expect(totalVisto, 'há divergências abertas para conferir').toBeGreaterThan(0);
}

async function conferirLinhaQueAbre(page: Page) {
  const linha = page.getByTestId('divergencia-linha').first();
  const expandir = linha.getByTestId('divergencia-expandir');
  const detalhes = linha.getByTestId('divergencia-detalhes');

  // Começa resumida, com o Resolver à mão
  await expect(expandir).toHaveAttribute('aria-expanded', 'false');
  await expect(detalhes).toHaveCount(0);
  await expect(linha.getByRole('button', { name: 'Resolver', exact: true })).toBeVisible();

  // Clicar na linha (fora dos botões e links) abre; clicar de novo fecha
  await linha.locator('td').first().click();
  await expect(expandir).toHaveAttribute('aria-expanded', 'true');
  await expect(detalhes).toBeVisible();
  await expect(expandir).toHaveAttribute('aria-controls', (await detalhes.getAttribute('id'))!);
  await linha.locator('td').first().click();
  await expect(expandir).toHaveAttribute('aria-expanded', 'false');
  await expect(detalhes).toHaveCount(0);

  // O Resolver abre a janela e não mexe na linha (cancelar não resolve nada)
  await linha.getByRole('button', { name: 'Resolver', exact: true }).click();
  const modal = page.getByRole('dialog');
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(expandir).toHaveAttribute('aria-expanded', 'false');
  await expect(detalhes).toHaveCount(0);

  // Teclado: Enter abre, Espaço fecha
  await expandir.focus();
  await page.keyboard.press('Enter');
  await expect(expandir).toHaveAttribute('aria-expanded', 'true');
  await expect(detalhes).toBeVisible();
  await page.keyboard.press('Space');
  await expect(expandir).toHaveAttribute('aria-expanded', 'false');
  await expect(detalhes).toHaveCount(0);

  // Deixa aberta para o print
  await expandir.click();
  await expect(detalhes).toBeVisible();
}

test.describe.serial('Divergências resumidas e CNPJ/regime mais visíveis', () => {
  test('divergências: a linha vem resumida e abre ao clicar (mouse e teclado); o Resolver não alterna', async ({ page }) => {
    await entrarComDivergencias(page);
    await page.goto('/interno/divergencias');
    await expect(page.getByTestId('divergencia-linha').first()).toBeVisible();
    await conferirLinhaQueAbre(page);
    await print(page, '315-divergencias-linha-resumida-aberta');
  });

  test('celular: o mesmo comportamento no cartão, sem rolagem lateral', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await entrarComDivergencias(page);
    await page.goto('/interno/divergencias');
    await expect(page.getByTestId('divergencia-linha').first()).toBeVisible();
    await conferirLinhaQueAbre(page);
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true);
    await print(page, '316-divergencias-celular-cartao-aberto');
  });

  test('painel: CNPJ e regime em fonte normal, menores que o nome e em cinza-azulado (D328)', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    // Competência com rotinas no seed (a do mês corrente pode vir vazia na carteira da Ana)
    await page.goto('/interno/painel?competencia=2026-11');
    await expect(page.getByTestId('agrupar-por-empresa')).toBeChecked();
    const empresa = page.getByTestId('linha-empresa').first();
    await expect(empresa).toBeVisible();
    const cnpj = empresa.getByTestId('cnpj-empresa-painel');
    const regime = empresa.getByTestId('regime-empresa-painel');
    await expect(cnpj).toBeVisible();
    await expect(cnpj).not.toHaveClass(/font-mono/);
    // D328: embaixo do nome, em 12 px e na cor dos textos secundários (token texto-secundario, D326)
    await expect(cnpj).toHaveCSS('font-size', '12px');
    await expect(regime).toHaveCSS('font-size', '12px');
    const corDado = await page.evaluate<string>(`(() => {
      const e = document.createElement('span');
      e.style.color = 'var(--color-texto-secundario)';
      document.body.append(e);
      const cor = getComputedStyle(e).color;
      e.remove();
      return cor;
    })()`);
    await expect(cnpj).toHaveCSS('color', corDado);
    await expect(regime).toHaveCSS('color', corDado);
    const nome = empresa.getByTestId('nome-empresa');
    await expect(nome).not.toHaveCSS('color', corDado);
    await expect(nome).toHaveCSS('font-weight', '700');
    await print(page, '317-painel-cnpj-regime-visiveis');
  });
});
