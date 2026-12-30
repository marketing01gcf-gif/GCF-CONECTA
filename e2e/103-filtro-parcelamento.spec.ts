import path from 'node:path';
import { expect, test } from '@playwright/test';
import { abrirFiltros, apiComo, entrar, print, URL_E2E } from './apoio';
import { ADMIN, ANA, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D562 — filtro "Tem parcelamento" em Empresas › Mais filtros (pedido do T.I. de 30/12/2026). Dados SINTÉTICOS do seed:
 * a Alfa tem o parcelamento PGFN; a Beta não tem parcelamento. Só consulta: nada é gravado. Prints 624 e 625.
 */
const ALFA = 'Empresa Alfa Comércio Ltda';
const BETA = 'Empresa Beta Serviços Ltda';

test('Empresas: "Tem parcelamento" filtra pelo sim e pelo não, vira etiqueta e fica no endereço', async ({ page }) => {
  const api = await apiComo(ADMIN);
  const total = async (filtro: string) => ((await (await api.get(`/api/interno/empresas?ativa=true&porPagina=1${filtro}`)).json()) as { total: number }).total;
  const [todas, com, sem] = [await total(''), await total('&temParcelamento=sim'), await total('&temParcelamento=nao')];
  expect(com, 'o seed tem empresas com parcelamento').toBeGreaterThan(0);
  expect(sem, 'o seed tem empresas sem parcelamento').toBeGreaterThan(0);
  expect(com + sem).toBe(todas);

  await entrar(page, ADMIN);
  await page.goto('/interno/empresas');
  await esperarTela(page);
  await abrirFiltros(page);
  const filtro = page.getByTestId('painel-filtros').getByLabel('Tem parcelamento');
  await expect(filtro.locator('option')).toHaveText(['Com ou sem parcelamento', 'Tem parcelamento: sim', 'Tem parcelamento: não']);
  await expect(filtro).toHaveValue('');

  // Sim: a Alfa (parcelamento PGFN) aparece, a Beta não
  await filtro.selectOption('sim');
  await expect(page).toHaveURL(/parcelamento=sim/);
  await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Tem parcelamento: sim']);
  await expect(page.getByRole('link', { name: ALFA })).toBeVisible();
  await expect(page.getByRole('link', { name: BETA })).toHaveCount(0);
  await print(page, '624-empresas-tem-parcelamento');

  // Não: o contrário
  await filtro.selectOption('nao');
  await expect(page).toHaveURL(/parcelamento=nao/);
  await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Tem parcelamento: não']);
  await expect(page.getByRole('link', { name: BETA })).toBeVisible();
  await expect(page.getByRole('link', { name: ALFA })).toHaveCount(0);

  // A etiqueta tira o filtro, e as duas voltam
  await page.getByRole('button', { name: 'Remover filtro: Tem parcelamento: não' }).click();
  await expect(page).not.toHaveURL(/parcelamento=/);
  await expect(filtro).toHaveValue('');
  await expect(page.getByRole('link', { name: ALFA })).toBeVisible();
  await expect(page.getByRole('link', { name: BETA })).toBeVisible();

  // O endereço com o filtro abre a lista já filtrada; valor estranho no endereço é ignorado
  await page.goto('/interno/empresas?parcelamento=sim');
  await esperarTela(page);
  await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Tem parcelamento: sim']);
  await expect(page.getByRole('link', { name: BETA })).toHaveCount(0);
  await page.goto('/interno/empresas?parcelamento=talvez');
  await esperarTela(page);
  await expect(page.getByRole('link', { name: BETA })).toBeVisible();
  await expect(page.getByRole('link', { name: ALFA })).toBeVisible();
  await expect(page.getByTestId('filtro-em-uso')).toHaveCount(0);
});

test('no celular do Fiscal, o filtro fica na folha "Filtros" e só vale no "Aplicar"', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL: URL_E2E, locale: 'pt-BR', timezoneId: 'America/Fortaleza', reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await entrar(page, ANA);
  await page.goto('/interno/empresas');
  await esperarTela(page);
  const botao = page.getByTestId('botao-filtros');
  await botao.tap();
  const folha = page.getByTestId('painel-filtros');
  const filtro = folha.getByLabel('Tem parcelamento');
  await expect(filtro.locator('option')).toHaveText(['Com ou sem parcelamento', 'Sim', 'Não']);
  await filtro.selectOption('sim');
  await expect(page).not.toHaveURL(/parcelamento=/);
  await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', '625-empresas-tem-parcelamento-celular.png'), animations: 'disabled' });
  await folha.getByTestId('aplicar-filtros').tap();
  await expect(page).toHaveURL(/parcelamento=sim/);
  await expect(botao).toHaveText('Filtros (1)');
  await expect(page.getByTestId('filtro-em-uso')).toHaveText(/Tem parcelamento: sim/);
  // A Alfa é da carteira da Ana e tem parcelamento; a Beta, da mesma carteira, não tem
  await expect(page.getByRole('link', { name: ALFA })).toBeVisible();
  await expect(page.getByRole('link', { name: BETA })).toHaveCount(0);
  await semRolagemLateral(page, 'Empresas com o filtro, a 390 px');
  await contexto.close();
});
