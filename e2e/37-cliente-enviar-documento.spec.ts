import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { apiComo, entrar } from './apoio';

/**
 * D295 — "Enviar" saiu da barra do cliente; "Enviar documento" virou o botão principal de Documentos (dados SINTÉTICOS
 * do seed). Tudo no celular (390 px), menos o último cenário:
 *  a) escuro e claro: barra com 4 itens da mesma largura; botão na largura toda, entre o seletor de competência e as
 *     abas; com pedido pendente, ele leva ao primeiro pedido; sem pedido, abre "Enviar outro documento".
 *  b) o envio vai para a competência do seletor (e não para a mais recente).
 *  c) "Enviar agora" (Início, lista de rotinas e rotina), prazos (Calendário), "Ver pedidos" do Início e endereços antigos do
 *     "Enviar" abrem o envio na competência certa, sem "Página não encontrada".
 *  d) empresa com os pedidos pelo portal desligados (Construtora Lençóis): sem o botão; o link antigo abre Documentos.
 *  e) computador: o menu lateral não tem "Enviar"; o botão fica ao lado do seletor.
 */

const PENDENTE = ['PENDENTE', 'COMPLEMENTO_SOLICITADO'];
const CELULAR = { width: 390, height: 844 };
const TITULO_PEDIDO = 'Extrato de outubro (teste D295)';
const ANTERIOR = '2026-10'; // competência anterior à mais recente do seed (2026-11)
const SEM_PEDIDO = '2026-09'; // competência da Alfa sem nenhum pedido pendente no seed

