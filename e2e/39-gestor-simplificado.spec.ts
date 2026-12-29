import { expect, test, type Page } from '@playwright/test';
import { abrirFiltros, abrirVerMais, apiComo, buscarEmpresa, entrar, escolherResponsavel, print } from './apoio';
import { emCadaAba } from './apoioPerfis';

/**
 * Área do gestor simplificada (D296–D307), com os dados SINTÉTICOS do seed:
 * - 390 px sem rolagem lateral em todas as telas, com o "Ver mais" fechado e aberto;
 * - uma mensagem principal no topo: 6 indicadores na Gestão e no Painel; 4 números e 2 gráficos em Indicadores (D318);
 * - "Ver mais" abre, fecha e fica guardado no navegador; nada sumiu, só mudou de lugar;
 * - os filtros vão para a URL e voltam ao recarregar;
 * - o Fiscal continua com as telas de antes (sem a versão enxuta).
 * As telas de operação saíram do gestor (D320): a versão enxuta delas é conferida com o Administrador.
 */

const GESTOR = 'gestor@gcf.local';
const ADMIN = 'admin@gcf.local';

/** Uma rotina com entrega publicada (a tela de detalhe mais cheia) e a empresa dela. */
async function escolherRotina() {
  const api = await apiComo(GESTOR);
  const painel = (await (await api.get('/api/interno/painel?porPagina=50')).json()) as { itens: { id: string; status: string; empresa: { id: string } }[] };
  await api.dispose();
  const rotina = painel.itens.find((i) => i.status === 'DISPONIVEL') ?? painel.itens[0];
  return { rotinaId: rotina.id, empresaId: rotina.empresa.id };
}

async function esperarTela(page: Page) {
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.getByText(/^Carregando\.\.\.$/)).toHaveCount(0);
}

/** Quanto a página passa da largura da tela (0 = sem rolagem lateral). */
const sobraLateral = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth');

/** Abre tudo o que está recolhido na tela ("Ver mais", seções e detalhe da primeira linha). */
async function abrirTudo(page: Page) {
  const fechados = page.locator('[data-testid^="ver-mais-"][aria-expanded="false"]:not([aria-disabled="true"])');
  for (let i = 0; i < 20 && (await fechados.count()) > 0; i++) {
    await fechados.first().click();
    // Um bloco que carrega ao abrir pode ter outros recolhidos dentro ("Documentos por tributação", D358)
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  }
  await expect(fechados).toHaveCount(0);
  const detalhe = page.getByTestId('abrir-empresa').first();
  if (await detalhe.isVisible()) await detalhe.click();
  await page.waitForLoadState('networkidle').catch(() => undefined);
}

