import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { pdfDemo } from '../prisma/seed-util';
import { abrirGuiasParaPagar, apiComo, entrar, print } from './apoio';
import { ANA, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D520 — o ciclo da guia: venceu sem pagamento, sai da página do cliente e volta para o fiscal, que reenvia com juros e novo
 * vencimento. Quem paga envia o comprovante, que chega sozinho para a baixa. Dados sintéticos. Prints 514 a 519.
 * (Que a guia reenviada também volta quando vence está no vitest pagamentos.)
 */
test.describe.configure({ mode: 'serial' });

const TITULO = 'Guia do roteiro 81';
const pdf = (nome: string) => ({ name: nome, mimeType: 'application/pdf', buffer: pdfDemo(nome, ['Roteiro 81']) });
let empresaId: string;
let rotinaId: string;

const daLista = (page: Page, lista: 'guias-vencidas' | 'comprovantes-para-baixa') => page.getByTestId(lista).getByTestId('guia-para-resolver').filter({ hasText: TITULO });

async function clienteInforma(page: Page, botao: () => Promise<void>, comprovante: string) {
  await botao();
  const modal = page.getByRole('dialog', { name: 'Enviar comprovante' });
  await modal.locator('input[type=file]').setInputFiles(pdf(comprovante));
  await modal.locator('footer').getByRole('button', { name: 'Enviar comprovante' }).click();
  await expect(modal).toHaveCount(0);
}

test('a guia vencida sai da página do cliente e fica só o aviso, também no celular', async ({ page }) => {
  // O relógio do e2e é fixo em 10/12/2026. Guia vencida não se publica (D527): sai com data boa e o banco diz que venceu ontem
  const ana = await apiComo(ANA);
  const { itens } = (await (await ana.get('/api/interno/painel?competencia=2026-11&busca=Empresa Alfa&porPagina=50')).json()) as { itens: { id: string; empresa: { id: string }; status: string }[] };
  const rotina = itens.find((r) => ['DISPONIVEL', 'RECEBIMENTO_CONFIRMADO', 'EM_ANDAMENTO'].includes(r.status))!;
  expect(rotina, 'uma rotina da Alfa já em andamento').toBeTruthy();
  [empresaId, rotinaId] = [rotina.empresa.id, rotina.id];
  const { csrfToken } = (await (await ana.get('/api/auth/csrf')).json()) as { csrfToken: string };
  const criada = await ana.post(`/api/interno/rotinas/${rotinaId}/entregas`, {
    headers: { 'X-CSRF-Token': csrfToken },
    multipart: { tipo: 'GUIA', titulo: TITULO, vencimento: '2026-12-20', valorCentavos: '10000', arquivo: pdf('guia-81.pdf') },
  });
  expect(criada.status(), await criada.text()).toBe(201);
  const db = new PrismaClient({ datasources: { db: { url: 'file:./e2e.db' } } });
  await db.entrega.update({ where: { id: ((await criada.json()) as { id: string }).id }, data: { vencimento: new Date('2026-12-09T00:00:00Z') } });
  await db.$disconnect();
  await ana.dispose();

  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, 'responsavel@alfa.local');
  await abrirGuiasParaPagar(page, empresaId);
  await expect(page.getByTestId('guia-vencida-cliente').filter({ hasText: TITULO })).toContainText('venceu em 09/12/2026');
  await expect(page.getByTestId('guia-pendente').filter({ hasText: TITULO })).toHaveCount(0);
  await semRolagemLateral(page, 'guia vencida, 390 px');
  await print(page, '514-cliente-guia-vencida-390');
});

