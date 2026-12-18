import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { entrar, print } from './apoio';

/**
 * Navegação do cliente sem repetição (dados SINTÉTICOS do seed: Empresa Alfa).
 *  a) Celular (390 px), Responsável: barra Início · Documentos · Calendário · Menu (sem "Guias" e, desde o D295, sem
 *     "Enviar"), um destino por item; "Documentos" fica destacado em qualquer aba e tem o botão "Enviar documento"; os
 *     números das abas batem com as listas; a folha do "Menu" não repete a barra. O envio em si está no roteiro 37.
 *  b) Celular, Financeiro: a mesma barra; Documentos abre nas guias (a única parte que ele vê), sem "Enviar documento".
 *  c) Endereços antigos (avisos e e-mails já enviados, com âncora) abrem a aba certa, mantendo a competência.
 *  d) Computador: menu lateral com os mesmos nomes (Início, Documentos, Calendário), "Enviar documento" no topo de
 *     Documentos e o sino destacado em Notificações.
 *  e) Sem rolagem lateral a 390 px em todas as telas acima.
 */

const PENDENTE = ['PENDENTE', 'COMPLEMENTO_SOLICITADO'];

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

/**
 * Pedidos pendentes e envios da competência que Documentos abre (a mais recente). D344: "Meus envios" lista tudo o que
 * já foi enviado, inclusive o que tem complemento pedido (que também está nos Pedidos).
 */
