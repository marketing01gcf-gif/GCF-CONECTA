import fs from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';
import { pdfDemo } from '../prisma/seed-util';
import { textoFaltamPedidos } from '../shared/etapaCliente';
import { abrirEmpresasDaFila, darMotivo, entrar, print } from './apoio';
import { ANA, SUPERVISORA, abrirAnexar, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D527 — o envio nos dois sentidos, só pelas telas: o fiscal pede, o cliente envia, o fiscal recebe na Análise e aceita; o fiscal
 * publica a guia, o cliente vê, baixa e confirma. A rotina começa com o vencimento já passado, o caso que falhava: a guia saía
 * "publicada" e o cliente não a via. D528: o Supervisor publica a
 * vencida com justificativa. O pedido também sai da janela da empresa. Dados sintéticos. Prints 557 a 562.
 */
test.describe.configure({ mode: 'serial' });

const PEDIDO = 'Contrato do roteiro 89';
const pdf = (nome: string) => ({ name: nome, mimeType: 'application/pdf', buffer: pdfDemo(nome, ['Roteiro 89, documento fictício']) });
const db = new PrismaClient({ datasources: { db: { url: 'file:./e2e.db' } } });
let empresaId: string;
let rotinaId: string;

test.beforeAll(async () => {
  // Ponto de partida fixo, seja qual for o que os outros roteiros fizeram: sem guia, esperando o cliente e vencida ontem
  const rotina = await db.rotinaCompetencia.findFirstOrThrow({
    where: { empresa: { razaoSocial: { startsWith: 'Empresa Alfa' } }, tipoRotina: { codigo: 'SIMPLES_DAS' }, competencia: { ano: 2026, mes: 11 } },
  });
  [empresaId, rotinaId] = [rotina.empresaId, rotina.id];
  await db.entrega.updateMany({ where: { rotinaCompetenciaId: rotinaId, canceladaEm: null }, data: { canceladaEm: new Date() } });
  await db.rotinaCompetencia.update({ where: { id: rotinaId }, data: { status: 'AGUARDANDO_CLIENTE', vencimentoFiscal: new Date('2026-12-09T00:00:00Z') } });
});
test.afterAll(() => db.$disconnect());

/** D554 — o texto que a aba deve mostrar, pelo que está no banco */
const faltam = async () => {
  const pendentes = await db.solicitacaoDocumento.findMany({ where: { rotinaCompetenciaId: rotinaId, status: { in: ['PENDENTE', 'COMPLEMENTO_SOLICITADO'] } } });
  const obrigatorios = pendentes.filter((s) => s.obrigatorio).length;
  return textoFaltamPedidos({ obrigatorios, opcionais: pendentes.length - obrigatorios }) || 'Nenhum documento faltando';
};

test('cliente → fiscal: o fiscal pede, o cliente envia pelo Início, o fiscal baixa na Análise e aceita', async ({ page, browser }) => {
  await entrar(page, ANA);
  await page.goto(`/interno/rotinas/${rotinaId}?aba=pedir`);
  const pedir = page.getByTestId('pedir-ao-cliente');
  await pedir.getByLabel('Tipo de documento').selectOption({ label: 'Outro documento' });
  await pedir.getByLabel(/^Título/).fill(PEDIDO);
  await pedir.getByRole('button', { name: 'Pedir ao cliente' }).click();
  await expect(pedir.getByTestId('ja-pedidos')).toContainText(PEDIDO);
  await expect(pedir.getByTestId('faltam-pedidos')).toHaveText(await faltam());

  const cliente = await (await browser.newContext()).newPage();
  await entrar(cliente, 'responsavel@alfa.local');
  await cliente.goto(`/empresas/${empresaId}`);
  await cliente.getByTestId('aviso-documentos-pendentes').click();
  const linha = cliente.getByTestId('pedido-escritorio').filter({ hasText: PEDIDO });
  const escolha = cliente.waitForEvent('filechooser');
  await linha.getByTestId('anexar-documento').click();
  await (await escolha).setFiles(pdf('contrato-89.pdf'));
  await cliente.getByRole('dialog', { name: 'Confirmar envio' }).getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(cliente.getByText('"contrato-89.pdf" enviado')).toBeVisible();
  await expect(linha).toHaveCount(0);

  await page.goto('/interno/documentos');
  await abrirEmpresasDaFila(page);
  await page.getByText(PEDIDO).first().click();
  const baixar = page.waitForEvent('download');
  await page.getByRole('link', { name: /Baixar/ }).or(page.getByRole('button', { name: /Baixar/ })).first().click();
  expect((await baixar).suggestedFilename()).toBe('contrato-89.pdf');
  await print(page, '557-analise-documento-do-cliente');
  await page.getByRole('button', { name: 'Aceitar' }).click();
  await expect(page.getByText(PEDIDO)).toHaveCount(0);

  await cliente.goto(`/empresas/${empresaId}/envios?competencia=todas`);
  await expect(cliente.getByTestId('meu-envio').filter({ hasText: PEDIDO }).getByTestId('situacao-envio')).toHaveText('Aceito');
  await cliente.context().close();
});

test('o fiscal pede o documento pela janela da empresa, em Minhas atividades, no computador e no celular', async ({ page }) => {
  await entrar(page, ANA);
  await page.goto('/interno/minha-carteira?competencia=2026-11&busca=Empresa%20Alfa');
  await esperarTela(page);
  await page.getByTestId('linha-empresa').filter({ hasText: 'Empresa Alfa' }).click();
  const janela = page.getByTestId('janela-empresa');
  // D532 — o pedido tem aba própria, ao lado de Documentos, e não fica mais no rodapé de cada rotina
  await janela.getByTestId('aba-documentos').click();
  await expect(janela.getByTestId('rotina-da-empresa').first()).toBeVisible();
  await expect(janela.getByRole('button', { name: /Pedir/ })).toHaveCount(0);
  await janela.getByTestId('aba-pedir').click();
  const pedir = janela.getByTestId('pedir-ao-cliente');
  const rotina = await db.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId }, include: { tipoRotina: true } });
  const escolherRotina = pedir.getByLabel('Rotina', { exact: true });
  if (await escolherRotina.count()) await escolherRotina.selectOption(rotinaId);
  else expect(rotina.tipoRotina.codigo).toBe('SIMPLES_DAS');
  const botao = pedir.getByRole('button', { name: 'Pedir ao cliente' });
  await expect(botao).toBeDisabled(); // sem o tipo, não há o que pedir
  await print(page, '565-pedir-ao-cliente-aba');
  await page.setViewportSize({ width: 360, height: 780 });
  // No celular, as quatro partes da janela viram uma lista de escolha (D338 e D546)
  for (const alvo of [botao, janela.getByTestId('abas-no-celular')]) {
    await alvo.scrollIntoViewIfNeeded();
    expect((await alvo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await semRolagemLateral(page, 'pedir ao cliente 360');
  await print(page, '561-pedir-documento-na-janela-celular');
  await page.setViewportSize({ width: 1366, height: 900 });
  await pedir.getByLabel('Tipo de documento').selectOption({ label: 'Outro documento' });
  await pedir.getByLabel(/^Título/).fill('Pedido pela janela 89');
  await pedir.getByRole('checkbox', { name: /Obrigatório/ }).uncheck();
  await botao.click();
  await expect(page.getByText('Pedido enviado ao cliente.')).toBeVisible();
  await expect(pedir.getByTestId('ja-pedidos')).toContainText('Pedido pela janela 89');
  // D554 — o opcional entra separado do obrigatório
  await expect(pedir.getByTestId('faltam-pedidos')).toHaveText(await faltam());
  await expect(pedir.getByTestId('faltam-pedidos')).toHaveText(/opciona(l|is)/);
  await pedir.getByTestId('faltam-pedidos').scrollIntoViewIfNeeded();
  await print(page, '606-faltam-obrigatorios-e-opcionais');
  await expect(pedir.getByLabel(/^Título/)).toHaveValue(''); // pronto para outro pedido
  await expect(janela).toBeVisible(); // continua na empresa
  expect(await db.solicitacaoDocumento.count({ where: { rotinaCompetenciaId: rotinaId, titulo: 'Pedido pela janela 89', status: 'PENDENTE' } })).toBe(1);
});

test('fiscal → cliente: guia vencida não sai; com a data certa, o cliente vê, baixa e confirma', async ({ page, browser }) => {
  await entrar(page, ANA);
  const modal = await abrirAnexar(page, rotinaId);
  await modal.locator('input[type=file]').setInputFiles(pdf('guia-89.pdf'));
  // O arquivo não diz a data e a da rotina já passou: a tela pede, em vez de usar a vencida
  const vencimento = modal.getByLabel(/Vencimento/);
  const publicar = modal.getByRole('button', { name: 'Publicar para o cliente' });
  await expect(vencimento).toHaveValue('');
  await expect(publicar).toBeDisabled();
  await vencimento.fill('2026-12-09');
  await expect(modal).toContainText('Esta data já passou: o cliente não veria a guia.');
  await expect(publicar).toBeDisabled();
  await print(page, '558-publicar-guia-vencida-bloqueada');
  await page.setViewportSize({ width: 360, height: 780 });
  await semRolagemLateral(page, 'publicar guia vencida 360');
  await print(page, '559-publicar-guia-vencida-celular');
  await page.setViewportSize({ width: 1366, height: 900 });
  await vencimento.fill('2026-12-10'); // vence hoje: ainda vale
  await publicar.click();
  await expect(modal).toHaveCount(0);

  const cliente = await (await browser.newContext()).newPage();
  await entrar(cliente, 'responsavel@alfa.local');
  await cliente.goto(`/empresas/${empresaId}/rotinas/${rotinaId}`);
  await esperarTela(cliente);
  const guia = cliente.getByTestId('entrega-cliente');
  await expect(guia).toHaveCount(1);
  await expect(cliente.getByRole('button', { name: 'Confirmar recebimento' })).toHaveCount(0);
  const baixar = cliente.waitForEvent('download');
  await guia.getByRole('link', { name: /Baixar/ }).or(guia.getByRole('button', { name: /Baixar/ })).first().click();
  const arquivo = await baixar;
  expect(fs.readFileSync(await arquivo.path()).subarray(0, 4).toString()).toBe('%PDF');
  await cliente.getByRole('button', { name: 'Confirmar recebimento' }).first().click();
  await expect.poll(async () => (await db.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } })).status).toBe('RECEBIMENTO_CONFIRMADO');
  await print(cliente, '560-cliente-guia-confirmada');
  await cliente.context().close();
});

