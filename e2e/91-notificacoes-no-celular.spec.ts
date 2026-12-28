import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { pdfDemo } from '../prisma/seed-util';
import { abrirEmpresasDaFila, entrar, print } from './apoio';
import { ANA, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D534 — celular: o sino e a lista de notificações buscam novidades sozinhos (30 s e ao voltar para o portal), e um texto
 * comprido sem espaços quebra dentro da tela, na área do cliente e na do Fiscal. Dados sintéticos. Prints 569 a 573.
 */
test.describe.configure({ mode: 'serial' });

const LONGO = 'h'.repeat(140);
const db = new PrismaClient({ datasources: { db: { url: `file:${path.resolve('prisma/e2e.db').replace(/\\/g, '/')}` } } });
const CELULAR = { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true };
let empresaId: string;
let rotinaId: string;
let usuarioId: string;

const avisar = (titulo: string, mensagem: string) => db.notificacao.create({ data: { usuarioId, empresaId, tipo: 'DOCUMENTO_SOLICITADO', titulo, mensagem } });

/** Trechos do texto comprido que passam das bordas da tela ou são cortados para o lado por quem está em volta. */
async function textoDentroDaTela(page: Page, onde: string) {
  await expect(page.getByText(/h{40}/).first(), `${onde}: o texto comprido aparece`).toBeVisible();
  const fora = await page.evaluate<string[]>(`(() => {
    const ruins = [];
    const nos = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (nos.nextNode()) {
      const no = nos.currentNode;
      if (!/h{40}/.test(no.textContent) || !no.parentElement.checkVisibility()) continue;
      const faixa = document.createRange();
      faixa.selectNodeContents(no);
      const r = faixa.getBoundingClientRect();
      // Nome de arquivo em uma linha só, com "..." no fim: é o corte previsto
      if (r.width === 0 || getComputedStyle(no.parentElement).textOverflow === 'ellipsis') continue;
      let limite = document.documentElement.clientWidth;
      for (let e = no.parentElement; e; e = e.parentElement) if (getComputedStyle(e).overflowX !== 'visible') limite = Math.min(limite, e.getBoundingClientRect().right);
      if (r.left < 0 || r.right > limite + 1) ruins.push(no.parentElement.tagName + '.' + no.parentElement.className + ' ' + Math.round(r.right) + ' > ' + Math.round(limite));
    }
    return ruins;
  })()`);
  expect.soft(fora, `${onde}: texto fora da tela`).toEqual([]);
  await semRolagemLateral(page, onde);
}

test.beforeAll(async () => {
  const rotina = await db.rotinaCompetencia.findFirstOrThrow({
    where: { empresa: { razaoSocial: { startsWith: 'Empresa Alfa' } }, tipoRotina: { codigo: 'SIMPLES_DAS' }, competencia: { ano: 2026, mes: 11 } },
  });
  [empresaId, rotinaId] = [rotina.empresaId, rotina.id];
  usuarioId = (await db.usuario.findFirstOrThrow({ where: { email: 'responsavel@alfa.local' } })).id;
});
test.afterAll(() => db.$disconnect());

test('o sino e a lista mostram o aviso novo sozinhos: ao voltar para o portal e a cada 30 segundos', async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await (await browser.newContext(CELULAR)).newPage();
  await entrar(page, 'responsavel@alfa.local');
  await page.goto('/notificacoes');
  await esperarTela(page);
  const sino = page.getByTestId('sino-notificacoes');
  const antes = await db.notificacao.count({ where: { usuarioId, lidaEm: null, OR: [{ empresaId: null }, { empresaId }] } });
  const passivas: (string | undefined)[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/notificacoes?')) passivas.push(r.headers()['x-atividade-passiva']);
  });

  await avisar('Aviso ao voltar 91', 'Chegou com o celular bloqueado.');
  await page.evaluate("document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))");
  await expect(page.getByText('Aviso ao voltar 91')).toBeVisible({ timeout: 5_000 });
  await expect(sino).toHaveAccessibleName(`${antes + 1} notificações não lidas`);

  await avisar('Aviso com a tela aberta 91', 'Chegou sem ninguém tocar na tela.');
  await expect(page.getByText('Aviso com a tela aberta 91')).toBeVisible({ timeout: 35_000 });
  await expect(sino).toHaveAccessibleName(`${antes + 2} notificações não lidas`, { timeout: 35_000 });
  // A busca automática não conta como uso: a sessão parada continua expirando
  expect(passivas.length).toBeGreaterThan(0);
  expect(passivas.every((v) => v === '1')).toBe(true);
  await page.context().close();
});