async function contagensDosDocumentos(page: Page, alfaId: string) {
  const central = (await (await page.request.get(`/api/cliente/empresas/${alfaId}/documentos`)).json()) as { solicitacoes: { status: string }[] };
  const pendentes = central.solicitacoes.filter((s) => PENDENTE.includes(s.status)).length;
  return { pendentes, envios: central.solicitacoes.filter((s) => s.status !== 'PENDENTE').length };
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

test.describe('Navegação do cliente: barra de baixo, menu e Documentos em abas', () => {
  test('a) celular, Responsável: barra sem "Guias" e sem "Enviar", Documentos destacado em qualquer aba e folha sem repetir a barra', async ({ page }) => {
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

    // Documentos → "Enviar documento": aba Pedidos (o enviar=1 sai do endereço); "Documentos" fica destacado
    const { pendentes, envios } = await contagensDosDocumentos(page, alfaId);
    await barra.getByTestId('barra-documentos').click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/documentos$`));
    await page.getByTestId('botao-enviar-documento').click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/documentos\\?aba=pedidos$`));
    await expect(page.getByTestId('aba-central-pedidos')).toHaveAttribute('aria-selected', 'true');
    if (pendentes > 0) {
      await expect(page.getByTestId('secao-pedidos-escritorio').getByTestId('pedido-escritorio').first()).toBeVisible();
    } else {
      // Sem pedido pendente, o "Enviar documento" abre direto o envio de outro documento
      await expect(page.getByRole('dialog', { name: 'Enviar outro documento' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await expect.poll(atuais).toEqual(['barra-documentos']);
    // O número da aba é o da lista
    await expect(page.getByTestId('aba-central-pedidos')).toHaveText(`Pedidos (${pendentes})`);
    await expect(page.getByTestId('secao-pedidos-escritorio').getByTestId('pedido-escritorio')).toHaveCount(pendentes);
    await semRolagemLateral(page, 'Documentos › Pedidos');
    await printTela(page, '325-cliente-celular-enviar-abre-pedidos');

    // Meus envios: conta os envios que a aba lista (não os arquivos); "Documentos" continua destacado
    await page.getByTestId('aba-central-envios').click();
    await expect(page).toHaveURL(/aba=envios/);
    await expect(page.getByTestId('secao-meus-envios')).toBeVisible();
    await expect(page.getByTestId('aba-central-envios')).toHaveText(`Meus envios (${envios})`);
    await expect(page.getByTestId('secao-meus-envios').getByTestId('meu-envio')).toHaveCount(envios);
    await expect.poll(atuais).toEqual(['barra-documentos']);
    await semRolagemLateral(page, 'Documentos › Meus envios');

    // Guias do escritório (no celular, o nome curto "Guias", para as três abas caberem)
    await page.getByTestId('aba-central-guias').click();
    await expect(page).toHaveURL(/aba=guias/);
    await expect(page.getByTestId('secao-guias-escritorio')).toBeVisible();
    await expect(page.getByTestId('aba-central-guias')).not.toContainText('do escritório', { useInnerText: true });
    await expect.poll(atuais).toEqual(['barra-documentos']);
    await semRolagemLateral(page, 'Documentos › Guias');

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

  test('b) celular, Financeiro: sem "Enviar documento"; Documentos abre nas guias, também por link repassado', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, 'financeiro@alfa.local');
    const { alfaId, empresas } = await alfaDaSessao(page);
    const { barra, itens, atuais } = barraDe(page);

    await page.goto(`/empresas/${alfaId}`);
    await expect(barra).toBeVisible();
    await expect.poll(itens).toEqual(['barra-inicio', 'barra-documentos', 'barra-calendario', 'barra-menu']);
    await semRolagemLateral(page, 'Início do Financeiro');

    await barra.getByTestId('barra-documentos').click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/documentos$`));
    await expect(page.getByTestId('central-so-disponibilizados')).toBeVisible();
    await expect(page.getByTestId('secao-guias-escritorio')).toBeVisible();
    await expect(page.getByTestId('secoes-central')).toHaveCount(0); // uma parte só: sem a faixa de abas
    await expect(page.getByTestId('botao-enviar-documento')).toHaveCount(0);
    await expect.poll(atuais).toEqual(['barra-documentos']);
    await semRolagemLateral(page, 'Documentos do Financeiro');
    await printTela(page, '327-financeiro-celular-documentos-nas-guias');

    // Link repassado por quem envia (?aba=pedidos&enviar=1): cai nas guias, e o enviar=1 sai do endereço
    await page.goto(`/empresas/${alfaId}/documentos?aba=pedidos&enviar=1`);
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/documentos\\?aba=guias$`));
    await expect(page.getByTestId('secao-guias-escritorio')).toBeVisible();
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

  test('c) endereços antigos com âncora abrem a aba certa, mantendo a competência', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const { alfaId } = await alfaDaSessao(page);
    const base = `/empresas/${alfaId}/documentos`;

    // A âncora sai do endereço e vira a aba (sem criar histórico)
    for (const [ancora, aba] of [
      ['#guias-escritorio', 'guias'],
      ['#pedidos-escritorio', 'pedidos'],
      ['#meus-envios', 'envios'],
    ] as const) {
      await page.goto(`${base}${ancora}`);
      await expect(page).toHaveURL(new RegExp(`${base}\\?aba=${aba}$`));
      await expect(page.getByTestId(`aba-central-${aba}`)).toHaveAttribute('aria-selected', 'true');
    }

    // Com a competência no endereço (avisos de competências anteriores)
    await page.goto(`${base}?competencia=2026-10#guias-escritorio`);
    await expect(page).toHaveURL(/aba=guias/);
    await expect(page).toHaveURL(/competencia=2026-10/);
    await expect(page.getByTestId('aba-central-guias')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('secao-guias-escritorio')).toBeVisible();
    await expect(page.getByLabel('Competência')).toHaveValue('2026-10');
    await print(page, '328-cliente-endereco-antigo-abre-guias');

    // O "Enviar" antigo da barra (?enviar=1#pedidos-escritorio) também abre a aba Pedidos
    await page.goto(`${base}?enviar=1#pedidos-escritorio`);
    await expect(page).toHaveURL(new RegExp(`${base}\\?aba=pedidos$`));
    await expect(page.getByTestId('aba-central-pedidos')).toHaveAttribute('aria-selected', 'true');
  });

  test('d) computador: menu lateral com Início, Documentos e Calendário; "Enviar documento" no topo de Documentos; sino destacado', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const { alfaId, empresas } = await alfaDaSessao(page);
    const menu = page.getByTestId('menu-lateral').getByTestId('menu-principal');

    await page.goto(`/empresas/${alfaId}`);
    await expect(menu.getByRole('link', { name: 'Início', exact: true })).toHaveAttribute('aria-current', 'page');
    // Os mesmos nomes da barra do celular; "Solicitar acesso" desce para o bloco da conta
    for (const item of ['Início', 'Documentos', 'Calendário', 'Meu perfil', 'Solicitar acesso']) await expect(menu.getByRole('link', { name: item, exact: true })).toBeVisible();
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
      await expect(menu.getByRole('link', { name: 'Início', exact: true })).toHaveClass(/bg-menu-ativo/);
    }

    // Documentos: abas com o nome inteiro e o botão "Enviar documento" no topo
    await menu.getByRole('link', { name: 'Documentos', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/documentos$`));
    await expect(menu.getByRole('link', { name: 'Documentos', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('aba-central-pedidos')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('aba-central-guias')).toContainText('Guias do escritório', { useInnerText: true });
    const enviar = page.getByTestId('botao-enviar-documento');
    await expect(enviar).toBeVisible();
    await print(page, '329-cliente-computador-documentos-em-abas');

    // "Enviar documento" faz o mesmo que no celular: aba Pedidos (ou o envio de outro documento)
    const { pendentes } = await contagensDosDocumentos(page, alfaId);
    await page.getByTestId('aba-central-envios').click();
    await expect(page).toHaveURL(/aba=envios/);
    await enviar.click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/documentos\\?aba=pedidos$`));
    await expect(page.getByTestId('aba-central-pedidos')).toHaveAttribute('aria-selected', 'true');
    if (pendentes > 0) await expect(page.getByTestId('secao-pedidos-escritorio')).toBeVisible();
    else {
      await expect(page.getByRole('dialog', { name: 'Enviar outro documento' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }

    // Sino: o único caminho para Notificações; com a tela aberta, fica destacado
    await expect(page.getByTestId('sino-notificacoes')).not.toHaveAttribute('aria-current', 'page');
    await page.getByTestId('sino-notificacoes').click();
    await expect(page.getByRole('heading', { name: 'Notificações' })).toBeVisible();
    await expect(page.getByTestId('sino-notificacoes')).toHaveAttribute('aria-current', 'page');
  });
});
