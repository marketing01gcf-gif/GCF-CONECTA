import { expect, test } from '@playwright/test';
import { apiComo, entrar, print, URL_E2E } from './apoio';
import { ADMIN, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D608 — Configurações › Rotinas automáticas: um interruptor Ativa/Pausada em cada rotina, só para o Administrador, com
 * registro na auditoria (pedido do T.I. de 30/12/2026). O roteiro pausa uma rotina e ativa de novo: o banco fica como estava.
 * Prints 630 e 631. D614 — os alertas de prazos não rodam em feriado cadastrado: print 639.
 */
type Linha = { nome: string; pausada: boolean };
const ROTINA = 'limpeza-sessoes';

test.describe.configure({ mode: 'serial' });

test('Administrador: pausa uma rotina pelo interruptor, o "Executar agora" trava, e a auditoria registra', async ({ page }) => {
  await entrar(page, ADMIN);
  await page.goto('/interno/configuracoes');
  await esperarTela(page);
  const linhas = page.getByTestId('rotina-automatica');
  await expect(linhas).toHaveCount(6);

  // D610 — os alertas de prazos: de segunda a sexta, às 9h15
  const alertas = page.locator('[data-testid="rotina-automatica"][data-nome="alertas-diarios"]');
  await expect(alertas).toContainText('De segunda a sexta, às 9h15');
  await expect(alertas).toContainText('15 9 * * 1-5');
  await expect(alertas).toHaveAttribute('data-situacao', 'ATIVA');
  // D614 — nem em feriado cadastrado em Configurações › Feriados
  await expect(alertas).toContainText('Não roda no sábado, no domingo nem em feriado cadastrado em Feriados');

  // D609 — a retenção de arquivos nasce pausada, com o aviso de que não apaga nada
  const retencao = page.locator('[data-testid="rotina-automatica"][data-nome="retencao-arquivos"]');
  await expect(retencao).toHaveAttribute('data-situacao', 'PAUSADA');
  await expect(retencao).toContainText('não apaga nada');
  // D616 — prazo de 6 anos confirmado; a cópia permanente (Dropbox) fica para depois do lançamento
  await expect(retencao).toContainText('O prazo de guarda é de 6 anos');
  await expect(retencao).toContainText('Dropbox, depois do lançamento');
  await expect(retencao.getByRole('button', { name: 'Executar agora' })).toBeDisabled();
  await expect(page.getByText(/Sem efeito desde 30\/12\/2026: nenhum arquivo é apagado/)).toBeVisible();
  const linha = page.locator(`[data-testid="rotina-automatica"][data-nome="${ROTINA}"]`);
  const interruptor = linha.getByRole('switch');
  await expect(linha).toHaveAttribute('data-situacao', 'ATIVA');
  await expect(interruptor).toBeChecked();
  await expect(linha.getByRole('button', { name: 'Executar agora' })).toBeEnabled();

  // Pausar
  await linha.getByText('Ativa', { exact: true }).click();
  await expect(linha).toHaveAttribute('data-situacao', 'PAUSADA');
  await expect(linha.getByText('Pausada', { exact: true })).toBeVisible();
  await expect(interruptor).not.toBeChecked();
  await expect(linha.getByRole('button', { name: 'Executar agora' })).toBeDisabled();
  await expect(page.getByText('Rotina pausada.')).toBeVisible();
  await print(page, '630-rotinas-automaticas-pausada');

  // O servidor também recusa a execução manual da rotina pausada
  const api = await apiComo(ADMIN);
  const { csrfToken } = (await (await api.get('/api/auth/csrf')).json()) as { csrfToken: string };
  expect((await api.post(`/api/interno/tarefas/${ROTINA}/executar`, { headers: { 'x-csrf-token': csrfToken } })).status()).toBe(409);

  // Recarregar não perde a situação
  await page.reload();
  await esperarTela(page);
  await expect(linha).toHaveAttribute('data-situacao', 'PAUSADA');

  // Fica na auditoria
  await page.goto('/interno/auditoria');
  await esperarTela(page);
  await expect(page.locator('code', { hasText: 'tarefa.pausada' }).first()).toBeVisible();
});

test('Administrador, no celular: ativa de novo; o interruptor tem 44 px e a tela não rola para o lado', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL: URL_E2E, reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await entrar(page, ADMIN);
  await page.goto('/interno/configuracoes');
  await esperarTela(page);
  const linha = page.locator(`[data-testid="rotina-automatica"][data-nome="${ROTINA}"]`);
  await expect(linha).toHaveAttribute('data-situacao', 'PAUSADA');
  await linha.scrollIntoViewIfNeeded();
  await semRolagemLateral(page, 'configurações 390');
  const rotulo = linha.locator('label');
  expect((await rotulo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await print(page, '631-rotinas-automaticas-celular');

  await rotulo.tap();
  await expect(linha).toHaveAttribute('data-situacao', 'ATIVA');
  await expect(linha.getByRole('button', { name: 'Executar agora' })).toBeEnabled();
  await contexto.close();

  const api = await apiComo(ADMIN);
  const lista = (await (await api.get('/api/interno/tarefas')).json()) as Linha[];
  expect(lista.find((t) => t.nome === ROTINA)!.pausada).toBe(false);
});

test('D614 — a tela Feriados avisa que, em feriado cadastrado, os alertas de prazos não são enviados', async ({ page }) => {
  await entrar(page, ADMIN);
  await page.goto('/interno/feriados');
  await esperarTela(page);
  await expect(page.getByText('alertas de prazos não são enviados')).toBeVisible();
  await expect(page.getByText(/a rodada\s+anterior já adianta os avisos, e a do dia útil seguinte envia o que faltar/)).toBeVisible();
  await semRolagemLateral(page, 'feriados 1366');
  await print(page, '639-feriados-alertas-nao-saem');
});
