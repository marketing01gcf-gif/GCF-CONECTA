import { expect, test, type APIRequestContext } from '@playwright/test';
import { abrirEmpresasDaFila, apiComo, entrar, print } from './apoio';
import { aceitar, central, CLIENTE, empresaDaSessao, enviarAvulso, EQUIPE, pedirComplemento } from './apoioEnvios';

/**
 * D352 (A-1 / E-27 / D-23 da auditoria) — duas pessoas no mesmo documento: só a primeira análise vale. Quem ficou com a
 * tela desatualizada lê quem já analisou, e a tela recarrega com a situação atual. Cada cenário usa um envio próprio,
 * feito pela API do portal com um PDF SINTÉTICO. Prints a partir do 430.
 */
const ANA = 'fiscal1@gcf.local';
const MOTIVO = 'Falta a página 2 do extrato.';

let cliente: APIRequestContext;
let ana: APIRequestContext;
let admin: APIRequestContext;
let alfaId: string;
let nomeDaAna: string;

const situacao = async (id: string) => (await central(cliente, alfaId)).solicitacoes.find((s) => s.id === id)!;

test.beforeAll(async () => {
  cliente = await apiComo(CLIENTE);
  ana = await apiComo(ANA);
  admin = await apiComo(EQUIPE);
  alfaId = (await empresaDaSessao(cliente, 'Empresa Alfa')).id;
  nomeDaAna = ((await (await ana.get('/api/auth/me')).json()) as { usuario: { nome: string } }).usuario.nome;
});

test.afterAll(async () => {
  for (const api of [cliente, ana, admin]) await api?.dispose();
});

test('D352: na Análise, o complemento pedido depois do aceite da Ana não vale — aviso com o nome dela, e o documento sai da fila', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const titulo = 'Extrato de aplicação (D352 fila)';
  const envio = await enviarAvulso(cliente, alfaId, titulo);
  await entrar(page, EQUIPE);
  await page.goto('/interno/documentos');
  const item = page.locator(`[data-testid="item-fila"][data-id="${envio.id}"]`);
  await abrirEmpresasDaFila(page);
  await item.click();
  await page.getByTestId('acoes-documento').getByRole('button', { name: 'Pedir complemento' }).click();
  const janela = page.getByRole('dialog', { name: `Pedir complemento — ${titulo}` });
  await janela.getByLabel(/Motivo/).fill(MOTIVO);

  // Enquanto o Administrador escreve, a Ana aceita
  await aceitar(ana, envio.id);
  await janela.getByRole('button', { name: 'Enviar ao cliente' }).click();

  await expect(page.getByText(`Este documento já foi analisado por ${nomeDaAna}.`)).toBeVisible();
  await expect(janela).toHaveCount(0);
  await expect(item).toHaveCount(0);
  // Print direto: a troca do PDF na pré-visualização deixa a espera por "rede ociosa" do print() sem fim
  await page.screenshot({ path: 'e2e/prints/430-analise-ja-feita-fila.png' });
  // O cliente continua com o documento aceito, sem complemento pedido
  expect(await situacao(envio.id)).toMatchObject({ status: 'ACEITO', motivoRecusa: null });
});

test('D352: na rotina, "Aceitar" depois do complemento pedido pela Ana não vale — a tela mostra o complemento (390 px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const titulo = 'Comprovante de aluguel (D352 rotina)';
  const envio = await enviarAvulso(cliente, alfaId, titulo);
  await entrar(page, EQUIPE);
  await page.goto(`/interno/rotinas/${envio.rotina.id}?aba=pedir`);
  const linha = page.locator('li').filter({ hasText: titulo }).filter({ has: page.getByTestId('acoes-pedido') });
  const botao = linha.getByRole('button', { name: 'Aceitar' });
  await botao.scrollIntoViewIfNeeded();

  await pedirComplemento(ana, envio.id, MOTIVO);
  await botao.click();

  await expect(page.getByText(`Este documento já foi analisado por ${nomeDaAna}.`)).toBeVisible();
  await expect(linha).toContainText(`Complemento pedido: ${MOTIVO}`);
  await expect(linha.getByRole('button', { name: 'Aceitar' })).toHaveCount(0);
  expect(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(0);
  await print(page, '431-analise-ja-feita-rotina-390');
  expect(await situacao(envio.id)).toMatchObject({ status: 'COMPLEMENTO_SOLICITADO', motivoRecusa: MOTIVO });
});

test('D352: documento já aceito continua podendo receber pedido de complemento, pela tela da rotina que o mostra aceito', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const titulo = 'Notas de serviço (D352 aceito)';
  const envio = await enviarAvulso(cliente, alfaId, titulo);
  await aceitar(ana, envio.id);
  await entrar(page, EQUIPE);
  await page.goto(`/interno/rotinas/${envio.rotina.id}?aba=pedir`);
  const linha = page.locator('li').filter({ hasText: titulo }).filter({ has: page.getByTestId('acoes-pedido') });
  await linha.getByRole('button', { name: 'Pedir complemento' }).click();
  const janela = page.getByRole('dialog', { name: `Pedir complemento — ${titulo}` });
  await janela.getByLabel(/Motivo/).fill(MOTIVO);
  await janela.getByRole('button', { name: 'Enviar ao cliente' }).click();
  await expect(page.getByText('Complemento solicitado. O cliente foi avisado.')).toBeVisible();
  await expect(linha).toContainText(`Complemento pedido: ${MOTIVO}`);
  expect(await situacao(envio.id)).toMatchObject({ status: 'COMPLEMENTO_SOLICITADO', motivoRecusa: MOTIVO });
});
