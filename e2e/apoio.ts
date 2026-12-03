import path from 'node:path';
import { expect, type Page } from '@playwright/test';

/** Senha de todos os usuários do seed de demonstração. */
export const SENHA_SEED = 'Gcf@2026Teste';

/** Usuários internos do seed (equipe GCF) usam o domínio @gcf.local. */
export const ehEquipe = (email: string) => email.endsWith('@gcf.local');

/** Entra pela tela de login certa (8.2) — equipe em /equipe/login, clientes em /login — e espera sair dela. */
export async function entrar(page: Page, email: string) {
  await page.goto(ehEquipe(email) ? '/equipe/login' : '/login');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(SENHA_SEED);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Print de página inteira em e2e/prints/<nome>.png */
export async function print(page: Page, nome: string) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  // Rolagem no topo: o print de página inteira com a página rolada desenha o menu fixo no meio
  await page.evaluate('window.scrollTo(0, 0)');
  await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`), fullPage: true });
}

/** Abre a ficha de uma empresa pela busca da lista de empresas. */
export async function abrirFichaEmpresa(page: Page, busca: string, razaoSocial: string) {
  await page.goto('/interno/empresas');
  await page.getByPlaceholder('Razão social, fantasia ou CNPJ').fill(busca);
  await page.getByRole('link', { name: razaoSocial }).click();
  await expect(page.getByRole('heading', { name: razaoSocial })).toBeVisible();
}
