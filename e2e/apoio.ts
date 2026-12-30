import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, request, type APIRequestContext, type Locator, type Page } from '@playwright/test';

/** D330 — o mesmo "hoje" do servidor, dentro do navegador (as telas mostram "em 2 dias", "Próximos 3 dias"...). */
const { scriptDoNavegador } = createRequire(path.join(process.cwd(), 'package.json'))('./e2e/relogio.cjs') as { scriptDoNavegador: string };

/** D561 — endereço do servidor do e2e: porta 3100, ou a de PORTA_E2E quando a 3100 estiver ocupada (e2e/porta.cjs). */
export const { URL_E2E } = createRequire(path.join(process.cwd(), 'package.json'))('./e2e/porta.cjs') as { URL_E2E: string };

/** Senha de todos os usuários do seed de demonstração. */
export const SENHA_SEED = 'Gcf@2026Teste';

/** Usuários internos do seed (equipe GCF) usam o domínio @gcf.local. */
export const ehEquipe = (email: string) => email.endsWith('@gcf.local');

/** Entra pela tela de login certa (8.2) — equipe em /equipe/login, clientes em /login — e espera sair dela. */
/**
 * A janela "notificações não lidas" (ajustes do supervisor, item 7) abre uma vez por sessão, logo depois de entrar.
 * Os roteiros que não tratam dela a marcam como já vista (mesma regra da sessão), para não cobrir a tela.
 */
export async function dispensarAvisosAoEntrar(page: Page) {
  const marcar = () => {
    try {
      sessionStorage.setItem('gcf:avisos-ao-entrar', 'visto');
    } catch {
      /* página sem armazenamento (ex.: about:blank) */
    }
  };
  // Nas próximas páginas carregadas e, se já houver uma aberta, nela também (navegação interna não recarrega)
  await page.addInitScript(marcar);
  await page.evaluate(marcar).catch(() => undefined);
}

export async function entrar(page: Page, email: string, opcoes: { avisosAoEntrar?: boolean } = {}) {
  await page.context().addInitScript(scriptDoNavegador);
  if (!opcoes.avisosAoEntrar) await dispensarAvisosAoEntrar(page);
  await page.goto(ehEquipe(email) ? '/equipe/login' : '/login');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(SENHA_SEED);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/**
 * Chamadas de API em uma sessão SEPARADA, logada como outra pessoa (sem mexer na página aberta).
 * Uso típico (D252): o Gestor descobre o ID de algo fora da carteira do Fiscal, para conferir que o Fiscal recebe 404.
 */
export async function apiComo(email: string): Promise<APIRequestContext> {
  const ctx = await request.newContext({ baseURL: URL_E2E });
  const { csrfToken } = (await (await ctx.get('/api/auth/csrf')).json()) as { csrfToken: string };
  const r = await ctx.post('/api/auth/login', { headers: { 'X-CSRF-Token': csrfToken }, data: { email, senha: SENHA_SEED, contexto: ehEquipe(email) ? 'EQUIPE' : 'CLIENTE' } });
  expect(r.status(), await r.text()).toBe(200);
  return ctx;
}

/** Print de página inteira em e2e/prints/<nome>.png */
export async function print(page: Page, nome: string) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  // Rolagem no topo: o print de página inteira com a página rolada desenha o menu fixo no meio
  await page.evaluate('window.scrollTo(0, 0)');
  await page.screenshot({ path: path.resolve(process.cwd(), 'e2e', 'prints', `${nome}.png`), fullPage: true });
}

/** D266 — o painel de filtros do Painel começa escondido: abre (se ainda estiver fechado) pelo botão "Filtros". */
export async function abrirFiltros(page: Page) {
  const botao = page.getByTestId('botao-filtros');
  await expect(botao).toBeVisible();
  if ((await botao.getAttribute('aria-expanded')) !== 'true') await botao.click();
  await expect(page.getByTestId('painel-filtros')).toBeVisible();
}

/** D297 — área do gestor: abre uma seção recolhida ("Ver mais") ou um botão "Ver mais ...", se ainda estiver fechado. */
export async function abrirVerMais(page: Page, id: string) {
  const botao = page.getByTestId(`ver-mais-${id}`);
  await expect(botao).toBeVisible();
  if ((await botao.getAttribute('aria-expanded')) !== 'true') await botao.click();
  await expect(botao).toHaveAttribute('aria-expanded', 'true');
}

/** D400/D401 — cliente: do Início, pelo cartão "Guias para pagar", até a lista de todas as competências. */
export async function abrirGuiasParaPagar(page: Page, empresaId: string) {
  await page.goto(`/empresas/${empresaId}`);
  await page.getByTestId('inicio-cartao-guias').click();
  await expect(page).toHaveURL(/aba=guias&filtro=pagar/);
  await expect(page.getByTestId('guias-para-pagar')).toBeVisible();
}

/** D313 — caixa de busca de empresas (com sugestões), a mesma em todas as telas da equipe. */
export const caixaDeBusca = (page: Page) => page.getByRole('combobox', { name: 'Buscar empresa' });

/** Digita na busca e confirma com Enter: a lista de sugestões fecha e não cobre o que vem embaixo. */
export async function buscarEmpresa(page: Page, texto: string) {
  await caixaDeBusca(page).fill(texto);
  await caixaDeBusca(page).press('Enter');
}

/** D317 — o filtro "Responsável" mostra "Nome (N empresas)": escolhe pelo nome, qualquer que seja a contagem. */
export async function escolherResponsavel(page: Page, nome: string) {
  const filtro = page.getByTestId('filtro-responsavel');
  const opcao = filtro.locator('option').filter({ hasText: new RegExp(`^${nome} \\(`) });
  await expect(opcao).toHaveCount(1);
  await filtro.selectOption((await opcao.getAttribute('value'))!);
}

/** Abre a ficha de uma empresa pela busca da lista de empresas. */
export async function abrirFichaEmpresa(page: Page, busca: string, razaoSocial: string) {
  await page.goto('/interno/empresas');
  await buscarEmpresa(page, busca);
  await page.getByRole('link', { name: razaoSocial }).click();
  await expect(page.getByRole('heading', { name: razaoSocial })).toBeVisible();
}

/** D530 — a fila da Análise vem em blocos por empresa, só o primeiro aberto: abre os outros. */
export async function abrirEmpresasDaFila(page: Page) {
  await expect(page.getByTestId('empresa-fila').first()).toBeVisible();
  const fechadas = page.locator('[data-testid="abrir-empresa-fila"][aria-expanded="false"]');
  while (await fechadas.count()) await fechadas.first().click();
}

/** D557 — o motivo escrito: "Outro motivo" na lista e o texto. `onde` é a janela que o pede (ou a página). */
export async function darMotivo(onde: Page | Locator, texto: string) {
  await onde.getByTestId('motivo-lista').selectOption('Outro motivo');
  await onde.getByTestId('motivo-texto').fill(texto);
}
