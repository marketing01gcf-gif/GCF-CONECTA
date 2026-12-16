import { expect, test, type Page } from '@playwright/test';
import { SENHA_SEED, dispensarAvisosAoEntrar, entrar, print } from './apoio';

/**
 * Pedido de 16/12 — login em duas colunas (D333), dia do calendário num cartão flutuante (D334) e menu da gestora sem o
 * Painel (D335). Dados SINTÉTICOS do seed. Os prints antes e depois, nos dois temas, saem do roteiro 47.
 */
const MARINHO = 'rgb(13, 42, 74)'; // #0d2a4a
const PAGINA = 'rgb(230, 237, 245)'; // #e6edf5
const BRANCO = 'rgb(255, 255, 255)';
const ACO = 'rgb(67, 98, 127)'; // #43627f
const AZUL_CLARO = 'rgb(164, 186, 210)'; // #a4bad2

const usarTema = (page: Page, tema: 'claro' | 'escuro') => page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
const sobraLateral = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth');

test.describe('D333 — telas públicas em duas colunas', () => {
  test('computador: painel marinho à esquerda e o formulário num cartão branco à direita; botão e campos nas cores pedidas', async ({ page }) => {
    await usarTema(page, 'claro');
    for (const [endereco, formulario, marca] of [['/login', 'login-cliente', 'GCF Conecta'], ['/equipe/login', 'login-equipe', 'GCF Conecta — Equipe GCF']] as const) {
      await page.goto(endereco);
      const painel = page.locator('.painel-marca');
      await expect(painel).toHaveCSS('background-color', MARINHO);
      await expect(painel.getByRole('img', { name: 'Grupo Conceito Fiscal' })).toBeVisible();
      await expect(painel.getByTestId('marca-tela-publica')).toHaveText(marca);
      await expect(painel.getByText('Acompanhamento fiscal do Grupo Conceito Fiscal')).toBeVisible();
      await expect(painel.getByTestId('fundo-particulas')).toBeVisible();
      const p = (await painel.boundingBox())!;
      const f = (await page.getByTestId(formulario).boundingBox())!;
      expect(p.x).toBe(0);
      expect(p.height).toBe(900);
      expect(f.x).toBeGreaterThan(p.x + p.width);
      expect(await page.evaluate('getComputedStyle(document.body).backgroundColor')).toBe(PAGINA);
      await expect(page.locator('main .bg-superficie').first()).toHaveCSS('background-color', BRANCO);

      const entrarBotao = page.getByRole('button', { name: 'Entrar' });
      await expect(entrarBotao).toBeDisabled();
      await expect(entrarBotao).toHaveCSS('background-color', AZUL_CLARO);
      await page.getByLabel('E-mail').fill('ninguem@teste.local');
      await expect(page.getByLabel('E-mail')).toHaveCSS('border-top-color', ACO); // em foco
      await page.getByLabel('Senha').fill('qualquer');
      await expect(entrarBotao).toBeEnabled();
      await expect(entrarBotao).toHaveCSS('background-color', ACO);
      await expect(page.getByLabel('E-mail')).toHaveCSS('border-top-color', 'rgb(101, 129, 156)'); // #65819c: contorno visível (3:1)
    }
    await print(page, '384-login-equipe-duas-colunas');
  });

  test('celular: faixa marinho no topo com a logo e só o formulário; o mesmo padrão no cadastro, na senha e no MFA', async ({ page }) => {
    await usarTema(page, 'claro');
    await page.setViewportSize({ width: 390, height: 844 });
    for (const endereco of ['/login', '/equipe/login', '/cadastro', '/esqueci-senha', '/redefinir-senha?token=teste']) {
      await page.goto(endereco);
      const faixa = page.locator('.painel-marca');
      await expect(faixa, endereco).toHaveCSS('background-color', MARINHO);
      await expect(faixa.getByRole('img', { name: 'Grupo Conceito Fiscal' })).toBeVisible();
      await expect(page.getByTestId('fundo-particulas')).toBeHidden();
      await expect(page.getByText('Acompanhamento fiscal do Grupo Conceito Fiscal')).toBeHidden();
      const f = (await faixa.boundingBox())!;
      expect([f.x, f.y, f.width], endereco).toEqual([0, 0, 390]);
      expect(f.height).toBeLessThan(130);
      expect(await sobraLateral(page), `${endereco}: rolagem lateral`).toBeLessThanOrEqual(0);
      const campo = (await page.locator('.campo-input').first().boundingBox())!;
      expect(campo.y, `${endereco}: o primeiro campo aparece sem rolar`).toBeLessThan(500);
    }
    await page.goto('/login');
    await print(page, '385-login-cliente-celular');

    // MFA: a sessão de quem ainda não digitou o código é simulada na resposta de /api/auth/me
    await entrar(page, 'gestor@gcf.local');
    await page.route('**/api/auth/me', async (rota) => {
      const r = await rota.fetch();
      await rota.fulfill({ response: r, json: { ...(await r.json()), mfaPendente: true } });
    });
    await page.goto('/mfa');
    await expect(page.getByRole('heading', { name: 'Verificação em duas etapas' })).toBeVisible();
    await expect(page.locator('.painel-marca')).toHaveCSS('background-color', MARINHO);
    await expect(page.getByRole('button', { name: 'Verificar' })).toHaveCSS('background-color', AZUL_CLARO);
    expect(await sobraLateral(page)).toBeLessThanOrEqual(0);
    await print(page, '386-mfa-celular');
  });

  test('o login continua funcionando nas duas telas', async ({ page }) => {
    await dispensarAvisosAoEntrar(page);
    await page.goto('/equipe/login');
    await page.getByLabel('E-mail').fill('gestor@gcf.local');
    await page.getByLabel('Senha').fill(SENHA_SEED);
    await page.getByLabel('Senha').press('Enter');
    await expect(page).toHaveURL(/\/interno\/gestao/);
    await page.getByRole('button', { name: 'Sair' }).click();
    await entrar(page, 'responsavel@alfa.local');
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();
  });
});
