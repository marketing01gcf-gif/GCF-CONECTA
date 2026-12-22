import { expect, test } from '@playwright/test';
import { entrar, print } from './apoio';
import { ADMIN, ANA, GESTORA, SUPERVISORA, api, conferirSemAcesso, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D522 — as divergências saíram do sistema, importar é só do Administrador e do Supervisor do fiscal, e o menu não tem
 * mais o título "Cadastros" (os itens continuam). Dados SINTÉTICOS do seed. Prints 523 a 528.
 */
const PERFIS = [
  { nome: 'fiscal', email: ANA, importa: false },
  { nome: 'supervisor', email: SUPERVISORA, importa: true },
  { nome: 'administrador', email: ADMIN, importa: true },
  { nome: 'gestora', email: GESTORA, importa: false },
];

test.describe('D522 — sem divergências; importar por perfil', () => {
  for (const [n, p] of PERFIS.entries())
    test(`menu: ${p.nome}`, async ({ page }) => {
      await page.setViewportSize({ width: 1366, height: 900 });
      await entrar(page, p.email);
      await esperarTela(page);
      const menu = page.getByTestId('menu-lateral').getByTestId('menu-principal');
      await expect(menu.getByRole('link', { name: 'Empresas', exact: true })).toBeVisible();
      await expect(menu.getByText('Cadastros', { exact: true })).toHaveCount(0);
      await expect(page.getByText(/diverg/i)).toHaveCount(0);
      await expect(menu.getByRole('link', { name: 'Importar', exact: true })).toHaveCount(p.importa ? 1 : 0);
      await print(page, `${523 + n}-menu-${p.nome}`);
      if (p.importa) {
        await menu.getByRole('link', { name: 'Importar', exact: true }).click();
        await esperarTela(page);
        await expect(page.getByTestId('sem-acesso')).toHaveCount(0);
      } else {
        await conferirSemAcesso(page, ['/interno/importar'], p.nome === 'fiscal' ? 'Ir para Minhas atividades' : 'Ir para a Gestão');
        expect(await api(page, 'GET', '/api/interno/lotes')).toBe(403);
      }
      expect(await api(page, 'GET', '/api/interno/divergencias')).toBe(404);
    });

  test('o endereço antigo das divergências volta para o começo, sem erro', async ({ page }) => {
    await entrar(page, ANA);
    await page.goto('/interno/divergencias');
    await expect(page).toHaveURL(/\/interno\/minha-carteira/);
  });

  test('Gestão e Indicadores: nenhuma menção a divergência; no celular, sem rolagem lateral', async ({ page }) => {
    await entrar(page, GESTORA);
    for (const [largura, altura, numero] of [[1366, 900, 527], [390, 844, 528]] as const) {
      await page.setViewportSize({ width: largura, height: altura });
      for (const tela of ['/interno/indicadores', '/interno/painel?competencia=2026-11', '/interno/gestao']) {
        await page.goto(tela);
        await esperarTela(page);
        await expect(page.getByText(/diverg/i), tela).toHaveCount(0);
        await semRolagemLateral(page, tela);
      }
      await print(page, `${numero}-gestao-sem-divergencias-${largura}`);
    }
  });
});
