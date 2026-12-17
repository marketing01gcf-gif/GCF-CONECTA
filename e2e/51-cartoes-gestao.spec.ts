import { expect, test, type Locator, type Page } from '@playwright/test';
import { apiComo, entrar, escolherResponsavel, print } from './apoio';

/**
 * D339 — na Gestão do escritório da Gestora, "Divergências críticas" e "Para conferir" abrem o Painel já filtrado, SÓ
 * PARA CONSULTA, como os outros cartões: o número do cartão é o total da lista que abre, respeitando o "Responsável".
 * Os dois ganham o mesmo efeito de passar o mouse, o foco e o cursor dos outros, também no celular. Para o
 * Administrador (e o Fiscal) nada muda. Dados SINTÉTICOS do seed. Prints 401 a 404.
 */
const GESTORA = 'gestor@gcf.local';
const ADMIN = 'admin@gcf.local';

const CARTOES = [
  { testid: 'indicador-divergencias', filtro: 'divergenciaCritica', chip: 'Com divergência crítica' },
  { testid: 'indicador-conferencia', filtro: 'paraConferir', chip: 'Guia ou documento para conferir' },
] as const;

type NoPainel = { divergenciaCritica: { naCompetencia: number }; paraConferir: { naCompetencia: number; documentosSemRotina: number } };

/** O que a API da Gestão devolve para a Gestora (o número dos cartões) e a competência da tela. */
async function daGestao(responsavelId = '') {
  const api = await apiComo(GESTORA);
  const r = (await (await api.get(`/api/interno/visao-geral${responsavelId ? `?responsavelId=${responsavelId}` : ''}`)).json()) as {
    operacao: { competencia: { chave: string }; cartoes: { rotinasNoPainel: NoPainel } };
  };
  await api.dispose();
  return { comp: r.operacao.competencia.chave, n: r.operacao.cartoes.rotinasNoPainel };
}

async function abrirGestao(page: Page, url = '/interno/gestao') {
  await page.goto(url);
  await expect(page.getByTestId('faixa-vencimentos').getByTestId('indicador-concluidas')).toBeVisible();
}

/** Estilo calculado de um cartão (pelo testid): cursor, borda e contorno de foco. */
const estilo = (page: Page, testid: string) =>
  page.evaluate<{ cursor: string; borda: string; contorno: string }>(
    `(() => { const s = getComputedStyle(document.querySelector('[data-testid="faixa-vencimentos"] [data-testid="${testid}"]')); return { cursor: s.cursor, borda: s.borderTopColor, contorno: s.outlineStyle + ' ' + s.outlineWidth + ' ' + s.outlineColor }; })()`,
  );

/** Foco pelo teclado (como quem navega com Tab), para valer o :focus-visible. */
async function focarPeloTeclado(page: Page, cartao: Locator) {
  await cartao.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(cartao).toBeFocused();
}

