import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { abrirFiltros, apiComo, entrar, print } from './apoio';

/**
 * Gestor no celular (D336 a D338, docs/CELULAR_GESTOR.md): as telas da gestora em 360, 390, 414 e 740 px (deitado), como
 * um aplicativo — topo fixo com o título, barra de baixo, tabelas em cartões, filtros numa folha de baixo, toques de 44 px,
 * campos com letra de 16 px e esqueleto ao carregar. O tablet e o cliente não mudam (o Fiscal ganhou o mesmo na D341:
 * roteiro 55). Dados SINTÉTICOS do seed.
 * Prints 391 a 400 (e2e/prints/); os antes e depois de cada tela saem do roteiro 49.
 */
const GESTORA = 'gestor@gcf.local';
const TELAS_DE_PE = [
  { largura: 360, altura: 780 },
  { largura: 390, altura: 844 },
  { largura: 414, altura: 896 },
] as const;
const DEITADO = { largura: 740, altura: 360 } as const;

async function abrirNoCelular(browser: Browser, largura: number, altura: number, email = GESTORA) {
  const contexto = await browser.newContext({ viewport: { width: largura, height: altura }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', locale: 'pt-BR', timezoneId: 'America/Fortaleza', reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await page.addInitScript(`try { localStorage.setItem('gcf:tema', 'claro') } catch (e) {}`);
  await entrar(page, email);
  return page;
}

/** Print só do que cabe na tela, como a pessoa vê no aparelho (o print() do apoio é da página inteira). */
async function printDaTela(page: Page, nome: string) {
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`), animations: 'disabled' });
}

/** Uma empresa com grupo e rotina publicada (a ficha e a rotina mais cheias). */
async function escolher() {
  const api = await apiComo(GESTORA);
  const painel = (await (await api.get('/api/interno/painel?porPagina=100')).json()) as { itens: { id: string; status: string; empresa: { id: string; grupo?: { id: string } | null } }[] };
  await api.dispose();
  const rotina = painel.itens.find((i) => i.status === 'DISPONIVEL' && i.empresa.grupo) ?? painel.itens[0];
  return { rotinaId: rotina.id, empresaId: rotina.empresa.id, grupoId: rotina.empresa.grupo!.id };
}

async function esperarCarregar(page: Page) {
  await expect(page.getByTestId('titulo-do-topo').getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

/**
 * As regras de cada tela, medidas na própria página:
 * - nada rola para o lado (nem a página, nem um bloco dentro dela);
 * - todo botão, link, aba, campo e caixa com pelo menos 44x44 px de toque (conta a área estendida por ::after, como a do
 *   cartão inteiro ou a da etiqueta de filtro);
 * - campos com letra de 16 px ou mais (com menos, o iPhone aproxima a página ao tocar);
 * - o título da tela no topo fixo, a barra de baixo à mostra e nenhuma tabela fora do desenho de cartões.
 */
const MEDIR = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden="true"]'); };
  const nome = (el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('data-testid') || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 40);
  const doc = document.documentElement;
  const rolagemInterna = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || !['auto', 'scroll'].includes(getComputedStyle(el).overflowX)) continue;
    if (el.scrollWidth > el.clientWidth + 3) rolagemInterna.push((el.getAttribute('data-testid') || el.className || el.tagName).toString().slice(0, 50));
  }
  const alvosPequenos = [];
  for (const el of document.querySelectorAll('button, a[href], select, summary, [role=button], [role=tab], input:not([type=hidden]), textarea')) {
    if (!vis(el)) continue;
    const alvo = el.matches('input[type=checkbox], input[type=radio]') ? el.closest('label') || el : el;
    const r = alvo.getBoundingClientRect();
    let w = r.width, h = r.height;
    const depois = getComputedStyle(alvo, '::after');
    if (depois.content !== 'none' && depois.position === 'absolute') {
      let bloco = alvo;
      while (bloco && getComputedStyle(bloco).position === 'static') bloco = bloco.parentElement;
      const b = (bloco || alvo).getBoundingClientRect();
      const n = (v) => parseFloat(v) || 0;
      w = Math.max(w, b.width - n(depois.left) - n(depois.right));
      h = Math.max(h, b.height - n(depois.top) - n(depois.bottom));
    }
    if (h < 43.5 || (!el.matches('input, select, textarea') && w < 43.5)) alvosPequenos.push(nome(el) + ' ' + Math.round(w) + 'x' + Math.round(h));
  }
  const camposPequenos = [];
  for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea')) {
    if (vis(el) && parseFloat(getComputedStyle(el).fontSize) < 16) camposPequenos.push(nome(el));
  }
  const barra = document.querySelector('.barra-inferior');
  return {
    rolagemDaPagina: doc.scrollWidth - doc.clientWidth,
    rolagemInterna,
    alvosPequenos: [...new Set(alvosPequenos)],
    camposPequenos: [...new Set(camposPequenos)],
    tituloNoTopo: !!document.querySelector('[data-testid="titulo-do-topo"] h1'),
    barraDeBaixo: !!barra && vis(barra),
    tabelasForaDosCartoes: [...document.querySelectorAll('table.tabela')].filter((t) => vis(t) && !t.closest('.cartoes-celular')).length,
  };
})()`;
const TUDO_CERTO = { rolagemDaPagina: 0, rolagemInterna: [], alvosPequenos: [], camposPequenos: [], tituloNoTopo: true, barraDeBaixo: true, tabelasForaDosCartoes: 0 };

test.describe('Gestor no celular — as regras em todas as telas', () => {
  for (const { largura, altura } of [...TELAS_DE_PE, DEITADO])
    test(`${largura} px${largura === DEITADO.largura ? ' (deitado)' : ''}: sem rolagem lateral, título no topo, toques de 44 px, campos de 16 px e tabelas em cartões`, async ({ browser }) => {
      test.setTimeout(240_000);
      const { rotinaId, empresaId, grupoId } = await escolher();
      const page = await abrirNoCelular(browser, largura, altura);
      const telas: [string, string][] = [
        ['Gestão', '/interno/gestao'],
        ['Painel', '/interno/painel'],
        ['Empresas', '/interno/empresas'],
        ['Ficha da empresa', `/interno/empresas/${empresaId}`],
        ['Grupos', '/interno/grupos'],
        ['Ficha do grupo', `/interno/grupos/${grupoId}`],
        ['Calendário', '/interno/calendario'],
        ['Indicadores', '/interno/indicadores'],
        ['Usuários', '/interno/usuarios'],
        ['Acessos de clientes', '/interno/vinculos'],
        ['Auditoria', '/interno/auditoria'],
        ['Notificações', '/notificacoes'],
        ['Meu perfil', '/perfil'],
        ['Rotina', `/interno/rotinas/${rotinaId}`],
      ];
      for (const [tela, endereco] of telas) {
        await page.goto(endereco);
        await esperarCarregar(page);
        expect.soft(await page.evaluate(MEDIR), `${tela} a ${largura} px`).toEqual(TUDO_CERTO);
      }
      if (largura === DEITADO.largura) {
        // Deitado: topo e barra de baixo mais finos (3rem), para sobrar tela
        await page.goto('/interno/gestao');
        await esperarCarregar(page);
        expect((await page.locator('.topo-celular').boundingBox())!.height).toBeLessThanOrEqual(49);
        expect((await page.locator('.barra-inferior').boundingBox())!.height).toBeLessThanOrEqual(49);
        await printDaTela(page, '399-gestor-celular-deitado-740');
      }
      await page.context().close();
    });
});

test.describe('Gestor no celular — como um aplicativo', () => {
  test('topo fixo com voltar, título e iniciais; a barra de baixo sempre à mostra; o tema no "Menu", antes do "Sair"', async ({ browser }) => {
    const { empresaId } = await escolher();
    const page = await abrirNoCelular(browser, 390, 844);
    await page.goto('/interno/empresas');
    await esperarCarregar(page);
    const topo = page.locator('.topo-celular');
    await expect(topo.getByRole('heading', { level: 1 })).toHaveText('Empresas');
    await expect(topo.getByTestId('cabecalho-usuario')).toHaveText('GG');
    await page.evaluate('window.scrollTo(0, 1500)');
    await expect.poll(async () => (await topo.boundingBox())!.y).toBe(0);
    const barra = (await page.locator('.barra-inferior').boundingBox())!;
    expect(Math.round(barra.y + barra.height)).toBe(844);
    await printDaTela(page, '391-gestor-celular-topo-e-barra-com-a-pagina-rolada');

    // Ficha: a seta de voltar no topo (44x44), só a seta à vista; o nome da tela de trás fica para o leitor de tela
    await page.goto(`/interno/empresas/${empresaId}`);
    await esperarCarregar(page);
    const voltar = topo.locator('.voltar-no-topo a');
    const caixa = (await voltar.boundingBox())!;
    expect(caixa.width).toBeGreaterThanOrEqual(44);
    expect(caixa.height).toBeGreaterThanOrEqual(44);
    await expect(voltar).toHaveAccessibleName(/Empresas/);
    await voltar.tap();
    await expect(page).toHaveURL(/\/interno\/empresas(\?|$)/);

    // Menu: as outras telas, o tema e o "Sair" por último
    await page.getByTestId('barra-menu').tap();
    const folha = page.getByTestId('folha-menu');
    await expect(folha).toBeVisible();
    await expect(folha.getByTestId('opcoes-tema')).toBeVisible();
    const tema = (await folha.getByTestId('opcoes-tema').boundingBox())!;
    const sair = (await folha.getByRole('button', { name: 'Sair' }).boundingBox())!;
    expect(sair.y).toBeGreaterThan(tema.y);
    await page.context().close();
  });

  test('filtros numa folha de baixo: a escolha só vale no "Aplicar", aparece como etiqueta e sai com um toque', async ({ browser }) => {
    const page = await abrirNoCelular(browser, 390, 844);
    await page.goto('/interno/painel');
    await esperarCarregar(page);
    const botao = page.getByTestId('botao-filtros');
    await expect(botao).toHaveText('Filtros');
    await botao.tap();
    const folha = page.getByTestId('painel-filtros');
    await expect(folha).toBeVisible();
    // Sobe de baixo: encostada no fim da tela, na largura toda
    const caixa = (await folha.boundingBox())!;
    expect([Math.round(caixa.x), Math.round(caixa.width), Math.round(caixa.y + caixa.height)]).toEqual([0, 390, 844]);
    const responsavel = folha.getByLabel('Responsável');
    const opcao = responsavel.locator('option').nth(1);
    // A opção traz a carteira ("Ana Fiscal (12 empresas)"); a etiqueta, o campo e o nome ("Responsável: Ana Fiscal")
    const [valor, nome] = [(await opcao.getAttribute('value'))!, (await opcao.textContent())!.replace(/\(.*\)/, '').trim()];
    await responsavel.selectOption(valor);
    await printDaTela(page, '392-gestor-celular-folha-de-filtros-do-painel');

    // Fechar sem aplicar desiste da escolha
    await page.keyboard.press('Escape');
    await expect(folha).toBeHidden();
    await expect(page).not.toHaveURL(/responsavelId=/);
    await botao.tap();
    await expect(responsavel).toHaveValue('');

    // "Limpar" volta os campos da folha ao padrão, ainda sem aplicar
    await responsavel.selectOption(valor);
    await folha.getByLabel('Ordenar por').selectOption({ index: 1 });
    await folha.getByTestId('limpar-folha').tap();
    await expect(responsavel).toHaveValue('');

    // Aplicar: vai para o endereço, a contagem aparece no botão e o filtro vira uma etiqueta
    await responsavel.selectOption(valor);
    await folha.getByTestId('aplicar-filtros').tap();
    await expect(folha).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`responsavelId=${valor}`));
    await expect(page.getByTestId('filtros-em-uso-contagem')).toHaveText(' (1)');
    const etiqueta = page.getByTestId('filtro-em-uso');
    await expect(etiqueta).toHaveCount(1);
    await expect(etiqueta).toHaveText(`Responsável: ${nome}`);
    await esperarCarregar(page);
    await print(page, '393-gestor-celular-painel-com-filtro-em-uso');
    await etiqueta.tap();
    await expect(page).not.toHaveURL(/responsavelId=/);
    await expect(etiqueta).toHaveCount(0);
    await expect(botao).toHaveText('Filtros');

    // As outras telas com folha: escolher (a primeira opção da primeira lista; na Auditoria, o e-mail), aplicar, a
    // etiqueta aparece e sai
    for (const endereco of ['/interno/gestao', '/interno/empresas', '/interno/calendario', '/interno/indicadores', '/interno/auditoria']) {
      await page.goto(endereco);
      await esperarCarregar(page);
      const antes = page.url();
      await abrirFiltros(page);
      if (endereco === '/interno/auditoria') await folha.getByLabel('Usuário (e-mail)').fill(GESTORA);
      else await folha.locator('select').first().selectOption({ index: 1 });
      await folha.getByTestId('aplicar-filtros').tap();
      // A Auditoria guarda o filtro na própria tela (como antes); as outras, no endereço
      if (endereco !== '/interno/auditoria') await expect(page, endereco).not.toHaveURL(antes);
      await expect(page.getByTestId('filtro-em-uso'), endereco).toHaveCount(1);
      await page.getByTestId('filtro-em-uso').tap();
      await expect(page.getByTestId('filtro-em-uso'), endereco).toHaveCount(0);
    }
    await page.context().close();
  });

  test('tabelas viram cartões: título, "campo | valor", o cartão inteiro abre a ficha; abas viram "Seção" ou botões', async ({ browser }) => {
    const { empresaId } = await escolher();
    const page = await abrirNoCelular(browser, 390, 844);
    await page.goto('/interno/grupos');
    await esperarCarregar(page);
    await expect(page.locator('.cartoes-celular')).toBeVisible();
    // O cabeçalho da tabela fica só para o leitor de tela
    const cabecalho = (await page.locator('.cartoes-celular thead').boundingBox())!;
    expect([cabecalho.width, cabecalho.height]).toEqual([1, 1]);
    const cartao = page.locator('.cartoes-celular tbody tr').first();
    await expect(cartao.getByTestId('sigla-grupo')).toHaveText(/^G\d+ · \S/);
    await expect(cartao.locator('td[data-rotulo="Situação"]')).toBeVisible();
    await print(page, '394-gestor-celular-grupos-em-cartoes');
    // Tocar fora do link (na situação) abre a ficha do grupo
    const situacao = (await cartao.locator('td[data-rotulo="Situação"]').boundingBox())!;
    await page.touchscreen.tap(situacao.x + 8, situacao.y + situacao.height / 2);
    await expect(page).toHaveURL(/\/interno\/grupos\/[^/]+$/);
    await esperarCarregar(page);
    // Na ficha do grupo, cada empresa é um cartão que abre a ficha da empresa
    const empresa = page.locator('.cartoes-celular tbody tr:has(.link-do-cartao)').first();
    const cnpj = (await empresa.locator('td[data-rotulo="CNPJ"]').boundingBox())!;
    await page.touchscreen.tap(cnpj.x + 8, cnpj.y + cnpj.height / 2);
    await expect(page).toHaveURL(/\/interno\/empresas\/[^/]+$/);

    // Ficha da empresa: mais de três abas viram o campo "Seção"
    await page.goto(`/interno/empresas/${empresaId}`);
    await esperarCarregar(page);
    const secao = page.getByTestId('abas-no-celular');
    await expect(secao).toBeVisible();
    await expect(page.getByLabel('Seção')).toBeVisible();
    await expect(page.getByRole('tablist')).toHaveCount(0);
    expect(await secao.locator('option').count()).toBeGreaterThan(3);
    const outra = (await secao.locator('option').nth(1).getAttribute('value'))!;
    await secao.selectOption(outra);
    await expect(secao).toHaveValue(outra);
    await print(page, '395-gestor-celular-ficha-da-empresa-com-secao');

    // Usuários: duas abas, em botões que dividem a largura
    await page.goto('/interno/usuarios');
    await esperarCarregar(page);
    const abas = page.getByRole('tablist').getByRole('tab');
    await expect(abas).toHaveCount(2);
    const [a, b] = [(await abas.nth(0).boundingBox())!, (await abas.nth(1).boundingBox())!];
    expect(Math.abs(a.width - b.width)).toBeLessThanOrEqual(1);
    expect(a.y).toBe(b.y);
    await abas.nth(1).tap();
    await expect(abas.nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.context().close();
  });

  test('Empresas: as caixas de seleção só aparecem no "Selecionar", e a barra de selecionadas acompanha a rolagem', async ({ browser }) => {
    // D605: marcar empresas serve para distribuir a carteira, que é do Administrador (mesmo desenho de celular)
    const page = await abrirNoCelular(browser, 390, 844, 'admin@gcf.local');
    await page.goto('/interno/empresas');
    await esperarCarregar(page);
    const caixas = page.getByRole('checkbox', { name: /^Selecionar / });
    await expect(caixas).toHaveCount(0);
    await page.getByTestId('selecionar-empresas').tap();
    await expect(caixas.first()).toBeVisible();
    await caixas.first().tap();
    await caixas.nth(1).tap();
    const barra = page.getByTestId('barra-selecao');
    await expect(barra).toContainText('2 empresa(s)');
    await page.evaluate('window.scrollTo(0, 1500)');
    // Presa logo abaixo do topo (3.5rem + 0.5rem)
    await expect.poll(async () => Math.round((await barra.boundingBox())!.y)).toBe(64);
    await printDaTela(page, '396-admin-celular-empresas-selecionando');
    await page.getByTestId('cancelar-selecao').tap();
    await expect(caixas).toHaveCount(0);
    await expect(barra).toHaveCount(0);
    await expect(page.getByTestId('selecionar-empresas')).toBeVisible();
    await page.context().close();
  });

  test('Calendário: legenda recolhida e a lista do mês em linhas compactas, cada uma abrindo a rotina', async ({ browser }) => {
    const page = await abrirNoCelular(browser, 390, 844);
    await page.goto('/interno/calendario');
    await esperarCarregar(page);
    const legenda = page.getByTestId('legenda-calendario');
    await expect(legenda).toBeVisible();
    await expect(legenda).toHaveJSProperty('open', false);
    const eventos = page.getByTestId('evento-calendario');
    expect(await eventos.count()).toBeGreaterThan(3);
    for (let i = 0; i < 4; i++) expect((await eventos.nth(i).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await print(page, '397-gestor-celular-calendario-em-lista');
    await legenda.locator('summary').tap();
    await expect(legenda).toHaveJSProperty('open', true);
    // A linha inteira abre a rotina: toque na beirada esquerda dela, fora do texto do link (o ⚠ fica na direita)
    const linha = (await eventos.first().boundingBox())!;
    await page.touchscreen.tap(linha.x + 3, linha.y + linha.height / 2);
    await expect(page).toHaveURL(/\/interno\/rotinas\/[^/]+$/);
    await page.context().close();
  });

  test('esqueleto ao carregar: o título já no topo e o desenho da tela no lugar, sem pulo quando os dados chegam', async ({ browser }) => {
    const page = await abrirNoCelular(browser, 390, 844);
    await page.addInitScript('window.__pulos = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__pulos += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch (e) {}');
    await page.route('**/api/interno/**', async (rota) => {
      await new Promise((r) => setTimeout(r, 1200));
      await rota.continue();
    });
    for (const [endereco, conteudo] of [
      ['/interno/gestao', 'lista-empresas'],
      ['/interno/indicadores', 'indicadores-principais'],
    ] as const) {
      await page.goto(endereco);
      await expect(page.getByTestId('carregando').first(), endereco).toBeVisible();
      await expect(page.getByTestId('titulo-do-topo').getByRole('heading', { level: 1 }), endereco).toBeVisible();
      if (endereco === '/interno/gestao') await printDaTela(page, '398-gestor-celular-esqueleto-da-gestao');
      await expect(page.getByTestId(conteudo).or(page.getByTestId('nada-vencendo')).first(), endereco).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(500);
      expect(await page.evaluate<number>('window.__pulos'), endereco).toBeLessThan(0.1);
    }
    await page.context().close();
  });
});

test.describe('Gestor no celular — o resto não muda', () => {
  test('Cliente no celular e gestora no tablet: sem o topo novo, sem cartões da equipe e sem folha de filtros', async ({ browser }) => {
    // D341 — o Fiscal passou a ter o celular da equipe (roteiro 55); os ajustes de tela da gestão (D300) continuam só dela
    const fiscal = await abrirNoCelular(browser, 390, 844, 'fiscal1@gcf.local');
    await fiscal.goto('/interno/painel');
    await expect(fiscal.getByTestId('titulo-do-topo').getByRole('heading', { level: 1 })).toBeVisible();
    await expect(fiscal.locator('[data-area="gestao"]')).toHaveCount(0);
    await fiscal.context().close();

    const cliente = await abrirNoCelular(browser, 390, 844, 'responsavel@alfa.local');
    await expect(cliente.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(cliente.locator('[data-equipe]')).toHaveCount(0);
    await expect(cliente.getByTestId('titulo-do-topo')).toHaveCount(0);
    await print(cliente, '400-cliente-celular-sem-mudanca');
    await cliente.context().close();

    const tablet = await abrirNoCelular(browser, 768, 1024);
    for (const endereco of ['/interno/grupos', '/interno/usuarios', '/interno/painel']) {
      await tablet.goto(endereco);
      await expect(tablet.getByRole('heading', { level: 1 }).first(), endereco).toBeVisible();
      await expect(tablet.getByTestId('titulo-do-topo'), endereco).toHaveCount(0);
      await expect(tablet.locator('.cartoes-celular'), endereco).toHaveCount(0);
      await expect(tablet.getByTestId('abas-no-celular'), endereco).toHaveCount(0);
    }
    await abrirFiltros(tablet);
    await expect(tablet.locator('[role="dialog"][data-testid="painel-filtros"]')).toHaveCount(0);
    await tablet.context().close();
  });
});
