import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrirVerMais, entrar, escolherResponsavel, print } from './apoio';

/**
 * D358 — a Análise de documentos fica só com a fila "Aguardando análise", sem faixa de abas, para o Fiscal e o
 * Administrador; o link antigo da aba (?aba=tributacao) abre a fila, sem erro e sem criar histórico. "Documentos por
 * tributação" é um bloco recolhido da Gestão do escritório, só para consulta, com os mesmos números do servidor, na
 * competência e no responsável da própria Gestão. Dados SINTÉTICOS do seed. Prints a partir do 451.
 */
interface Tributacao {
  regime: string;
  rotulo: string;
  empresas: number;
  totais: { pendentes: number; emAnalise: number; recebidos: number };
}
interface PorTributacao {
  competencia: { chave: string; rotulo: string } | null;
  tributacoes: Tributacao[];
}

const nEmpresas = (n: number) => `${n} ${n === 1 ? 'empresa' : 'empresas'}`;
const sobraLateral = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth');
const competenciaDaGestao = (page: Page) => page.getByTestId('visao-gestao').getByLabel('Competência');

async function daGestao(page: Page, filtros: Record<string, string>) {
  const r = await page.request.get(`/api/interno/visao-geral/documentos-por-tributacao?${new URLSearchParams(filtros).toString()}`);
  expect(r.ok()).toBeTruthy();
  return (await r.json()) as PorTributacao;
}

/** Cada linha da tela com os números da API, na mesma ordem. */
async function conferirNumeros(page: Page, api: PorTributacao) {
  const blocos = page.getByTestId('tributacao');
  await expect(blocos).toHaveCount(api.tributacoes.length);
  for (const [n, t] of api.tributacoes.entries()) {
    const b: Locator = blocos.nth(n);
    await expect(b).toHaveAttribute('data-regime', t.regime);
    await expect(b.getByTestId('empresas-tributacao')).toHaveText(nEmpresas(t.empresas));
    const totais = b.getByTestId('totais-tributacao');
    await expect(totais).toContainText(`${t.totais.recebidos} ${t.totais.recebidos === 1 ? 'recebido' : 'recebidos'}`);
    await expect(totais).toContainText(`${t.totais.emAnalise} em análise`);
    await expect(totais).toContainText(`${t.totais.pendentes} ${t.totais.pendentes === 1 ? 'pendente' : 'pendentes'}`);
  }
}

for (const [quem, email, numero] of [
  ['Administrador', 'admin@gcf.local', 451],
  ['Fiscal', 'fiscal1@gcf.local', 452],
] as const)
  test(`D358: Análise de documentos só com a fila, sem abas; o link antigo da aba abre a fila e não cria histórico (${quem})`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    const erros: string[] = [];
    page.on('pageerror', (e) => erros.push(e.message));
    await entrar(page, email);
    const { total } = (await (await page.request.get('/api/interno/documentos/fila?porPagina=1')).json()) as { total: number };

    const soAFila = async () => {
      await expect(page.getByRole('heading', { level: 1, name: 'Análise de documentos' })).toBeVisible();
      await expect(page.getByTestId('total-fila')).toHaveText(`Aguardando análise (${total})`);
      await expect(page.locator('main').getByRole('tab')).toHaveCount(0);
      await expect(page.locator('main').getByRole('tablist')).toHaveCount(0);
      await expect(page.getByTestId('documentos-por-tributacao')).toHaveCount(0);
      await expect(page.locator('main')).not.toContainText('Por tributação');
    };

    await page.goto('/interno/painel');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.goto('/interno/documentos');
    await soAFila();
    if (total > 0) await expect(page.getByTestId('item-fila').first()).toBeVisible();
    await print(page, `${numero}-analise-documentos-sem-abas-${email.startsWith('admin') ? 'administrador' : 'fiscal'}`);

    // O link guardado da aba: abre a fila, o parâmetro sai da URL e o "voltar" vai para a tela de antes dela
    await page.goto('/interno/painel');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.goto('/interno/documentos?aba=tributacao');
    await soAFila();
    await expect(page).toHaveURL(/\/interno\/documentos$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/interno\/(painel|minha-carteira)/); // para o Fiscal, o Painel abre em Minhas atividades (D515)

    // Com outros filtros no link, eles continuam valendo
    await page.goto('/interno/documentos?aba=tributacao&regime=MEI');
    await expect(page).toHaveURL(/\/interno\/documentos\?regime=MEI$/);
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Tributação: MEI']);
    expect(erros).toEqual([]);
  });

