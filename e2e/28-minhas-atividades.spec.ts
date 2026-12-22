import { expect, test } from '@playwright/test';
import { entrar, print } from './apoio';

/**
 * Ajustes depois da revisão das telas — item 1 (D271): a tela inicial do Fiscal passa a se chamar "Minhas atividades"
 * (sem subtítulo; o endereço /interno/minha-carteira continua). As gavetas do fim da tela saíram na D521.
 */

test.describe.serial('Minhas atividades', () => {
  test('fiscal1: título e menu "Minhas atividades"; sem repetir as outras telas', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await expect(page).toHaveURL(/\/interno\/minha-carteira$/);

    // 1) Título novo, sem o subtítulo antigo; o item do menu também mudou
    await expect(page.getByRole('heading', { name: 'Minhas atividades', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /o que fazer hoje/ })).toHaveCount(0);
    await expect(page.getByText(/pelas quais você responde/)).toHaveCount(0);
    const menu = page.getByTestId('menu-lateral').getByTestId('menu-principal');
    await expect(menu.getByRole('link', { name: 'Minhas atividades', exact: true })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Minha carteira', exact: true })).toHaveCount(0);
    // A faixa de vencimento continua no topo
    await expect(page.getByTestId('faixa-vencimentos')).toBeVisible();

    // 2) Conferência e Análise de documentos ficam só no menu, com o aviso vermelho
    await expect(page.locator('[data-testid^="gaveta-"]')).toHaveCount(0);
    await print(page, '312-fiscal1-minhas-atividades');
  });

  test('linha da empresa: CNPJ · regime embaixo do nome e etiquetas ao lado; no celular, tudo empilhado e sem rolagem lateral (D328)', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/minha-carteira');
    const linha = page.getByTestId('linha-empresa').first();
    await expect(linha).toBeVisible();
    const caixa = async (id: string) => (await linha.getByTestId(id).boundingBox())!;

    // Computador: o CNPJ embaixo do nome; a situação e o vencimento nas colunas ao lado
    let [nome, cnpj, situacao, vencimento] = [await caixa('nome-empresa'), await caixa('cnpj-empresa-painel'), await caixa('resumo-empresa'), await caixa('vencimento-empresa')];
    expect(cnpj.y).toBeGreaterThanOrEqual(nome.y + nome.height - 1);
    expect(situacao.x).toBeGreaterThanOrEqual(nome.x + nome.width);
    expect(vencimento.x).toBeGreaterThanOrEqual(situacao.x + situacao.width);
    expect(situacao.y, 'a situação fica na mesma linha da empresa').toBeLessThan(cnpj.y + cnpj.height);

    // Celular estreito: a situação desce para baixo do CNPJ, e a tela não rola para o lado
    await page.setViewportSize({ width: 360, height: 800 });
    await expect(linha).toBeVisible();
    [nome, cnpj, situacao, vencimento] = [await caixa('nome-empresa'), await caixa('cnpj-empresa-painel'), await caixa('resumo-empresa'), await caixa('vencimento-empresa')];
    expect(cnpj.y).toBeGreaterThanOrEqual(nome.y + nome.height - 1);
    expect(situacao.y).toBeGreaterThanOrEqual(cnpj.y + cnpj.height - 1);
    expect(vencimento.y).toBeGreaterThanOrEqual(situacao.y + situacao.height - 1);
    expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true);
  });
});
