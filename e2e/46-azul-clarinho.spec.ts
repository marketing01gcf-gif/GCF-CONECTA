import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { entrar } from './apoio';

/**
 * D332 — tema claro em azul bem clarinho com branco (o escuro não muda). Dados SINTÉTICOS do seed.
 * Os prints "depois", a 1366 e 390 px, vão para e2e/prints-ui/azul-clarinho/ (fora do git).
 */
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', 'azul-clarinho');
const GESTOR = 'gestor@gcf.local';
const FISCAL = 'fiscal1@gcf.local';
const CLIENTE = 'responsavel@alfa.local';

const BRANCO = 'rgb(255, 255, 255)';
const PAGINA = 'rgb(230, 237, 245)'; // #e6edf5
const NEVOA_SUAVE = 'rgb(242, 246, 251)'; // #f2f6fb: barra do topo e blocos de seção
const NEVOA = 'rgb(220, 227, 237)'; // #dce3ed: cabeçalhos de lista e bordas
const REALCE = 'rgb(238, 243, 249)'; // #eef3f9
const AZUL_CLARO = 'rgb(164, 186, 210)'; // #a4bad2: borda dos campos
const MARINHO = 'rgb(13, 42, 74)'; // #0d2a4a

const usarTema = (page: Page, tema: 'claro' | 'escuro') => page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
const fundoDaPagina = (page: Page) => page.evaluate<string>('getComputedStyle(document.body).backgroundColor');

async function abrir(page: Page, endereco: string) {
  await page.goto(endereco);
  await expect(page.getByRole('heading').first()).toBeVisible();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.getByText(/^Carregando\.\.\.$/)).toHaveCount(0);
}

for (const largura of [1366, 390])
  test(`prints a ${largura} px: Gestão, Painel, Empresas, Painel do fiscal e Início do cliente, sem rolagem lateral`, async ({ browser }) => {
    test.setTimeout(180_000);
    fs.mkdirSync(PASTA, { recursive: true });
    for (const [email, telas] of [
      [GESTOR, [['1-gestor-gestao', '/interno/gestao'], ['2-gestor-painel', '/interno/painel?competencia=2026-11'], ['3-gestor-empresas', '/interno/empresas']]],
      [FISCAL, [['4-fiscal-painel', '/interno/painel?competencia=2026-11']]],
      [CLIENTE, [['5-cliente-inicio', '/']]],
    ] as const) {
      const contexto = await browser.newContext({ viewport: { width: largura, height: 900 }, baseURL: 'http://localhost:3100', locale: 'pt-BR' });
      const page = await contexto.newPage();
      await usarTema(page, 'claro');
      await entrar(page, email);
      for (const [nome, endereco] of telas) {
        await abrir(page, endereco);
        expect(await fundoDaPagina(page), nome).toBe(PAGINA);
        await expect(page.getByRole('banner'), nome).toHaveCSS('background-color', NEVOA_SUAVE);
        await expect(page.getByRole('banner'), nome).toHaveCSS('border-bottom-color', NEVOA);
        expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), `${nome}: rolagem lateral`).toBeLessThanOrEqual(0);
        await page.evaluate('document.fonts.ready.then(() => true)');
        await page.screenshot({ path: path.join(PASTA, `${nome}-${largura}.png`), fullPage: true, animations: 'disabled' });
      }
      await contexto.close();
    }
  });

test('tema claro: bloco azul-névoa com linhas, indicadores e campos brancos; cabeçalho e realce da lista nos tons pedidos', async ({ page }) => {
  await usarTema(page, 'claro');
  await entrar(page, GESTOR);
  await abrir(page, '/interno/gestao');

  const indicador = page.getByTestId('contador-ATRASADAS');
  await expect(indicador).toHaveCSS('background-color', BRANCO);
  await expect(indicador).toHaveCSS('border-top-color', NEVOA);

  const lista = page.getByTestId('lista-empresas');
  await expect(page.locator('.sombra-suave').filter({ has: lista })).toHaveCSS('background-color', NEVOA_SUAVE);
  const cabecalho = lista.getByRole('columnheader', { name: 'Empresa', exact: true });
  await expect(cabecalho).toHaveCSS('background-color', NEVOA);
  await expect(cabecalho).toHaveCSS('color', MARINHO);
  const celula = lista.getByTestId('linha-empresa').first().locator('td').first();
  await expect(celula).toHaveCSS('background-color', BRANCO);
  await celula.hover();
  await expect(celula).toHaveCSS('background-color', REALCE);

  const campo = page.getByTestId('filtro-responsavel');
  await expect(campo).toHaveCSS('background-color', BRANCO);
  await expect(campo).toHaveCSS('border-top-color', AZUL_CLARO);

  // As tabelas comuns seguem a mesma regra
  await abrir(page, '/interno/auditoria');
  const linha = page.locator('.tabela > tbody > tr').first();
  await expect(linha).toHaveCSS('background-color', BRANCO);
  await linha.hover();
  await expect(linha).toHaveCSS('background-color', REALCE);
});

test('tema escuro: continua com as cores de antes', async ({ page }) => {
  await usarTema(page, 'escuro');
  await entrar(page, GESTOR);
  await abrir(page, '/interno/gestao');
  const CARTAO = 'rgb(25, 54, 86)'; // #193656
  expect(await fundoDaPagina(page)).toBe(MARINHO);
  await expect(page.getByRole('banner')).toHaveCSS('background-color', CARTAO);
  await expect(page.locator('.sombra-suave').filter({ has: page.getByTestId('lista-empresas') })).toHaveCSS('background-color', CARTAO);
  await expect(page.getByTestId('linha-empresa').first().locator('td').first()).toHaveCSS('background-color', CARTAO);
  await expect(page.getByTestId('filtro-responsavel')).toHaveCSS('border-top-color', 'rgb(125, 151, 177)'); // #7d97b1
});
