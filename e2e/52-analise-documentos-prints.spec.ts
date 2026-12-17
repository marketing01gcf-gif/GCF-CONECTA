import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { entrar } from './apoio';

/**
 * D340 — redesenho da Análise de documentos: prints ANTES e DEPOIS das duas abas ("Aguardando análise" e "Por
 * tributação"), a 1366 e 390 px, nos dois temas, do Administrador e do Fiscal. Vão para
 * e2e/prints-ui/analise-documentos/<antes|depois>/ (fora do git). PRINTS_UI=antes grava em "antes"; sem a variável,
 * em "depois". As regras da tela são conferidas no roteiro 53. Dados SINTÉTICOS do seed.
 */
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', 'analise-documentos', process.env.PRINTS_UI === 'antes' ? 'antes' : 'depois');

async function printTela(page: Page, nome: string, telaInteira = true) {
  fs.mkdirSync(PASTA, { recursive: true });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.screenshot({ path: path.join(PASTA, `${nome}.png`), fullPage: telaInteira, animations: 'disabled' });
}

const LARGURAS = [
  { largura: 1366, altura: 768, celular: false },
  { largura: 390, altura: 844, celular: true },
] as const;

for (const tema of ['claro', 'escuro'] as const)
  for (const [quem, email] of [
    ['administrador', 'admin@gcf.local'],
    ['fiscal', 'fiscal1@gcf.local'],
  ] as const)
    test(`Análise de documentos: as duas abas a 1366 e 390 px (${quem}, tema ${tema})`, async ({ browser }) => {
      test.setTimeout(180_000);
      for (const { largura, altura, celular } of LARGURAS) {
        const contexto = await browser.newContext({ viewport: { width: largura, height: altura }, isMobile: celular, hasTouch: celular, baseURL: 'http://localhost:3100', locale: 'pt-BR', reducedMotion: 'reduce' });
        const page = await contexto.newPage();
        await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
        await entrar(page, email);
        await page.goto('/interno/documentos');
        await expect(page.getByTestId('aba-documentos-fila')).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByTestId('item-fila').first()).toBeVisible();
        await page.evaluate('window.scrollTo(0, 0)');
        await printTela(page, `01-aguardando-analise-${quem}-${largura}-${tema}`);
        if (celular) {
          // O documento aberto no celular (antes: a tela descia até o detalhe; depois: tela cheia)
          await page.getByTestId('item-fila').first().click();
          await page.waitForTimeout(400);
          await printTela(page, `02-documento-aberto-${quem}-${largura}-${tema}`, false);
        }
        await page.goto('/interno/documentos?aba=tributacao');
        await expect(page.getByTestId('tributacao').first()).toBeVisible();
        await page.evaluate('window.scrollTo(0, 0)');
        await printTela(page, `03-por-tributacao-${quem}-${largura}-${tema}`);
        await contexto.close();
      }
    });
