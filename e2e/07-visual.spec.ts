import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { abrirFichaEmpresa, abrirVerMais, caixaDeBusca, entrar } from './apoio';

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
    // Fundo de partículas: o mouse perto do canto superior esquerdo mostra a reação (linhas até o cursor)
    if (ETAPA !== 'antes') {
      await expect(page.getByTestId('fundo-particulas')).toHaveAttribute('data-estado', 'animado');
      await page.mouse.move(260, 300);
      await page.mouse.move(300, 330, { steps: 5 });
      await page.waitForTimeout(400);
    }
    await printVisual(page, '01-login');
  });

  test('fundo de partículas: só nas telas públicas, acompanha o painel, pausa com a aba oculta e fica estático com movimento reduzido', async ({ page }) => {
    test.skip(ETAPA === 'antes', 'o fundo de partículas não existe no build anterior');
    const fundo = page.getByTestId('fundo-particulas');
    for (const rota of ['/login', '/equipe/login', '/cadastro', '/esqueci-senha']) {
      await page.goto(rota);
      await expect(fundo).toHaveCount(1);
      await expect(fundo).toHaveAttribute('aria-hidden', 'true');
      await expect(fundo).toHaveCSS('pointer-events', 'none');
    }
    await page.goto('/termos');
    await expect(page.getByRole('heading', { name: /Termo de uso/ })).toBeVisible();
    await expect(fundo).toHaveCount(0);

    // D523: a rede fica só no painel em tinta, à direita do formulário, e o véu cobre o título e a frase dele com 80 px de folga para esmaecer
    // (o canvas apaga as partículas nessa área e publica o retângulo em data-veu = "x,y,largura,altura")
    await page.goto('/login');
    await expect(fundo).toHaveAttribute('data-veu', /^-?\d+,-?\d+,\d+,\d+$/);
    const [vx, vy, vl, va] = (await fundo.getAttribute('data-veu'))!.split(',').map(Number);
    const logo = (await page.locator('.painel-marca .sobretitulo').boundingBox())!;
    const frase = (await page.getByText('As rotinas fiscais da empresa em um só lugar.').boundingBox())!;
    const painel = (await fundo.boundingBox())!;
    const formulario = (await page.getByTestId('login-cliente').boundingBox())!;
    expect(painel.x).toBeGreaterThan(formulario.x + formulario.width);
    // O retângulo do véu é medido a partir do canto do painel
    expect(vy + painel.y).toBeLessThanOrEqual(logo.y - 80 + 1);
    expect(vy + painel.y + va).toBeGreaterThanOrEqual(frase.y + frase.height + 80 - 1);
    expect(vx + painel.x).toBeLessThanOrEqual(logo.x - 80 + 1);
    expect(vx + painel.x + vl).toBeGreaterThanOrEqual(frase.x + frase.width + 80 - 1);

    // Acompanha o tamanho do painel; no tablet e no celular, o painel e a rede somem
    // (expressões em texto: o tsconfig do e2e não carrega os tipos do navegador)
    const tamanho = `(() => { const c = document.querySelector('[data-testid="fundo-particulas"]'); const p = c.parentElement; return [c.clientHeight, c.clientWidth === p.clientWidth, Math.abs(c.width / window.devicePixelRatio - c.clientWidth) < 1]; })()`;
    await page.setViewportSize({ width: 1100, height: 600 });
    await expect.poll(() => page.evaluate(tamanho)).toEqual([574, true, true]); // 600 menos a folga de 12 px e a borda de 1 px, em cima e embaixo
    await page.setViewportSize({ width: 800, height: 600 });
    await expect(fundo).toBeHidden();
    await expect(fundo).toHaveAttribute('data-estado', 'oculto');
    await page.setViewportSize({ width: 1366, height: 900 });

    // Pausa quando a aba fica oculta e volta quando fica visível
    await expect(fundo).toHaveAttribute('data-estado', 'animado');
    const visibilidade = (estado: 'hidden' | 'visible') =>
      page.evaluate(`(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => '${estado}' });
        document.dispatchEvent(new Event('visibilitychange'));
      })()`);
    await visibilidade('hidden');
    await expect(fundo).toHaveAttribute('data-estado', 'pausado');
    await visibilidade('visible');
    await expect(fundo).toHaveAttribute('data-estado', 'animado');

    // Movimento reduzido: quadro estático
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/login');
    await expect(fundo).toHaveAttribute('data-estado', 'estatico');
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    // Depois de entrar, nenhuma tela interna tem o fundo
    await entrar(page, 'fiscal1@gcf.local');
    await expect(page.getByTestId('menu-principal').getByRole('link', { name: 'Minhas atividades' })).toBeVisible();
    await expect(fundo).toHaveCount(0);
  });

  test('gestor: gestão do escritório', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/gestao');
    await expect(page.getByRole('heading', { name: 'Gestão do escritório', exact: true })).toBeVisible();
    await printVisual(page, '02-gestor-gestao-do-escritorio');
  });

  test('fiscal1: painel, rotina e calendário', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11');
    await expect(page.getByRole('heading', { name: 'Minhas atividades' })).toBeVisible(); // D515
    await printVisual(page, '03-fiscal1-painel');

    await page.goto(`/interno/rotinas/${await rotinaAlfa(page, '2026-11')}`);
    await expect(page.getByTestId('checklist-empresa')).toBeVisible(); // D546: a rotina, para o Fiscal, é a janela da empresa
    await printVisual(page, '04-fiscal1-rotina');

    await page.goto('/interno/calendario');
    await expect(page.getByText('Data recomendada de entrega').first()).toBeVisible();
    await printVisual(page, '06-fiscal1-calendario');
  });

  test('administrador: conferência, empresas, ficha, indicadores, configurações, formulário e aviso', async ({ page }) => {
    await entrar(page, 'admin@gcf.local');
    await page.goto('/interno/conferencia?aba=documentos');
    await expect(page.getByRole('heading', { name: 'Área de conferência' })).toBeVisible();
    await printVisual(page, '07-admin-conferencia');

    await page.goto('/interno/empresas');
    await expect(caixaDeBusca(page)).toBeVisible();
    await printVisual(page, '08-admin-empresas');

    await page.getByRole('button', { name: 'Nova empresa' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await printVisual(page, '09-admin-formulario-empresa', { paginaInteira: false });
    await page.keyboard.press('Escape');

    await abrirFichaEmpresa(page, 'Alfa', 'Empresa Alfa Comércio Ltda');
    await printVisual(page, '10-admin-ficha-empresa');

    await page.goto('/interno/indicadores');
    await abrirVerMais(page, 'indicadores-processo');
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

    // D400: a lista com todas as rotinas fica em Rotinas
    await page.goto(`/empresas/${alfaId}/rotinas`);
    await page.getByRole('link', { name: 'Ver detalhes' }).first().click();
    await expect(page).toHaveURL(/\/rotinas\/[^/?]+$/);
    await expect(page.getByTestId('passo-do-cliente')).toBeVisible();
    await printVisual(page, '15-cliente-rotina');

    await page.goto(`/empresas/${alfaId}/documentos`);
    await expect(page.getByRole('heading', { name: 'Documentos', exact: true, level: 1 })).toBeVisible();
    await printVisual(page, '16-cliente-central-documentos');

    await page.goto(`/empresas/${alfaId}/calendario`);
    await expect(page.getByTestId('calendario-cliente')).toBeVisible(); // D525: só o mês
    await printVisual(page, '17-cliente-calendario');
  });
});
