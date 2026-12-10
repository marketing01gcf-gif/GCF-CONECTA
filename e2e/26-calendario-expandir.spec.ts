import path from 'node:path';
import { expect, test, type Page, type Response } from '@playwright/test';
import { entrar } from './apoio';

/** Print só da tela visível, SEM rolar a página (rolar fecha o cartão do dia, como deve). */
async function print(page: Page, nome: string) {
  await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`) });
}

/**
 * Ajustes de 10/12 — item 6 (D269): no calendário da equipe e do cliente, passar o mouse, focar com o teclado ou
 * tocar num dia abre um cartão flutuante um pouco maior com TODOS os eventos do dia, sem cortar o texto (inclusive os
 * do "+N eventos"), com as cores e a legenda (os concluídos não aparecem: ajustes de 10/12, item 4). O clique no evento abre a rotina. A grade não
 * se mexe e não há rolagem lateral. Dados SINTÉTICOS do seed.
 */

type Evento = { data: string; concluido: boolean };

/**
 * Dia com mais eventos na grade mostrada, pela mesma resposta que a tela usou. Ajustes de 10/12, item 4: os concluídos
 * não aparecem no calendário, então só os pendentes contam (a escolha do dia continua dinâmica).
 */
async function diaMaisCheio(resposta: Promise<Response>) {
  const eventos = ((await (await resposta).json()) as Evento[]).filter((e) => !e.concluido);
  const porDia = new Map<string, number>();
  for (const e of eventos) porDia.set(e.data.slice(0, 10), (porDia.get(e.data.slice(0, 10)) ?? 0) + 1);
  expect(porDia.size, 'há eventos pendentes na grade do mês').toBeGreaterThan(0);
  const [dia, total] = [...porDia.entries()].sort((a, b) => b[1] - a[1])[0];
  return { dia, total };
}

async function semRolagemLateral(page: Page) {
  expect(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(0);
}

test.describe.serial('Calendário: o dia expande num cartão com todos os eventos', () => {
  test('equipe: passar o mouse mostra todos os eventos do dia, sem cortar; o clique abre a rotina', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    const resposta = page.waitForResponse((r) => r.url().includes('/api/interno/calendario?'));
    await page.goto('/interno/calendario');
    const { dia, total } = await diaMaisCheio(resposta);
    expect(total, 'um dia com mais de 4 eventos ("+N evento(s)")').toBeGreaterThan(4);

    const celula = page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"]`);
    const caixaAntes = await celula.boundingBox();
    await celula.hover();
    const cartao = page.getByTestId('cartao-dia');
    await expect(cartao).toBeVisible();
    await expect(cartao.getByTestId('evento-dia-completo')).toHaveCount(total);
    // Sem cortar o texto: nenhum item com reticências
    expect(await page.evaluate(`[...document.querySelectorAll('[data-testid="evento-dia-completo"] span.min-w-0')].filter((s) => s.scrollWidth > s.clientWidth + 1).length`)).toBe(0);
    // A grade não se mexe e a página não ganha rolagem lateral
    expect(await celula.boundingBox()).toEqual(caixaAntes);
    await semRolagemLateral(page);
    // Ajustes de 10/12, item 4: nada riscado — o cartão tem só os pendentes (o "total" acima já desconta os concluídos)
    // e a prévia mostra até 4 deles
    await expect(cartao.locator('[data-testid="evento-dia-completo"].line-through')).toHaveCount(0);
    await expect(page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"] ~ div [data-testid="evento-dia-previa"]`)).toHaveCount(Math.min(total, 4));
    await print(page, '308-calendario-equipe-dia-expandido');

    // O clique no evento (o cartão continua aberto: o print desta tela não rola a página)
    await expect(cartao).toBeVisible();
    await cartao.getByTestId('evento-dia-completo').first().click();
    await expect(page).toHaveURL(/\/interno\/rotinas\//);
  });

  test('teclado: focar o dia abre o cartão, Tab entra nos eventos e Esc fecha', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    const resposta = page.waitForResponse((r) => r.url().includes('/api/interno/calendario?'));
    await page.goto('/interno/calendario');
    const { dia } = await diaMaisCheio(resposta);
    const celula = page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"]`);
    await celula.focus();
    const cartao = page.getByTestId('cartao-dia');
    await expect(cartao).toBeVisible();
    await expect(celula).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Tab');
    await expect(cartao.getByTestId('evento-dia-completo').first()).toBeFocused();
    await print(page, '309-calendario-dia-pelo-teclado');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('cartao-dia')).toHaveCount(0);
    await expect(celula).toBeFocused();
  });

  test('cliente: o mesmo cartão no calendário dele; o clique abre a rotina dele', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const eu = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
    const alfaId = eu.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    const resposta = page.waitForResponse((r) => r.url().includes(`/api/cliente/empresas/${alfaId}/calendario?`));
    await page.goto(`/empresas/${alfaId}/calendario`);
    await page.getByRole('button', { name: 'Mês', exact: true }).click();
    const { dia, total } = await diaMaisCheio(resposta);
    const celula = page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"]`);
    await celula.hover();
    const cartao = page.getByTestId('cartao-dia');
    await expect(cartao.getByTestId('evento-dia-completo')).toHaveCount(total);
    await semRolagemLateral(page);
    await print(page, '310-calendario-cliente-dia-expandido');
    await cartao.getByTestId('evento-dia-completo').first().click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/rotinas/`));
  });
});

test.describe('Calendário no celular (toque)', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('tocar no dia abre o cartão dentro da tela, sem rolagem lateral', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    const resposta = page.waitForResponse((r) => r.url().includes('/api/interno/calendario?'));
    await page.goto('/interno/calendario');
    const { dia } = await diaMaisCheio(resposta);
    await page.getByRole('button', { name: 'Mês', exact: true }).click();
    const celula = page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"]`);
    await celula.scrollIntoViewIfNeeded();
    await celula.tap();
    const cartao = page.getByTestId('cartao-dia');
    await expect(cartao).toBeVisible();
    const caixa = (await cartao.boundingBox())!;
    expect(caixa.x).toBeGreaterThanOrEqual(0);
    expect(caixa.x + caixa.width).toBeLessThanOrEqual(390);
    await semRolagemLateral(page);
    await print(page, '311-calendario-celular-dia-expandido');
  });
});
