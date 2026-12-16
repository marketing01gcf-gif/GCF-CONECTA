import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar } from './apoio';

/**
 * Visual azul (D326 em diante): prints ANTES e DEPOIS das telas principais, a 1366 px e a 390 px, nos dois temas.
 * Vão para e2e/prints-ui/visual-azul/<antes|depois>/ (fora do git). PRINTS_UI=antes grava em "antes"; sem a variável, em
 * "depois". Dados SINTÉTICOS do seed.
 */
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', 'visual-azul', process.env.PRINTS_UI === 'antes' ? 'antes' : 'depois');
const TELAS = [
  { nome: '1366', largura: 1366, altura: 900 },
  { nome: '390', largura: 390, altura: 844 },
] as const;
const TEMAS = ['claro', 'escuro'] as const;

async function printTela(page: Page, nome: string) {
  fs.mkdirSync(PASTA, { recursive: true });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.locator('[data-testid="carregando"], [aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 }).catch(() => undefined);
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.evaluate('window.scrollTo(0, 0)');
  await page.screenshot({ path: path.join(PASTA, `${nome}.png`), fullPage: true });
}

/** Abre a primeira empresa da lista (as rotinas aparecem embaixo dela). */
async function abrirPrimeiraEmpresa(page: Page) {
  const abrir = page.getByTestId('abrir-empresa').first();
  if (!(await abrir.isVisible().catch(() => false))) return;
  if ((await abrir.getAttribute('aria-expanded')) !== 'true') await abrir.click();
}

async function rotinaDe(email: string) {
  const api = await apiComo(email);
  const painel = (await (await api.get('/api/interno/painel?porPagina=50')).json()) as { itens: { id: string; status: string }[] };
  await api.dispose();
  return (painel.itens.find((i) => i.status === 'DISPONIVEL') ?? painel.itens[0]).id;
}

for (const tela of TELAS) {
  for (const tema of TEMAS) {
    test(`visual azul: ${tela.nome} px, tema ${tema}`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width: tela.largura, height: tela.altura });
      await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
      const fim = `${tela.nome}-${tema}`;
      const abrir = async (nome: string, endereco: string, empresaAberta = false) => {
        await page.goto(endereco);
        await expect(page.getByRole('heading').first()).toBeVisible();
        await page.waitForLoadState('networkidle').catch(() => undefined);
        if (empresaAberta) await abrirPrimeiraEmpresa(page);
        await printTela(page, `${nome}-${fim}`);
      };

      await entrar(page, 'gestor@gcf.local');
      await abrir('gestor-1-gestao', '/interno/gestao', true);
      await abrir('gestor-2-painel', '/interno/painel?competencia=2026-11', true);
      await abrir('gestor-3-empresas', '/interno/empresas');
      await abrir('gestor-4-calendario', '/interno/calendario');
      await abrir('gestor-5-indicadores', '/interno/indicadores');

      const rotinaId = await rotinaDe('fiscal1@gcf.local');
      await page.context().clearCookies();
      await entrar(page, 'fiscal1@gcf.local');
      await abrir('fiscal-1-painel', '/interno/painel?competencia=2026-11', true);
      await abrir('fiscal-2-rotina', `/interno/rotinas/${rotinaId}`);
      await abrir('fiscal-3-minhas-atividades', '/interno/minha-carteira', true);

      await page.context().clearCookies();
      await entrar(page, 'responsavel@alfa.local');
      const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
      const alfaId = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
      await abrir('cliente-1-inicio', `/empresas/${alfaId}`);
      await abrir('cliente-2-documentos', `/empresas/${alfaId}/documentos`);
    });
  }
}
