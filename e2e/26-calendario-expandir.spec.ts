import path from 'node:path';
import { expect, test, type Page, type Response } from '@playwright/test';
import { entrar } from './apoio';

/** Print só da tela visível, com o dia aberto à vista. */
async function print(page: Page, nome: string) {
  await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`) });
}

/**
 * O dia do calendário, na equipe e no cliente: o clique, o toque ou o Enter abre um cartão preso ao dia (no celular, uma
 * folha que sobe de baixo) com TODOS os eventos pendentes do dia, sem cortar o texto (inclusive os do "+N eventos"); passar
 * o mouse não abre nada. Foi cartão ao passar o mouse (D269), painel embaixo da semana (D312) e cartão por clique (D334).
 * O clique no evento abre a rotina. Não há rolagem lateral. O roteiro 41 confere o ⚠; o 48, as formas de fechar e as cores.
 * Dados SINTÉTICOS do seed.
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

const celulaDoDia = (page: Page, dia: string) => page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"]`);

test.describe.serial('Calendário: o dia abre com todos os eventos', () => {
  test('equipe: o clique mostra todos os eventos do dia, sem cortar, e o evento abre a rotina', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    const resposta = page.waitForResponse((r) => r.url().includes('/api/interno/calendario?'));
    await page.goto('/interno/calendario');
    const { dia, total } = await diaMaisCheio(resposta);
    expect(total, 'um dia com mais de 4 eventos ("+N evento(s)")').toBeGreaterThan(4);

    const celula = celulaDoDia(page, dia);
    const painel = page.getByTestId('painel-dia');
    // A prévia mostra até 4; passar o mouse não abre o dia
    await expect(page.locator(`[data-testid="dia-calendario"][data-dia="${dia}"] ~ div [data-testid="evento-dia-previa"]`)).toHaveCount(Math.min(total, 4));
    await celula.hover();
    await expect(painel).toHaveCount(0);

    const larguraAntes = (await celula.boundingBox())!.width;
    await celula.click();
    await expect(painel).toBeVisible();
    await expect(painel.getByTestId('evento-dia-completo')).toHaveCount(total);
    // Sem cortar o texto: nenhum item com reticências
    expect(await page.evaluate(`[...document.querySelectorAll('[data-testid="evento-dia-completo"]')].filter((s) => s.scrollWidth > s.clientWidth + 1).length`)).toBe(0);
    // As colunas da grade não mudam de largura e a página não ganha rolagem lateral
    expect((await celula.boundingBox())!.width).toBe(larguraAntes);
    await semRolagemLateral(page);
    // Ajustes de 10/12, item 4: nada riscado — só os pendentes (o "total" acima já desconta os concluídos)
    await expect(painel.locator('.line-through')).toHaveCount(0);
    await print(page, '308-calendario-equipe-dia-expandido');

    await painel.getByTestId('evento-dia-completo').first().click();
    await expect(page).toHaveURL(/\/interno\/rotinas\//);
  });

  test('teclado: Enter no dia abre, Tab entra nos eventos e Esc fecha', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    const resposta = page.waitForResponse((r) => r.url().includes('/api/interno/calendario?'));
    await page.goto('/interno/calendario');
    const { dia } = await diaMaisCheio(resposta);
    const celula = celulaDoDia(page, dia);
    const painel = page.getByTestId('painel-dia');
    await celula.focus();
    await expect(celula).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    await expect(painel).toBeVisible();
    await expect(celula).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('fechar-dia')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(painel.getByTestId('evento-dia-completo').first()).toBeFocused();
    await print(page, '309-calendario-dia-pelo-teclado');
    await page.keyboard.press('Escape');
    await expect(painel).toHaveCount(0);
    await expect(celula).toBeFocused();
  });

  test('cliente: o dia abre numa janela (D525); o clique abre a rotina ou o pedido dele', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const eu = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
    const alfaId = eu.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    const resposta = page.waitForResponse((r) => r.url().includes(`/api/cliente/empresas/${alfaId}/calendario?`));
    await page.goto(`/empresas/${alfaId}/calendario`);
    const { dia, total } = await diaMaisCheio(resposta);
    await celulaDoDia(page, dia).click();
    const painel = page.getByTestId('painel-dia');
    await expect(painel.getByTestId('evento-dia-completo')).toHaveCount(total);
    await semRolagemLateral(page);
    await print(page, '310-calendario-cliente-dia-expandido');
    await painel.getByTestId('evento-dia-completo').first().click();
    // O prazo de documento abre os pedidos; os outros eventos, a rotina. Sempre da própria empresa
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/rotinas/|/empresas/${alfaId}#documentos-pedidos`));
  });
});

test.describe('Calendário no celular (toque)', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('tocar no dia abre a folha dentro da tela, sem rolagem lateral', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    const resposta = page.waitForResponse((r) => r.url().includes('/api/interno/calendario?'));
    await page.goto('/interno/calendario');
    const { dia } = await diaMaisCheio(resposta);
    await page.getByRole('button', { name: 'Mês', exact: true }).click();
    const celula = celulaDoDia(page, dia);
    await celula.scrollIntoViewIfNeeded();
    await celula.tap();
    const painel = page.getByTestId('painel-dia');
    await expect(painel).toBeVisible();
    const caixa = (await painel.boundingBox())!;
    expect(caixa.x).toBeGreaterThanOrEqual(0);
    expect(caixa.x + caixa.width).toBeLessThanOrEqual(390);
    await semRolagemLateral(page);
    await print(page, '311-calendario-celular-dia-expandido');
  });
});