test('texto comprido na lista: quebra, para em 3 linhas, abre inteiro, e "Marcar como lida" fica em linha própria', async ({ browser }) => {
  await avisar(`Pedido ${LONGO}`, `Envie ${LONGO}${LONGO}${LONGO}`);
  const page = await (await browser.newContext(CELULAR)).newPage();
  await entrar(page, 'responsavel@alfa.local');
  await page.goto('/notificacoes');
  await esperarTela(page);
  await textoDentroDaTela(page, 'notificações 360');
  const item = page.getByTestId('notificacao').filter({ hasText: LONGO }).first();
  const texto = item.getByTestId('texto-da-notificacao');
  expect((await texto.boundingBox())!.height).toBeLessThanOrEqual(62); // 3 linhas de 20 px
  const marcar = item.getByRole('button', { name: 'Marcar como lida' });
  const [caixaMarcar, caixaData] = [(await marcar.boundingBox())!, (await item.getByText(/\d{2}\/\d{2}\/\d{4}/).last().boundingBox())!];
  expect(caixaMarcar.y).toBeGreaterThanOrEqual(caixaData.y + caixaData.height);
  expect(caixaMarcar.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: 'e2e/prints/569-notificacoes-texto-longo-celular.png' });

  const completo = item.getByTestId('texto-completo');
  await completo.tap();
  await expect(completo).toHaveText('Mostrar menos');
  expect((await texto.boundingBox())!.height).toBeGreaterThan(62);
  await textoDentroDaTela(page, 'notificações 360, texto aberto');
  await completo.tap();
  await marcar.tap();
  await expect(marcar).toHaveCount(0);

  // Aviso curto não ganha o botão
  await expect(page.getByTestId('notificacao').filter({ hasText: 'Aviso ao voltar 91' }).getByTestId('texto-completo')).toHaveCount(0);
  await page.context().close();
});

test('computador: "Marcar como lida" continua à direita do texto', async ({ page }) => {
  await avisar(`Computador ${LONGO}`, LONGO.repeat(6));
  await entrar(page, 'responsavel@alfa.local');
  await page.goto('/notificacoes');
  await esperarTela(page);
  await textoDentroDaTela(page, 'notificações 1366');
  const item = page.getByTestId('notificacao').filter({ hasText: `Computador ${LONGO}` });
  const [texto, marcar] = [(await item.getByTestId('texto-da-notificacao').boundingBox())!, (await item.getByRole('button', { name: 'Marcar como lida' }).boundingBox())!];
  expect(marcar.x).toBeGreaterThanOrEqual(texto.x + texto.width);
  await print(page, '570-notificacoes-texto-longo-computador');
});

