import { expect, test, type Page } from '@playwright/test';
import { entrar, print } from './apoio';

/**
 * Roteiro de revisão do Bloco 7 — painéis e indicadores:
 * visão geral do Fiscal (carteira), do Gestor/Administrador (operação + gestão), indicadores do processo
 * e o painel do cliente por perfil (Responsável, Administrativo e Financeiro), mantendo o "Depende de você".
 */

async function visaoApi(page: Page, q = '') {
  const r = await page.request.get(`/api/interno/visao-geral${q}`);
  expect(r.ok()).toBeTruthy();
  return r.json();
}

const cartao = (page: Page, rotulo: string) => page.getByTestId('cartao-numero').filter({ hasText: rotulo });

test.describe.serial('Bloco 7 — painéis e indicadores', () => {
  test('fiscal1: visão geral da carteira, sem a gestão, com atalhos para as listas', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.getByRole('link', { name: 'Visão geral' }).click();
    await expect(page.getByRole('heading', { name: 'Visão geral', exact: true })).toBeVisible();
    await expect(page.getByLabel('Somente minha carteira')).toBeChecked();
    await expect(page.getByText(/^Sua carteira · competência/)).toBeVisible();

    const api = await visaoApi(page, '?minhaCarteira=true');
    expect(api.gestao).toBeNull();
    await expect(cartao(page, 'Empresas da carteira')).toContainText(String(api.operacao.cartoes.empresas));
    await expect(cartao(page, 'Documento não localizado')).toContainText(String(api.operacao.cartoes.documentoNaoLocalizado));
    await expect(page.getByTestId('visao-gestao')).toHaveCount(0);
    await print(page, '90-fiscal1-visao-geral');

    // O cartão leva ao painel já filtrado (mesma competência e carteira)
    await cartao(page, 'Documento não localizado').click();
    await expect(page).toHaveURL(/\/interno\?.*documentoNaoLocalizado=true/);
    await expect(page.getByRole('heading', { name: 'Painel de apuração fiscal' })).toBeVisible();
    await expect(page.getByLabel('Somente minha carteira')).toBeChecked();
    await print(page, '91-fiscal1-atalho-documento-nao-localizado');
  });

  test('gestor: operação do escritório todo e painéis de gestão (situação, atrasos, guias vencidas sem informação de pagamento, carga e grupos)', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/visao-geral');
    await expect(page.getByLabel('Somente minha carteira')).not.toBeChecked();
    await expect(page.getByText(/^Todo o escritório · competência/)).toBeVisible();
    const api = await visaoApi(page);
    expect(api.gestao).not.toBeNull();

    const gestao = page.getByTestId('visao-gestao');
    await expect(gestao.getByRole('heading', { name: 'Gestão do escritório' })).toBeVisible();
    await expect(gestao.getByTestId('empresas-por-situacao')).toContainText('Com atraso');
    const carga = gestao.getByTestId('carga-por-fiscal');
    await expect(carga.getByRole('link', { name: 'Ana Fiscal' })).toBeVisible();
    await expect(carga.getByRole('link', { name: 'Bruno Fiscal' })).toBeVisible();
    if (api.gestao.inadimplencia.guias > 0) await expect(gestao.getByTestId('inadimplencia-empresa').first()).toBeVisible();
    await expect(gestao.getByTestId('grupo-dividido').first()).toContainText('Dividido');
    await print(page, '92-gestor-visao-geral');

    // Marcar a própria carteira muda só a operação; a gestão continua sendo do escritório
    // A marcação vai para a URL (aplicada de forma assíncrona): clicar e conferir depois
    await page.getByLabel('Somente minha carteira').click();
    await expect(page.getByLabel('Somente minha carteira')).toBeChecked();
    await expect(page.getByText(/^Sua carteira · competência/)).toBeVisible(); // a competência escolhida é mantida
    await expect(page).toHaveURL(/minhaCarteira=true/);
    await expect(gestao.getByRole('heading', { name: 'Gestão do escritório' })).toBeVisible();
  });

  test('administrador: indicadores do processo (evidência, disponibilização, visualização, pagamento, data recomendada e divergências)', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/indicadores');
    const secao = page.getByTestId('indicadores-processo');
    await expect(secao.getByRole('heading', { name: 'Processo: evidência, entrega e pagamento' })).toBeVisible();
    for (const rotulo of ['Evidência identificada', 'Identificação → disponibilização', 'Visualização pelo cliente', 'Pagamentos informados até o vencimento', 'Data recomendada atendida', 'Divergências na competência'])
      await expect(secao.getByText(rotulo, { exact: true }).first()).toBeVisible(); // a legenda do gráfico repete alguns nomes
    await print(page, '93-admin-indicadores-processo');

    // Fiscal não acessa os indicadores nem vê o item no menu (troca de usuário: sai da sessão atual)
    await page.context().clearCookies();
    await entrar(page, 'fiscal1@gcf.local');
    await expect(page.getByRole('link', { name: 'Indicadores' })).toHaveCount(0);
    expect((await page.request.get('/api/interno/indicadores')).status()).toBe(403);
  });

  test('responsável da Alfa: painel com documentos recentes, prazos, pendências e solicitações, mantendo o "Depende de você"', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const me = await (await page.request.get('/api/auth/me')).json();
    const alfaId = (me.empresas as { id: string; razaoSocial: string }[]).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    const dash = await (await page.request.get(`/api/cliente/empresas/${alfaId}/dashboard`)).json();
    if (dash.rotinas.some((r: { dependeDoCliente: boolean }) => r.dependeDoCliente)) await expect(page.getByRole('heading', { name: /Depende de você/ })).toBeVisible();

    await expect(page.getByTestId('documentos-recentes')).toBeVisible();
    if (dash.painel.documentosRecentes.length) await expect(page.getByTestId('documentos-recentes')).toContainText(dash.painel.documentosRecentes[0].titulo);
    await expect(page.getByTestId('proximos-prazos')).toBeVisible();
    await expect(page.getByTestId('pendencias-solicitacoes')).toContainText('Pedidos de nova guia');
    await expect(page.getByTestId('pendencias-solicitacoes')).toContainText('Envios avulsos');
    await expect(page.getByTestId('envio-avulso').filter({ hasText: 'Extrato da maquininha de cartão' })).toBeVisible();
    expect(JSON.stringify(dash.painel)).not.toMatch(/dataRecomendada|prazoInterno|preferencia/);
    await print(page, '94-cliente-responsavel-painel');
  });

  test('administrativo da Alfa: sem documentos disponibilizados nem pedidos de guia; financeiro: sem pendências de documentos', async ({ page }) => {
    await entrar(page, 'administrativo@alfa.local');
    const me = await (await page.request.get('/api/auth/me')).json();
    const alfaId = (me.empresas as { id: string; razaoSocial: string }[]).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByTestId('proximos-prazos')).toBeVisible();
    await expect(page.getByTestId('documentos-recentes')).toHaveCount(0);
    await expect(page.getByTestId('pendencias-solicitacoes')).not.toContainText('Pedidos de nova guia');
    await expect(page.getByTestId('pendencias-solicitacoes')).toContainText('Envios avulsos');
    await print(page, '95-cliente-administrativo-painel');

    await page.context().clearCookies();
    await entrar(page, 'financeiro@alfa.local');
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByTestId('documentos-recentes')).toBeVisible();
    await expect(page.getByTestId('pendencias-solicitacoes')).toContainText('Pedidos de nova guia');
    await expect(page.getByTestId('pendencias-solicitacoes')).not.toContainText('Envios avulsos');
    await print(page, '96-cliente-financeiro-painel');
  });
});
