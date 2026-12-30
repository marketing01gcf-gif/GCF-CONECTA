import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';

/**
 * D400 a D402 e D524 — Início do cliente: 4 cartões que abrem as listas completas, e o número de cada cartão é o tamanho da
 * lista que ele abre, para todos os perfis. "Confirmar recebimento" só depois de abrir a guia.
 */
const CELULAR = { width: 390, height: 844 };
const COMPUTADOR = { width: 1366, height: 900 };

const numero = async (page: Page, cartao: string) => Number(await page.getByTestId(`inicio-cartao-${cartao}`).getByTestId('valor-contador').innerText());
const sobraLateral = (page: Page) => page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');

async function empresas(page: Page) {
  return ((await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] }).empresas;
}

async function abrirInicio(page: Page, empresaId: string, competencia?: string) {
  await page.goto(`/empresas/${empresaId}${competencia ? `?competencia=${competencia}` : ''}`);
  await expect(page.getByTestId('inicio-cartoes')).toBeVisible();
}

for (const { email, guias } of [
  { email: 'responsavel@alfa.local', guias: true },
  { email: 'financeiro@alfa.local', guias: true },
  { email: 'administrativo@alfa.local', guias: false },
]) {
  test(`D400: o número de cada cartão é o tamanho da lista que ele abre — ${email}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(COMPUTADOR);
    await entrar(page, email);
    const alfa = (await empresas(page)).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;

    for (const competencia of ['2026-11', '2026-10']) {
      for (const cartao of ['em-dia']) {
        await abrirInicio(page, alfa, competencia);
        const n = await numero(page, cartao);
        await page.getByTestId(`inicio-cartao-${cartao}`).click();
        await expect(page).toHaveURL(new RegExp(`/rotinas\\?competencia=${competencia}&filtro=${cartao}$`));
        await expect(page.getByTestId('rotinas-cliente-titulo')).toContainText(`(${n})`);
        await expect(page.getByTestId('rotina-cliente')).toHaveCount(n);
      }
    }

    // D524: os documentos para enviar, de todos os meses, no próprio Início (o Financeiro não vê pedidos)
    await abrirInicio(page, alfa);
    if (email.startsWith('financeiro')) await expect(page.getByTestId('documentos-pedidos')).toHaveCount(0);
    else {
      // D525: o número está no aviso, e tocar nele abre a lista
      const aviso = page.getByTestId('aviso-documentos-pendentes');
      const enviar = Number((await aviso.innerText()).match(/\d+/)![0]);
      await aviso.click();
      await expect(page.getByTestId('pedido-escritorio')).toHaveCount(enviar);
    }

    await abrirInicio(page, alfa);
    const prazos = await numero(page, 'prazos');
    await page.getByTestId('inicio-cartao-prazos').click();
    await expect(page.getByTestId('prazo-cliente')).toHaveCount(prazos);
    await expect(page.getByTestId('proximos-prazos')).toBeInViewport();

    await abrirInicio(page, alfa);
    if (!guias) {
      await expect(page.getByTestId('inicio-cartao-guias')).toHaveCount(0);
      return;
    }
    const aPagar = await numero(page, 'guias');
    await page.getByTestId('inicio-cartao-guias').click();
    await expect(page.getByTestId('guia-pendente')).toHaveCount(aPagar);
    // De uma lista para a outra, sem sair da aba
    await page.getByTestId('guias-da-competencia').click();
    await expect(page.getByTestId('disponibilizados')).toBeVisible();
    await expect(page).not.toHaveURL(/filtro=/);
    await page.getByTestId('guias-so-para-pagar').click();
    await expect(page.getByTestId('guia-pendente')).toHaveCount(aPagar);
  });
}

test('D400: no celular, a tela Rotinas abre pelo Início e o filtro é uma lista de escolha', async ({ page }) => {
  await page.setViewportSize(CELULAR);
  await entrar(page, 'responsavel@alfa.local');
  const alfa = (await empresas(page)).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
  await abrirInicio(page, alfa);
  expect(await sobraLateral(page)).toBeLessThanOrEqual(0);
  await print(page, '483-cliente-inicio-390');

  await page.getByTestId('inicio-ver-todos').click();
  await expect(page.getByTestId('filtro-rotinas-celular')).toHaveValue('todas');
  await page.getByTestId('filtro-rotinas-celular').selectOption('depende');
  await expect(page.getByTestId('rotina-cliente').first()).toBeVisible();
  await expect(page.getByTestId('barra-inicio')).toHaveAttribute('aria-current', 'page');
  expect(await sobraLateral(page)).toBeLessThanOrEqual(0);
  await print(page, '484-cliente-rotinas-depende-390');
  await page.getByTestId('filtro-rotinas-celular').selectOption('em-dia');
  await expect(page).toHaveURL(/filtro=em-dia/);

  // O filtro não cria histórico: "voltar" leva de volta ao Início
  await page.goBack();
  await expect(page.getByTestId('inicio-cartoes')).toBeVisible();
});

test('D402: com a guia fechada não há "Confirmar recebimento"; depois de aberta, há — e o Início leva a ela', async ({ page }) => {
  test.setTimeout(120_000);
  // Um cliente do seed com guia disponível, ainda não aberta, que depende dele
  interface Rotina { id: string; dependeDoCliente: boolean; podeConfirmar: boolean; etapaCliente: { acao: string | null } }
  let alvo: { email: string; empresa: string; competencia: string; rotina: Rotina } | null = null;
  for (let i = 1; i <= 12 && !alvo; i++) {
    const email = `cliente${i}@cliente.local`;
    const api = await apiComo(email);
    const { empresas: lista } = (await (await api.get('/api/auth/me')).json()) as { empresas: { id: string }[] };
    for (const e of lista) {
      const { competencias } = (await (await api.get(`/api/cliente/empresas/${e.id}/dashboard`)).json()) as { competencias: { chave: string }[] };
      for (const { chave } of competencias) {
        const { rotinas } = (await (await api.get(`/api/cliente/empresas/${e.id}/dashboard?competencia=${chave}`)).json()) as { rotinas: Rotina[] };
        const dependentes = rotinas.filter((r) => r.dependeDoCliente);
        const rotina = dependentes.find((r) => r.etapaCliente.acao === 'BAIXAR' && !r.podeConfirmar);
        if (rotina && dependentes.length <= 3) alvo ??= { email, empresa: e.id, competencia: chave, rotina };
      }
    }
    await api.dispose();
  }
  expect(alvo, 'o seed deve ter uma guia disponível ainda não aberta').toBeTruthy();

  await page.setViewportSize(CELULAR);
  await entrar(page, alvo!.email);
  await abrirInicio(page, alvo!.empresa, alvo!.competencia);
  await page.getByTestId('inicio-cartao-confirmar').click();
  const item = page.getByTestId('rotina-cliente').filter({ has: page.locator(`a[href$="/rotinas/${alvo!.rotina.id}"]`) });
  await expect(item.getByRole('button', { name: 'Confirmar recebimento' })).toHaveCount(0);
  await print(page, '485-cliente-inicio-ver-guia-390');
  await item.getByRole('link', { name: 'Ver detalhes' }).click();
  await expect(page).toHaveURL(new RegExp(`/rotinas/${alvo!.rotina.id}$`));

  // Abre cada arquivo (o servidor registra a abertura) e volta ao Início
  const { entregas } = (await (await page.request.get(`/api/cliente/empresas/${alvo!.empresa}/rotinas/${alvo!.rotina.id}`)).json()) as { entregas: { arquivos: { id: string }[] }[] };
  for (const a of entregas.flatMap((e) => e.arquivos)) await page.request.get(`/api/cliente/empresas/${alvo!.empresa}/arquivos/${a.id}?inline=true`);
  await abrirInicio(page, alvo!.empresa, alvo!.competencia);
  await page.getByTestId('inicio-cartao-confirmar').click();
  await item.getByRole('button', { name: 'Confirmar recebimento' }).click();
  await expect(page.getByText('Recebimento confirmado. Obrigado!')).toBeVisible();
  await expect(item.getByRole('button', { name: 'Confirmar recebimento' })).toHaveCount(0);
});

test('D400: endereço de outra empresa não abre o Início nem as rotinas dela', async ({ page }) => {
  await entrar(page, 'responsavel@alfa.local');
  const minhas = (await empresas(page)).map((e) => e.id);
  const outroCliente = await apiComo('cliente7@cliente.local');
  const { empresas: dele } = (await (await outroCliente.get('/api/auth/me')).json()) as { empresas: { id: string }[] };
  await outroCliente.dispose();
  const alheia = dele.find((e) => !minhas.includes(e.id))!.id;
  for (const tela of ['', '/rotinas?filtro=depende']) {
    await page.goto(`/empresas/${alheia}${tela}`);
    await expect(page.getByText('Empresa não encontrada')).toBeVisible();
    await expect(page.getByTestId('rotina-cliente')).toHaveCount(0);
  }
  expect((await page.request.get(`/api/cliente/empresas/${alheia}/dashboard`)).status()).toBe(404);
});

test('D566: "Confirmar recebimento" é o 4º cartão, ao lado de "Em dia"; a faixa solta saiu', async ({ page }) => {
  await page.setViewportSize(COMPUTADOR);
  await entrar(page, 'responsavel@alfa.local');
  const alfa = (await empresas(page)).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
  await abrirInicio(page, alfa, '2026-11');

  const cartoes = page.getByTestId('inicio-cartoes').locator('a[data-testid^="inicio-cartao-"]');
  const linhas = async () => new Set((await Promise.all((await cartoes.all()).map((c) => c.boundingBox()))).map((c) => Math.round(c!.y))).size;
  await expect(cartoes).toHaveCount(4);
  await expect(cartoes.nth(2)).toHaveAttribute('data-testid', 'inicio-cartao-em-dia');
  await expect(cartoes.nth(3)).toHaveAttribute('data-testid', 'inicio-cartao-confirmar');
  await expect(cartoes.nth(3)).toContainText('Confirmar recebimento');
  await expect(page.getByTestId('inicio-confirmar')).toHaveCount(0);
  await expect(page.getByText(/Confirme que recebeu/)).toHaveCount(0);
  // No computador, os quatro na mesma linha
  expect(await linhas()).toBe(1);
  await print(page, '632-cliente-inicio-cartao-confirmar');

  // O número é o da lista que o cartão abre: a mesma tela de antes
  const n = await numero(page, 'confirmar');
  const esperado = ((await (await page.request.get(`/api/cliente/empresas/${alfa}/dashboard?competencia=2026-11`)).json()) as { rotinas: { dependeDoCliente: boolean; etapaCliente: { etapa: string } }[] }).rotinas.filter(
    (r) => r.dependeDoCliente && r.etapaCliente.etapa === 'GUIA_DISPONIVEL',
  ).length;
  expect(n).toBe(esperado);

  // No celular, dois por linha, sem buraco e sem rolagem lateral
  await page.setViewportSize(CELULAR);
  await abrirInicio(page, alfa, '2026-11');
  await expect(cartoes).toHaveCount(4);
  expect(await linhas()).toBe(2);
  expect(await sobraLateral(page)).toBeLessThanOrEqual(0);
  expect((await cartoes.nth(3).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await print(page, '633-cliente-inicio-cartao-confirmar-390');
  await cartoes.nth(3).click();
  await expect(page).toHaveURL(/competencia=2026-11&filtro=GUIA_DISPONIVEL$/);
});
