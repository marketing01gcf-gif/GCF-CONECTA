import { expect, test, type Page } from '@playwright/test';
import { pdfDasSintetico, pdfSemTexto } from '../prisma/seed-util';
import { entrar, print } from './apoio';
import { ANA, esperarTela, semRolagemLateral } from './apoioPerfis';

/** D521 — anexar: o tipo, o título, o valor e o vencimento saem do arquivo; e as telas sem informação repetida. */
const MES = '2026-11';

async function abrirAnexar(page: Page, empresa: string) {
  await page.goto(`/interno/minha-carteira?competencia=${MES}&busca=${encodeURIComponent(empresa)}`);
  await esperarTela(page);
  await page.getByTestId('linha-empresa').first().click();
  const janela = page.getByTestId('janela-empresa');
  // No celular, as quatro partes da janela viram uma lista de escolha (D338 e D546)
  const lista = janela.getByTestId('abas-no-celular');
  await expect(lista.or(janela.getByTestId('aba-documentos'))).toBeVisible();
  if (await lista.count()) await lista.selectOption('documentos');
  else await janela.getByTestId('aba-documentos').click();
  await janela.getByTestId('documento-da-apuracao').filter({ hasText: /^Guia DAS/ }).getByRole('button', { name: /^Anexar/ }).click();
  return page.getByRole('dialog', { name: 'Anexar: Guia DAS' });
}
const anexar = (page: Page, buffer: Buffer) => page.getByRole('dialog', { name: 'Anexar: Guia DAS' }).locator('input[type=file]').setInputFiles({ name: 'das.pdf', mimeType: 'application/pdf', buffer });

test('a guia anexada se preenche sozinha e publica, mesmo com a rotina esperando o cliente', async ({ page }) => {
  await entrar(page, ANA);
  const { itens } = (await (await page.request.get(`/api/interno/painel?competencia=${MES}&aguardandoCliente=true&porPagina=100`)).json()) as { itens: { id: string; entregas: number; rotina: { codigo: string }; empresa: { razaoSocial: string; cnpj: string } }[] };
  // Sem guia ainda: na rodada completa, outros roteiros (como o 14) já anexam guia em algumas
  const rotina = itens.find((r) => r.rotina.codigo === 'SIMPLES_DAS' && r.entregas === 0 && !/Alfa|Beta/.test(r.empresa.razaoSocial))!;
  expect(rotina, 'o seed tem um DAS da Ana esperando o cliente').toBeTruthy();
  const { razaoSocial, cnpj } = rotina.empresa;

  const modal = await abrirAnexar(page, razaoSocial);
  await expect(page.getByRole('button', { name: 'Iniciar apuração' })).toHaveCount(0);
  await expect(modal.getByLabel(/Tipo|Título|Valor|Vencimento|Observação/)).toHaveCount(0);

  // Escaneado: pede só o que não deu para ler
  await anexar(page, pdfSemTexto());
  await expect(modal).toContainText('Não deu para ler o valor e o vencimento');
  await expect(modal.getByLabel(/Valor|Vencimento/)).toHaveCount(2);
  await expect(modal.getByLabel(/Tipo|Título/)).toHaveCount(0);
  await print(page, '520-anexar-escaneado');
  await modal.getByRole('button', { name: /Remover/ }).click();

  await anexar(page, pdfDasSintetico({ cnpj, razaoSocial, ano: 2026, mes: 11, vencimento: new Date('2026-12-21T00:00:00Z'), valorCentavos: 184235, numeroDocumento: '07.20.26314.8282828-2' }));
  await expect(modal.getByTestId('dados-do-documento')).toContainText(/Guia DAS 11\/2026\s*R\$\s1\.842,35 · vence 21\/12\/2026/);
  await expect(modal.getByLabel(/Tipo|Título|Valor|Vencimento/)).toHaveCount(0);
  await print(page, '521-anexar-preenchido');
  await modal.getByRole('button', { name: 'Publicar para o cliente' }).click();
  await expect(modal).toHaveCount(0);

  const r = (await (await page.request.get(`/api/interno/rotinas/${rotina.id}`)).json()) as { status: string; entregas: { titulo: string; tipoNome: string; valorCentavos: number; vencimento: string }[] };
  expect(r.status).toBe('DISPONIVEL');
  expect(r.entregas.find((e) => e.titulo === 'Guia DAS 11/2026')).toMatchObject({ tipoNome: 'Guia DAS', valorCentavos: 184235, vencimento: expect.stringMatching(/^2026-12-21/) });
});

test('celular: a janela de anexar cabe na tela, com botões de 44 px', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await entrar(page, ANA);
  const modal = await abrirAnexar(page, 'Empresa Alfa');
  await anexar(page, pdfSemTexto());
  await expect(modal.getByLabel('Valor')).toBeVisible();
  for (const b of await modal.locator('button:visible').all()) expect.soft((await b.boundingBox())!.height, await b.innerText()).toBeGreaterThanOrEqual(44);
  await semRolagemLateral(page, 'anexar 360');
  await page.screenshot({ path: 'e2e/prints/522-anexar-celular.png' });
  await contexto.close();
});
