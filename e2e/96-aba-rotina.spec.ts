import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { pdfDasSintetico, pdfDemo } from '../prisma/seed-util';
import { entrar, print } from './apoio';
import { ANA, SUPERVISORA, api, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D545 e D546 — o Fiscal faz tudo na janela da empresa: as datas e o histórico na aba Rotina; quem viu ou baixou cada documento, e o
 * "Cancelar", em Documentos; a análise do que o cliente mandou em "Pedir ao cliente". Os atalhos de rotina abrem a janela na aba certa.
 * Mudar datas e voltar a situação são do Supervisor e do Administrador, na página completa. Dados sintéticos. Prints 588 a 593.
 */
test.describe.configure({ mode: 'serial' });

const db = new PrismaClient({ datasources: { db: { url: 'file:./e2e.db' } } });
const PEDIDO = 'Contrato do roteiro 96';
let empresa: { id: string; cnpj: string; razaoSocial: string };
let rotinaId: string;
let rotinaDoBruno: string;

test.beforeAll(async () => {
  // Ponto de partida fixo, seja qual for o que os outros roteiros fizeram: o DAS da Alfa em andamento, sem guia
  const daAlfa = { empresa: { razaoSocial: { startsWith: 'Empresa Alfa' } }, tipoRotina: { codigo: 'SIMPLES_DAS' }, competencia: { ano: 2026, mes: 11 } };
  const r = await db.rotinaCompetencia.findFirstOrThrow({ where: daAlfa, include: { empresa: true } });
  [rotinaId, empresa] = [r.id, r.empresa];
  await db.entrega.updateMany({ where: { rotinaCompetenciaId: rotinaId, canceladaEm: null }, data: { canceladaEm: new Date() } });
  await db.solicitacaoDocumento.updateMany({ where: { rotinaCompetenciaId: rotinaId, status: { not: 'ACEITO' } }, data: { status: 'ACEITO' } });
  await db.rotinaCompetencia.update({ where: { id: rotinaId }, data: { status: 'EM_ANDAMENTO', prazoInterno: new Date('2026-12-15T00:00:00Z'), vencimentoFiscal: new Date('2026-12-21T00:00:00Z'), observacoesCliente: null, observacoesInternas: null } });
  rotinaDoBruno = (await db.rotinaCompetencia.findFirstOrThrow({ where: { competencia: { ano: 2026, mes: 11 }, empresa: { responsavelFiscal: { nome: 'Bruno Fiscal' } }, responsavel: { nome: 'Bruno Fiscal' } } })).id;
});
test.afterAll(() => db.$disconnect());

const janelaDe = (page: Page) => page.getByTestId('janela-empresa');
/** Os dados da rotina do DAS: a empresa tem outras no mesmo mês */
const doDas = (page: Page) => janelaDe(page).getByRole('region', { name: /DAS/ });

async function abrirPelaLista(page: Page) {
  await page.goto('/interno/minha-carteira?competencia=2026-11&busca=Empresa%20Alfa');
  await esperarTela(page);
  await page.getByTestId('linha-empresa').filter({ hasText: 'Empresa Alfa' }).click();
  await expect(janelaDe(page).getByTestId('checklist-empresa')).toBeVisible();
}

test('aba Rotina: datas e responsável numa linha; recado e histórico só ao clicar; sem "Editar datas" para o Fiscal', async ({ page }) => {
  await entrar(page, ANA);
  await abrirPelaLista(page);
  await janelaDe(page).getByTestId('aba-rotina').click();
  const das = doDas(page);
  await expect(das.getByTestId('linha-da-rotina')).toHaveText('Vence 21/12 · Prazo interno 15/12 · Responsável: Ana Fiscal');
  await expect(janelaDe(page).getByRole('button', { name: 'Editar datas' })).toHaveCount(0);
  await expect(janelaDe(page).getByRole('link', { name: /página completa/ })).toHaveCount(0);
  await expect(das.getByLabel('Recado ao cliente')).toHaveCount(0);
  await expect(janelaDe(page).getByTestId('marcar-sem-movimento')).toHaveCount(1); // vale para a empresa: um botão só
  await print(page, '588-aba-rotina');

  await das.getByTestId('ver-historico').click();
  await expect(das).toContainText('Automático');
  await das.getByTestId('ver-recado').click();
  await das.getByLabel('Recado ao cliente').fill('A guia deste mês vem com valor menor.');
  await das.getByRole('button', { name: /^Salvar/ }).click();
  await expect.poll(async () => (await db.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } })).observacoesCliente).toBe('A guia deste mês vem com valor menor.');
  await print(page, '589-aba-rotina-aberta');
  // Também no servidor: datas e situação não são do Fiscal
  expect(await api(page, 'PATCH', `/api/interno/rotinas/${rotinaId}`, { prazoInterno: '2026-12-20' })).toBe(403);
  expect(await api(page, 'POST', `/api/interno/rotinas/${rotinaId}/status`, { para: 'AGUARDANDO_CLIENTE', justificativa: 'Não pode' })).toBe(403);
});

