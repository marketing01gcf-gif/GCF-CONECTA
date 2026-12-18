import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar } from './apoio';

/**
 * Área do cliente (D284 em diante): prints ANTES e DEPOIS das telas do cliente no celular (390 px) e no computador
 * (1366 px). Vão para e2e/prints-ui/cliente/<antes|depois>/ (fora do git). PRINTS_UI=antes grava em "antes";
 * sem a variável, em "depois". Dados SINTÉTICOS do seed (responsavel@alfa.local, Empresa Alfa).
 */
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', 'cliente', process.env.PRINTS_UI === 'antes' ? 'antes' : 'depois');
const TELAS = [
  { nome: '390', largura: 390, altura: 844 },
  { nome: '1366', largura: 1366, altura: 900 },
] as const;

async function printTela(page: Page, nome: string, telaInteira = true) {
  fs.mkdirSync(PASTA, { recursive: true });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.locator('[data-testid="carregando"], [aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 }).catch(() => undefined);
  await page.screenshot({ path: path.join(PASTA, `${nome}.png`), fullPage: telaInteira });
}

async function dadosDaAlfa() {
  const cli = await apiComo('responsavel@alfa.local');
  const me = (await (await cli.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const alfaId = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
  const painel = (await (await cli.get(`/api/cliente/empresas/${alfaId}/dashboard`)).json().catch(() => null)) as { rotinas?: { id: string }[] } | null;
  await cli.dispose();
  return { alfaId, rotinaId: painel?.rotinas?.[0]?.id ?? null };
}

for (const tela of TELAS) {
  test.describe(`Cliente — ${tela.nome} px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: tela.largura, height: tela.altura });
    });

    test(`telas do cliente (${tela.nome})`, async ({ page }) => {
      const { alfaId, rotinaId } = await dadosDaAlfa();
      await entrar(page, 'responsavel@alfa.local');
      const base = `/empresas/${alfaId}`;

      await page.goto(base);
      await expect(page.getByRole('heading').first()).toBeVisible();
      await printTela(page, `${tela.nome}-1-inicio`);

      await page.goto(`${base}/documentos`);
      await expect(page.getByRole('heading', { name: /Central de Documentos/i }).first()).toBeVisible();
      await printTela(page, `${tela.nome}-2-documentos`);

      // Documentos em abas: destino do "Enviar documento" e aba das guias (os endereços antigos com âncora também abrem)
      await page.goto(`${base}/documentos?aba=pedidos&enviar=1`);
      await page.waitForTimeout(600);
      await printTela(page, `${tela.nome}-3-enviar`, false);

      await page.goto(`${base}/documentos?aba=guias`);
      await page.waitForTimeout(600);
      await printTela(page, `${tela.nome}-4-guias`, false);

      if (rotinaId) {
        await page.goto(`${base}/rotinas/${rotinaId}`);
        await expect(page.getByRole('heading').first()).toBeVisible();
        await printTela(page, `${tela.nome}-5-rotina`);
      }

      await page.goto(`${base}/calendario`);
      await expect(page.getByRole('heading', { name: 'Calendário e vencimentos' })).toBeVisible();
      await printTela(page, `${tela.nome}-6-calendario`);

      await page.goto('/notificacoes');
      await expect(page.getByRole('heading', { name: /Notificações/ }).first()).toBeVisible();
      await printTela(page, `${tela.nome}-7-notificacoes`);

      // Menu: no celular, a folha que abre pelo "Menu" da barra de baixo; no computador, o menu lateral já aparece
      await page.goto(base);
      await expect(page.getByRole('heading').first()).toBeVisible();
      if (tela.largura < 768) {
        const barra = page.getByTestId('barra-inferior');
        await barra.getByRole('button', { name: /Menu/ }).click();
        await page.waitForTimeout(400);
      }
      await printTela(page, `${tela.nome}-8-menu`, false);
    });

    test(`início e documentos no tema claro (${tela.nome})`, async ({ page }) => {
      const { alfaId } = await dadosDaAlfa();
      await page.addInitScript(`try { localStorage.setItem('gcf:tema', 'claro') } catch (e) {}`);
      await entrar(page, 'responsavel@alfa.local');
      await page.goto(`/empresas/${alfaId}`);
      await expect(page.getByRole('heading').first()).toBeVisible();
      await printTela(page, `${tela.nome}-9-inicio-claro`);
      await page.goto(`/empresas/${alfaId}/documentos`);
      await expect(page.getByTestId('botao-enviar-documento')).toBeVisible();
      await printTela(page, `${tela.nome}-10-documentos-claro`, false);
    });
  });
}
