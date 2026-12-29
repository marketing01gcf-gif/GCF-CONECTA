import { expect, test, type Page } from '@playwright/test';
import { abrirFiltros, apiComo, buscarEmpresa, entrar, print } from './apoio';

type LinhaPainel = { id: string; empresa: { id: string; razaoSocial: string } };

/**
 * Uma empresa da carteira da Ana e uma rotina/empresa de OUTRA carteira, com rotinas em 11/2026 — pela API, porque os
 * roteiros anteriores mudam o seed (ex.: o 13 leva o Grupo Exemplo, com a Alfa, para o Bruno).
 */
async function empresasDeTeste(page: Page) {
  const daAna = ((await (await page.request.get('/api/interno/painel?competencia=2026-11&porPagina=200')).json()) as { itens: LinhaPainel[] }).itens;
  // Em todos os meses: a rotina que ela terminou continua com ela quando a empresa muda de fiscal (D606)
  const idsAna = new Set(((await (await page.request.get('/api/interno/painel?competencia=todas&porPagina=200')).json()) as { itens: LinhaPainel[] }).itens.map((l) => l.empresa.id));
  const gestor = await apiComo('gestor@gcf.local');
  const todas = ((await (await gestor.get('/api/interno/painel?competencia=2026-11&porPagina=200')).json()) as { itens: LinhaPainel[] }).itens;
  await gestor.dispose();
  const deOutro = todas.find((l) => !idsAna.has(l.empresa.id));
  expect(daAna.length, 'a Ana tem rotinas em 11/2026').toBeGreaterThan(0);
  expect(deOutro, 'há rotina de outra carteira em 11/2026').toBeTruthy();
  return { daAna: daAna[0].empresa, deOutro: deOutro!.empresa, rotinaDeOutro: deOutro!.id };
}

/**
 * Ajustes de 10/12 — item 1 (D252): o Fiscal vê e opera SOMENTE a própria carteira (dados SINTÉTICOS do seed).
 * Ana (fiscal1) responde por Alfa e Beta; Gama e Delta são do Bruno (fiscal2).
 * - Painel e Calendário do Fiscal sem "Todos os responsáveis"/"Responsável" e sem "Minha carteira".
 * - Nenhuma empresa do Bruno aparece para a Ana; a rotina do Bruno aberta pelo endereço dá "não encontrada".
 * - Gestor vê o escritório todo e filtra por responsável; "Minha carteira" é só do Administrador (D324).
 */
