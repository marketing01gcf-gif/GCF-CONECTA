import { expect, test, type Page } from '@playwright/test';
import { abrirVerMais, apiComo, entrar, print } from './apoio';

/**
 * D355 (A-11/C-9, CN1 e V1 da auditoria) — os números de atalho contam TODAS as competências, e o link abre o Painel com
 * "Todas as competências" e a mesma regra: o número da tela é o total da lista que ele abre. Dados SINTÉTICOS do seed.
 * Prints a partir do 435. (Os cartões "Divergências críticas" e "Para conferir" estão no roteiro 51; os avisos diários,
 * no vitest atalhosCompetencias.)
 */
const seletor = (page: Page) => page.getByLabel('Competência', { exact: true });
const totalDeRotinas = (page: Page, n: number) => expect(page.getByText(new RegExp(`(^|\\s)${n} rotina\\(s\\)`)).first()).toBeVisible();
const sobraLateral = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth');

test('D355: em Minhas atividades, "Aguardando o cliente" abre o Painel com o mesmo número, de todas as competências', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await entrar(page, 'fiscal1@gcf.local');
  await page.goto('/interno/minha-carteira');
  const gaveta = page.getByTestId('gaveta-aguardando');
  const n = Number((await gaveta.innerText()).match(/\((\d+)\)/)![1]);
  // O caso do achado: mais de uma competência aberta, e o número é maior que o da mais recente
  const recente = ((await (await page.request.get('/api/interno/painel?aguardandoCliente=true&porPagina=1')).json()) as { total: number }).total;
  expect(n, 'o seed tem rotinas aguardando o cliente em mais de uma competência').toBeGreaterThan(recente);
  if ((await gaveta.getAttribute('aria-expanded')) !== 'true') await gaveta.click();
  await page.getByTestId('gaveta-painel-aguardando').getByRole('link', { name: 'Ver todos no Painel' }).click();
  await expect(page).toHaveURL(/\/interno\/painel\?competencia=todas/);
  await expect(seletor(page)).toHaveValue('todas');
  await expect(page.getByText('Todas as competências', { exact: true }).first()).toBeVisible();
  await totalDeRotinas(page, n);
  // Com todas as competências, cada rotina diz de qual é
  await page.getByTestId('abrir-todas-empresas').click();
  await expect(page.getByTestId('linha-rotina').first()).toContainText(/\d{2}\/\d{4}/);
  await print(page, '435-painel-todas-as-competencias-fiscal');

  // Escolher uma competência volta ao recorte de sempre, com o filtro em uso
  await seletor(page).selectOption({ index: 1 });
  await expect(page).toHaveURL(/competencia=\d{4}-\d{2}/);
  await totalDeRotinas(page, recente);
});

test('D355: na Gestão, "Abrir todas no Painel" e "Perto da data recomendada" abrem a lista com o número da tela', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const api = await apiComo('gestor@gcf.local');
  const { contadores, total } = (await (await api.get('/api/interno/vencimentos?escopo=escritorio')).json()) as { contadores: Record<'ATRASADAS' | 'HOJE' | 'PROXIMOS_3', number>; total: number };
  const { operacao } = (await (await api.get('/api/interno/visao-geral')).json()) as { operacao: { cartoes: { proximasDaRecomendada: number } } };
  await api.dispose();
  expect(contadores.ATRASADAS, 'o seed tem rotinas atrasadas').toBeGreaterThan(0);

  await entrar(page, 'gestor@gcf.local');
  const casos = [
    { url: '/interno/gestao', n: total, chip: 'Atrasadas e vencendo em até 3 dias' },
    { url: '/interno/gestao?faixa=ATRASADAS', n: contadores.ATRASADAS, chip: 'Atrasadas' },
    { url: '/interno/gestao?faixa=HOJE', n: contadores.HOJE, chip: 'Vencem hoje' },
    { url: '/interno/gestao?faixa=PROXIMOS_3', n: contadores.PROXIMOS_3, chip: 'Vencem nos próximos 3 dias' },
  ].filter((c) => c.n > 0); // faixa vazia não tem lista para abrir
  for (const caso of casos) {
    await page.goto(caso.url);
    await expect(page.getByTestId('titulo-lista-vencimentos')).toContainText(`(${caso.n})`);
    if (caso === casos[0]) await print(page, '436-gestao-cartoes-todas-as-competencias');
    await page.getByRole('link', { name: 'Abrir todas no Painel' }).click();
    await expect(page).toHaveURL(/\/interno\/painel\?competencia=todas/);
    await expect(page.getByTestId('filtro-em-uso').filter({ hasText: caso.chip })).toBeVisible();
    await totalDeRotinas(page, caso.n);
    if (caso === casos[0]) await print(page, '437-painel-faixa-da-gestao');
  }

  // "Perto da data recomendada": o número da seção é o total da lista
  expect(operacao.cartoes.proximasDaRecomendada).toBeGreaterThan(0);
  await page.goto('/interno/gestao');
  await abrirVerMais(page, 'recomendada');
  await page.getByTestId('ver-mais-painel-recomendada').getByRole('link', { name: 'Ver no Painel' }).click();
  await expect(page).toHaveURL(/competencia=todas&proximasDaRecomendada=true/);
  await totalDeRotinas(page, operacao.cartoes.proximasDaRecomendada);
});

test('D355: escolher "Todas as competências" no Painel tira a reconciliação (que é de uma só) e cabe no celular', async ({ page }) => {
  await entrar(page, 'gestor@gcf.local');
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/interno/painel?competencia=2026-11&reconciliacao=ESPERADAS');
  await expect(page.getByTestId('filtro-reconciliacao')).toBeVisible();
  await seletor(page).selectOption('todas');
  await expect(page.getByTestId('filtro-reconciliacao')).toHaveCount(0);
  await expect(page).toHaveURL(/competencia=todas$/);
  await expect(page.getByTestId('total-painel')).toBeVisible();

  for (const largura of [360, 390]) {
    await page.setViewportSize({ width: largura, height: 844 });
    await page.goto('/interno/painel?competencia=todas&faixa=TODAS');
    await expect(page.getByTestId('total-painel')).toBeVisible();
    expect(await sobraLateral(page), `${largura} px`).toBeLessThanOrEqual(0);
    expect((await seletor(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await print(page, '438-painel-todas-as-competencias-390');
});