test('o fiscal reenvia pela janela da empresa, com juros e novo vencimento; o cliente recebe a nova', async ({ page, browser }) => {
  await entrar(page, ANA);
  await page.goto('/interno/minha-carteira');
  await esperarTela(page);
  await expect(daLista(page, 'guias-vencidas')).toContainText('venceu em 09/12/2026');
  await print(page, '515-fiscal-guias-vencidas');
  await page.goto('/interno/minha-carteira?competencia=2026-11&busca=Empresa%20Alfa');
  await esperarTela(page);
  await page.getByTestId('linha-empresa').first().click();
  const janela = page.getByTestId('janela-empresa');
  await janela.getByTestId('aba-documentos').click();
  const faixa = janela.getByTestId('guia-vencida-da-rotina').filter({ hasText: TITULO });
  await faixa.getByTestId('reenviar-guia').click();
  const modal = page.getByRole('dialog', { name: 'Reenviar guia com juros' });
  await expect(modal).toContainText('Venceu em 09/12/2026');
  await modal.locator('input[type=file]').setInputFiles(pdf('guia-81-juros.pdf'));
  await modal.getByLabel('Valor').fill('105,00');
  await modal.getByLabel(/Novo vencimento/).fill('2026-12-18');
  await print(page, '516-fiscal-reenviar-com-juros');
  await modal.getByRole('button', { name: 'Publicar para o cliente' }).click();
  await expect(modal).toHaveCount(0);
  await expect(faixa).toHaveCount(0);

  const cliente = await (await browser.newContext()).newPage();
  await entrar(cliente, 'responsavel@alfa.local');
  await abrirGuiasParaPagar(cliente, empresaId);
  await expect(cliente.getByTestId('guia-vencida-cliente').filter({ hasText: TITULO })).toHaveCount(0);
  const nova = cliente.getByTestId('guia-pendente').filter({ hasText: TITULO });
  await expect(nova).toContainText('105,00');
  await expect(nova).toContainText('18/12/2026');
  await print(cliente, '517-cliente-guia-nova');
  await clienteInforma(cliente, () => nova.getByRole('button', { name: 'Enviar comprovante' }).click(), 'comprovante-81.pdf');
  await cliente.context().close();
});

test('o comprovante chega sozinho para o fiscal; recusado volta ao cliente, aceito dá baixa', async ({ page, browser }) => {
  await entrar(page, ANA);
  const linha = daLista(page, 'comprovantes-para-baixa');
  await expect(linha.getByTestId('dar-baixa')).toBeVisible();
  await print(page, '518-fiscal-comprovantes-para-baixa');
  await linha.getByRole('button', { name: /^Recusar/ }).click();
  const modal = page.getByRole('dialog', { name: 'Recusar comprovante' });
  await modal.getByLabel(/Motivo/).fill('O comprovante é de outra guia.');
  await modal.getByRole('button', { name: 'Recusar e avisar o cliente' }).click();
  await expect(linha).toHaveCount(0);

  const cliente = await (await browser.newContext()).newPage();
  await entrar(cliente, 'responsavel@alfa.local');
  await cliente.goto(`/empresas/${empresaId}/rotinas/${rotinaId}`);
  const guia = cliente.getByTestId('entrega-cliente').filter({ hasText: TITULO });
  await expect(guia).toContainText('O comprovante é de outra guia.');
  await expect(guia).toContainText('Confira e envie o comprovante de novo.'); // D543
  await clienteInforma(cliente, () => guia.getByRole('button', { name: 'Enviar comprovante' }).click(), 'comprovante-81-certo.pdf');

  await page.reload();
  await linha.getByTestId('dar-baixa').click();
  await expect(linha).toHaveCount(0);
  await cliente.reload();
  await expect(guia).toContainText('Pagamento verificado');
  await print(cliente, '519-cliente-pagamento-verificado');
  await cliente.context().close();
});

test('outro fiscal não vê as guias desta carteira', async () => {
  const bruno = await apiComo('fiscal2@gcf.local');
  expect(await (await bruno.get('/api/interno/minha-carteira')).text()).not.toContain(TITULO);
  // O roteiro 13 leva a Alfa para o Bruno; por isso, a conferência usa uma rotina que é só da carteira da Ana
  const ana = await apiComo(ANA);
  const ids = async (api: typeof ana) => ((await (await api.get('/api/interno/painel?porPagina=100')).json()) as { itens: { id: string }[] }).itens.map((i) => i.id);
  const doBruno = new Set(await ids(bruno));
  const soDaAna = (await ids(ana)).find((id) => !doBruno.has(id))!;
  expect(soDaAna, 'uma rotina só da Ana').toBeTruthy();
  expect((await bruno.get(`/api/interno/rotinas/${soDaAna}`)).status()).toBe(404);
  await ana.dispose();
  await bruno.dispose();
});
