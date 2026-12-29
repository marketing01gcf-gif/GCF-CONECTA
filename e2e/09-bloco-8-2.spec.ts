import { expect, test, type Page } from '@playwright/test';
import { SENHA_SEED, dispensarAvisosAoEntrar, entrar, print } from './apoio';

/**
 * Roteiro de revisão do Bloco 8.2 — login separado:
 * cliente em /login e equipe em /equipe/login ("GCF Conecta — Equipe GCF"), na mesma tela pública com o fundo de partículas;
 * senha certa na tela errada leva à tela certa; a área interna leva ao login da equipe; sair volta à tela de origem.
 * Junto: destaque do menu na rotina aberta e theme-color no fundo do tema escuro.
 */

async function preencher(page: Page, email: string, senha = SENHA_SEED) {
  await dispensarAvisosAoEntrar(page);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

/** Mostra a reação do fundo ao mouse antes do print. */
async function moverMouse(page: Page) {
  await expect(page.getByTestId('fundo-particulas')).toHaveAttribute('data-estado', 'animado');
  await page.mouse.move(260, 300);
  await page.mouse.move(300, 330, { steps: 5 });
  await page.waitForTimeout(400);
}

const itemMenu = (page: Page, nome: RegExp) => page.getByRole('navigation', { name: 'Menu principal' }).getByRole('link', { name: nome });

test.describe.serial('Bloco 8.2 — login separado: cliente × equipe', () => {
  test('login do cliente e login da equipe: mesma tela pública, com o fundo de partículas', async ({ page }) => {
    await page.goto('/login');
    await expect(page).toHaveTitle('GCF Conecta');
    await expect(page.getByTestId('login-cliente')).toBeVisible();
    await expect(page.getByTestId('marca-tela-publica')).toHaveText('GCF Conecta');
    await expect(page.getByText('Acompanhe as rotinas fiscais das suas empresas.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Cadastre-se' })).toBeVisible();
    // A tela do cliente não divulga o acesso da equipe: a equipe entra direto por /equipe/login
    await expect(page.getByRole('link', { name: /equipe/i })).toHaveCount(0);
    await expect(page.getByText(/equipe/i)).toHaveCount(0);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0b1220');
    await moverMouse(page);
    await print(page, '110-login-cliente');

    await page.goto('/equipe/login');
    await expect(page).toHaveURL(/\/equipe\/login$/);
    await expect(page).toHaveTitle('GCF Conecta — Equipe GCF');
    await expect(page.getByTestId('login-equipe')).toBeVisible();
    await expect(page.getByTestId('marca-tela-publica')).toHaveText('GCF Conecta — Equipe GCF');
    await expect(page.getByText('Acesso restrito à equipe do Grupo Conceito Fiscal.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Cadastre-se' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Entre pela área do cliente' })).toBeVisible();
    await expect(page.getByTestId('fundo-particulas')).toHaveCount(1);
    await moverMouse(page);
    await print(page, '111-login-equipe');

    // "Esqueci minha senha" da equipe volta para o login da equipe
    await page.getByRole('link', { name: 'Esqueci minha senha' }).click();
    await page.getByRole('link', { name: 'Voltar para o login' }).click();
    await expect(page).toHaveURL(/\/equipe\/login$/);
  });

  test('senha certa na tela errada: aviso com o caminho certo, e-mail já preenchido', async ({ page }) => {
    // Equipe no login do cliente
    await page.goto('/login');
    await preencher(page, 'fiscal1@gcf.local');
    const aviso = page.getByTestId('aviso-tela-de-login');
    await expect(aviso).toContainText('Este acesso é da equipe GCF. Entre pelo login da equipe.');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel('Senha')).toHaveValue('');
    await print(page, '112-equipe-no-login-do-cliente');
    await aviso.getByRole('link', { name: 'Ir para o login da equipe' }).click();
    await expect(page).toHaveURL(/\/equipe\/login$/);
    await expect(page.getByLabel('E-mail')).toHaveValue('fiscal1@gcf.local');
    await expect(page.getByTestId('aviso-tela-de-login')).toHaveCount(0);
    await page.getByLabel('Senha').fill(SENHA_SEED);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: 'Minhas atividades' })).toBeVisible();

    // Sair da área interna volta ao login da equipe
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/equipe\/login$/);

    // Cliente no login da equipe
    await preencher(page, 'responsavel@alfa.local');
    await expect(page.getByTestId('aviso-tela-de-login')).toContainText('Este acesso é de cliente. Entre pelo login do cliente.');
    await print(page, '113-cliente-no-login-da-equipe');
    await page.getByRole('link', { name: 'Ir para o login do cliente' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel('E-mail')).toHaveValue('responsavel@alfa.local');
    await expect(page.getByTestId('aviso-tela-de-login')).toHaveCount(0); // a tela nova já apareceu
    await page.getByLabel('Senha').fill(SENHA_SEED);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: 'Meu Acompanhamento Fiscal' })).toBeVisible();

    // Sair da área do cliente volta ao login do cliente
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId('login-cliente')).toBeVisible();
  });

  test('sem sessão: a área interna leva ao login da equipe e volta ao endereço pedido; a do cliente, ao login do cliente', async ({ page }) => {
    await page.goto('/interno/gestao');
    await expect(page).toHaveURL(/\/equipe\/login\?voltar=%2Finterno%2Fgestao$/);
    await preencher(page, 'gestor@gcf.local');
    await expect(page).toHaveURL(/\/interno\/gestao$/);
    await expect(page.getByRole('heading', { name: 'Gestão do escritório', exact: true })).toBeVisible();
    // Sair de uma tela comum (Meu perfil) também volta ao login da equipe, sem endereço de retorno
    await page.goto('/perfil');
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/equipe\/login$/);
    await expect(page.getByTestId('login-equipe')).toBeVisible();

    await page.goto('/empresas');
    await expect(page).toHaveURL(/\/login\?voltar=%2Fempresas$/);
    await expect(page.getByTestId('login-cliente')).toBeVisible();
  });

  test('Sair com a tela ainda carregando: a resposta atrasada não troca de login nem diz que a sessão expirou (D551)', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    let soltar = () => {};
    const saiu = new Promise<void>((r) => (soltar = r));
    let presos = 0;
    await page.route('**/api/interno/calendario?*', async (rota) => {
      presos += 1;
      await saiu;
      await rota.continue();
    });
    await page.goto('/interno/calendario');
    await expect.poll(() => presos).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/equipe\/login$/);
    const atrasada = page.waitForResponse((r) => r.url().includes('/api/interno/calendario?'));
    soltar();
    expect((await atrasada).status()).toBe(401);
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/equipe\/login$/);
    await expect(page.getByTestId('login-equipe')).toBeVisible();
    await expect(page.getByText('Sua sessão expirou')).toHaveCount(0);
    // Entrar de novo funciona, e a sessão que acaba sozinha continua avisando
    await page.unrouteAll();
    await preencher(page, 'gestor@gcf.local');
    await expect(page.getByRole('heading', { name: 'Gestão do escritório', exact: true })).toBeVisible();
  });

  test('sessão da equipe expirada com vários pedidos ao mesmo tempo: login da equipe, com o aviso, e não o do cliente (D551)', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/calendario');
    await expect(page.getByRole('heading', { name: 'Calendário interno' })).toBeVisible();
    // As respostas chegam uma depois da outra, como numa conexão lenta
    const respostas: number[] = [];
    let ordem = 0;
    await page.route('**/api/interno/**', async (rota) => {
      const espera = 200 * (ordem += 1);
      await new Promise((r) => setTimeout(r, espera));
      await rota.continue().catch(() => undefined);
    });
    page.on('response', (r) => r.url().includes('/api/interno/') && respostas.push(r.status()));
    await page.context().clearCookies();
    await itemMenu(page, /^Gestão do escritório/).click();
    await expect.poll(() => respostas.filter((s) => s === 401).length, { timeout: 15_000 }).toBeGreaterThan(1);
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/equipe\/login\?expirada=1&voltar=%2Finterno%2Fgestao/);
    await expect(page.getByText('Sua sessão expirou por inatividade. Entre novamente.')).toBeVisible();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('menu: a rotina aberta marca a tela que ficou atrás, e não "Rotinas" (configuração, em Cadastros)', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    const r = await page.request.get('/api/interno/painel?competencia=2026-11&porPagina=1');
    expect(r.ok()).toBeTruthy();
    const id = ((await r.json()).itens as { id: string }[])[0].id;
    await page.goto(`/interno/rotinas/${id}`);
    // D549 e D607 — sem tela anterior, a janela abre por cima de Empresas, a tela inicial do Administrador
    const janela = page.getByTestId('janela-empresa');
    await expect(janela).toBeVisible();
    await expect(itemMenu(page, /^Rotinas$/)).not.toHaveClass(/\bativo\b/);
    await expect(itemMenu(page, /^Empresas$/)).toHaveClass(/\bativo\b/);
    await print(page, '114-admin-rotina-menu');
    await janela.getByRole('button', { name: 'Fechar' }).click();

    // A própria tela de configuração continua marcada
    await itemMenu(page, /^Rotinas$/).click();
    await expect(itemMenu(page, /^Rotinas$/)).toHaveClass(/\bativo\b/);
    await expect(itemMenu(page, /^Empresas$/)).not.toHaveClass(/\bativo\b/);
  });
});
