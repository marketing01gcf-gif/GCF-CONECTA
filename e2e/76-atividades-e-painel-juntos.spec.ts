import { expect, test, type Page } from '@playwright/test';
import { entrar, print } from './apoio';
import { ADMIN, ANA, GESTORA, SUPERVISORA, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D515 — o Painel de apuração dentro de Minhas atividades, para o Fiscal e o Supervisor: uma linha de filtros (a situação
 * leva os totais), a publicação de várias guias na mesma lista e os endereços antigos do Painel abrindo aqui, já filtrados. Gestora e Administrador continuam com o Painel. Dados sintéticos. Prints 499 a 503.
 */
type Resposta = { total: number; totalEmpresas: number; resumo: { faixas: { ATRASADAS: number }; prontosParaEnvio: number } };
const lista = async (page: Page, filtros: string) => (await (await page.request.get(`/api/interno/painel?agrupar=true&${filtros}`)).json()) as Resposta;
const totalNaTela = (page: Page) => page.getByTestId('total-painel');
const menu = (page: Page) => page.getByTestId('menu-lateral').getByTestId('menu-principal');

for (const [perfil, email, nome] of [
  ['Fiscal', ANA, '499-atividades-com-painel-fiscal'],
  ['Supervisor', SUPERVISORA, '500-atividades-com-painel-supervisor'],
] as const)
  test(`${perfil}: só "Minhas atividades" no menu; uma linha de filtros, com o total em cada situação`, async ({ page }) => {
    await entrar(page, email);
    await page.goto('/interno/minha-carteira');
    await esperarTela(page);
    await expect(menu(page).getByRole('link', { name: 'Minhas atividades', exact: true })).toBeVisible();
    await expect(menu(page).getByRole('link', { name: 'Painel de apuração', exact: true })).toHaveCount(0);
    await expect(page.getByTestId('checklist-progresso').first()).toBeVisible();
    // Tela enxuta: 3 contadores e uma linha de filtros, sem cartões de situação, caixas nem etiqueta repetida
    const situacao = page.getByLabel('Situação', { exact: true });
    for (const filtro of ['Situação', 'Tributação', 'Rotina', 'Competência']) await expect(page.getByLabel(filtro, { exact: true })).toBeVisible();
    for (const id of ['cartoes-painel', 'botao-filtros', 'agrupar-por-empresa', 'filtros-em-uso']) await expect(page.getByTestId(id)).toHaveCount(0);
    await expect(page.getByLabel('Selecionar as rotinas desta página com documento pronto')).toHaveCount(0);
    const topos = await page.evaluate<number[]>(`[...document.querySelectorAll('[data-testid="filtros-atividades"] > div')].map((e) => Math.round(e.getBoundingClientRect().top))`);
    if (perfil === 'Fiscal') expect(new Set(topos).size, 'uma linha só').toBe(1);
    await print(page, nome);

    // O número da opção é o da lista; "Todas as situações" tira o filtro
    // Os roteiros anteriores mudam as rotinas: vale a primeira situação que ainda tem alguma
    const status = (await situacao.locator('option').evaluateAll((os) => os.map((o) => [o.getAttribute('value'), /\((\d+)\)/.exec(o.textContent ?? '')?.[1]] as const))).find(([v, q]) => /^(EM_ANDAMENTO|AGUARDANDO_CLIENTE|DISPONIVEL)$/.test(v ?? '') && Number(q) > 0)!;
    const n = status[1];
    await situacao.selectOption(status[0]);
    await expect(page).toHaveURL(new RegExp(`status=${status[0]}`));
    await expect(totalNaTela(page)).toContainText(`· ${n} rotina(s)`);
    await expect(page.getByTestId('filtros-em-uso')).toHaveCount(0);
    await situacao.selectOption('');
    await expect(page).not.toHaveURL(/status=/);

    // O contador de prazo troca o filtro, e o endereço guarda a escolha
    const atrasadas = page.getByTestId('contador-ATRASADAS');
    const quantas = await atrasadas.getByTestId('valor-contador').innerText();
    await atrasadas.click();
    await expect(page).toHaveURL(/faixa=ATRASADAS/);
    await expect(totalNaTela(page)).toContainText(`· ${quantas} rotina(s)`);
    await page.reload();
    await expect(page.getByTestId('contador-ATRASADAS')).toHaveAttribute('aria-pressed', 'true');
    // Só o responsável é do Supervisor: o Fiscal vê a própria carteira
    await expect(page.getByLabel('Responsável', { exact: true })).toHaveCount(perfil === 'Fiscal' ? 0 : 1);
  });

test('os endereços antigos do Painel abrem em Minhas atividades, com o mesmo resultado; da rotina, volta para lá', async ({ page }) => {
  await entrar(page, ANA);
  for (const [endereco, filtros] of [
    ['/interno/painel?competencia=todas&aguardandoCliente=true', 'competencia=todas&aguardandoCliente=true'],
    ['/interno?competencia=2026-11&status=DISPONIVEL', 'competencia=2026-11&status=DISPONIVEL'],
  ]) {
    const { total, totalEmpresas } = await lista(page, filtros);
    await page.goto(endereco);
    await expect(page).toHaveURL(new RegExp(`/interno/minha-carteira\\?${filtros}`));
    await expect(totalNaTela(page)).toContainText(`${totalEmpresas} empresa(s) · ${total} rotina(s)`);
  }
  // Da janela da empresa (D519) para a página completa da rotina, que é da Supervisora (D546)
  await page.context().clearCookies();
  await entrar(page, SUPERVISORA);
  await page.goto('/interno/minha-carteira?competencia=2026-11');
  await page.getByTestId('linha-empresa').first().click();
  await page.getByTestId('aba-rotina').click();
  await page.getByRole('link', { name: /página completa/ }).first().click();
  await expect(page).toHaveURL(/\/interno\/rotinas\//);
  await expect(menu(page).getByRole('link', { name: 'Minhas atividades', exact: true })).toHaveClass(/\bativo\b/);
  await page.getByRole('main').getByRole('link', { name: 'Minhas atividades' }).click();
  await expect(page).toHaveURL(/\/interno\/minha-carteira$/);
});

test('várias guias são publicadas na mesma lista, e os totais mudam na hora', async ({ page }) => {
  await entrar(page, ANA);
  await page.goto('/interno/minha-carteira?competencia=todas&prontoParaEnvio=true');
  await esperarTela(page);
  const antes = (await lista(page, 'competencia=todas')).resumo.prontosParaEnvio;
  expect(antes, 'o seed tem documentos prontos na carteira da Ana').toBeGreaterThan(0);
  await page.getByTestId('linha-empresa').getByRole('checkbox').first().check();
  await expect(page.getByText('rotina(s) com documento pronto selecionada(s)')).toBeVisible();
  await print(page, '501-atividades-publicar-varias');
  await page.getByRole('button', { name: 'Publicar selecionadas para o cliente' }).click();
  const janela = page.getByRole('dialog');
  await expect(janela).toBeVisible();
  await janela.getByRole('button', { name: /^(Publicar|Confirmar)/ }).click();
  await expect.poll(async () => (await lista(page, 'competencia=todas')).resumo.prontosParaEnvio).toBeLessThan(antes);
  await page.keyboard.press('Escape');
  await expect(page.getByText('selecionada(s)')).toHaveCount(0);
});

test('Gestora e Administrador continuam com o Painel', async ({ page }) => {
  for (const email of [GESTORA, ADMIN]) {
    await entrar(page, email);
    await page.goto('/interno/painel?competencia=2026-11');
    await expect(page).toHaveURL(/\/interno\/painel/);
    await expect(page.getByRole('heading', { name: 'Painel de apuração fiscal' })).toBeVisible();
    await expect(page.getByTestId('checklist-progresso')).toHaveCount(0);
    await page.context().clearCookies();
  }
});

test('celular: a situação é escolhida na folha de filtros, sem rolagem lateral', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await entrar(page, ANA);
  await page.goto('/interno/minha-carteira');
  await esperarTela(page);
  await semRolagemLateral(page, 'atividades 360');
  await print(page, '502-atividades-celular');
  await page.getByTestId('botao-filtros').tap();
  await page.getByLabel('Situação').selectOption({ label: await page.getByLabel('Situação').locator('option').filter({ hasText: /^Em apuração|^Em andamento/ }).first().innerText() });
  await page.screenshot({ path: 'e2e/prints/503-atividades-celular-filtros.png' });
  await page.getByTestId('aplicar-filtros').tap();
  await expect(page).toHaveURL(/status=EM_ANDAMENTO/);
  await expect(page.getByTestId('botao-filtros')).toContainText('(1)');
  // Outro filtro não desfaz a situação
  await page.getByTestId('botao-filtros').tap();
  await page.getByLabel('Tributação').selectOption('SIMPLES_NACIONAL');
  await page.getByTestId('aplicar-filtros').tap();
  await expect(page).toHaveURL(/status=EM_ANDAMENTO/);
  await expect(page).toHaveURL(/regime=SIMPLES_NACIONAL/);
  await semRolagemLateral(page, 'atividades filtradas 360');
  await contexto.close();
});
