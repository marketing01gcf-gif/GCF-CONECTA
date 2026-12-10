import { expect, test } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';

/**
 * Ajustes de 10/12 — item 1 (D252): o Fiscal vê e opera SOMENTE a própria carteira (dados SINTÉTICOS do seed).
 * Ana (fiscal1) responde por Alfa e Beta; Gama e Delta são do Bruno (fiscal2).
 * - Painel e Calendário do Fiscal sem "Todos os responsáveis"/"Responsável" e sem "Minha carteira".
 * - Nenhuma empresa do Bruno aparece para a Ana; a rotina do Bruno aberta pelo endereço dá "não encontrada".
 * - Gestor continua com os filtros e vê o escritório todo.
 */
test.describe.serial('Fiscal vê só a própria carteira', () => {
  test('Painel do Fiscal: sem filtro de responsável nem "Minha carteira"; só empresas da carteira dela', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11');
    await expect(page.getByRole('heading', { name: 'Painel de apuração fiscal' })).toBeVisible();
    await expect(page.getByLabel('Responsável', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'Todos os responsáveis' })).toHaveCount(0);
    await expect(page.getByLabel('Somente minha carteira')).toHaveCount(0);
    await expect(page.getByText('Empresa Alfa Comércio Ltda').first()).toBeVisible();
    await expect(page.getByText('Empresa Gama Indústria Ltda')).toHaveCount(0);
    await expect(page.getByText('Empresa Delta Distribuidora Ltda')).toHaveCount(0);
    // Link antigo pedindo o escritório todo ou outro responsável: continua só a carteira dela
    await page.goto('/interno/painel?competencia=2026-11&minhaCarteira=false');
    await expect(page.getByText('Empresa Alfa Comércio Ltda').first()).toBeVisible();
    await expect(page.getByText('Empresa Gama Indústria Ltda')).toHaveCount(0);
    await print(page, '287-fiscal-painel-sem-filtro-de-responsavel');
  });

  test('Calendário do Fiscal: sem "Todos os responsáveis" nem "Minha carteira"; só pendentes continua', async ({ page }) => {
    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/calendario');
    await expect(page.getByRole('heading', { name: 'Calendário interno' })).toBeVisible();
    await expect(page.getByLabel('Responsável', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'Todos os responsáveis' })).toHaveCount(0);
    await expect(page.getByLabel('Minha carteira', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Só pendentes')).toBeVisible();
    // Os eventos do mês só trazem empresas da carteira dela
    const eventos = (await (await page.request.get('/api/interno/calendario?de=2026-11-01&ate=2027-01-31&somentePendentes=false')).json()) as { empresa?: { razaoSocial?: string } | string }[];
    expect(JSON.stringify(eventos)).not.toContain('Gama');
    expect(JSON.stringify(eventos)).not.toContain('Delta');
    await print(page, '288-fiscal-calendario-sem-filtro-de-responsavel');
  });

  test('Fora da carteira: empresas, grupos e rotina do Bruno não aparecem; o endereço direto dá "não encontrada"', async ({ page }) => {
    // O ID da rotina da Gama vem de uma sessão do Gestor
    const gestor = await apiComo('gestor@gcf.local');
    const empresas = await (await gestor.get('/api/interno/empresas?busca=Gama&porPagina=5')).json();
    const cnpj = empresas.itens[0].cnpj as string;
    const painel = await (await gestor.get(`/api/interno/painel?competencia=2026-11&busca=${cnpj}&porPagina=5`)).json();
    const rotinaGama = painel.itens[0].id as string;
    const empresaGama = empresas.itens[0].id as string;
    await gestor.dispose();

    await entrar(page, 'fiscal1@gcf.local');
    await page.goto('/interno/empresas');
    await expect(page.getByText('Empresa Alfa Comércio Ltda').first()).toBeVisible();
    await expect(page.getByText('Empresa Gama Indústria Ltda')).toHaveCount(0);
    await expect(page.getByLabel('Somente minha carteira')).toHaveCount(0);
    // O grupo dividido (4 empresas para o Gestor) mostra só as empresas dela
    const grupos = (await (await page.request.get('/api/interno/grupos')).json()) as { nome: string; empresas: number }[];
    const meu = grupos.find((g) => g.nome === 'Grupo Exemplo Participações')!;
    expect(meu.empresas).toBeLessThan(4);
    await expect(page.getByTestId('cabecalho-grupo').filter({ hasText: 'Grupo Exemplo Participações' })).toContainText(`${meu.empresas} empresa${meu.empresas === 1 ? '' : 's'}`);
    await print(page, '289-fiscal-empresas-so-da-carteira');

    expect((await page.request.get(`/api/interno/rotinas/${rotinaGama}`)).status()).toBe(404);
    expect((await page.request.get(`/api/interno/empresas/${empresaGama}`)).status()).toBe(404);
    await page.goto(`/interno/rotinas/${rotinaGama}`);
    await expect(page.getByText('Rotina não encontrada.')).toBeVisible();
    await print(page, '290-fiscal-rotina-de-outra-carteira-nao-encontrada');

    // Conferência: sem o selo "Fora da sua carteira"
    await page.goto('/interno/conferencia');
    await expect(page.getByText('Fora da sua carteira')).toHaveCount(0);
  });

  test('Gestor continua com "Todos os responsáveis" e "Minha carteira" no Painel e no Calendário', async ({ page }) => {
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11');
    await expect(page.getByLabel('Responsável', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Somente minha carteira')).toBeVisible();
    await page.goto('/interno/calendario');
    await expect(page.getByLabel('Responsável', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Minha carteira', { exact: true })).toBeVisible();
    await print(page, '291-gestor-calendario-com-filtros');
  });
});
