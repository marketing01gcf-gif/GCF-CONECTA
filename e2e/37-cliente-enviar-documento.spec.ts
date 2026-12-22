import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { apiComo, entrar } from './apoio';
import { semRolagemLateral } from './apoioPerfis';

/**
 * D295 e D524 — o envio do cliente (dados SINTÉTICOS do seed), no celular (390 px):
 *  a) a barra tem 4 itens da mesma largura, sem "Enviar", nos dois temas;
 *  b) "Enviar outro documento" (Meus envios) manda o arquivo para a competência do seletor, não para a mais recente;
 *  c) "Enviar agora" (rotinas e rotina) e os prazos (Calendário) levam ao pedido, no Início, de qualquer competência;
 *  d) empresa com os pedidos pelo portal desligados (Construtora Lençóis): o endereço antigo abre o Início, sem erro.
 */
const CELULAR = { width: 390, height: 844 };
const TITULO_PEDIDO = 'Extrato de outubro (teste D295)';
const ANTERIOR = '2026-10'; // competência anterior à mais recente do seed (2026-11)
const SEM_PEDIDO = '2026-09';

async function empresaDaSessao(ctx: APIRequestContext, inicioDoNome: string) {
  const me = (await (await ctx.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const empresa = me.empresas.find((e) => e.razaoSocial.startsWith(inicioDoNome));
  expect(empresa, `${inicioDoNome} na sessão`).toBeTruthy();
  return empresa!.id;
}

const itensDaBarra = (page: Page) => page.getByTestId('barra-inferior').locator('[data-testid^="barra-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));

test.describe.serial('Cliente: envio de documentos (D295, D524)', () => {
  for (const tema of ['escuro', 'claro'] as const) {
    test(`a) celular, tema ${tema}: barra com 4 itens iguais, sem "Enviar"`, async ({ page }) => {
      await page.setViewportSize(CELULAR);
      await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
      await entrar(page, 'responsavel@alfa.local');
      const alfaId = await empresaDaSessao(page.request, 'Empresa Alfa');
      const barra = page.getByTestId('barra-inferior');
      await page.goto(`/empresas/${alfaId}`);
      await expect(page.locator('html')).toHaveAttribute('data-tema', tema);
      await expect.poll(() => itensDaBarra(page)).toEqual(['barra-inicio', 'barra-documentos', 'barra-calendario', 'barra-menu']);
      await expect(barra).not.toContainText('Enviar');
      const caixas = await barra.locator('li').evaluateAll((els) => els.map((e) => ({ l: e.getBoundingClientRect().width, y: e.getBoundingClientRect().top })));
      expect(Math.max(...caixas.map((c) => c.l)) - Math.min(...caixas.map((c) => c.l))).toBeLessThanOrEqual(1);
      expect(new Set(caixas.map((c) => Math.round(c.y))).size).toBe(1);
      await semRolagemLateral(page, 'Início');
    });
  }

  test('b) "Enviar outro documento" fica na competência do seletor', async ({ page }) => {
    await page.setViewportSize(CELULAR);
    await entrar(page, 'responsavel@alfa.local');
    const alfaId = await empresaDaSessao(page.request, 'Empresa Alfa');
    await page.goto(`/empresas/${alfaId}/envios?competencia=${SEM_PEDIDO}`);
    await page.getByRole('button', { name: 'Enviar outro documento' }).click();
    const modal = page.getByRole('dialog', { name: 'Enviar outro documento' });
    await expect(modal.getByTestId('competencia-do-envio')).toHaveText('Competência 09/2026');
    await modal.getByLabel('Do que se trata?').fill('Nota de setembro (teste D295)');
    await modal.locator('input[type="file"]').setInputFiles({ name: 'nota-setembro-d295.pdf', mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n%${Date.now()}`) });
    await modal.getByRole('button', { name: 'Enviar', exact: true }).click();
    await page.getByRole('dialog', { name: 'Confirmar envio' }).getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page.getByText('Documento enviado. A equipe fiscal vai analisar.')).toBeVisible();

    const temOArquivo = async (competencia: string) => {
      const r = (await (await page.request.get(`/api/cliente/empresas/${alfaId}/documentos?competencia=${competencia}`)).json()) as { historico: { nome: string }[] };
      return r.historico.some((a) => a.nome === 'nota-setembro-d295.pdf');
    };
    expect(await temOArquivo(SEM_PEDIDO)).toBe(true);
    expect(await temOArquivo('2026-11')).toBe(false);
  });

  test('c) "Enviar agora" e os prazos levam ao pedido, no Início, também de outra competência', async ({ page }) => {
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
    const noPedido = async () => {
      await expect(page).toHaveURL(new RegExp(`/empresas/${alfaId}#documentos-pedidos$`));
      const pedido = page.getByTestId('pedido-escritorio').filter({ hasText: TITULO_PEDIDO });
      await expect(pedido).toContainText('10/2026');
      await expect(pedido.getByTestId('anexar-documento')).toBeVisible();
    };

    await page.goto(`/empresas/${alfaId}/rotinas?competencia=${ANTERIOR}`);
    await page.getByRole('button', { name: 'Enviar agora' }).click();
    await noPedido();
    await page.goto(`/empresas/${alfaId}/rotinas/${rotina!.id}`);
    await page.getByRole('button', { name: 'Enviar agora' }).click();
    await noPedido();

    // Prazo do pedido, no Calendário: em "Próximos prazos" (pelo cartão do Início) e no dia
    await page.getByTestId('inicio-cartao-prazos').click();
    await page.getByTestId('prazo-cliente').filter({ hasText: TITULO_PEDIDO }).click();
    await noPedido();
    await page.getByTestId('barra-calendario').click();
    await page.getByTestId('dia-calendario').first().waitFor();
    for (const dia of await page.getByTestId('dia-calendario').all()) {
      await dia.click();
      if (await page.getByTestId('evento-dia-completo').filter({ hasText: TITULO_PEDIDO }).count()) break;
      await page.keyboard.press('Escape');
    }
    await page.getByTestId('evento-dia-completo').filter({ hasText: TITULO_PEDIDO }).click();
    await noPedido();
  });

  test('d) pedidos pelo portal desligados (Construtora Lençóis): o endereço antigo do "Enviar" abre o Início, sem erro', async ({ page }) => {
    await page.setViewportSize(CELULAR);
    await entrar(page, 'cliente4@cliente.local');
    const id = await empresaDaSessao(page.request, 'Construtora Lençóis');
    await page.goto(`/empresas/${id}/documentos?aba=pedidos&enviar=1`);
    await expect(page).toHaveURL(new RegExp(`/empresas/${id}#documentos-pedidos$`));
    await expect(page.getByTestId('documentos-pedidos')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await semRolagemLateral(page, 'Início da Construtora Lençóis');
  });
});