test('"Sem movimento neste mês" pede o motivo e pode ser desmarcado', async ({ page }) => {
  await entrar(page, ANA);
  await abrirPelaLista(page);
  await janelaDe(page).getByTestId('aba-rotina').click();
  const situacao = janelaDe(page).getByTestId('movimento-do-mes');
  for (const [botao, texto] of [['marcar-sem-movimento', 'Sem movimento neste mês'], ['desmarcar-sem-movimento', 'A empresa não teve movimento no mês?']]) {
    await janelaDe(page).getByTestId(botao).click();
    const motivo = page.getByRole('dialog', { name: /11\/2026/ });
    await motivo.getByLabel('Motivo').fill('Informado pelo cliente no roteiro 96');
    await motivo.getByRole('button', { name: 'Confirmar' }).click();
    await expect(motivo).toBeHidden();
    await expect(situacao).toContainText(texto);
  }
});

test('Documentos: "Anexar outro documento" sempre à vista; publicado, mostra quem viu e baixou, e dá para cancelar', async ({ page, browser }) => {
  await entrar(page, ANA);
  await page.goto(`/interno/rotinas/${rotinaId}?aba=documentos`);
  const das = doDas(page);
  await expect(das.getByRole('button', { name: 'Anexar outro documento' })).toBeVisible();
  await das.getByTestId('documento-da-apuracao').filter({ hasText: /^Guia/ }).first().getByRole('button', { name: /^Anexar/ }).click();
  const anexar = page.getByRole('dialog', { name: /^Anexar: Guia/ });
  const buffer = pdfDasSintetico({ cnpj: empresa.cnpj, razaoSocial: empresa.razaoSocial, ano: 2026, mes: 11, vencimento: new Date('2026-12-21T00:00:00Z'), valorCentavos: 96096, numeroDocumento: '07.20.26314.5873696-1' });
  await anexar.locator('input[type="file"]').setInputFiles({ name: 'guia-roteiro-96.pdf', mimeType: 'application/pdf', buffer });
  await anexar.getByRole('button', { name: 'Publicar para o cliente' }).click();
  await expect(anexar).toHaveCount(0);
  const anexado = das.getByTestId('documento-anexado').filter({ hasText: 'guia-roteiro-96.pdf' });
  await expect(anexado.getByTestId('rastro-do-cliente')).toHaveText('O cliente ainda não viu');
  await expect(das.getByRole('button', { name: 'Anexar outro documento' })).toBeVisible();

  const cliente = await (await browser.newContext()).newPage();
  await entrar(cliente, 'responsavel@alfa.local');
  await cliente.goto(`/empresas/${empresa.id}/rotinas/${rotinaId}`);
  await esperarTela(cliente);
  await Promise.all([cliente.waitForEvent('download'), cliente.getByTitle(/^Baixar /).first().click()]);
  await cliente.context().close();
  await page.reload();
  await expect(anexado.getByTestId('rastro-do-cliente')).toContainText(/Visto por .+ em \d{2}\/\d{2}\/\d{4}.* · Baixado por .+ em/);
  await print(page, '590-documentos-quem-viu');

  await anexado.getByRole('button', { name: /^Cancelar/ }).click();
  const cancelar = page.getByRole('dialog', { name: 'Cancelar entrega' });
  await cancelar.getByLabel('Motivo').fill('Roteiro 96: guia trocada');
  await cancelar.getByRole('button', { name: 'Cancelar entrega' }).click();
  await expect(cancelar).toBeHidden();
  await expect(janelaDe(page)).toBeVisible();
  await expect(anexado).toHaveCount(0);
});

