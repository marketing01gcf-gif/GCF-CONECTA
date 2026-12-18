import { expect, test, type Page } from '@playwright/test';
import { abrirFichaEmpresa, entrar, print } from './apoio';

/**
 * Ajustes de 10/12 — item 4 (D263–D265): "Pedir documentos ao cliente pelo portal" no cadastro da empresa
 * (dados SINTÉTICOS do seed).
 * - Farmácia São Francisco (cliente5): o Administrador desliga e aplica nas rotinas em aberto (D353: só ele aplica; a Gestora
 *   desliga, mas a mudança vale para as próximas competências).
 * - Construtora Lençóis (cliente4): vem desligada no seed (no fim, aplicada às rotinas em aberto).
 * Desligada: o cliente não vê "Enviar documentos" nem pedidos; a equipe vê "recebido fora do portal".
 */

type RotinaCliente = { etapaCliente: { etapa: string } };

async function etapasDoCliente(page: Page) {
  const eu = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string }[] };
  const empresaId = eu.empresas[0].id;
  const painel = (await (await page.request.get(`/api/cliente/empresas/${empresaId}/dashboard`)).json()) as { rotinas: RotinaCliente[] };
  const central = (await (await page.request.get(`/api/cliente/empresas/${empresaId}/documentos`)).json()) as { solicitacoes: { status: string }[] };
  return { empresaId, etapas: painel.rotinas.map((r) => r.etapaCliente.etapa), pedidosPendentes: central.solicitacoes.filter((s) => s.status === 'PENDENTE' || s.status === 'COMPLEMENTO_SOLICITADO').length };
}

test.describe.serial('Pedir documentos ao cliente pelo portal (liga/desliga)', () => {
  test('D353 — a Gestora edita o cadastro, mas não vê "Aplicar nas rotinas em aberto"', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await abrirFichaEmpresa(page, 'Farmácia', 'Farmácia São Francisco Ltda');
    await page.getByRole('button', { name: 'Editar' }).first().click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Pedir documentos ao cliente pelo portal').uncheck();
    await expect(modal.getByTestId('pergunta-rotinas-abertas')).toHaveCount(0);
    await expect(modal.getByTestId('aplicar-so-administrador')).toContainText('Aplicar nas rotinas em aberto é com o Administrador');
    await expect(modal.getByRole('button', { name: 'Salvar' })).toBeEnabled();
    await print(page, '425-gestora-sem-aplicar-rotinas-abertas');
    // Fecha sem salvar: quem desliga e aplica, no próximo passo, é o Administrador
    await modal.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('Administrador desliga na edição da empresa: a tela pergunta se aplica às rotinas em aberto', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await abrirFichaEmpresa(page, 'Farmácia', 'Farmácia São Francisco Ltda');
    await page.getByRole('button', { name: 'Editar' }).first().click();
    const modal = page.getByRole('dialog');
    const opcao = modal.getByLabel('Pedir documentos ao cliente pelo portal');
    await expect(opcao).toBeChecked();
    await expect(modal.getByTestId('pergunta-rotinas-abertas')).toHaveCount(0);
    await opcao.uncheck();
    // A pergunta aparece e o "Salvar" só libera depois da resposta
    const pergunta = modal.getByTestId('pergunta-rotinas-abertas');
    await expect(pergunta).toContainText('A mudança vale para as próximas competências');
    await expect(modal.getByRole('button', { name: 'Salvar' })).toBeDisabled();
    await pergunta.getByLabel(/Aplicar também nelas/).check();
    await print(page, '301-empresa-pedir-documentos-pergunta');
    await modal.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText(/ficaram como "recebido fora do portal"|Nenhuma rotina em aberto precisou de ajuste/)).toBeVisible();
    await expect(page.getByText('Documentos fora do portal')).toBeVisible();
    await print(page, '302-ficha-documentos-fora-do-portal');
  });

  test('cliente da empresa desligada: sem "Enviar documentos" e sem pedidos pendentes', async ({ page }) => {
    await entrar(page, 'cliente5@cliente.local');
    const { empresaId, etapas, pedidosPendentes } = await etapasDoCliente(page);
    expect(etapas.length).toBeGreaterThan(0);
    expect(etapas).not.toContain('ENVIAR_DOCUMENTOS');
    expect(pedidosPendentes).toBe(0);
    await page.goto(`/empresas/${empresaId}`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar agora' })).toHaveCount(0);
    // D400: o passo de cada rotina fica na lista de Rotinas
    await page.goto(`/empresas/${empresaId}/rotinas`);
    await expect(page.getByTestId('rotina-cliente').getByText('Escritório trabalhando').first()).toBeVisible();
    await print(page, '303-cliente-sem-enviar-documentos');
  });

  test('empresa que já vem desligada no seed: o cliente vai direto para "Escritório trabalhando"; a equipe vê "recebido fora do portal"', async ({ page }) => {
    await entrar(page, 'cliente4@cliente.local');
    const { etapas, pedidosPendentes } = await etapasDoCliente(page);
    expect(etapas).not.toContain('ENVIAR_DOCUMENTOS');
    expect(pedidosPendentes).toBe(0);

    await page.context().clearCookies();
    await entrar(page, 'gestor@gcf.local');
    const empresas = (await (await page.request.get('/api/interno/empresas?busca=Construtora%20Len%C3%A7%C3%B3is')).json()) as { itens: { cnpj: string; pedirDocumentosPortal: boolean }[] };
    expect(empresas.itens[0].pedirDocumentosPortal).toBe(false);
    const painel = (await (await page.request.get(`/api/interno/painel?competencia=2026-11&busca=${empresas.itens[0].cnpj}&porPagina=20`)).json()) as { itens: { id: string }[] };
    let comDocumento: string | null = null;
    for (const r of painel.itens) {
      const det = (await (await page.request.get(`/api/interno/rotinas/${r.id}`)).json()) as { solicitacoes: { recebidoForaPortal: boolean }[] };
      if (det.solicitacoes.some((s) => s.recebidoForaPortal)) {
        comDocumento = r.id;
        break;
      }
    }
    expect(comDocumento, 'uma rotina da Construtora Lençóis com documento recebido fora do portal').toBeTruthy();
    await page.goto(`/interno/rotinas/${comDocumento}`);
    await expect(page.getByTestId('recebido-fora-do-portal').first()).toBeVisible();
    await print(page, '304-rotina-documento-recebido-fora-do-portal');
  });
});
