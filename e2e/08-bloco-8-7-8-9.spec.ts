import { expect, test, type Page } from '@playwright/test';
import { abrirVerMais, entrar, print } from './apoio';

/**
 * Roteiro de revisão do Bloco 8.7 + 8.9:
 * - nome oficial "GCF Conecta" (título da aba, telas públicas, menu, rodapé e termo de uso);
 * - vocabulário do documento (documento identificado/não localizado, "Vencido sem informação",
 *   guias vencidas sem informação de pagamento, alerta de preferência da empresa);
 * - módulos "Em breve" (Parcelamentos e Monitor de consistência), só para Administrador e Gestor.
 */

async function rotinaInterna(page: Page, competencia: string, empresa: string, codigo: string): Promise<string> {
  const r = await page.request.get(`/api/interno/painel?competencia=${competencia}&porPagina=200`);
  expect(r.ok()).toBeTruthy();
  const l = ((await r.json()).itens as { id: string; empresa: { razaoSocial: string }; rotina: { codigo: string } }[]).find((i) => i.empresa.razaoSocial.startsWith(empresa) && i.rotina.codigo === codigo);
  expect(l, `rotina ${codigo} da ${empresa} em ${competencia}`).toBeTruthy();
  return l!.id;
}

const menu = (page: Page) => page.getByRole('navigation', { name: 'Menu principal' });

test.describe.serial('Bloco 8.7 + 8.9 — GCF Conecta, vocabulário do documento e módulos "Em breve"', () => {
  test('telas públicas e termo de uso com o nome GCF Conecta', async ({ page }) => {
    await page.goto('/login');
    await expect(page).toHaveTitle('GCF Conecta');
    await expect(page.getByText('GCF Conecta', { exact: true })).toBeVisible();
    await expect(page.getByText('As rotinas fiscais da empresa em um só lugar.')).toBeVisible();
    await expect(page.getByText(/Portal de Acompanhamento Fiscal|Portal Fiscal/)).toHaveCount(0);
    await print(page, '100-login-gcf-conecta');

    await page.goto('/termos');
    await expect(page.getByText(/^O GCF Conecta é disponibilizado pelo Grupo Conceito Fiscal \(GCF\)/)).toBeVisible();
    await expect(page.getByText(/Portal de Acompanhamento Fiscal|Portal Fiscal/)).toHaveCount(0);
  });

  test('administrador: marca no menu, itens "Em breve" e as telas de Parcelamentos e Monitor de consistência', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await expect(page.getByRole('link', { name: 'GCF Conecta — início' }).filter({ visible: true })).toHaveCount(1);
    await expect(page.locator('footer')).toContainText('Termo de uso e privacidade');
    await expect(page).toHaveTitle(/GCF Conecta$/);

    // D299: os módulos que ainda não existem ficam recolhidos em "Em breve (N)"
    await expect(menu(page).getByRole('link', { name: /^Parcelamentos/ })).toHaveCount(0);
    await page.getByTestId('menu-principal').getByTestId('menu-em-breve').first().click();
    const parcelamentos = menu(page).getByRole('link', { name: /^Parcelamentos/ });
    const monitor = menu(page).getByRole('link', { name: /^Monitor de consistência/ });
    await expect(parcelamentos).toContainText('Em breve');
    await expect(monitor).toContainText('Em breve');

    await parcelamentos.click();
    await expect(page.getByRole('heading', { name: 'Parcelamentos', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/interno\/parcelamentos$/);
    const tela = page.getByTestId('tela-em-breve');
    await expect(tela).toContainText('O que este módulo vai fazer');
    await expect(tela).toContainText('Quando entra:');
    await expect(tela.locator('li')).toHaveCount(4);
    await print(page, '101-admin-parcelamentos-em-breve');

    await monitor.click();
    await expect(page.getByRole('heading', { name: 'Monitor de consistência', exact: true })).toBeVisible();
    await expect(page.getByTestId('tela-em-breve').locator('li')).toHaveCount(3);
    await print(page, '102-admin-monitor-em-breve');
  });

  test('fiscal1: sem os itens "Em breve" (endereço direto: sem acesso, com o caminho para Minhas atividades) e alerta de preferência na rotina da Alfa', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await expect(menu(page).getByRole('link', { name: /^Minhas atividades/ })).toBeVisible();
    await expect(menu(page).getByRole('link', { name: /^Parcelamentos/ })).toHaveCount(0);
    await expect(menu(page).getByRole('link', { name: /^Monitor de consistência/ })).toHaveCount(0);
    await page.goto('/interno/parcelamentos');
    await expect(page.getByTestId('sem-acesso')).toBeVisible(); // D604
    await expect(page.getByTestId('tela-em-breve')).toHaveCount(0);
    await page.getByRole('link', { name: 'Ir para Minhas atividades' }).click();
    await expect(page.getByRole('heading', { name: 'Minhas atividades' })).toBeVisible();
    await expect(page).toHaveURL(/\/interno\/minha-carteira$/);

    // DAS 11/2026 da Alfa: data recomendada vinda da preferência e guia ainda não disponibilizada
    const id = await rotinaInterna(page, '2026-11', 'Empresa Alfa', 'SIMPLES_DAS');
    const api = await (await page.request.get(`/api/interno/rotinas/${id}`)).json();
    expect(api.alertaPreferencia).toMatch(
      /^Empresa Alfa possui preferência cadastrada para recebimento das guias .+\. A guia da competência 11\/2026 ainda não foi disponibilizada\. Atenção ao prazo personalizado\.$/,
    );
    await page.context().clearCookies();
    await entrar(page, 'supervisor@gcf.local'); // a página completa é da Supervisora (D546)
    await page.goto(`/interno/rotinas/${id}`);
    const alerta = page.getByTestId('alerta-preferencia');
    await expect(alerta).toContainText('Prazo personalizado da empresa');
    await expect(alerta).toContainText(api.alertaPreferencia);
    await expect(page.getByText(/^Documento: (Não localizado|Em conferência|Identificado|Não confere)/).first()).toBeVisible();
    await print(page, '103-fiscal1-alerta-preferencia');
  });

  test('gestor: guias vencidas sem informação de pagamento (sem tratar como inadimplência) e "Vencido sem informação" na guia', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/gestao');
    const gestao = page.getByTestId('visao-gestao');
    await abrirVerMais(page, 'vencidas'); // D298: seção recolhida de "Ver mais"
    await expect(gestao.getByRole('heading', { name: 'Guias vencidas sem informação de pagamento' })).toBeVisible();
    await expect(gestao.getByTestId('aviso-sem-informacao')).toHaveText(
      'O cliente ainda não informou o pagamento destas guias. A falta de informação não comprova que a guia não foi paga.',
    );
    await expect(gestao.getByText(/inadimpl/i)).toHaveCount(0);
    await expect(gestao.getByTestId('inadimplencia-empresa').filter({ hasText: 'Empresa Gama' })).toBeVisible();
    await gestao.getByRole('heading', { name: 'Guias vencidas sem informação de pagamento' }).scrollIntoViewIfNeeded();
    await print(page, '104-gestor-vencidas-sem-informacao');

    // Gama: guia vencida sem nenhuma informação de pagamento (com pedido de nova guia aberto)
    await page.goto(`/interno/rotinas/${await rotinaInterna(page, '2026-10', 'Empresa Gama', 'ICMS')}`);
    await expect(page.getByTestId('pagamento-guia').filter({ hasText: 'Vencido sem informação' }).first()).toBeVisible();
    await print(page, '105-gestor-vencido-sem-informacao');
  });
});
