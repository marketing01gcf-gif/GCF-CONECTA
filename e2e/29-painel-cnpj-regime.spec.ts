import { expect, test } from '@playwright/test';
import { entrar, print } from './apoio';

/**
 * Ajustes depois da revisão das telas — item 3 (o item 2 era da tela Divergências, que saiu na D522):
 * - Painel: CNPJ e regime da linha da empresa mais visíveis (cor secundária, mesmo tamanho, CNPJ em fonte normal).
 * Dados SINTÉTICOS do seed; a lista é descoberta pela API (specs anteriores alteram os dados).
 */

test.describe.serial('CNPJ/regime mais visíveis', () => {
  test('painel: CNPJ e regime em fonte normal, menores que o nome e em cinza-azulado (D328)', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    // Competência com rotinas no seed (a do mês corrente pode vir vazia na carteira da Ana)
    await page.goto('/interno/painel?competencia=2026-11');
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
    await expect(nome).toHaveCSS('font-weight', '600');
    await print(page, '317-painel-cnpj-regime-visiveis');
  });
});