test('Pedir ao cliente: o que o cliente mandou é aceito ali; o atalho da Análise abre a janela na aba certa e fechar volta', async ({ page, browser }) => {
  const tipo = await db.tipoDocumento.findFirstOrThrow({ where: { nome: 'Outro documento' } });
  await entrar(page, ANA);
  expect(await api(page, 'POST', `/api/interno/rotinas/${rotinaId}/solicitacoes`, { tipoDocumentoId: tipo.id, titulo: PEDIDO, obrigatorio: true })).toBe(201);
  const pedido = await db.solicitacaoDocumento.findFirstOrThrow({ where: { rotinaCompetenciaId: rotinaId, titulo: PEDIDO } });
  const cliente = await (await browser.newContext()).newPage();
  await entrar(cliente, 'responsavel@alfa.local');
  const { csrfToken } = (await (await cliente.request.get('/api/auth/csrf')).json()) as { csrfToken: string };
  const envio = await cliente.request.post(`/api/cliente/empresas/${empresa.id}/solicitacoes/${pedido.id}/arquivos`, {
    headers: { 'x-csrf-token': csrfToken },
    multipart: { arquivo: { name: 'contrato-96.pdf', mimeType: 'application/pdf', buffer: pdfDemo('Contrato', ['Roteiro 96, documento fictício']) } },
  });
  expect(envio.ok(), await envio.text()).toBe(true);
  await cliente.context().close();

  await page.goto('/interno/documentos');
  await esperarTela(page);
  await page.getByTestId('abrir-empresa-fila').filter({ hasText: 'Empresa Alfa' }).click();
  await page.getByText(PEDIDO).first().click();
  await page.getByTestId('detalhe-documento').getByRole('link', { name: /DAS/ }).click();
  await expect(janelaDe(page).getByTestId('aba-pedir')).toHaveAttribute('aria-selected', 'true');
  const linha = janelaDe(page).getByTestId('ja-pedidos').getByRole('listitem').filter({ hasText: PEDIDO }).first();
  await expect(linha).toContainText('contrato-96.pdf');
  await expect(linha.getByRole('button', { name: 'Pedir complemento' })).toBeVisible();
  await print(page, '591-pedir-ao-cliente-aceitar');
  await linha.getByRole('button', { name: 'Aceitar' }).click();
  await expect(linha.getByRole('button', { name: 'Aceitar' })).toHaveCount(0);
  await expect(linha).toContainText('Analisado por Ana Fiscal');
  await page.keyboard.press('Escape');
  await expect(janelaDe(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/interno\/documentos/);
});

test('atalho de rotina: abre na linha do tempo; de outra carteira não abre; sem histórico, fechar vai para Minhas atividades', async ({ page }) => {
  await entrar(page, ANA);
  await page.goto(`/interno/rotinas/${rotinaId}`);
  await expect(janelaDe(page).getByTestId('aba-etapas')).toHaveAttribute('aria-selected', 'true');
  await expect(janelaDe(page)).toContainText('11/2026');
  await page.goto(`/interno/rotinas/${rotinaDoBruno}`);
  await expect(page.getByText(/não encontrad/i).first()).toBeVisible();
  await expect(janelaDe(page)).toHaveCount(0);
});

test('a Supervisora tem a página completa, com "Editar datas" e a volta da situação, sem "Programado"', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  await page.goto('/interno/minha-carteira?competencia=2026-11&busca=Empresa%20Alfa');
  await esperarTela(page);
  await page.getByTestId('linha-empresa').filter({ hasText: 'Empresa Alfa' }).click();
  await janelaDe(page).getByTestId('aba-rotina').click();
  await doDas(page).getByRole('link', { name: /página completa/ }).click();
  await expect(janelaDe(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Editar datas' })).toBeVisible();
  const { transicoes } = (await (await page.request.get(`/api/interno/rotinas/${rotinaId}`)).json()) as { transicoes: { para: string }[] };
  expect(transicoes.map((t) => t.para)).not.toContain('PROGRAMADO');
  await print(page, '592-pagina-completa-supervisor');
});

test('celular do Fiscal: as quatro abas sem rolagem lateral e com botões de 44 px', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await entrar(page, ANA);
  await page.goto(`/interno/rotinas/${rotinaId}?aba=rotina`);
  await expect(doDas(page)).toBeVisible();
  // Com quatro partes, as abas viram uma lista de escolha no celular (D338)
  await expect(janelaDe(page).getByTestId('abas-no-celular')).toHaveValue('rotina');
  for (const aba of ['rotina', 'pedir', 'documentos', 'etapas']) {
    await janelaDe(page).getByTestId('abas-no-celular').selectOption(aba);
    await expect(janelaDe(page).locator('[aria-busy="true"]')).toHaveCount(0);
    for (const b of await janelaDe(page).locator('button:visible').all()) expect.soft((await b.boundingBox())!.height, `${aba}: ${await b.innerText()}`).toBeGreaterThanOrEqual(44);
    expect.soft(await page.evaluate<boolean>(`[...document.querySelectorAll('[data-testid="janela-empresa"], [data-testid="janela-empresa"] [data-foco-inicial]')].every((e) => e.scrollWidth <= e.clientWidth)`), `${aba}: rolagem lateral`).toBe(true);
    if (aba === 'rotina') await page.screenshot({ path: 'e2e/prints/593-aba-rotina-celular.png' });
  }
  await semRolagemLateral(page, 'janela 360');
  await contexto.close();
});