test.describe('Cartões da Gestão que abrem o Painel (D339)', () => {
  test('o clique abre o Painel filtrado, só para consulta, com o mesmo número do cartão', async ({ page }) => {
    const { comp, n } = await daGestao();
    expect(n.divergenciaCritica.naCompetencia, 'o seed tem divergência crítica na competência').toBeGreaterThan(0);
    await entrar(page, GESTORA);
    for (const c of CARTOES) {
      await abrirGestao(page);
      const cartao = page.getByTestId('faixa-vencimentos').getByTestId(c.testid);
      const numero = Number(await cartao.getByTestId('valor-contador').innerText());
      expect(numero).toBe(n[c.filtro].naCompetencia);
      await expect(cartao).toHaveAttribute('href', `/interno/painel?competencia=${comp}&${c.filtro}=true`);
      if (c.filtro === 'divergenciaCritica') await print(page, '401-gestao-cartoes-com-link');
      await cartao.click();
      await expect(page).toHaveURL(new RegExp(`/interno/painel\\?competencia=${comp}&${c.filtro}=true`));
      // O filtro aparece e pode ser tirado; o total da lista é o número do cartão
      await expect(page.getByTestId('filtro-em-uso').filter({ hasText: c.chip })).toBeVisible();
      await expect(page.getByText(new RegExp(`(^|\\s)${numero} rotina\\(s\\)`)).first()).toBeVisible();
      // Só consulta: nada que leve às telas de quem resolve
      const hrefs = await page.evaluate<string[]>('[...document.querySelectorAll("main a[href]")].map((a) => a.getAttribute("href"))');
      expect(hrefs.filter((h) => /^\/interno\/(divergencias|conferencia|documentos)(\?|$)/.test(h))).toEqual([]);
      await print(page, c.filtro === 'divergenciaCritica' ? '402-painel-divergencia-critica' : '403-painel-para-conferir');
    }
    // O que a lista não mostra fica dito no cartão
    await abrirGestao(page);
    await expect(page.getByTestId('indicador-divergencias')).toContainText(/rotinas em \d{2}\/\d{4}/);
    if (n.paraConferir.documentosSemRotina > 0) await expect(page.getByTestId('indicador-conferencia')).toContainText(`+${n.paraConferir.documentosSemRotina} documento`);
  });

  test('com o filtro "Responsável", o número muda e o Painel abre com o mesmo responsável', async ({ page }) => {
    await entrar(page, GESTORA);
    await abrirGestao(page);
    await escolherResponsavel(page, 'Ana Fiscal');
    await expect(page).toHaveURL(/responsavelId=/);
    const responsavelId = new URL(page.url()).searchParams.get('responsavelId')!;
    const { comp, n } = await daGestao(responsavelId);
    for (const c of CARTOES) {
      const cartao = page.getByTestId('faixa-vencimentos').getByTestId(c.testid);
      await expect(cartao.getByTestId('valor-contador')).toHaveText(String(n[c.filtro].naCompetencia));
      await expect(cartao).toHaveAttribute('href', `/interno/painel?competencia=${comp}&${c.filtro}=true&responsavelId=${responsavelId}`);
    }
    await page.getByTestId('indicador-divergencias').click();
    await expect(page.getByTestId('filtro-responsavel')).toHaveValue(responsavelId);
    await expect(page.getByText(new RegExp(`(^|\\s)${n.divergenciaCritica.naCompetencia} rotina\\(s\\)`)).first()).toBeVisible();
    // A lista é a mesma que a API do Painel devolve para o mesmo filtro
    const api = await apiComo(GESTORA);
    const total = ((await (await api.get(`/api/interno/painel?competencia=${comp}&divergenciaCritica=true&responsavelId=${responsavelId}`)).json()) as { total: number }).total;
    await api.dispose();
    expect(total).toBe(n.divergenciaCritica.naCompetencia);
  });

  test('mesmo efeito de passar o mouse, foco e cursor dos outros cartões', async ({ page }) => {
    await entrar(page, GESTORA);
    await abrirGestao(page);
    const faixa = page.getByTestId('faixa-vencimentos');
    const referencia = faixa.getByTestId('indicador-concluidas');
    await page.mouse.move(0, 0);
    const parado = await estilo(page, 'indicador-concluidas');
    await referencia.hover();
    // A borda muda com uma transição curta (150 ms): espera chegar à cor final
    await expect.poll(async () => (await estilo(page, 'indicador-concluidas')).borda).not.toBe(parado.borda);
    await page.waitForTimeout(250);
    const esperado = await estilo(page, 'indicador-concluidas');
    expect(esperado.cursor).toBe('pointer');
    await focarPeloTeclado(page, referencia);
    const focoEsperado = (await estilo(page, 'indicador-concluidas')).contorno;
    expect(focoEsperado).not.toMatch(/^none/);
    for (const c of CARTOES) {
      const cartao = faixa.getByTestId(c.testid);
      await cartao.hover();
      await expect.poll(async () => (await estilo(page, c.testid)).borda, { message: c.testid }).toBe(esperado.borda);
      expect((await estilo(page, c.testid)).cursor, c.testid).toBe('pointer');
      await focarPeloTeclado(page, cartao);
      expect((await estilo(page, c.testid)).contorno, c.testid).toBe(focoEsperado);
    }
    await tirarFoco(page);
  });

  test('no celular, os dois cartões são tocáveis e abrem o Painel filtrado', async ({ browser }) => {
    const contexto = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', locale: 'pt-BR', timezoneId: 'America/Fortaleza', reducedMotion: 'reduce' });
    const page = await contexto.newPage();
    await page.addInitScript(`try { localStorage.setItem('gcf:tema', 'claro') } catch (e) {}`);
    await entrar(page, GESTORA);
    const { comp, n } = await daGestao();
    for (const c of CARTOES) {
      await abrirGestao(page);
      const cartao = page.getByTestId('faixa-vencimentos').getByTestId(c.testid);
      const caixa = (await cartao.boundingBox())!;
      expect(caixa.height).toBeGreaterThanOrEqual(44);
      expect(caixa.width).toBeGreaterThanOrEqual(44);
      if (c.filtro === 'divergenciaCritica') await print(page, '404-gestao-cartoes-celular');
      await cartao.tap();
      await expect(page).toHaveURL(new RegExp(`/interno/painel\\?competencia=${comp}&${c.filtro}=true`));
      await expect(page.getByText(new RegExp(`(^|\\s)${n[c.filtro].naCompetencia} rotina\\(s\\)`)).first()).toBeVisible();
    }
    await contexto.close();
  });

  test('para o Administrador nada muda: os cartões abrem a tela que resolve, com o número de antes', async ({ page }) => {
    const api = await apiComo(ADMIN);
    const total = async (rota: string) => ((await (await api.get(`/api/interno/${rota}`)).json()) as { total: number }).total;
    const criticas = await total('divergencias?gravidade=CRITICA');
    const paraConferir = (await total('conferencia')) + (await total('guias-importadas/contagem'));
    await api.dispose();
    await entrar(page, ADMIN);
    await abrirGestao(page);
    const faixa = page.getByTestId('faixa-vencimentos');
    await expect(faixa.getByTestId('indicador-divergencias')).toHaveAttribute('href', '/interno/divergencias?gravidade=CRITICA');
    await expect(faixa.getByTestId('indicador-divergencias').getByTestId('valor-contador')).toHaveText(String(criticas));
    await expect(faixa.getByTestId('indicador-conferencia')).toHaveAttribute('href', '/interno/conferencia');
    await expect(faixa.getByTestId('indicador-conferencia').getByTestId('valor-contador')).toHaveText(String(paraConferir));
  });
});

/** Tira o foco do cartão no fim (o print seguinte não leva o contorno). */
async function tirarFoco(page: Page) {
  await page.evaluate('document.activeElement && document.activeElement.blur()');
}