test.describe.serial('Fiscal vê só a própria carteira', () => {
  test('Painel do Fiscal: sem filtro de responsável nem "Minha carteira"; só empresas da carteira dela', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11'); // D515: abre em Minhas atividades, com o mesmo filtro
    await expect(page).toHaveURL(/\/interno\/minha-carteira\?competencia=2026-11/);
    await expect(page.getByRole('heading', { name: 'Minhas atividades' })).toBeVisible();
    await expect(page.getByTestId('lista-empresas')).toBeVisible();
    await expect(page.getByLabel('Responsável', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'Todos os responsáveis' })).toHaveCount(0);
    await expect(page.getByLabel('Somente minha carteira')).toHaveCount(0);
    const { daAna, deOutro } = await empresasDeTeste(page);
    await expect(page.getByText(daAna.razaoSocial).first()).toBeVisible();
    await expect(page.getByText(deOutro.razaoSocial)).toHaveCount(0);
    // Link antigo pedindo o escritório todo ou outro responsável: continua só a carteira dela
    await page.goto('/interno/painel?competencia=2026-11&minhaCarteira=false');
    await expect(page.getByText(daAna.razaoSocial).first()).toBeVisible();
    await expect(page.getByText(deOutro.razaoSocial)).toHaveCount(0);
    await print(page, '287-fiscal-painel-sem-filtro-de-responsavel');
  });

  test('Calendário do Fiscal: sem "Todos os responsáveis", "Minha carteira" nem "Só pendentes"', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/calendario');
    await expect(page.getByRole('heading', { name: 'Calendário interno' })).toBeVisible();
    await expect(page.getByLabel('Responsável', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'Todos os responsáveis' })).toHaveCount(0);
    await expect(page.getByLabel('Minha carteira', { exact: true })).toHaveCount(0);
    // Ajustes de 10/12, item 4: o calendário mostra só os pendentes, sem a caixa "Só pendentes"
    await expect(page.getByLabel('Só pendentes')).toHaveCount(0);
    // Os eventos do mês só trazem empresas da carteira dela (pela API, inclusive os concluídos)
    const { deOutro } = await empresasDeTeste(page);
    const eventos = (await (await page.request.get('/api/interno/calendario?de=2026-11-01&ate=2027-01-31&somentePendentes=false')).json()) as { empresa?: { razaoSocial?: string } | string }[];
    expect(JSON.stringify(eventos)).not.toContain(deOutro.razaoSocial);
    await print(page, '288-fiscal-calendario-sem-filtro-de-responsavel');
  });

  test('Fora da carteira: empresas, grupos e rotina do Bruno não aparecem; o endereço direto dá "não encontrada"', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    const { daAna, deOutro, rotinaDeOutro } = await empresasDeTeste(page);
    await page.goto('/interno/empresas');
    await buscarEmpresa(page, daAna.razaoSocial);
    await expect(page.getByRole('link', { name: daAna.razaoSocial })).toBeVisible();
    await buscarEmpresa(page, deOutro.razaoSocial);
    await expect(page.getByRole('link', { name: deOutro.razaoSocial })).toHaveCount(0);
    await buscarEmpresa(page, '');
    await expect(page.getByLabel('Somente minha carteira')).toHaveCount(0);
    // Grupo: só os grupos com empresa dela, contando só as empresas dela (nunca mais do que o Gestor vê)
    const grupos = (await (await page.request.get('/api/interno/grupos')).json()) as { id: string; nome: string; empresas: number }[];
    const gestor = await apiComo('gestor@gcf.local');
    const gruposGestor = (await (await gestor.get('/api/interno/grupos')).json()) as { id: string; empresas: number }[];
    await gestor.dispose();
    for (const g of grupos) expect(g.empresas).toBeLessThanOrEqual(gruposGestor.find((x) => x.id === g.id)!.empresas);
    if (grupos[0]) await expect(page.getByTestId('cabecalho-grupo').filter({ hasText: grupos[0].nome })).toContainText(`${grupos[0].empresas} empresa${grupos[0].empresas === 1 ? '' : 's'}`);
    await print(page, '289-fiscal-empresas-so-da-carteira');

    expect((await page.request.get(`/api/interno/rotinas/${rotinaDeOutro}`)).status()).toBe(404);
    expect((await page.request.get(`/api/interno/empresas/${deOutro.id}`)).status()).toBe(404);
    await page.goto(`/interno/rotinas/${rotinaDeOutro}`);
    await expect(page.getByText('Rotina não encontrada.')).toBeVisible();
    await print(page, '290-fiscal-rotina-de-outra-carteira-nao-encontrada');

    // D529: a Conferência é do Supervisor e do Administrador
    await page.goto('/interno/conferencia');
    await expect(page.getByTestId('sem-acesso')).toBeVisible();
  });

  test('Gestor e Administrador continuam com "Todos os responsáveis" no Painel e no Calendário; "Minha carteira" só para o Administrador', async ({ page }) => {
    // D324: o Gestor não responde por carteira — "Minha carteira" fica com quem opera
    for (const [email, minhaCarteira] of [['gestor@gcf.local', 0], ['admin@gcf.local', 1]] as const) {
      await page.context().clearCookies();
      await entrar(page, email);
      await page.goto('/interno/painel?competencia=2026-11');
      await abrirFiltros(page); // D266: o painel de filtros começa escondido
      await expect(page.getByLabel('Responsável', { exact: true })).toBeVisible();
      await expect(page.getByLabel('Somente minha carteira')).toHaveCount(minhaCarteira);
      await page.goto('/interno/calendario');
      await expect(page.getByLabel('Responsável', { exact: true })).toBeVisible();
      await expect(page.getByLabel('Minha carteira', { exact: true })).toHaveCount(minhaCarteira);
      if (!minhaCarteira) await print(page, '291-gestor-calendario-com-filtros');
    }
  });
});
