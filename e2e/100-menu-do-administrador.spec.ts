import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';
import { ADMIN, GESTORA, SUPERVISORA, emCadaAba, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D607 — o menu do Administrador só tem o cadastro e o que é técnico; o dia a dia é do Fiscal e do Supervisor. Em emergência, ele
 * abre a janela da empresa pela ficha. Dados SINTÉTICOS do seed. Prints 611 a 615.
 */
const MENU = ['Empresas', 'Rotinas', 'Tipos de documento', 'Tipos de entrega', 'Competências', 'Importar', 'Usuários', 'Acessos de clientes', 'Auditoria', 'Configurações', 'Saúde do sistema'];
const NA_BARRA = ['Empresas', 'Usuários', 'Acessos', 'Importar', 'Menu'];

/** Os nomes dos itens, sem a bolinha com o número. */
const itensDoMenu = async (page: Page, onde: 'menu-lateral' | 'folha-menu') =>
  (await page.getByTestId(onde).getByTestId('menu-secao').getByRole('link').allInnerTexts()).map((t) => t.replace(/\s*\d+\+?\s*$/, '').trim());

async function abrirFicha(page: Page, busca: string) {
  const { itens } = (await (await page.request.get(`/api/interno/empresas?busca=${encodeURIComponent(busca)}`)).json()) as { itens: { id: string }[] };
  await page.goto(`/interno/empresas/${itens[0].id}`);
  await esperarTela(page);
  return itens[0].id;
}

test('computador: entra por Empresas, e o menu só tem o cadastro e o que é técnico', async ({ page }) => {
  await entrar(page, ADMIN);
  await expect(page).toHaveURL(/\/interno\/empresas$/);
  await esperarTela(page);
  expect(await itensDoMenu(page, 'menu-lateral')).toEqual(MENU);
  await print(page, '611-menu-do-administrador');
  // Nada do dia a dia pede atenção no menu dele: só os pedidos de acesso
  for (const item of await page.getByTestId('menu-lateral').getByRole('link').filter({ has: page.getByTestId('atencao-no-menu') }).all()) await expect(item).toContainText('Acessos de clientes');
  // As permissões não mudaram: um aviso antigo com o endereço continua abrindo
  await page.goto('/interno/gestao');
  await esperarTela(page);
  await expect(page.getByTestId('sem-acesso')).toHaveCount(0);
});

test('celular: a barra de baixo, e a folha do "Menu" com o resto, sem repetir', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, ADMIN);
  await esperarTela(page);
  const barra = page.getByTestId('barra-inferior');
  expect((await barra.getByRole('listitem').allInnerTexts()).map((t) => t.replace(/^\d+\s*/, '').trim())).toEqual(NA_BARRA);
  await expect(barra.getByTestId('barra-empresas')).toHaveAttribute('aria-current', 'page');
  await print(page, '612-celular-barra-do-administrador');
  for (const [id, endereco] of [['usuarios', 'usuarios'], ['acessos', 'vinculos'], ['importar', 'importar']]) {
    await barra.getByTestId(`barra-${id}`).click();
    await expect(page).toHaveURL(new RegExp(`/interno/${endereco}`));
    await expect(barra.getByTestId(`barra-${id}`)).toHaveAttribute('aria-current', 'page');
    await esperarTela(page);
    await page.setViewportSize({ width: 360, height: 780 });
    await semRolagemLateral(page, endereco);
  }
  await barra.getByTestId('barra-menu').click();
  expect(await itensDoMenu(page, 'folha-menu')).toEqual(MENU.filter((x) => !['Empresas', 'Usuários', 'Acessos de clientes', 'Importar'].includes(x)));
  await print(page, '613-celular-folha-do-administrador');
  await page.getByTestId('folha-menu').getByRole('link', { name: 'Competências' }).click();
  await expect(page).toHaveURL(/\/interno\/competencias/);
  await expect(barra.getByTestId('barra-menu')).toHaveAttribute('aria-current', 'page');
});

test('emergência: a ficha abre a janela do mês, com tudo, e fechar volta para a ficha', async ({ page }) => {
  await entrar(page, ADMIN);
  const id = await abrirFicha(page, 'Empresa Alfa Comércio');
  await page.getByTestId('abrir-janela-do-mes').click();
  const janela = page.getByTestId('janela-empresa');
  await expect(janela.getByRole('heading', { name: 'Empresa Alfa Comércio Ltda' })).toBeVisible();
  await expect(janela.getByTestId('mes-da-janela')).toHaveValue('2026-11'); // o mês mais recente, como em Minhas atividades
  await expect(janela.getByRole('link', { name: 'Ficha da empresa' })).toHaveCount(0); // já está nela
  await print(page, '614-ficha-abrir-a-janela-do-mes');
  await emCadaAba(page, async () => undefined);
  // Os outros meses continuam à mão
  await janela.getByTestId('mes-da-janela').selectOption('2026-10');
  await expect(janela.locator('[aria-busy="true"]')).toHaveCount(0);
  await janela.getByRole('button', { name: 'Fechar' }).first().click();
  await expect(janela).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/interno/empresas/${id}$`));

  await page.setViewportSize({ width: 360, height: 780 });
  await semRolagemLateral(page, 'ficha 360');
  await print(page, '615-celular-ficha-do-administrador');
  expect((await page.getByTestId('abrir-janela-do-mes').boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('o botão da ficha é só do Administrador; Competências e Importar não levam ao dia a dia', async ({ page, browser }) => {
  for (const quem of [SUPERVISORA, GESTORA]) {
    const outra = await browser.newPage();
    await entrar(outra, quem);
    await abrirFicha(outra, 'Empresa Alfa Comércio');
    await expect(outra.getByTestId('abrir-janela-do-mes'), quem).toHaveCount(0);
    await outra.close();
  }
  await entrar(page, ADMIN);
  for (const tela of ['/interno/competencias', '/interno/importar?aba=documentos', '/interno/importar?aba=demandas', '/interno/importar?aba=sem-movimento']) {
    await page.goto(tela);
    await esperarTela(page);
    await expect(page.getByRole('main').locator('a[href^="/interno/painel"], a[href^="/interno/conferencia"], a[href="/interno/gestao"]'), tela).toHaveCount(0);
  }
  // Quem escolhe o responsável não vê o Administrador na lista
  const admin = await apiComo(ADMIN);
  const equipe = (await (await admin.get('/api/interno/equipe')).json()) as { perfilInterno: string }[];
  expect(new Set(equipe.map((p) => p.perfilInterno))).toEqual(new Set(['FISCAL', 'SUPERVISOR']));
  await admin.dispose();
});
