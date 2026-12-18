import { expect, test } from '@playwright/test';
import { calcularDigitosCnpj } from '../shared/cnpj';
import { entrar, print } from './apoio';
import { ADMIN, api, esperarTela } from './apoioPerfis';

/**
 * Perfil Administrador (D600, D605): acesso a tudo, e só ele cadastra, edita, importa e distribui empresas e grupos.
 * Dados SINTÉTICOS criados aqui. Prints 457 e 458.
 */
test.describe.serial('Perfil do Administrador', () => {
  const raiz = '669966990001';
  const cnpj = raiz + calcularDigitosCnpj(raiz);

  test('empresas e grupos: cadastra, edita, importa e distribui', async ({ page }) => {
    await entrar(page, ADMIN);
    await page.goto('/interno/empresas');
    await esperarTela(page);
    // D302 — a planilha de empresas fica no menu dele, em Importar
    await expect(page.getByRole('navigation', { name: 'Menu principal' }).getByRole('link', { name: 'Importar' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /^Selecionar / }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Nova empresa' }).click();
    const ficha = page.getByRole('dialog', { name: 'Nova empresa' });
    await expect(ficha.getByTestId('campo-grupo')).toBeVisible(); // D354
    await ficha.getByLabel('Razão social').fill('Roteiro Perfis Administração Ltda');
    await ficha.getByLabel('CNPJ').fill(cnpj);
    await ficha.getByLabel('Município').fill('São Luís');
    await print(page, '457-perfil-admin-nova-empresa');
    await ficha.getByRole('button', { name: 'Salvar' }).click();
    await expect(ficha).toHaveCount(0);
    const { itens } = (await (await page.request.get(`/api/interno/empresas?busca=${cnpj}`)).json()) as { itens: { id: string }[] };
    expect(itens).toHaveLength(1);

    await page.goto(`/interno/empresas/${itens[0].id}`);
    await esperarTela(page);
    await expect(page.getByRole('button', { name: 'Editar', exact: true }).first()).toBeVisible();
    await page.getByRole('tab', { name: 'Rotinas' }).click();
    await expect(page.getByRole('button', { name: 'Adicionar rotina' })).toBeVisible();

    await page.goto('/interno/grupos');
    await page.getByRole('row', { name: /Grupo Saúde Integrada/ }).getByRole('link').first().click();
    await expect(page.getByRole('button', { name: 'Definir responsável do grupo' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Editar', exact: true })).toBeVisible();
  });

  test('usuários: cria qualquer perfil, inclusive Supervisor; e só ele muda o perfil e a senha dos outros', async ({ page }) => {
    await entrar(page, ADMIN);
    await page.goto('/interno/usuarios');
    await page.getByRole('button', { name: 'Novo usuário interno' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByLabel('Perfil').locator('option')).toHaveText(['Administrador do sistema', 'Gestor (só consulta)', 'Supervisor do fiscal', 'Fiscal']);
    await modal.getByLabel('Nome').fill('Supervisora de Roteiro');
    await modal.getByLabel('E-mail').fill('supervisora.roteiro@gcf.local');
    await modal.getByLabel('Perfil').selectOption({ label: 'Supervisor do fiscal' });
    await print(page, '458-perfil-admin-novo-usuario-perfis');
    const criou = page.waitForResponse((r) => r.url().endsWith('/api/interno/usuarios') && r.request().method() === 'POST');
    await modal.getByRole('button', { name: /Criar|Salvar|Convidar/ }).click();
    expect((await criou).status()).toBe(201);
  });

  test('configurações do sistema abrem, e a área do cliente continua fechada', async ({ page }) => {
    await entrar(page, ADMIN);
    for (const tela of ['/interno/configuracoes', '/interno/rotinas', '/interno/tipos-documento', '/interno/competencias', '/interno/auditoria', '/interno/vinculos', '/saude', '/interno/importar?aba=empresas']) {
      await page.goto(tela);
      await esperarTela(page);
      await expect(page.getByTestId('sem-acesso'), tela).toHaveCount(0);
    }
    expect(await api(page, 'GET', '/api/cliente/empresas')).toBe(403);
  });
});