async function printTela(page: Page, nome: string) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`) });
}

async function semRolagemLateral(page: Page, tela: string) {
  expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), `${tela}: rolagem lateral a ${page.viewportSize()?.width} px`).toBe(true);
}

async function empresaDaSessao(ctx: APIRequestContext, inicioDoNome: string) {
  const me = (await (await ctx.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const empresa = me.empresas.find((e) => e.razaoSocial.startsWith(inicioDoNome));
  expect(empresa, `${inicioDoNome} na sessão`).toBeTruthy();
  return empresa!.id;
}

interface Central {
  solicitacoes: { id: string; titulo: string; status: string }[];
  historico: { nome: string }[];
  pedirDocumentosPortal: boolean;
}
async function centralDe(ctx: APIRequestContext, empresaId: string, competencia?: string) {
  return (await (await ctx.get(`/api/cliente/empresas/${empresaId}/documentos${competencia ? `?competencia=${competencia}` : ''}`)).json()) as Central;
}

const itensDaBarra = (page: Page) => page.getByTestId('barra-inferior').locator('[data-testid^="barra-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));

/** O botão fica abaixo do seletor de competência e acima das abas, na largura toda e fácil de tocar. */
async function conferirLugarDoBotao(page: Page) {
  const botao = (await page.getByTestId('botao-enviar-documento').boundingBox())!;
  const seletor = (await page.getByLabel('Competência').boundingBox())!;
  const abas = (await page.getByTestId('secoes-central').boundingBox())!;
  expect(botao.y).toBeGreaterThanOrEqual(seletor.y + seletor.height);
  expect(botao.y + botao.height).toBeLessThanOrEqual(abas.y);
  expect(botao.width).toBeGreaterThan(340);
  expect(botao.height).toBeGreaterThanOrEqual(44);
}

/** Espera a tela de Documentos na aba Pedidos, na competência pedida. */
async function naAbaPedidos(page: Page, competencia: string) {
  await expect(page).toHaveURL(/aba=pedidos/);
  await expect(page).toHaveURL(new RegExp(`competencia=${competencia}`));
  await expect(page).not.toHaveURL(/enviar=1/);
  await expect(page.getByLabel('Competência')).toHaveValue(competencia);
  await expect(page.getByTestId('aba-central-pedidos')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Página não encontrada' })).toHaveCount(0);
}

test.describe.serial('Cliente: "Enviar documento" em Documentos (D295)', () => {
  for (const tema of ['escuro', 'claro'] as const) {
    test(`a) celular, tema ${tema}: barra com 4 itens iguais e botão "Enviar documento" em Documentos`, async ({ page }) => {
      await page.setViewportSize(CELULAR);
      await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
      await entrar(page, 'responsavel@alfa.local');
      const alfaId = await empresaDaSessao(page.request, 'Empresa Alfa');
      const barra = page.getByTestId('barra-inferior');

      await page.goto(`/empresas/${alfaId}`);
      await expect(page.locator('html')).toHaveAttribute('data-tema', tema);
      await expect.poll(() => itensDaBarra(page)).toEqual(['barra-inicio', 'barra-documentos', 'barra-calendario', 'barra-menu']);
      await expect(barra).not.toContainText('Enviar');
      // Distribuídos por igual: a mesma largura e a mesma altura
      const caixas = await barra.locator('li').evaluateAll((els) => els.map((e) => ({ l: e.getBoundingClientRect().width, y: e.getBoundingClientRect().top })));
      expect(Math.max(...caixas.map((c) => c.l)) - Math.min(...caixas.map((c) => c.l))).toBeLessThanOrEqual(1);
      expect(new Set(caixas.map((c) => Math.round(c.y))).size).toBe(1);
      await semRolagemLateral(page, 'Início');
      await printTela(page, `336-cliente-celular-barra-4-itens-${tema}`);

      await barra.getByTestId('barra-documentos').click();
      const botao = page.getByTestId('botao-enviar-documento');
      await expect(botao).toBeVisible();
      await expect(botao).toHaveText('Enviar documento');
      await conferirLugarDoBotao(page);
      await semRolagemLateral(page, 'Documentos');
      await printTela(page, `337-cliente-celular-documentos-enviar-${tema}`);

      // Com pedido pendente: leva ao primeiro pedido (contornado), com a área de envio à vista, de qualquer aba
      const pendente = (await centralDe(page.request, alfaId)).solicitacoes.find((s) => PENDENTE.includes(s.status));
      expect(pendente, 'o seed deve ter um pedido pendente da Alfa na competência mais recente').toBeTruthy();
      for (const aba of ['envios', 'guias', 'pedidos']) {
        await page.getByTestId(`aba-central-${aba}`).click();
        await botao.click();
        await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}/documentos\\?aba=pedidos$`));
        const alvo = page.locator(`#pedido-${pendente!.id}`);
        await expect(alvo).toHaveAttribute('data-destacado', 'true');
        await expect(alvo.getByRole('button', { name: /Selecionar arquivo/ })).toBeInViewport({ ratio: 1 });
        // Nada do pedido atrás da barra de baixo
        const fimDoPedido = await alvo.evaluate((el) => el.getBoundingClientRect().bottom);
        expect(fimDoPedido).toBeLessThanOrEqual((await barra.boundingBox())!.y);
        if (aba === 'pedidos') await printTela(page, `338-cliente-celular-enviar-leva-ao-pedido-${tema}`);
        // O contorno some sozinho
        await expect(alvo).not.toHaveAttribute('data-destacado', 'true');
      }
      await semRolagemLateral(page, 'Documentos › pedido');

      // Sem pedido pendente na competência do seletor: abre o envio de outro documento, já nela
      await page.getByLabel('Competência').selectOption(SEM_PEDIDO);
      await expect(page.getByTestId('aba-central-pedidos')).toHaveText('Pedidos (0)');
      await botao.click();
      const modal = page.getByRole('dialog', { name: 'Enviar outro documento' });
      await expect(modal).toBeVisible();
      await expect(modal.getByTestId('competencia-do-envio')).toHaveText('Competência 09/2026');
      await naAbaPedidos(page, SEM_PEDIDO);
      await semRolagemLateral(page, 'Enviar outro documento');
      await printTela(page, `339-cliente-celular-enviar-outro-documento-${tema}`);
      await page.keyboard.press('Escape');
      await expect(modal).toHaveCount(0);
      // Voltar não reabre a janela
      await page.goBack();
      await expect(page.getByTestId('secoes-central')).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
  }

  test('b) o arquivo enviado pelo botão fica na competência do seletor', async ({ page }) => {
    await page.setViewportSize(CELULAR);
    await entrar(page, 'responsavel@alfa.local');
    const alfaId = await empresaDaSessao(page.request, 'Empresa Alfa');
    await page.goto(`/empresas/${alfaId}/documentos?competencia=${SEM_PEDIDO}`);
    await page.getByTestId('botao-enviar-documento').click();
    const modal = page.getByRole('dialog', { name: 'Enviar outro documento' });
    await modal.getByLabel('Do que se trata?').fill('Nota de setembro (teste D295)');
    await modal.locator('input[type="file"]').setInputFiles({ name: 'nota-setembro-d295.pdf', mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n%${Date.now()}`) });
    await modal.getByRole('button', { name: 'Enviar', exact: true }).click();
    await page.getByRole('dialog', { name: 'Confirmar envio' }).getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page.getByText('Documento enviado. A equipe fiscal vai analisar.')).toBeVisible();

    const temOArquivo = async (competencia: string) => (await centralDe(page.request, alfaId, competencia)).historico.some((a) => a.nome === 'nota-setembro-d295.pdf');
    expect(await temOArquivo(SEM_PEDIDO)).toBe(true);
    expect(await temOArquivo('2026-11')).toBe(false);
  });

  test('c) "Enviar agora", prazos e endereços antigos abrem o envio na competência certa', async ({ page }) => {
    // A equipe pede um documento, com prazo para hoje, numa rotina de outubro ainda em aberto da Alfa
    const admin = await apiComo('admin@gcf.local'); // D320: pedir documento é operação
    const painel = (await (await admin.get(`/api/interno/painel?competencia=${ANTERIOR}&busca=Empresa%20Alfa&porPagina=50`)).json()) as { itens: { id: string; status: string }[] };
    const rotina = painel.itens.find((r) => !['DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'].includes(r.status));
    expect(rotina, 'o seed deve ter uma rotina de outubro em aberto da Alfa').toBeTruthy();
    const tipos = (await (await admin.get('/api/interno/tipos-documento')).json()) as { id: string; nome: string; ativo: boolean }[];
    const { csrfToken } = (await (await admin.get('/api/auth/csrf')).json()) as { csrfToken: string };
    const criado = await admin.post(`/api/interno/rotinas/${rotina!.id}/solicitacoes`, {
      headers: { 'x-csrf-token': csrfToken },
      data: { tipoDocumentoId: tipos.find((t) => t.ativo && t.nome !== 'Outro documento')!.id, titulo: TITULO_PEDIDO, prazo: new Date().toLocaleDateString('sv-SE') },
    });
    expect(criado.status(), await criado.text()).toBe(201);
    await admin.dispose();

    await page.setViewportSize(CELULAR);
    await entrar(page, 'responsavel@alfa.local');
    const alfaId = await empresaDaSessao(page.request, 'Empresa Alfa');
    const pedido = page.getByTestId('pedido-escritorio').filter({ hasText: TITULO_PEDIDO });

    // Em outubro: "Enviar agora" do "Depende de você" no Início e o do cartão na lista de rotinas
    for (const tela of ['', '/rotinas']) {
      await page.goto(`/empresas/${alfaId}${tela}?competencia=${ANTERIOR}`);
      const botoes = page.getByRole('button', { name: 'Enviar agora' });
      await expect(botoes).toHaveCount(1);
      await botoes.click();
      await naAbaPedidos(page, ANTERIOR);
      await expect(pedido).toBeVisible();
    }

    // Rotina de outubro
    await page.goto(`/empresas/${alfaId}/rotinas/${rotina!.id}`);
    await page.getByRole('button', { name: 'Enviar agora' }).click();
    await naAbaPedidos(page, ANTERIOR);
    await expect(pedido).toBeVisible();

    // Prazo do pedido, no Calendário: em "Próximos prazos" (pelo cartão do Início) e no dia
    await page.goto(`/empresas/${alfaId}`);
    await page.getByTestId('inicio-cartao-prazos').click();
    await page.getByTestId('prazo-cliente').filter({ hasText: TITULO_PEDIDO }).click();
    await naAbaPedidos(page, ANTERIOR);
    await page.getByTestId('barra-calendario').click();
    await page.getByTestId('evento-calendario').filter({ hasText: TITULO_PEDIDO }).getByRole('link').first().click();
    await naAbaPedidos(page, ANTERIOR);
    await expect(pedido).toBeVisible();

    // Competência sem pedido: o Início avisa do que falta nas outras e abre a mais recente com pedido pendente
    await page.goto(`/empresas/${alfaId}?competencia=${SEM_PEDIDO}`);
    await expect(page.getByTestId('inicio-depende-vazio')).toBeVisible();
    await page.getByTestId('inicio-outros-documentos').getByRole('link', { name: 'Ver pedidos' }).click();
    await naAbaPedidos(page, '2026-11');

    // Endereços antigos do "Enviar" (barra de antes), com e sem competência
    const base = `/empresas/${alfaId}/documentos`;
    for (const antigo of ['?aba=pedidos&enviar=1', '?enviar=1#pedidos-escritorio', '?enviar=1']) {
      await page.goto(`${base}${antigo}`);
      await expect(page).toHaveURL(new RegExp(`${base}\\?aba=pedidos$`));
      await expect(page.getByTestId('pedido-escritorio').first()).toHaveAttribute('data-destacado', 'true');
    }
    await page.goto(`${base}?competencia=${ANTERIOR}&enviar=1#pedidos-escritorio`);
    await naAbaPedidos(page, ANTERIOR);
    await expect(page.locator('[data-destacado="true"]')).toBeVisible();
    await page.goto(`${base}?competencia=${SEM_PEDIDO}&enviar=1`);
    await naAbaPedidos(page, SEM_PEDIDO);
    await expect(page.getByRole('dialog', { name: 'Enviar outro documento' }).getByTestId('competencia-do-envio')).toHaveText('Competência 09/2026');
  });

  for (const tema of ['escuro', 'claro'] as const) {
    test(`d) pedidos pelo portal desligados (Construtora Lençóis), tema ${tema}: sem o botão "Enviar documento"`, async ({ page }) => {
      await page.setViewportSize(CELULAR);
      await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
      await entrar(page, 'cliente4@cliente.local');
      const id = await empresaDaSessao(page.request, 'Construtora Lençóis');
      expect((await centralDe(page.request, id)).pedirDocumentosPortal).toBe(false);

      await page.goto(`/empresas/${id}`);
      await expect.poll(() => itensDaBarra(page)).toEqual(['barra-inicio', 'barra-documentos', 'barra-calendario', 'barra-menu']);
      await page.getByTestId('barra-documentos').click();
      await expect(page.getByTestId('secoes-central')).toBeVisible();
      await expect(page.getByTestId('botao-enviar-documento')).toHaveCount(0);
      await semRolagemLateral(page, 'Documentos da Construtora Lençóis');
      await printTela(page, `340-cliente-celular-portal-desligado-sem-enviar-${tema}`);

      // O endereço antigo do "Enviar" abre Documentos, sem erro e sem a janela de envio
      await page.goto(`/empresas/${id}/documentos?aba=pedidos&enviar=1`);
      await expect(page).toHaveURL(new RegExp(`/empresas/${id}/documentos\\?aba=pedidos$`));
      await expect(page.getByTestId('secao-pedidos-escritorio')).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);

      // No computador, também sem o botão
      await page.setViewportSize({ width: 1366, height: 900 });
      await expect(page.getByTestId('secoes-central')).toBeVisible();
      await expect(page.getByTestId('botao-enviar-documento')).toHaveCount(0);
    });
  }

  test('e) computador: menu lateral só com "Documentos"; o botão fica ao lado do seletor', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const alfaId = await empresaDaSessao(page.request, 'Empresa Alfa');
    await page.goto(`/empresas/${alfaId}/documentos`);
    const menu = page.getByTestId('menu-lateral').getByTestId('menu-principal');
    await expect(menu.getByRole('link', { name: 'Documentos', exact: true })).toHaveCount(1);
    await expect(menu.getByRole('link', { name: /Enviar/ })).toHaveCount(0);
    const botao = (await page.getByTestId('botao-enviar-documento').boundingBox())!;
    const seletor = (await page.getByLabel('Competência').boundingBox())!;
    expect(botao.x).toBeGreaterThanOrEqual(seletor.x + seletor.width);
    expect(botao.width).toBeLessThan(260);
  });
});
