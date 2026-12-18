import { expect, test, type Page } from '@playwright/test';
import { entrar, print } from './apoio';

/**
 * Ajustes depois da revisão das telas — item 1 (D271): a tela inicial do Fiscal passa a se chamar "Minhas atividades"
 * (sem subtítulo; o endereço /interno/minha-carteira continua) e as seções de baixo viram gavetas:
 * começam fechadas, abrem e fecham com clique, Enter ou Espaço, a vazia mostra "(0)" e não abre,
 * e o que estiver aberto fica guardado no navegador.
 */

const SECOES = {
  guias: 'guiasParaConferir',
  divergencias: 'divergencias',
  documentos: 'documentosParaAnalisar',
  aguardando: 'aguardandoCliente',
  pagamentos: 'pagamentosAConferir',
  comprovantes: 'comprovantesAtrasados',
  pedidos: 'pedidosNovaGuia',
} as const;

async function totais(page: Page) {
  const r = await page.request.get('/api/interno/minha-carteira');
  expect(r.ok()).toBeTruthy();
  const api = await r.json();
  return Object.entries(SECOES).map(([chave, campo]) => ({ chave, total: api[campo].total as number }));
}

test.describe.serial('Minhas atividades — gavetas', () => {
  test('fiscal1: título e menu "Minhas atividades"; gavetas fechadas que abrem, fecham e ficam guardadas', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await expect(page).toHaveURL(/\/interno\/minha-carteira$/);

    // 1) Título novo, sem o subtítulo antigo; o item do menu também mudou
    await expect(page.getByRole('heading', { name: 'Minhas atividades', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /o que fazer hoje/ })).toHaveCount(0);
    await expect(page.getByText(/pelas quais você responde/)).toHaveCount(0);
    const menu = page.getByTestId('menu-lateral').getByTestId('menu-principal');
    await expect(menu.getByRole('link', { name: 'Minhas atividades', exact: true })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Minha carteira', exact: true })).toHaveCount(0);
    // A faixa de vencimento continua no topo
    await expect(page.getByTestId('faixa-vencimentos')).toBeVisible();

    // 2) Todas as gavetas aparecem e começam fechadas
    const secoes = await totais(page);
    for (const { chave, total } of secoes) {
      const gaveta = page.getByTestId(`gaveta-${chave}`);
      await expect(gaveta).toBeVisible();
      await expect(gaveta).toContainText(`(${total})`);
      await expect(gaveta).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId(`carteira-${chave}`)).toHaveCount(0);
      await expect(page.getByTestId(`gaveta-painel-${chave}`)).toHaveCount(0);
    }
    await print(page, '312-fiscal1-minhas-atividades-gavetas-fechadas');

    const comItens = secoes.find((s) => s.total > 0);
    expect(comItens, 'a carteira da Ana tem pendências no seed').toBeTruthy();
    const chave = comItens!.chave;
    const gaveta = page.getByTestId(`gaveta-${chave}`);
    const painel = page.getByTestId(`gaveta-painel-${chave}`);
    // Fechada, o painel não existe na página; o aria-controls só aponta para ele com a gaveta aberta
    await expect(gaveta).not.toHaveAttribute('aria-controls', /./);

    // Clique abre: itens e "Ver todas…" dentro da gaveta
    await gaveta.click();
    await expect(gaveta).toHaveAttribute('aria-expanded', 'true');
    await expect(gaveta).toHaveAttribute('aria-controls', `gaveta-painel-${chave}`);
    await expect(painel).toBeVisible();
    await expect(page.getByTestId(`carteira-${chave}`).locator('li')).toHaveCount(Math.min(comItens!.total, 8));
    await expect(painel.getByRole('link', { name: /^Ver / })).toBeVisible();
    await print(page, '313-fiscal1-minhas-atividades-gaveta-aberta');

    // Clique de novo fecha
    await gaveta.click();
    await expect(gaveta).toHaveAttribute('aria-expanded', 'false');
    await expect(painel).toHaveCount(0);

    // Teclado: Enter abre, Espaço fecha
    await gaveta.focus();
    await page.keyboard.press('Enter');
    await expect(gaveta).toHaveAttribute('aria-expanded', 'true');
    await expect(painel).toBeVisible();
    await page.keyboard.press('Space');
    await expect(gaveta).toHaveAttribute('aria-expanded', 'false');
    await expect(painel).toHaveCount(0);

    // 3) Aberta, continua aberta depois de recarregar (guardado no navegador)
    await gaveta.click();
    await expect(gaveta).toHaveAttribute('aria-expanded', 'true');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Minhas atividades', exact: true })).toBeVisible();
    await expect(gaveta).toHaveAttribute('aria-expanded', 'true');
    await expect(painel).toBeVisible();
    await expect(page.getByTestId(`carteira-${chave}`).locator('li').first()).toBeVisible();
    await print(page, '314-fiscal1-minhas-atividades-gaveta-guardada');

    // 4) Gaveta vazia: mostra "(0)" e não abre
    const vazia = secoes.find((s) => s.total === 0);
    if (!vazia) {
      test.info().annotations.push({ type: 'aviso', description: 'Nenhuma seção vazia na carteira da Ana neste momento: o caso "(0)" não foi conferido.' });
      return;
    }
    const gavetaVazia = page.getByTestId(`gaveta-${vazia.chave}`);
    await expect(gavetaVazia).toContainText('(0)');
    await expect(gavetaVazia).toHaveAttribute('aria-disabled', 'true');
    // aria-disabled faz o Playwright considerar o botão desabilitado: o clique é forçado para provar que não abre
    await gavetaVazia.click({ force: true });
    await expect(gavetaVazia).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId(`gaveta-painel-${vazia.chave}`)).toHaveCount(0);
  });

  test('linha da empresa: CNPJ · regime embaixo do nome e etiquetas ao lado; no celular, tudo empilhado e sem rolagem lateral (D328)', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/minha-carteira');
    const linha = page.getByTestId('linha-empresa').first();
    await expect(linha).toBeVisible();
    const caixa = async (id: string) => (await linha.getByTestId(id).boundingBox())!;

    // Computador: o CNPJ embaixo do nome; a situação e o vencimento nas colunas ao lado
    let [nome, cnpj, situacao, vencimento] = [await caixa('nome-empresa'), await caixa('cnpj-empresa-painel'), await caixa('resumo-empresa'), await caixa('vencimento-empresa')];
    expect(cnpj.y).toBeGreaterThanOrEqual(nome.y + nome.height - 1);
    expect(situacao.x).toBeGreaterThanOrEqual(nome.x + nome.width);
    expect(vencimento.x).toBeGreaterThanOrEqual(situacao.x + situacao.width);
    expect(situacao.y, 'a situação fica na mesma linha da empresa').toBeLessThan(cnpj.y + cnpj.height);

    // Celular estreito: a situação desce para baixo do CNPJ, e a tela não rola para o lado
    await page.setViewportSize({ width: 360, height: 800 });
    await expect(linha).toBeVisible();
    [nome, cnpj, situacao, vencimento] = [await caixa('nome-empresa'), await caixa('cnpj-empresa-painel'), await caixa('resumo-empresa'), await caixa('vencimento-empresa')];
    expect(cnpj.y).toBeGreaterThanOrEqual(nome.y + nome.height - 1);
    expect(situacao.y).toBeGreaterThanOrEqual(cnpj.y + cnpj.height - 1);
    expect(vencimento.y).toBeGreaterThanOrEqual(situacao.y + situacao.height - 1);
    expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true);
  });
});
