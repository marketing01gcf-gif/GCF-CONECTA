import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { entrar } from './apoio';

/**
 * Ajustes de 10/12 — item 7 (D270): prints das 6 telas principais nos dois temas, para comparar antes e depois da
 * melhoria visual (dados SINTÉTICOS do seed). Vão para e2e/prints-ui/<antes|depois>/ (fora do git; o e2e normal
 * apaga só e2e/prints/). PRINTS_UI=antes grava em "antes"; sem a variável, em "depois".
 */
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', process.env.PRINTS_UI === 'antes' ? 'antes' : 'depois');
const TEMAS = ['escuro', 'claro'] as const;

async function printTela(page: Page, nome: string) {
  fs.mkdirSync(PASTA, { recursive: true });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  // Sem esqueletos de carregamento na imagem
  await expect(page.locator('[data-testid="carregando"], [aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 }).catch(() => undefined);
  await page.evaluate('window.scrollTo(0, 0)');
  await page.screenshot({ path: path.join(PASTA, `${nome}.png`), fullPage: true });
}

async function comTema(page: Page, tema: (typeof TEMAS)[number]) {
  await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
}

for (const tema of TEMAS) {
  test.describe(`Telas principais — tema ${tema}`, () => {
    test(`login (${tema})`, async ({ page }) => {
      await comTema(page, tema);
      await page.goto('/login');
      await expect(page.getByLabel('E-mail')).toBeVisible();
      await printTela(page, `1-login-${tema}`);
    });

    test(`Gestão do escritório (${tema})`, async ({ page }) => {
      await comTema(page, tema);
      await entrar(page, 'gestor@gcf.local');
      await page.goto('/interno/gestao');
      await expect(page.getByRole('heading', { name: 'Gestão do escritório', exact: true })).toBeVisible();
      await printTela(page, `2-gestao-${tema}`);
    });

    test(`Painel de apuração (${tema})`, async ({ page }) => {
      await comTema(page, tema);
      await entrar(page, 'gestor@gcf.local');
      await page.goto('/interno/painel?competencia=2026-11');
      await expect(page.getByRole('heading', { name: 'Painel de apuração fiscal' })).toBeVisible();
      await printTela(page, `3-painel-${tema}`);
    });

    test(`Minha carteira (${tema})`, async ({ page }) => {
      await comTema(page, tema);
      await entrar(page, 'fiscal1@gcf.local');
      await page.goto('/interno/minha-carteira');
      await expect(page.getByRole('heading', { name: 'Minha carteira — o que fazer hoje' })).toBeVisible();
      await printTela(page, `4-minha-carteira-${tema}`);
    });

    test(`painel do cliente e Central de documentos (${tema})`, async ({ page }) => {
      await comTema(page, tema);
      await entrar(page, 'responsavel@alfa.local');
      const eu = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
      const alfaId = eu.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
      await page.goto(`/empresas/${alfaId}`);
      await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
      await printTela(page, `5-painel-cliente-${tema}`);
      await page.goto(`/empresas/${alfaId}/documentos`);
      await expect(page.getByRole('heading', { name: /Central de documentos/i })).toBeVisible();
      await printTela(page, `6-central-documentos-${tema}`);
    });
  });
}