test('o mesmo texto no Início, nos pedidos, na Análise de documentos e na janela da empresa', async ({ browser }) => {
  test.setTimeout(120_000);
  const [cliente, fiscal] = [await (await browser.newContext(CELULAR)).newPage(), await (await browser.newContext(CELULAR)).newPage()];
  await entrar(fiscal, ANA);
  await fiscal.goto(`/interno/rotinas/${rotinaId}?aba=pedir`);
  const pedir = fiscal.getByTestId('pedir-ao-cliente');
  await pedir.getByLabel('Tipo de documento').selectOption({ label: 'Outro documento' });
  await pedir.getByLabel(/^Título/).fill(LONGO);
  await pedir.getByLabel(/^Instru/).fill(LONGO);
  await pedir.getByRole('button', { name: 'Pedir ao cliente' }).click();
  await expect(pedir.getByTestId('ja-pedidos')).toContainText(LONGO);
  await textoDentroDaTela(fiscal, 'rotina do fiscal');

  await entrar(cliente, 'responsavel@alfa.local');
  const noInicio = async (onde: string) => {
    await cliente.goto(`/empresas/${empresaId}`);
    await cliente.getByTestId('aviso-documentos-pendentes').tap();
    await textoDentroDaTela(cliente, onde);
  };
  await noInicio('Início do cliente');
  const escolha = cliente.waitForEvent('filechooser');
  await cliente.getByTestId('pedido-escritorio').filter({ hasText: LONGO }).getByTestId('anexar-documento').tap();
  await (await escolha).setFiles({ name: `${LONGO}.pdf`, mimeType: 'application/pdf', buffer: pdfDemo('longo-91', ['Roteiro 91, documento fictício']) });
  const confirmar = cliente.getByRole('dialog', { name: 'Confirmar envio' });
  await expect(confirmar).toBeVisible();
  await textoDentroDaTela(cliente, 'confirmar envio');
  await confirmar.getByRole('button', { name: 'Enviar', exact: true }).tap();
  await expect(confirmar).toHaveCount(0);
  await expect(cliente.getByText(/enviado\. A equipe fiscal vai analisar/)).toBeVisible();
  await textoDentroDaTela(cliente, 'aviso de enviado');

  // Fiscal: Análise de documentos, aberta, e o pedido de complemento
  await fiscal.goto('/interno/documentos');
  await abrirEmpresasDaFila(fiscal);
  await textoDentroDaTela(fiscal, 'análise, lista');
  await fiscal.getByTestId('item-fila').filter({ hasText: LONGO }).tap();
  await expect(fiscal.getByTestId('detalhe-documento')).toBeVisible();
  await textoDentroDaTela(fiscal, 'análise, documento aberto');
  await fiscal.getByTestId('detalhe-documento').scrollIntoViewIfNeeded();
  await fiscal.screenshot({ path: 'e2e/prints/571-analise-texto-longo-celular.png' });
  await fiscal.getByRole('button', { name: 'Pedir complemento' }).tap();
  const complemento = fiscal.getByRole('dialog');
  await complemento.getByRole('textbox').fill(LONGO);
  await textoDentroDaTela(fiscal, 'janela do complemento');
  await complemento.getByRole('button', { name: /Pedir complemento|Enviar|Solicitar/ }).tap();
  await expect(complemento).toHaveCount(0);

  await fiscal.goto('/interno/minha-carteira?competencia=2026-11&busca=Empresa%20Alfa');
  await esperarTela(fiscal);
  await fiscal.getByTestId('linha-empresa').filter({ hasText: 'Empresa Alfa' }).tap();
  const janela = fiscal.getByTestId('janela-empresa');
  await janela.getByTestId('abas-no-celular').selectOption('pedir');
  const rotina = janela.getByTestId('pedir-ao-cliente').getByLabel('Rotina', { exact: true });
  if (await rotina.count()) await rotina.selectOption(rotinaId);
  await textoDentroDaTela(fiscal, 'janela da empresa, já pedidos');

  // Cliente: o complemento volta ao aviso amarelo, a Meus envios, à rotina e às notificações
  await noInicio('Início do cliente, complemento');
  await cliente.screenshot({ path: 'e2e/prints/572-inicio-texto-longo-celular.png' });
  for (const [onde, endereco] of [
    ['meus envios', `/empresas/${empresaId}/envios?competencia=todas`],
    ['rotina do cliente', `/empresas/${empresaId}/rotinas/${rotinaId}`],
    ['notificações', '/notificacoes'],
  ]) {
    await cliente.goto(endereco);
    await esperarTela(cliente);
    await textoDentroDaTela(cliente, onde);
  }
  await cliente.context().close();
  await fiscal.context().close();
});

test('a janela "notificações não lidas" ao entrar também quebra o texto', async ({ browser }) => {
  const page = await (await browser.newContext(CELULAR)).newPage();
  await entrar(page, 'responsavel@alfa.local', { avisosAoEntrar: true });
  await page.goto(`/empresas/${empresaId}`);
  await expect(page.getByTestId('avisos-obrigatorios')).toBeVisible();
  await textoDentroDaTela(page, 'avisos ao entrar');
  await page.getByTestId('aviso-abrir').filter({ hasText: LONGO }).first().tap();
  await textoDentroDaTela(page, 'aviso aberto');
  await page.screenshot({ path: 'e2e/prints/573-aviso-aberto-texto-longo-celular.png' });
  await page.context().close();
});
