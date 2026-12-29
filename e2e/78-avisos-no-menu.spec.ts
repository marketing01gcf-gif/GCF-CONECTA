import { expect, test, type Page } from '@playwright/test';
import { entrar, print } from './apoio';
import { ADMIN, ANA, GESTORA, SUPERVISORA, esperarTela, semRolagemLateral } from './apoioPerfis';
import type { PendenciasDoMenu } from '../shared/dominio';

/** D517 — bolinha vermelha no menu da equipe quando a tela tem algo que pede atenção. Dados sintéticos. Prints 507 e 508. */
const contagem = async (page: Page) => (await (await page.request.get('/api/interno/pendencias-menu')).json()) as PendenciasDoMenu;
// D520: Minhas atividades soma as atrasadas, as guias vencidas para reenviar e os comprovantes para dar baixa
const TELAS: [string, (keyof PendenciasDoMenu)[]][] = [
  ['Minhas atividades', ['atrasadas', 'guiasVencidas', 'comprovantes']],
  ['Conferência', ['conferencia']],
  ['Análise de documentos', ['documentos']],
];

for (const [perfil, email] of [['Fiscal', ANA], ['Supervisor', SUPERVISORA]] as const)
  test(`${perfil}: cada tela com pendência tem a bolinha com o número; as outras, não`, async ({ page }) => {
    await entrar(page, email);
    await page.goto('/interno/minha-carteira');
    await esperarTela(page);
    const n = await contagem(page);
    expect(n.atrasadas, 'o seed tem rotinas atrasadas').toBeGreaterThan(0);
    const menu = page.getByTestId('menu-lateral');
    for (const [nome, chaves] of TELAS) {
      // D529: a Conferência saiu do menu do Fiscal
      if (perfil === 'Fiscal' && nome === 'Conferência') {
        await expect(menu.getByRole('link', { name: nome, exact: true })).toHaveCount(0);
        continue;
      }
      const total = chaves.reduce((s, c) => s + n[c], 0);
      const bolinha = menu.getByRole('link', { name: nome, exact: true }).getByTestId('atencao-no-menu');
      if (total > 0) await expect(bolinha, nome).toHaveText(total > 99 ? '99+' : String(total));
      else await expect(bolinha, nome).toHaveCount(0);
    }
    await expect(menu.getByRole('link', { name: 'Calendário', exact: true }).getByTestId('atencao-no-menu')).toHaveCount(0);
    // O mesmo número do contador da tela
    await expect(page.getByTestId('contador-ATRASADAS').getByTestId('valor-contador')).toHaveText(String(n.atrasadas));
    await expect(menu.getByRole('link', { name: 'Minhas atividades', exact: true })).toHaveAttribute('title', /atrasada/);
    if (perfil === 'Fiscal') await print(page, '507-menu-com-avisos');
  });

test('a Gestora, que só consulta, não tem bolinha; o Administrador, só nos pedidos de acesso (D607)', async ({ page }) => {
  await entrar(page, GESTORA);
  await page.goto('/interno/gestao');
  await esperarTela(page);
  await expect(page.getByTestId('atencao-no-menu')).toHaveCount(0);
  await page.context().clearCookies();
  await entrar(page, ADMIN);
  await esperarTela(page);
  const { acessos } = (await (await page.request.get('/api/interno/pendencias-menu')).json()) as { acessos: number };
  expect(acessos).toBeGreaterThan(0);
  const bolinhas = page.getByTestId('menu-lateral').getByTestId('atencao-no-menu');
  await expect(bolinhas).toHaveCount(1);
  await expect(page.getByTestId('menu-lateral').getByRole('link', { name: 'Acessos de clientes', exact: true }).getByTestId('atencao-no-menu')).toHaveText(String(acessos));
});

test('celular: o contador fica no item da barra de baixo (D523), sem bolinha repetida no "Menu"', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await entrar(page, ANA);
  await page.goto('/interno/minha-carteira');
  await esperarTela(page);
  const n = await contagem(page);
  expect(n.conferencia).toBe(0);
  expect(n.documentos).toBeGreaterThan(0);
  const barra = page.getByTestId('barra-inferior');
  await expect(barra.getByTestId('barra-conferencia')).toHaveCount(0);
  await expect(barra.getByTestId('barra-analise')).toContainText(String(n.documentos));
  await expect(barra.getByTestId('ponto-do-menu')).toHaveCount(0);
  await semRolagemLateral(page, 'avisos 360');
  await page.getByTestId('barra-menu').tap();
  await expect(page.getByTestId('folha-menu')).toBeVisible();
  await page.screenshot({ path: 'e2e/prints/508-menu-com-avisos-celular.png' });
  await contexto.close();
});
