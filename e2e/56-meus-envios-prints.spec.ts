import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser } from '@playwright/test';
import { entrar } from './apoio';
import { CLIENTE, prepararEnviosDaAlfa } from './apoioEnvios';

/**
 * Prints de antes e depois da aba "Meus envios" do cliente (D344), em 1366 e 390 px, com os mesmos dados nas duas fases:
 * o envio em análise do seed, um aceito e um com complemento pedido (apoioEnvios.ts). Vão para
 * e2e/prints-ui/meus-envios/<antes|depois>/ (fora do git): PRINTS_UI=antes grava em "antes"; sem a variável, em "depois".
 * Junto, o Início e a rotina do cliente, onde as situações dos documentos passaram a ter os mesmos nomes.
 */
const FASE = process.env.PRINTS_UI === 'antes' ? 'antes' : 'depois';
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', 'meus-envios', FASE);
const LARGURAS = [
  { largura: 1366, altura: 900 },
  { largura: 390, altura: 844 },
] as const;

async function abrir(browser: Browser, largura: number, altura: number) {
  const contexto = await browser.newContext({ viewport: { width: largura, height: altura }, isMobile: largura < 768, hasTouch: largura < 768, baseURL: 'http://localhost:3100', locale: 'pt-BR', timezoneId: 'America/Fortaleza', reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await page.addInitScript(`try { localStorage.setItem('gcf:tema', 'claro') } catch (e) {}`);
  await entrar(page, CLIENTE);
  return page;
}

test.describe(`Meus envios — prints (${FASE})`, () => {
  test.describe.configure({ mode: 'serial' });
  let alfaId = '';

  test.beforeAll(async () => {
    fs.mkdirSync(PASTA, { recursive: true });
    ({ alfaId } = await prepararEnviosDaAlfa());
  });

  for (const { largura, altura } of LARGURAS)
    test(`${largura} px: Documentos › Meus envios, Início e rotina`, async ({ browser }) => {
      test.setTimeout(120_000);
      const page = await abrir(browser, largura, altura);
      const printar = async (nome: string) => {
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await page.evaluate('document.fonts.ready.then(() => window.scrollTo(0, 0))');
        await page.screenshot({ path: path.join(PASTA, `${nome}-${largura}.png`), fullPage: true, animations: 'disabled' });
      };

      await page.goto(`/empresas/${alfaId}/documentos?aba=envios`);
      await expect(page.getByTestId('secao-meus-envios')).toBeVisible();
      await printar('meus-envios');
      // "Todas" só existe depois (D344)
      if (FASE === 'depois') {
        await page.getByLabel('Competência').selectOption('todas');
        await expect(page.getByTestId('resumo-meus-envios')).toContainText('Todas as competências');
        await printar('meus-envios-todas');
      }

      await page.goto(`/empresas/${alfaId}/documentos?aba=pedidos`);
      await expect(page.getByTestId('secao-pedidos-escritorio')).toBeVisible();
      await printar('pedidos');

      await page.goto(`/empresas/${alfaId}`);
      await expect(page.getByTestId('pendencias-solicitacoes')).toBeVisible();
      await page.getByTestId('pendencias-solicitacoes').scrollIntoViewIfNeeded();
      await page.getByTestId('pendencias-solicitacoes').screenshot({ path: path.join(PASTA, `inicio-pendencias-${largura}.png`), animations: 'disabled' });

      // A rotina do envio com complemento pedido: a situação do documento na tela da rotina
      const rotina = await page.evaluate(`fetch('/api/cliente/empresas/${alfaId}/documentos').then((r) => r.json()).then((c) => c.solicitacoes.find((s) => s.status === 'COMPLEMENTO_SOLICITADO').rotina.id)`);
      await page.goto(`/empresas/${alfaId}/rotinas/${rotina}`);
      await expect(page.getByRole('heading', { name: 'Documentos solicitados' })).toBeVisible();
      await printar('rotina');
      await page.context().close();
    });
});
