import { expect, test, type Page } from '@playwright/test';
import { abrirVerMais, caixaDeBusca, entrar, print } from './apoio';

/**
 * Ajustes de 10/12 — item 5 (D266–D268): Painel de apuração com filtros escondíveis e sem repetição
 * (dados SINTÉTICOS do seed).
 * - "Filtros" (com a quantidade em uso) mostra e esconde o painel; começa escondido; a escolha fica no navegador.
 *   Na gestão (D301) o botão é "Mais filtros": Responsável e Rotina ficam à vista e a quantidade conta só o que está dentro.
 * - Saíram as repetições: filtro "Status" (= cartões), "Novos arquivos", "Aguardando cliente" e "Pronto para envio"
 *   (= cartões) e a opção "Todas" de atrasadas (= cartão "Atrasadas").
 * - Links antigos com esses filtros na URL continuam funcionando e aparecem em "Filtros em uso".
 */

async function painelApi(page: Page, extra: string) {
  return (await (await page.request.get(`/api/interno/painel?competencia=2026-11&porPagina=200&${extra}`)).json()) as { total: number };
}

test.describe.serial('Painel: filtros escondíveis e sem repetição', () => {
  test('o painel de filtros começa escondido; "Filtros" mostra e esconde, e a escolha fica salva', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11');
    const botao = page.getByTestId('botao-filtros');
    const painel = page.getByTestId('painel-filtros');
    await expect(botao).toBeVisible();
    await expect(botao).toHaveAttribute('aria-expanded', 'false');
    await expect(painel).toBeHidden();
    // A busca fica sempre à mostra
    await expect(caixaDeBusca(page)).toBeVisible();
    await print(page, '305-painel-filtros-escondidos');

    await botao.click();
    await expect(painel).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('painel-filtros')).toBeVisible();
    await expect(page.getByTestId('botao-filtros')).toHaveAttribute('aria-expanded', 'true');

    // Sem as repetições: nada de "Status", "Novos arquivos", "Aguardando cliente", "Pronto para envio" nem "Todas" em atrasadas
    await expect(painel.getByLabel('Status', { exact: true })).toHaveCount(0);
    for (const rotulo of ['Novos arquivos', 'Aguardando cliente', 'Pronto para envio']) await expect(painel.getByRole('checkbox', { name: rotulo, exact: true })).toHaveCount(0);
    const atrasadas = painel.getByLabel('Atrasadas por');
    await expect(atrasadas.locator('option')).toHaveText(['Atrasadas: qualquer motivo', 'Atrasadas por documentação do cliente', 'Atrasadas internamente']);
    // Os cartões cobrem cada status: 6 à vista e os outros em "Ver mais situações" (D301)
    const cartoes = page.getByTestId('cartoes-painel');
    await expect(cartoes.locator('button[aria-pressed]')).toHaveCount(6);
    await abrirVerMais(page, 'situacoes');
    for (const rotulo of ['Docs pendentes', 'Novos arquivos', 'Docs em análise', 'Em apuração', 'Programadas', 'Prontos para envio', 'Guia disponível', 'Recebimento confirmado', 'Atrasadas']) await expect(cartoes.getByRole('button', { name: new RegExp(rotulo) }).first()).toBeVisible();
    await print(page, '306-painel-filtros-abertos');

    await page.getByTestId('botao-filtros').click();
    await page.reload();
    await expect(page.getByTestId('painel-filtros')).toBeHidden();
  });

  test('cartão vira filtro em uso e sai pelo ✕; o botão "Mais filtros" conta só os filtros de dentro dele', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11');
    await page.getByTestId('cartoes-painel').getByRole('button', { name: /Docs pendentes/ }).click();
    await expect(page).toHaveURL(/status=AGUARDANDO_CLIENTE/);
    const emUso = page.getByTestId('filtros-em-uso');
    await expect(emUso.getByTestId('filtro-em-uso')).toHaveText(['Aguardando cliente']);
    // O cartão está à vista: não entra na contagem do botão; um filtro de dentro dele entra
    await expect(page.getByTestId('filtros-em-uso-contagem')).toHaveCount(0);
    await page.goto('/interno/painel?competencia=2026-11&status=AGUARDANDO_CLIENTE&documentoNaoLocalizado=true');
    await expect(page.getByTestId('filtros-em-uso-contagem')).toHaveText('1');
    await emUso.getByRole('button', { name: 'Remover filtro: Documento não localizado' }).click();
    await expect(page.getByTestId('filtros-em-uso-contagem')).toHaveCount(0);
    await emUso.getByRole('button', { name: 'Remover filtro: Aguardando cliente' }).click();
    await expect(page).not.toHaveURL(/status=/);
    await expect(page.getByTestId('filtros-em-uso')).toHaveCount(0);
  });

  test('links antigos continuam funcionando: ?aguardandoCliente, ?atrasadas=CLIENTE e ?status=RECEBIMENTO_CONFIRMADO', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    // Aguardando cliente (checkbox que saiu): mesmo resultado do cartão "Docs pendentes"
    await page.goto('/interno/painel?competencia=2026-11&aguardandoCliente=true&agrupar=');
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Aguardando cliente']);
    await expect(page.getByTestId('cartoes-painel').getByRole('button', { name: /Docs pendentes/ })).toHaveAttribute('aria-pressed', 'true');
    const porLinkAntigo = await painelApi(page, 'aguardandoCliente=true');
    const peloCartao = await painelApi(page, 'status=AGUARDANDO_CLIENTE');
    expect(porLinkAntigo.total).toBe(peloCartao.total);
    await print(page, '307-painel-link-antigo-aguardando-cliente');

    // Atrasadas por documentação do cliente: aparece em uso e no seletor do painel
    await page.goto('/interno/painel?competencia=2026-11&atrasadas=CLIENTE');
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Atrasadas por documentação do cliente']);
    await page.getByTestId('botao-filtros').click();
    await expect(page.getByTestId('painel-filtros').getByLabel('Atrasadas por')).toHaveValue('CLIENTE');

    // Status sem filtro próprio no painel: o cartão "Recebimento confirmado" (D357) fica marcado
    await page.goto('/interno/painel?competencia=2026-11&status=RECEBIMENTO_CONFIRMADO');
    await expect(page.getByTestId('cartoes-painel').getByRole('button', { name: /^Recebimento confirmado/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Recebimento confirmado']);
    await page.getByTestId('limpar-filtros').click();
    await expect(page.getByTestId('filtros-em-uso')).toHaveCount(0);
  });
});
