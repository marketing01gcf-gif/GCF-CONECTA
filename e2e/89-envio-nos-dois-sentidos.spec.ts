import fs from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { expect, test } from '@playwright/test';
import { pdfDemo } from '../prisma/seed-util';
import { entrar, print } from './apoio';
import { ANA, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D527 — o envio nos dois sentidos, só pelas telas: o fiscal pede, o cliente envia, o fiscal recebe na Análise e aceita; o fiscal
 * publica a guia, o cliente vê, baixa e confirma. A rotina começa com o vencimento já passado, o caso que falhava: a guia saía
 * "publicada" e o cliente não a via. Dados sintéticos. Prints 557 a 560.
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

test('cliente → fiscal: o fiscal pede, o cliente envia pelo Início, o fiscal baixa na Análise e aceita', async ({ page, browser }) => {
  await entrar(page, ANA);
  await page.goto(`/interno/rotinas/${rotinaId}`);
  await page.getByRole('button', { name: 'Pedir documento' }).click();
  const pedir = page.getByRole('dialog', { name: 'Pedir documento ao cliente' });
  await pedir.getByLabel('Tipo de documento').selectOption({ label: 'Outro documento' });
  await pedir.getByLabel(/^Título/).fill(PEDIDO);
  await pedir.getByRole('button', { name: 'Pedir ao cliente' }).click();
  await expect(pedir).toHaveCount(0);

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

test('fiscal → cliente: guia vencida não sai; com a data certa, o cliente vê, baixa e confirma', async ({ page, browser }) => {
  await entrar(page, ANA);
  await page.goto(`/interno/rotinas/${rotinaId}`);
  await page.getByRole('button', { name: 'Publicar entrega' }).click();
  const modal = page.getByRole('dialog', { name: 'Publicar entrega' });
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
