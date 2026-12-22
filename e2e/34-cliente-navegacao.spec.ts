import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { entrar, print } from './apoio';

/**
 * Navegação do cliente sem repetição (dados SINTÉTICOS do seed: Empresa Alfa).
 *  a) Celular (390 px), Responsável: barra Início · Documentos · Calendário · Menu (sem "Guias" e, desde o D295, sem
 *     "Enviar"), um destino por item; "Documentos" fica destacado nas duas partes;
 *     a folha do "Menu" não repete a barra. O envio está nos roteiros 37 e 85.
 *  b) Celular, Financeiro: a mesma barra; Documentos abre em Pagar guias; o Início, sem os pedidos.
 *  c) Endereços antigos (avisos e e-mails já enviados, com âncora) abrem a tela certa (D524).
 *  d) Computador: menu lateral com os mesmos nomes (Início, Documentos, Calendário) e o sino destacado em Notificações.
 *  e) Sem rolagem lateral a 390 px em todas as telas acima.
 */

/** Print só da tela visível: no de página inteira, o que é fixo (barra inferior, folha) sai no meio da imagem. */
async function printTela(page: Page, nome: string) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`) });
}

async function semRolagemLateral(page: Page, tela: string) {
  expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), `${tela}: rolagem lateral a ${page.viewportSize()?.width} px`).toBe(true);
}

async function alfaDaSessao(page: Page) {
  const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const alfa = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'));
  expect(alfa, 'Empresa Alfa na sessão').toBeTruthy();
  return { alfaId: alfa!.id, empresas: me.empresas.length };
}

function barraDe(page: Page) {
  const barra = page.getByTestId('barra-inferior');
  return {
    barra,
    itens: () => barra.locator('[data-testid^="barra-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid'))),
    // Lista (e não um item só): confere que só um item fica destacado de cada vez
    atuais: () => barra.locator('[aria-current="page"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid'))),
  };
}

test.describe('Navegação do cliente: barra de baixo, menu e Documentos', () => {
  test('a) celular, Responsável: barra sem "Guias" e sem "Enviar", Documentos destacado nas duas partes e folha sem repetir a barra', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, 'responsavel@alfa.local');
    const { alfaId, empresas } = await alfaDaSessao(page);
    const { barra, itens, atuais } = barraDe(page);

    await page.goto(`/empresas/${alfaId}`);
    await expect(barra).toBeVisible();
    await expect.poll(itens).toEqual(['barra-inicio', 'barra-documentos', 'barra-calendario', 'barra-menu']);
    await expect(barra.getByTestId('barra-guias')).toHaveCount(0);
    await expect.poll(atuais).toEqual(['barra-inicio']);
    // Cabeçalho: com uma empresa só, o seletor mostra só o nome e o CNPJ (sem seta e sem lista)
    if (empresas === 1) {
      await expect(page.getByTestId('empresa-aberta')).toBeVisible();
      await expect(page.locator('header [aria-haspopup="listbox"]')).toHaveCount(0);
    }
    await semRolagemLateral(page, 'Início');
    await printTela(page, '324-cliente-celular-barra-sem-guias');

    // Meus envios abre pelo Início, que continua destacado
    await page.getByTestId('ver-meus-envios').click();
    await expect(page.getByTestId('secao-meus-envios')).toBeVisible();
    await expect.poll(atuais).toEqual(['barra-inicio']);
    await semRolagemLateral(page, 'Meus envios');
    await printTela(page, '325-cliente-celular-meus-envios');

    // Documentos (D524): pagar guias e enviados pela equipe, sempre com o item destacado
    await barra.getByTestId('barra-documentos').click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/documentos$`));
    await expect(page.getByTestId('guias-para-pagar')).toBeVisible();
    await expect.poll(atuais).toEqual(['barra-documentos']);
    await semRolagemLateral(page, 'Documentos › Pagar guias');
    await page.getByTestId('guias-da-competencia').click();
    await expect(page).toHaveURL(/aba=guias/);
    await expect(page.getByTestId('disponibilizados')).toBeVisible();
    await expect.poll(atuais).toEqual(['barra-documentos']);
    await semRolagemLateral(page, 'Documentos › Enviados pela equipe');

    // Calendário: na barra, destacado na tela dele
    await barra.getByTestId('barra-calendario').click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/calendario$`));
    await expect(page.getByRole('heading', { name: 'Calendário e vencimentos' })).toBeVisible();
    await expect.poll(atuais).toEqual(['barra-calendario']);
    await semRolagemLateral(page, 'Calendário');

    // Menu: a folha traz só o que não está na barra (Meu perfil, Solicitar acesso, Tema e Sair)
    await barra.getByTestId('barra-menu').click();
    const folha = page.getByTestId('folha-menu');
    await expect(folha).toBeVisible();
    for (const repetido of ['Início', 'Documentos', 'Enviar', 'Calendário', 'Meu acompanhamento', 'Central de documentos'])
      await expect(folha.getByRole('link', { name: repetido, exact: true })).toHaveCount(0);
    await expect(folha.getByRole('link', { name: 'Meu perfil', exact: true })).toBeVisible();
    await expect(folha.getByRole('link', { name: 'Solicitar acesso', exact: true })).toBeVisible();
    await expect(folha.getByTestId('opcoes-tema')).toBeVisible();
    await expect(folha.getByTestId('menu-sair')).toBeVisible();
    await semRolagemLateral(page, 'folha do Menu');
    await printTela(page, '326-cliente-celular-folha-menu');

    // Tela aberta pela folha: o "Menu" fica destacado
    await folha.getByRole('link', { name: 'Solicitar acesso', exact: true }).click();
    await expect(page).toHaveURL(/\/solicitar-acesso$/);
    await expect(folha).toHaveCount(0);
    await expect.poll(atuais).toEqual(['barra-menu']);
    await semRolagemLateral(page, 'Solicitar acesso');
  });

  test('b) celular, Financeiro: sem pedidos no Início; Documentos abre em Pagar guias, também por link repassado', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, 'financeiro@alfa.local');
    const { alfaId, empresas } = await alfaDaSessao(page);
    const { barra, itens, atuais } = barraDe(page);

    await page.goto(`/empresas/${alfaId}`);
    await expect(barra).toBeVisible();
    await expect.poll(itens).toEqual(['barra-inicio', 'barra-documentos', 'barra-calendario', 'barra-menu']);
    await expect(page.getByTestId('inicio-cartoes')).toBeVisible();
    await expect(page.getByTestId('documentos-pedidos')).toHaveCount(0);
    await semRolagemLateral(page, 'Início do Financeiro');

    await barra.getByTestId('barra-documentos').click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/documentos$`));
    await expect(page.getByTestId('guias-para-pagar')).toBeVisible();
    await expect.poll(atuais).toEqual(['barra-documentos']);
    await semRolagemLateral(page, 'Documentos do Financeiro');
    await printTela(page, '327-financeiro-celular-documentos-nas-guias');

    // Link repassado por quem envia (?aba=pedidos&enviar=1): cai nas guias
    await page.goto(`/empresas/${alfaId}/documentos?aba=pedidos&enviar=1`);
    await expect(page.getByTestId('guias-para-pagar')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Com duas empresas, "Minhas empresas" fica na folha do Menu, que fica destacado nessa tela
    if (empresas > 1) {
      await barra.getByTestId('barra-menu').click();
      const folha = page.getByTestId('folha-menu');
      await folha.getByRole('link', { name: 'Minhas empresas', exact: true }).click();
      await expect(page).toHaveURL(/\/empresas$/);
      await expect(folha).toHaveCount(0);
      await expect.poll(atuais).toEqual(['barra-menu']);
      await semRolagemLateral(page, 'Minhas empresas');
    }
  });

  test('c) endereços antigos com âncora abrem a tela certa; nas guias, mantendo a competência', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const { alfaId } = await alfaDaSessao(page);
    const base = `/empresas/${alfaId}`;

    await page.goto(`${base}/documentos#pedidos-escritorio`);
    await expect(page).toHaveURL(new RegExp(`${base}#documentos-pedidos$`));
    await page.goto(`${base}/documentos#meus-envios`);
    await expect(page).toHaveURL(new RegExp(`${base}/envios$`));
    await page.goto(`${base}/documentos#guias-escritorio`);
    await expect(page.getByTestId('disponibilizados')).toBeVisible();

    // Com a competência no endereço (avisos de competências anteriores)
    await page.goto(`${base}/documentos?competencia=2026-10#guias-escritorio`);
    await expect(page.getByTestId('disponibilizados')).toBeVisible();
    await expect(page.getByLabel('Competência')).toHaveValue('2026-10');
    await print(page, '328-cliente-endereco-antigo-abre-guias');
  });

  test('d) computador: menu lateral com Início, Documentos e Calendário; sino destacado', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const { alfaId, empresas } = await alfaDaSessao(page);
    const menu = page.getByTestId('menu-lateral').getByTestId('menu-principal');

    await page.goto(`/empresas/${alfaId}`);
    await expect(menu.getByRole('link', { name: 'Início', exact: true })).toHaveAttribute('aria-current', 'page');
    // Os mesmos nomes da barra do celular; "Solicitar acesso" desce para o bloco da conta
    for (const item of ['Início', 'Documentos', 'Calendário', 'Solicitar acesso']) await expect(menu.getByRole('link', { name: item, exact: true })).toBeVisible();
    for (const antigo of ['Meu acompanhamento', 'Central de documentos']) await expect(menu.getByRole('link', { name: antigo })).toHaveCount(0);
    await expect(page.getByTestId('menu-lateral').getByTestId('menu-conta').getByRole('link', { name: 'Solicitar acesso', exact: true })).toBeVisible();
    if (empresas === 1) {
      await expect(page.getByTestId('empresa-aberta')).toBeVisible();
      await expect(page.locator('header [aria-haspopup="listbox"]')).toHaveCount(0);
    }

    // Na rotina aberta, "Início" continua marcado (como na barra do celular)
    const painel = (await (await page.request.get(`/api/cliente/empresas/${alfaId}/dashboard`)).json()) as { rotinas: { id: string }[] };
    if (painel.rotinas[0]) {
      await page.goto(`/empresas/${alfaId}/rotinas/${painel.rotinas[0].id}`);
      await expect(page.getByTestId('passo-do-cliente')).toBeVisible();
      await expect(menu.getByRole('link', { name: 'Início', exact: true })).toHaveClass(/\bativo\b/);
    }

    await menu.getByRole('link', { name: 'Documentos', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/documentos$`));
    await expect(menu.getByRole('link', { name: 'Documentos', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('guias-da-competencia')).toContainText('Enviados pela equipe');
    await print(page, '329-cliente-computador-documentos');

    // Sino: o único caminho para Notificações; com a tela aberta, fica destacado
    await expect(page.getByTestId('sino-notificacoes')).not.toHaveAttribute('aria-current', 'page');
    await page.getByTestId('sino-notificacoes').click();
    await expect(page.getByRole('heading', { name: 'Notificações' })).toBeVisible();
    await expect(page.getByTestId('sino-notificacoes')).toHaveAttribute('aria-current', 'page');
  });
});
