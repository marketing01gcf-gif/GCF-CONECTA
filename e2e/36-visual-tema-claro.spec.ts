import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar } from './apoio';

/**
 * Ajuste visual do tema claro de 11/12 (D294): prints ANTES e DEPOIS, sempre no tema claro, de
 *  1. Minhas atividades (gavetas) com uma empresa aberta (linha da empresa e sub-linhas das rotinas);
 *  2. Painel de apuração (contadores, cartões de resumo, tabela e menu lateral);
 *  3. Início do cliente (cartões de resumo).
 * Vão para e2e/prints-ui/tema-claro/<antes|depois>/ (fora do git). PRINTS_UI=antes grava em "antes";
 * sem a variável, em "depois". Dados SINTÉTICOS do seed.
 */
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', 'tema-claro', process.env.PRINTS_UI === 'antes' ? 'antes' : 'depois');

async function printTela(page: Page, nome: string) {
  fs.mkdirSync(PASTA, { recursive: true });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.locator('[data-testid="carregando"], [aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 }).catch(() => undefined);
  await page.screenshot({ path: path.join(PASTA, `${nome}.png`), fullPage: true });
}

test.describe('Tema claro: prints antes e depois', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.addInitScript(`try { localStorage.setItem('gcf:tema', 'claro') } catch (e) {}`);
  });

  test('Minhas atividades com uma empresa aberta', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/minha-carteira');
    await expect(page.getByRole('heading', { name: 'Minhas atividades' })).toBeVisible();
    const abrir = page.getByTestId('abrir-empresa').first();
    await expect(abrir).toBeVisible();
    await abrir.click();
    await expect(page.getByTestId('janela-empresa').getByTestId('checklist-empresa')).toBeVisible(); // D519
    await printTela(page, '1-minhas-atividades');
  });

  test('Painel de apuração', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11');
    await expect(page.getByRole('heading', { name: 'Painel de apuração fiscal' })).toBeVisible();
    const abrir = page.getByTestId('abrir-empresa').first();
    await expect(abrir).toBeVisible();
    await abrir.click();
    await printTela(page, '2-painel');
  });

  test('Início do cliente', async ({ page }) => {
    const cli = await apiComo('responsavel@alfa.local');
    const me = (await (await cli.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
    const alfaId = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    await cli.dispose();
    await entrar(page, 'responsavel@alfa.local');
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByRole('heading').first()).toBeVisible();
    await printTela(page, '3-inicio-cliente');
  });
});