test('D358: Gestão — "Documentos por tributação" começa recolhido e mostra os mesmos números, só para consulta', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  for (const email of ['gestor@gcf.local', 'admin@gcf.local']) {
    await page.context().clearCookies();
    await entrar(page, email);
    await page.goto('/interno/gestao');
    await page.evaluate("localStorage.removeItem('gcf:gestor:ver-mais')");
    await page.reload();
    const botao = page.getByTestId('ver-mais-documentos-tributacao');
    await expect(botao).toContainText('Documentos por tributação');
    await expect(botao).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('documentos-por-tributacao')).toHaveCount(0);

    await abrirVerMais(page, 'documentos-tributacao');
    const competencia = await competenciaDaGestao(page).inputValue();
    const api = await daGestao(page, { competencia });
    expect(api.tributacoes.length, 'o seed tem mais de uma tributação na competência').toBeGreaterThan(1);
    expect(api.competencia!.chave).toBe(competencia);
    await conferirNumeros(page, api);

    // Só consulta: nenhum link para a fila nem botão de análise dentro do bloco
    const bloco = page.getByTestId('documentos-por-tributacao');
    await expect(bloco.getByRole('link')).toHaveText(api.tributacoes.map(() => 'Ver no Painel'));
    await expect(bloco.getByRole('button', { name: /Aceitar|Pedir complemento/ })).toHaveCount(0);
    if (email.startsWith('gestor')) await print(page, '453-gestao-documentos-por-tributacao');
  }
  // O Fiscal não tem a Gestão, nem a visão do escritório pela API
  await page.context().clearCookies();
  await entrar(page, 'fiscal1@gcf.local');
  expect((await page.request.get('/api/interno/visao-geral/documentos-por-tributacao')).status()).toBe(403);
});

test('D358: Gestão — a competência e o responsável da tela valem no bloco, e "Ver no Painel" abre o mesmo recorte', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await entrar(page, 'gestor@gcf.local');
  await page.goto('/interno/gestao');
  await abrirVerMais(page, 'documentos-tributacao');
  await escolherResponsavel(page, 'Bruno Fiscal');
  await expect(page).toHaveURL(/responsavelId=/);
  const responsavelId = new URL(page.url()).searchParams.get('responsavelId')!;
  const competencia = await competenciaDaGestao(page).inputValue();
  const doBruno = await daGestao(page, { competencia, responsavelId });
  const doEscritorio = await daGestao(page, { competencia });
  const empresas = (x: PorTributacao) => x.tributacoes.reduce((s, t) => s + t.empresas, 0);
  expect(empresas(doBruno)).toBeGreaterThan(0);
  expect(empresas(doBruno)).toBeLessThan(empresas(doEscritorio));
  await conferirNumeros(page, doBruno);
  await print(page, '454-gestao-documentos-por-tributacao-responsavel');

  const primeira = doBruno.tributacoes[0];
  await page.locator(`[data-testid="tributacao"][data-regime="${primeira.regime}"]`).getByTestId('ver-no-painel').click();
  await expect(page).toHaveURL(/\/interno\/painel\?/);
  const url = new URL(page.url()).searchParams;
  expect([url.get('competencia'), url.get('regime'), url.get('responsavelId')]).toEqual([competencia, primeira.regime, responsavelId]);
  await expect(page.getByText(new RegExp(`^${primeira.empresas} empresa\\(s\\) · `))).toBeVisible();

  // Outra competência, pelo seletor da Gestão
  await page.goBack();
  await expect(page.getByTestId('documentos-por-tributacao')).toBeVisible();
  await competenciaDaGestao(page).selectOption('2026-10');
  await expect(page).toHaveURL(/competencia=2026-10/);
  await expect(page.getByTestId('empresas-tributacao').first()).toHaveAttribute('title', /com rotina em 10\/2026$/);
  await conferirNumeros(page, await daGestao(page, { competencia: '2026-10', responsavelId }));
});

test('D358: celular — a fila sem abas e o bloco da Gestão cabem de 360 a 414 px, com toques de 44 px', async ({ browser }) => {
  test.setTimeout(120_000);
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', locale: 'pt-BR' });
  const page = await contexto.newPage();
  await entrar(page, 'gestor@gcf.local');
  await page.goto('/interno/gestao');
  await abrirVerMais(page, 'documentos-tributacao');
  const bloco = page.getByTestId('documentos-por-tributacao');
  for (const largura of [360, 390, 414]) {
    await page.setViewportSize({ width: largura, height: 844 });
    // Todos os blocos abertos: o caso mais cheio da tela
    const fechados = bloco.getByTestId('ver-mais-tributacao').and(page.locator('[aria-expanded="false"]'));
    while ((await fechados.count()) > 0) await fechados.first().click();
    expect(await sobraLateral(page), `Gestão em ${largura} px`).toBeLessThanOrEqual(0);
    for (const alvo of await bloco.getByRole('link').or(bloco.getByTestId('ver-mais-tributacao')).all()) {
      const caixa = (await alvo.boundingBox())!;
      expect(Math.round(caixa.height), `altura do toque em ${largura} px`).toBeGreaterThanOrEqual(44);
      expect(caixa.x + caixa.width, `cabe em ${largura} px`).toBeLessThanOrEqual(largura);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await print(page, '455-gestao-documentos-por-tributacao-390');

  await contexto.clearCookies();
  await entrar(page, 'fiscal1@gcf.local');
  for (const largura of [360, 390, 414]) {
    await page.setViewportSize({ width: largura, height: 844 });
    await page.goto('/interno/documentos?aba=tributacao');
    await expect(page.getByTestId('total-fila')).toContainText('Aguardando análise (');
    await expect(page.getByTestId('item-fila').first()).toBeVisible();
    await expect(page.locator('main').getByRole('tab')).toHaveCount(0);
    expect(await sobraLateral(page), `Análise em ${largura} px`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await print(page, '456-fiscal-analise-documentos-sem-abas-390');
  await contexto.close();
});
