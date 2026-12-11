import { expect, test } from '@playwright/test';
import { calcularDigitosCnpj, formatarCnpj } from '../shared/cnpj';
import { abrirFiltros, entrar, print } from './apoio';

/** CNPJ SINTÉTICO (raiz inventada + dígitos calculados) para a empresa criada no teste. */
const CNPJ_NOVO = (() => {
  const base = '998877660001';
  return formatarCnpj(base + calcularDigitosCnpj(base));
})();

/**
 * Ajustes de 10/12 — item 3 (D260–D262): número interno da empresa e filtro por grupo (dados SINTÉTICOS do seed:
 * Alfa = 474, Beta = 514; os dois MEI sem número).
 * - Lista de Empresas: coluna "Nº", busca pelo número e filtro "Grupo" (lista dos grupos + "Sem grupo").
 * - Cadastro: campo "Número da empresa", único quando preenchido.
 * - Painel e seletor de empresas da equipe: "474 · Razão social".
 */
test.describe.serial('Empresas: número da empresa e filtro por grupo', () => {
  test('lista: coluna "Nº", busca pelo número e filtro "Grupo" (um grupo ou "Sem grupo")', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/empresas');
    await expect(page.getByRole('columnheader', { name: 'Nº' })).toBeVisible();
    const alfa = page.getByRole('row').filter({ hasText: 'Empresa Alfa Comércio Ltda' });
    await expect(alfa.getByTestId('numero-empresa')).toHaveText('474');
    // MEI sem número: "—"
    await page.getByPlaceholder('Número, razão social, fantasia ou CNPJ').fill('Costura');
    await expect(page.getByRole('row').filter({ hasText: 'Maria José Costura MEI' }).getByTestId('numero-empresa')).toHaveText('—');

    // Busca pelo número
    await page.getByPlaceholder('Número, razão social, fantasia ou CNPJ').fill('474');
    await expect(page.getByTestId('numero-empresa').first()).toHaveText('474');
    await expect(page.getByRole('link', { name: 'Empresa Alfa Comércio Ltda' })).toBeVisible();
    await print(page, '296-empresas-busca-pelo-numero');
    await page.getByPlaceholder('Número, razão social, fantasia ou CNPJ').fill('');

    // Filtro "Grupo": só as empresas do grupo escolhido (item 4: o filtro fica dentro de "Filtros", que começa escondido)
    await abrirFiltros(page);
    const grupo = page.getByLabel('Grupo', { exact: true });
    await expect(grupo.locator('option')).toContainText(['Todos os grupos', 'Grupo Exemplo Participações', 'Grupo Saúde Integrada', 'Sem grupo']);
    await grupo.selectOption({ label: 'Grupo Saúde Integrada' });
    await expect(page.getByTestId('cabecalho-grupo')).toHaveCount(1);
    await expect(page.getByTestId('cabecalho-grupo')).toContainText('Grupo Saúde Integrada');
    await expect(page.getByRole('link', { name: 'Clínica Bem Viver Ltda' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Empresa Alfa Comércio Ltda' })).toHaveCount(0);
    await print(page, '297-empresas-filtro-grupo');
    // "Sem grupo": nenhuma empresa de grupo
    await grupo.selectOption({ label: 'Sem grupo' });
    await expect(page.getByTestId('cabecalho-grupo')).toHaveCount(1);
    await expect(page.getByTestId('cabecalho-grupo')).toContainText('Sem grupo');
    await expect(page.getByRole('link', { name: 'Empresa Alfa Comércio Ltda' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Clínica Bem Viver Ltda' })).toHaveCount(0);
  });

  test('cadastro: "Número da empresa" é único; salvo, aparece na lista e na busca', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/empresas');
    await page.getByRole('button', { name: 'Nova empresa' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Número da empresa').fill('474');
    await modal.getByLabel('Razão social').fill('Comércio Número Novo Ltda');
    await modal.getByLabel('CNPJ').fill(CNPJ_NOVO);
    await modal.getByRole('button', { name: 'Salvar' }).click();
    await expect(modal).toContainText('O número 474 já é da empresa Empresa Alfa Comércio Ltda.');
    await print(page, '298-empresa-numero-repetido');
    await modal.getByLabel('Número da empresa').fill('990');
    await modal.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByPlaceholder('Número, razão social, fantasia ou CNPJ').fill('990');
    await expect(page.getByRole('link', { name: 'Comércio Número Novo Ltda' })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Comércio Número Novo Ltda' }).getByTestId('numero-empresa')).toHaveText('990');
  });

  test('Painel e seletor de empresas da equipe mostram "474 · Razão social"', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11&busca=Empresa%20Alfa');
    await expect(page.getByTestId('abrir-empresa').filter({ hasText: 'Empresa Alfa Comércio Ltda' }).first()).toContainText('474 · Empresa Alfa Comércio Ltda');
    await print(page, '299-painel-numero-da-empresa');

    // Seletor de empresas da equipe: "Atribuir uma rotina a várias empresas" (Cadastros › Rotinas › Atribuir em lote)
    await page.goto('/interno/rotinas');
    await page.getByRole('tab', { name: 'Atribuir em lote' }).click();
    await page.getByLabel('Aplicar a').selectOption('selecao');
    await page.getByLabel('Buscar empresa').fill('474');
    await expect(page.getByText('474 · Empresa Alfa Comércio Ltda').first()).toBeVisible();
    await print(page, '300-seletor-empresas-com-numero');
  });
});
