import { expect, test, type Page } from '@playwright/test';
import { pdfDemo } from '../prisma/seed-util';
import { apiComo, entrar, print } from './apoio';
import { esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D524 — cliente: o Início tem o resumo e os documentos pedidos pela equipe, com o botão de anexar; Documentos tem só pagar
 * guias e ver o que a equipe enviou; o que o cliente já mandou fica em Meus envios. Dados SINTÉTICOS. Prints 541 a 547.
 */
const RESPONSAVEL = 'responsavel@alfa.local';
const pdf = { name: 'documento-85.pdf', mimeType: 'application/pdf', buffer: pdfDemo('Roteiro 85', ['Roteiro 85']) };

async function alfa(page: Page) {
  const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  return me.empresas.find((e) => e.razaoSocial.includes('Alfa'))!.id;
}
/** D525: com muitos pedidos, o número está no aviso */
const paraEnviar = async (page: Page) => Number((await page.getByTestId('aviso-documentos-pendentes').innerText()).match(/\d+/)![0]);

test.describe.serial('D524 — Início com os pedidos e Documentos só com guias e envios da equipe', () => {
  test('Início: com muitos pedidos, só o aviso; tocar nele abre a lista, com o mesmo número; anexar tira o pedido da lista', async ({ page }) => {
    await entrar(page, RESPONSAVEL);
    const id = await alfa(page);
    // Garante um pedido para enviar, criado pela equipe
    const admin = await apiComo('admin@gcf.local');
    const { itens } = (await (await admin.get('/api/interno/painel?competencia=2026-11&busca=Empresa Alfa&porPagina=50')).json()) as { itens: { id: string }[] };
    const { csrfToken } = (await (await admin.get('/api/auth/csrf')).json()) as { csrfToken: string };
    const tipos = (await (await admin.get('/api/interno/tipos-documento')).json()) as { id: string; nome: string; ativo: boolean }[];
    const tipo = tipos.find((x) => x.ativo && x.nome !== 'Outro documento')!;
    const r = await admin.post(`/api/interno/rotinas/${itens[0].id}/solicitacoes`, { headers: { 'X-CSRF-Token': csrfToken }, data: { tipoDocumentoId: tipo.id, titulo: 'Contrato do roteiro 85', prazo: '2026-12-18' } });
    expect(r.ok(), await r.text()).toBe(true);
    await admin.dispose();

    await page.goto(`/empresas/${id}`);
    await esperarTela(page);
    const bloco = page.getByTestId('documentos-pedidos');
    const total = await paraEnviar(page);
    expect(total).toBeGreaterThan(2);
    await expect(bloco.getByTestId('pedido-escritorio')).toHaveCount(0);
    await print(page, '541-cliente-inicio');
    await page.getByTestId('aviso-documentos-pendentes').click();
    await expect(bloco.getByTestId('pedido-escritorio')).toHaveCount(total);
    const pedido = bloco.getByTestId('pedido-escritorio').filter({ hasText: 'Contrato do roteiro 85' });
    await expect(pedido.getByTestId('prazo-pedido-cliente')).toContainText('18/12/2026');

    const escolha = page.waitForEvent('filechooser');
    await pedido.getByTestId('anexar-documento').click();
    await (await escolha).setFiles(pdf);
    // Isolamento: antes de enviar, confirma para qual empresa vai o documento
    const confirmar = page.getByRole('dialog');
    await expect(confirmar).toContainText('Alfa');
    await print(page, '542-cliente-confirmar-envio');
    await confirmar.locator('footer').getByRole('button').last().click();
    await expect(pedido).toHaveCount(0);
    await expect.poll(() => paraEnviar(page)).toBe(total - 1);

    // O enviado aparece em Meus envios
    await page.getByTestId('ver-meus-envios').click();
    await expect(page).toHaveURL(new RegExp(`/empresas/${id}/envios$`));
    // Abre no mês mais recente; outros roteiros podem abrir 01/2027 antes deste
    await page.getByRole('combobox', { name: 'Competência' }).selectOption({ label: '11/2026' });
    await expect(page.getByTestId('meu-envio').filter({ hasText: 'Contrato do roteiro 85' }).getByTestId('situacao-envio')).toHaveText('Em análise');
    await print(page, '543-cliente-meus-envios');
  });

  test('Documentos: abre em Pagar guias; a outra aba traz o que a equipe enviou; nada de pedidos', async ({ page }) => {
    await entrar(page, RESPONSAVEL);
    const id = await alfa(page);
    await page.goto(`/empresas/${id}/documentos`);
    await esperarTela(page);
    await expect(page.getByTestId('guias-so-para-pagar')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('guias-para-pagar')).toBeVisible();
    await print(page, '544-cliente-documentos-pagar-guias');
    await page.getByTestId('guias-da-competencia').click();
    await expect(page.getByTestId('disponibilizados')).toBeVisible();
    await expect(page.getByTestId('pedido-escritorio')).toHaveCount(0);
    await expect(page.getByTestId('meu-envio')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Anexar/ })).toHaveCount(0);
    await print(page, '545-cliente-documentos-enviados-pela-equipe');
  });

  test('endereços antigos (avisos e e-mails já enviados) levam à tela nova', async ({ page }) => {
    await entrar(page, RESPONSAVEL);
    const id = await alfa(page);
    const base = `/empresas/${id}`;
    for (const antigo of ['?aba=pedidos&competencia=2026-10', '?aba=pedidos&enviar=1', '?enviar=1', '#pedidos-escritorio']) {
      await page.goto(`${base}/documentos${antigo}`);
      await expect(page, antigo).toHaveURL(new RegExp(`${base}#documentos-pedidos$`));
      await expect(page.getByTestId('documentos-pedidos')).toBeVisible();
    }
    await page.goto(`${base}/documentos?aba=envios&competencia=todas`);
    await expect(page).toHaveURL(new RegExp(`${base}/envios\\?competencia=todas$`));
    await page.goto(`${base}/documentos?aba=guias`);
    await expect(page.getByTestId('disponibilizados')).toBeVisible();
  });

  test('celular: Início e Documentos cabem na tela, com o Anexar fácil de tocar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, RESPONSAVEL);
    const id = await alfa(page);
    await page.goto(`/empresas/${id}`);
    await esperarTela(page);
    await semRolagemLateral(page, 'Início do cliente 390');
    await print(page, '546-cliente-inicio-celular');
    await page.getByTestId('aviso-documentos-pendentes').click();
    expect((await page.getByTestId('anexar-documento').first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await semRolagemLateral(page, 'Pedidos abertos 390');
    await print(page, '548-cliente-pedidos-abertos-celular');
    await page.goto(`/empresas/${id}/documentos`);
    await esperarTela(page);
    await semRolagemLateral(page, 'Documentos do cliente 390');
    await print(page, '547-cliente-documentos-celular');
  });

  test('por perfil: o Financeiro não vê pedidos; o Administrativo envia pelo Início e não tem a tela Documentos', async ({ page }) => {
    await entrar(page, 'financeiro@alfa.local');
    const id = await alfa(page);
    await page.goto(`/empresas/${id}`);
    await esperarTela(page);
    await expect(page.getByTestId('documentos-pedidos')).toHaveCount(0);
    await expect(page.getByTestId('aviso-documentos-pendentes')).toHaveCount(0);
    await page.goto(`/empresas/${id}/documentos?aba=pedidos`);
    await expect(page.getByTestId('guias-para-pagar')).toBeVisible();
    await page.goto(`/empresas/${id}/envios`);
    await expect(page.getByText('Seu acesso não inclui os documentos enviados por esta empresa')).toBeVisible();

    await page.context().clearCookies();
    await entrar(page, 'administrativo@alfa.local');
    await page.goto(`/empresas/${id}`);
    await esperarTela(page);
    await expect(page.getByTestId('documentos-pedidos')).toBeVisible();
    await expect(page.getByTestId('menu-lateral').getByRole('link', { name: 'Documentos', exact: true })).toHaveCount(0);
    await page.goto(`/empresas/${id}/documentos`);
    await expect(page).toHaveURL(new RegExp(`/empresas/${id}#documentos-pedidos$`));
  });
});