test.describe('Gestor — telas simplificadas', () => {
  test('390 px: nenhuma tela tem rolagem lateral, com o "Ver mais" fechado e aberto', async ({ page }) => {
    test.setTimeout(180_000);
    const { rotinaId, empresaId } = await escolherRotina();
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, GESTOR);
    const varrer = async (telas: string[]) => {
      for (const endereco of telas) {
        await page.goto(endereco);
        await esperarTela(page);
        expect.soft(await sobraLateral(page), `${endereco}: rolagem lateral`).toBeLessThanOrEqual(0);
        if (endereco.startsWith('/interno/rotinas/')) {
          // D549 — a rotina é a janela da empresa, por cima da tela de trás
          await emCadaAba(page, async (aba) => expect.soft(await sobraLateral(page), `${endereco}, aba ${aba}: rolagem lateral`).toBeLessThanOrEqual(0));
          continue;
        }
        await abrirTudo(page);
        expect.soft(await sobraLateral(page), `${endereco}, com tudo aberto: rolagem lateral`).toBeLessThanOrEqual(0);
      }
    };
    await varrer(['/interno/gestao', '/interno/painel', '/interno/empresas', '/notificacoes', `/interno/rotinas/${rotinaId}`, `/interno/empresas/${empresaId}`, '/interno/calendario', '/interno/indicadores']);
    // A tabela de empresas vira lista de cartões (o cabeçalho da tabela some)
    await page.goto('/interno/empresas');
    await expect(page.getByTestId('numero-empresa').first()).toBeVisible();
    await expect(page.getByTestId('linha-empresa').first()).not.toHaveCSS('display', 'table-row');
    await print(page, '341-gestor-empresas-cartoes-390');

    // Telas de operação e a rotina com todas as ações: Administrador
    await page.context().clearCookies();
    await entrar(page, ADMIN);
    await varrer([
      '/interno/gestao',
      `/interno/rotinas/${rotinaId}`,
      '/interno/documentos',
      '/interno/documentos?aba=tributacao',
      '/interno/importar?aba=documentos',
      '/interno/importar?aba=demandas',
      '/interno/importar?aba=sem-movimento',
      '/interno/importar?aba=empresas',
      '/interno/conferencia?aba=guias',
      '/interno/conferencia?aba=documentos',
    ]);
  });

  test('Gestão: 5 indicadores no topo, "Pendências da equipe" e o resto em "Ver mais", que abre, fecha e fica guardado', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await entrar(page, GESTOR);
    await page.goto('/interno/gestao');
    const faixa = page.getByTestId('faixa-vencimentos');
    const indicadores = ['contador-ATRASADAS', 'contador-HOJE', 'contador-PROXIMOS_3', 'indicador-conferencia', 'indicador-concluidas'];
    for (const id of indicadores) await expect(faixa.getByTestId(id)).toBeInViewport({ ratio: 1 }); // sem rolar a página
    await expect(faixa.getByTestId('valor-contador')).toHaveCount(indicadores.length);
    // D339 (muda a D322): para a Gestora ele abre o Painel só para consulta; para o Administrador continua abrindo a
    // tela que resolve (e2e/42). O clique e o número batendo com a lista estão no roteiro 51.
    for (const id of ['indicador-conferencia']) await expect(faixa.getByTestId(id)).toHaveAttribute('href', /^\/interno\/painel\?/);

    await expect(page.getByRole('heading', { name: 'Pendências da equipe' })).toBeVisible();
    const verMais = page.getByTestId('visao-gestao');
    await expect(verMais.getByRole('heading', { name: 'Ver mais', exact: true })).toBeVisible();
    for (const secao of ['Reconciliação da competência', 'Carteiras dos fiscais', 'Empresas por situação', 'Perto da data recomendada', 'Guias vencidas sem informação de pagamento', 'Grupos com responsabilidade dividida']) {
      await expect(verMais.getByRole('button', { name: new RegExp(`^${secao}`) })).toHaveAttribute('aria-expanded', 'false');
    }
    await print(page, '342-gestor-gestao-390');

    // Abre, fica guardado ao recarregar e fecha
    await expect(page.getByTestId('carga-por-fiscal')).toHaveCount(0);
    await abrirVerMais(page, 'carteiras');
    await expect(page.getByTestId('carga-por-fiscal')).toBeVisible();
    await print(page, '343-gestor-gestao-ver-mais-aberto-390');
    await page.reload();
    await expect(page.getByTestId('ver-mais-carteiras')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('carga-por-fiscal')).toBeVisible();
    await page.getByTestId('ver-mais-carteiras').click();
    await expect(page.getByTestId('carga-por-fiscal')).toHaveCount(0);
  });

  test('Painel: 6 situações à vista, as outras em "Ver mais situações" (abertas se uma delas é o filtro em uso)', async ({ page }) => {
    await entrar(page, GESTOR);
    await page.goto('/interno/painel?competencia=2026-11');
    const cartoes = page.getByTestId('cartoes-painel').locator('button[aria-pressed]'); // sem os "i" de ajuda
    await expect(cartoes).toHaveCount(6);
    for (const nome of ['Atrasadas', 'Docs pendentes', 'Novos arquivos', 'Em apuração', 'Prontos para envio', 'Guia disponível']) await expect(cartoes.filter({ hasText: nome })).toHaveCount(1);
    const mais = page.getByTestId('ver-mais-situacoes');
    await expect(mais).toHaveText('Ver mais situações (3)');
    await mais.click();
    await expect(cartoes).toHaveCount(9);
    await expect(mais).toHaveText('Ver menos');
    await mais.click();
    await expect(cartoes).toHaveCount(6);
    await print(page, '344-gestor-painel');

    await page.goto('/interno/painel?competencia=2026-11&status=PROGRAMADO');
    await expect(cartoes).toHaveCount(9);
    await expect(cartoes.filter({ hasText: 'Programadas' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Empresas, rotina, ficha e Indicadores: só o essencial à vista; o resto abre no detalhe ou em "Ver mais"', async ({ page }) => {
    const { rotinaId, empresaId } = await escolherRotina();
    await entrar(page, GESTOR);
    // Empresas: o detalhe da linha traz o que saiu das colunas
    await page.goto('/interno/empresas');
    await expect(page.getByTestId('detalhe-empresa')).toHaveCount(0);
    await page.getByTestId('abrir-empresa').first().click();
    for (const rotulo of ['Inscrição estadual', 'Inscrição municipal', 'Local', 'Usuários']) await expect(page.getByTestId('detalhe-empresa')).toContainText(rotulo);
    await page.getByTestId('abrir-empresa').first().click();
    await expect(page.getByTestId('detalhe-empresa')).toHaveCount(0);

    // D549 — a rotina é a janela da empresa: o histórico só abre ao clicar
    await page.goto(`/interno/rotinas/${rotinaId}?aba=rotina`);
    await page.getByTestId('janela-empresa').getByTestId('ver-historico').first().click();
    await print(page, '345-gestor-rotina-historico-aberto');

    await page.goto(`/interno/empresas/${empresaId}`);
    await abrirVerMais(page, 'ficha-preferencia');
    await expect(page.getByTestId('ver-mais-painel-ficha-preferencia')).toBeVisible();

    await page.goto('/interno/indicadores');
    await expect(page.getByTestId('indicadores-principais').locator('> *')).toHaveCount(4);
    await expect(page.getByTestId('indicadores-graficos').locator('> *')).toHaveCount(2);
    await expect(page.getByTestId('tabela-evolucao')).toHaveCount(0);
    await abrirVerMais(page, 'indicadores-evolucao');
    await expect(page.getByTestId('tabela-evolucao')).toBeVisible();
    await print(page, '346-gestor-indicadores');
  });

  test('filtros: os principais à vista, os demais em "Mais filtros", todos na URL (recarregar mantém)', async ({ page }) => {
    await entrar(page, GESTOR);
    // Gestão: o indicador filtra a lista e vai para a URL
    await page.goto('/interno/gestao');
    await page.getByTestId('contador-ATRASADAS').click();
    await expect(page).toHaveURL(/faixa=ATRASADAS/);
    await page.reload();
    await expect(page.getByTestId('contador-ATRASADAS')).toHaveAttribute('aria-pressed', 'true');

    // Painel
    await page.goto('/interno/painel?competencia=2026-11');
    await expect(page.getByTestId('painel-filtros')).toBeHidden();
    await expect(page.getByTestId('botao-filtros')).toContainText('Mais filtros');
    await escolherResponsavel(page, 'Ana Fiscal');
    await expect(page).toHaveURL(/responsavelId=/);
    await page.getByLabel('Rotina', { exact: true }).selectOption({ label: 'Simples Nacional / DAS' });
    await expect(page).toHaveURL(/tipoRotinaId=/);
    await expect(page.getByTestId('filtros-em-uso-contagem')).toHaveCount(0); // os dois estão à vista
    await abrirFiltros(page);
    await page.getByLabel('Tributação', { exact: true }).selectOption('SIMPLES_NACIONAL');
    await expect(page).toHaveURL(/regime=SIMPLES_NACIONAL/);
    await expect(page.getByTestId('filtros-em-uso-contagem')).toHaveText('1');
    await page.reload();
    await expect(page.getByTestId('filtros-em-uso').getByTestId('filtro-em-uso')).toHaveText(['Rotina: Simples Nacional / DAS', 'Responsável: Ana Fiscal', 'Tributação: Simples Nacional']);
    await print(page, '347-gestor-painel-filtros-na-url');

    // Empresas: a busca também vai para a URL
    await page.goto('/interno/empresas');
    await buscarEmpresa(page, 'Alfa');
    await expect(page).toHaveURL(/busca=Alfa/);
    await page.getByLabel('Tributação', { exact: true }).selectOption('SIMPLES_NACIONAL');
    await expect(page).toHaveURL(/busca=Alfa.*regime=SIMPLES_NACIONAL|regime=SIMPLES_NACIONAL.*busca=Alfa/);
    await page.reload();
    await expect(page.getByLabel('Buscar empresa')).toHaveValue('Alfa');
    await expect(page.getByRole('link', { name: 'Empresa Alfa Comércio Ltda' })).toBeVisible();

    // Calendário e Indicadores
    await page.goto('/interno/calendario');
    await escolherResponsavel(page, 'Bruno Fiscal');
    await expect(page).toHaveURL(/responsavelId=/);
    await page.reload();
    await expect(page.getByLabel('Responsável', { exact: true }).locator('option:checked')).toHaveText(/^Bruno Fiscal \(\d+ empresas?\)$/);
    await page.goto('/interno/indicadores');
    await page.getByLabel('Rotina', { exact: true }).selectOption({ label: 'Simples Nacional / DAS' });
    await expect(page).toHaveURL(/tipoRotinaId=/);
    await page.reload();
    await expect(page.getByLabel('Rotina', { exact: true }).locator('option:checked')).toHaveText('Simples Nacional / DAS');

    // Análise de documentos e Conferência: Administrador (D320)
    await page.context().clearCookies();
    await entrar(page, ADMIN);
    await page.goto('/interno/documentos');
    await page.getByLabel('Competência', { exact: true }).selectOption('2026-11');
    await expect(page).toHaveURL(/competencia=2026-11/);
    await buscarEmpresa(page, 'Beta');
    await expect(page).toHaveURL(/busca=Beta/);
    await page.goto('/interno/conferencia?aba=documentos');
    await escolherResponsavel(page, 'Bruno Fiscal');
    await expect(page).toHaveURL(/responsavelId=/);
  });

  test('tema claro: fundo cinza-azulado, cartões brancos e cabeçalhos tingidos nas telas do gestor (nenhuma toda branca)', async ({ page }) => {
    const { rotinaId, empresaId } = await escolherRotina();
    await page.addInitScript(`try { localStorage.setItem('gcf:tema', 'claro') } catch (e) {}`);
    const fundoTingido = async (telas: string[]) => {
      for (const endereco of telas) {
        await page.goto(endereco);
        await esperarTela(page);
        expect(await page.evaluate<string>('getComputedStyle(document.body).backgroundColor'), endereco).toBe('rgb(245, 246, 248)'); // D523: #f5f6f8
      }
    };
    await entrar(page, ADMIN);
    await fundoTingido(['/interno/documentos', '/interno/importar?aba=documentos']);
    await page.context().clearCookies();
    await entrar(page, GESTOR);
    await fundoTingido(['/interno/gestao', '/interno/painel', '/interno/empresas', '/notificacoes', '/interno/indicadores', `/interno/rotinas/${rotinaId}`, `/interno/empresas/${empresaId}`]);
    await page.goto('/interno/empresas');
    const cabecalho = page.getByTestId('lista-empresas').locator('thead th').first();
    await expect(cabecalho).toHaveCSS('background-color', 'rgb(247, 248, 250)'); // D523: #f7f8fa
    await print(page, '348-gestor-empresas-tema-claro');
  });

  test('Fiscal: sem "Ver mais"; os filtros numa linha só, sem os cartões de situação (D515)', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11');
    await expect(page.locator('[data-area="gestao"]')).toHaveCount(0);
    await expect(page.getByTestId('filtros-atividades').getByRole('combobox', { name: 'Situação' })).toBeVisible();
    await expect(page.getByTestId('cartoes-painel')).toHaveCount(0);
    await expect(page.getByTestId('botao-filtros')).toHaveCount(0);
    await page.goto('/interno/empresas');
    // D328: a lista de empresas é a mesma para todos os perfis; as inscrições aparecem ao abrir a linha
    for (const coluna of ['Empresa', 'Situação', 'Responsável', 'Próximo vencimento']) await expect(page.getByRole('columnheader', { name: coluna, exact: true })).toBeVisible();
    await page.getByTestId('abrir-empresa').first().click();
    for (const rotulo of ['Inscrição estadual', 'Inscrição municipal']) await expect(page.getByTestId('detalhe-empresa').first()).toContainText(rotulo);
    const { rotinaId } = await (async () => {
      const r = await page.request.get('/api/interno/painel?competencia=2026-11&porPagina=1');
      return { rotinaId: ((await r.json()) as { itens: { id: string }[] }).itens[0].id };
    })();
    for (const endereco of [`/interno/rotinas/${rotinaId}`, '/interno/conferencia', '/interno/documentos', '/interno/calendario', '/notificacoes']) {
      await page.goto(endereco);
      await esperarTela(page);
      await expect(page.locator('[data-testid^="ver-mais-"]'), endereco).toHaveCount(0);
    }
    // A Gestão é do Gestor, do Supervisor e do Administrador: o Fiscal volta para as atividades dele
    await page.goto('/interno/gestao');
    await expect(page).toHaveURL(/\/interno\/minha-carteira$/);
  });
});