test('D528 — o Supervisor publica a guia vencida só com justificativa, e o cliente não a vê', async ({ page, browser }) => {
  await entrar(page, SUPERVISORA);
  const modal = await abrirAnexar(page, rotinaId);
  await modal.locator('input[type=file]').setInputFiles(pdf('guia-89-vencida.pdf'));
  await modal.getByRole('button', { name: 'Alterar' }).click();
  await modal.getByLabel(/Título/).fill('Guia vencida 89');
  await modal.getByLabel(/Vencimento/).fill('2026-12-09');
  const publicar = modal.getByRole('button', { name: 'Publicar para o cliente' });
  await expect(publicar).toBeDisabled();
  await darMotivo(modal.getByTestId('justificativa-vencida'), 'Registro da guia paga no banco');
  await print(page, '562-supervisor-justifica-guia-vencida');
  await publicar.click();
  await expect(page.getByText('Guia vencida publicada. O cliente não a vê e não foi avisado.')).toBeVisible();

  const cliente = await (await browser.newContext()).newPage();
  await entrar(cliente, 'responsavel@alfa.local');
  await cliente.goto(`/empresas/${empresaId}/rotinas/${rotinaId}`);
  await esperarTela(cliente);
  await expect(cliente.getByTestId('entrega-cliente').filter({ hasText: 'Guia vencida 89' }).getByRole('link', { name: /Baixar/ })).toHaveCount(0);
  await cliente.context().close();
});
