import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { abrirFichaEmpresa, entrar } from './apoio';

/**
 * Bloco 8.1 — prints da identidade visual: as telas principais de cada perfil.
 * Gravados em e2e/prints/visual/<etapa>-NN-<tela>.png, com <etapa> = VISUAL_ETAPA (padrão "depois").
 * Os prints "antes" foram tirados do build anterior ao tema escuro com VISUAL_ETAPA=antes
 * (o preparo do e2e preserva a pasta visual/).
 */
const ETAPA = process.env.VISUAL_ETAPA ?? 'depois';

async function printVisual(page: Page, nome: string, opcoes: { paginaInteira?: boolean } = {}) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  if (opcoes.paginaInteira !== false) await page.evaluate('window.scrollTo(0, 0)');
  await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', 'visual', `${ETAPA}-${nome}.png`), fullPage: opcoes.paginaInteira !== false });
}

async function rotinaAlfa(page: Page, competencia: string) {
  const r = await page.request.get(`/api/interno/painel?competencia=${competencia}&porPagina=200`);
  const itens = (await r.json()).itens as { id: string; empresa: { razaoSocial: string }; rotina: { codigo: string } }[];
  return itens.find((i) => i.empresa.razaoSocial.startsWith('Empresa Alfa') && i.rotina.codigo === 'SIMPLES_DAS')!.id;
}

async function alfaDoCliente(page: Page) {
  const me = await (await page.request.get('/api/auth/me')).json();
  return (me.empresas as { id: string; razaoSocial: string }[]).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
}

test.describe.serial(`Identidade visual — prints (${ETAPA})`, () => {
  test('login', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByLabel('E-mail')).toBeVisible();
    await printVisual(page, '01-login');
  });

  test('gestor: visão geral', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/visao-geral');
    await expect(page.getByRole('heading', { name: 'Visão geral', exact: true })).toBeVisible();
    await printVisual(page, '02-gestor-visao-geral');
  });

  test('fiscal1: painel, rotina, divergências e calendário', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno?competencia=2026-11');
    await expect(page.getByRole('heading', { name: 'Painel de apuração fiscal' })).toBeVisible();
    await printVisual(page, '03-fiscal1-painel');

    await page.goto(`/interno/rotinas/${await rotinaAlfa(page, '2026-11')}`);
    await expect(page.getByTestId('data-recomendada')).toBeVisible();
    await printVisual(page, '04-fiscal1-rotina');

    await page.goto('/interno/divergencias');
    await expect(page.getByRole('button', { name: /Críticas/ })).toBeVisible();
    await printVisual(page, '05-fiscal1-divergencias');

    await page.goto('/interno/calendario');
    await expect(page.getByText('Data recomendada de entrega').first()).toBeVisible();
    await printVisual(page, '06-fiscal1-calendario');
  });

  test('administrador: conferência, empresas, ficha, indicadores, configurações, formulário e aviso', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/conferencia');
    await expect(page.getByRole('heading', { name: 'Área de conferência' })).toBeVisible();
    await printVisual(page, '07-admin-conferencia');

    await page.goto('/interno/empresas');
    await expect(page.getByPlaceholder('Razão social, fantasia ou CNPJ')).toBeVisible();
    await printVisual(page, '08-admin-empresas');

    await page.getByRole('button', { name: 'Nova empresa' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await printVisual(page, '09-admin-formulario-empresa', { paginaInteira: false });
    await page.keyboard.press('Escape');

    await abrirFichaEmpresa(page, 'Alfa', 'Empresa Alfa Comércio Ltda');
    await printVisual(page, '10-admin-ficha-empresa');

    await page.goto('/interno/indicadores');
    await expect(page.getByTestId('indicadores-processo')).toBeVisible();
    await printVisual(page, '11-admin-indicadores');

    await page.goto('/interno/configuracoes');
    await expect(page.getByRole('button', { name: 'Feriados' })).toBeVisible();
    await printVisual(page, '12-admin-configuracoes');

    // Aviso (toast) depois de uma ação
    await page.goto('/interno/feriados');
    await page.getByRole('button', { name: 'Cadastrar feriado' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel(/^Data/).fill('2026-12-08');
    await modal.getByLabel(/^Nome do feriado/).fill('Feriado de teste visual');
    await modal.getByLabel(/^UF/).selectOption('MA');
    await modal.getByLabel(/^Município/).fill('Sao Luis');
    await modal.getByRole('button', { name: 'Cadastrar', exact: true }).click();
    await expect(page.getByText(/Feriado cadastrado/)).toBeVisible();
    await printVisual(page, '13-admin-aviso', { paginaInteira: false });
  });

  test('responsável da Alfa: dashboard, rotina, central de documentos e calendário', async ({ page }) => {
    await entrar(page, 'responsavel@alfa.local');
    const alfaId = await alfaDoCliente(page);
    await page.goto(`/empresas/${alfaId}`);
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
    await printVisual(page, '14-cliente-dashboard');

    await page.getByRole('link', { name: 'Ver detalhes' }).first().click();
    await expect(page).toHaveURL(/\/rotinas\//);
    await expect(page.getByRole('heading', { name: 'Linha do tempo' })).toBeVisible();
    await printVisual(page, '15-cliente-rotina');

    await page.goto(`/empresas/${alfaId}/documentos`);
    await expect(page.getByRole('heading', { name: 'Central de Documentos' })).toBeVisible();
    await printVisual(page, '16-cliente-central-documentos');

    await page.goto(`/empresas/${alfaId}/calendario`);
    await expect(page.getByRole('button', { name: 'Mês', exact: true })).toBeVisible();
    await printVisual(page, '17-cliente-calendario');
  });
});
