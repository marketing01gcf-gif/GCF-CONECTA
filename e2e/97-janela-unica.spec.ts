import { PrismaClient } from '@prisma/client';
import { expect, test, type Page } from '@playwright/test';
import { pdfDasSintetico } from '../prisma/seed-util';
import { darMotivo, entrar, print, URL_E2E } from './apoio';
import { ANA, GESTORA, SUPERVISORA, emCadaAba, esperarTela, rotinaNaJanela, semBotoesQueGravam, semRolagemLateral } from './apoioPerfis';

/**
 * D549 — a rotina abre na mesma janela da empresa para a equipe toda, por cima da tela de onde a pessoa veio. O Supervisor e o
 * Administrador têm os botões a mais no lugar em que fazem sentido (datas, responsável e volta de etapa em Rotina; conferir a guia
 * guardada e ver as canceladas em Documentos); o Gestor vê tudo sem nenhum botão de ação. Dados sintéticos. Prints 595 a 601; 620 e 621 (D558 e D559); 626 e 627 (D563); 629 (D565).
 */
test.describe.configure({ mode: 'serial' });

const db = new PrismaClient({ datasources: { db: { url: 'file:./e2e.db' } } });
const DAS = { empresa: { razaoSocial: { startsWith: 'Empresa Alfa' } }, tipoRotina: { codigo: 'SIMPLES_DAS' }, competencia: { ano: 2026, mes: 11 } };
let rotinaId: string;
let empresaId: string;

test.beforeAll(async () => {
  // Ponto de partida fixo, seja qual for o que os outros roteiros fizeram: o DAS da Alfa em andamento, com uma guia só, cancelada
  const r = await db.rotinaCompetencia.findFirstOrThrow({ where: DAS });
  [rotinaId, empresaId] = [r.id, r.empresaId];
  const ana = await db.usuario.findUniqueOrThrow({ where: { email: ANA } });
  await db.entrega.updateMany({ where: { rotinaCompetenciaId: rotinaId, canceladaEm: null }, data: { canceladaEm: new Date(), motivoCancelamento: 'Preparo do roteiro 97' } });
  await db.rotinaCompetencia.update({ where: { id: rotinaId }, data: { status: 'EM_ANDAMENTO', responsavelId: ana.id, prazoInterno: new Date('2026-12-15T00:00:00Z'), vencimentoFiscal: new Date('2026-12-21T00:00:00Z') } });
});
test.afterAll(() => db.$disconnect());

const janelaDe = (page: Page) => page.getByTestId('janela-empresa');
const doDas = (page: Page) => janelaDe(page).getByRole('region', { name: /DAS/ });
const fechar = (page: Page) => janelaDe(page).getByRole('button', { name: 'Fechar', exact: true }).click();

test('Supervisora, aba Rotina: edita as datas, troca o responsável e volta a etapa sem sair da janela', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  await page.goto('/interno/minha-carteira?competencia=2026-11&busca=Empresa%20Alfa');
  await esperarTela(page);
  await page.getByTestId('linha-empresa').filter({ hasText: 'Empresa Alfa' }).click();
  await janelaDe(page).getByTestId('aba-rotina').click();
  const das = doDas(page);
  // D563 — sem guia publicada, a data é só o prazo legal
  await expect(das.getByTestId('linha-da-rotina')).toHaveText('Prazo legal 21/12 · Prazo interno 15/12 · Responsável: Ana Fiscal');
  await print(page, '595-janela-unica-rotina-supervisora');

  await das.getByRole('button', { name: 'Editar datas' }).click();
  const datas = page.getByRole('dialog', { name: 'Editar datas deste mês' });
  await datas.getByLabel('Prazo interno').fill('2026-12-14');
  await datas.getByRole('button', { name: 'Salvar' }).click();
  await expect(datas).toHaveCount(0);
  await expect(das.getByTestId('linha-da-rotina')).toContainText('Prazo interno 14/12');

  await das.getByRole('button', { name: 'Trocar responsável' }).click();
  const troca = page.getByRole('dialog', { name: 'Trocar responsável da rotina' });
  await expect(troca.getByRole('button', { name: 'Salvar' })).toBeDisabled(); // nada mudou ainda
  await troca.getByLabel('Responsável').selectOption({ label: 'Bruno Fiscal' });
  await troca.getByRole('button', { name: 'Salvar' }).click();
  await expect(das.getByTestId('linha-da-rotina')).toContainText('Responsável: Bruno Fiscal');

  await das.getByRole('button', { name: 'Reabrir / voltar etapa' }).click();
  const volta = page.getByRole('dialog', { name: 'Reabrir ou voltar etapa' });
  await expect(volta.getByRole('option', { name: /Programad/ })).toHaveCount(0); // D545
  const confirmar = volta.getByRole('button', { name: 'Confirmar' });
  await volta.getByLabel('Voltar para').selectOption('AGUARDANDO_CLIENTE');
  await expect(confirmar).toBeDisabled(); // sem o motivo, não volta
  await darMotivo(volta, 'Faltou um extrato do cliente');
  await print(page, '596-janela-unica-voltar-etapa');
  await confirmar.click();
  await expect(volta).toHaveCount(0);
  await expect.poll(async () => (await db.rotinaCompetencia.findUniqueOrThrow({ where: { id: rotinaId } })).status).toBe('AGUARDANDO_CLIENTE');
  await das.getByTestId('ver-historico').click();
  await expect(das).toContainText('Faltou um extrato do cliente');

  const ana = await db.usuario.findUniqueOrThrow({ where: { email: ANA } });
  await db.rotinaCompetencia.update({ where: { id: rotinaId }, data: { status: 'EM_ANDAMENTO', responsavelId: ana.id } });
});

test('Supervisora, aba Documentos: confere o valor da guia guardada antes de publicar, e vê as canceladas ao clicar', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  // Guia pronta, sem publicar: pela API, como chega da importação (a tela não guarda guia, D542)
  const { csrfToken } = (await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string };
  const tipos = (await (await page.request.get('/api/interno/tipos-entrega')).json()) as { id: string; nome: string }[];
  const { cnpj, razaoSocial } = await db.empresa.findUniqueOrThrow({ where: { id: empresaId } });
  const guardar = async (titulo: string, tipo = 'Guia DAS') => {
    const r = await page.request.post(`/api/interno/rotinas/${rotinaId}/entregas`, {
      headers: { 'x-csrf-token': csrfToken },
      multipart: { tipoEntregaId: tipos.find((t) => t.nome === tipo)!.id, titulo, prontaParaEnvio: 'true', arquivo: { name: 'das-97.pdf', mimeType: 'application/pdf', buffer: pdfDasSintetico({ cnpj, razaoSocial, ano: 2026, mes: 11, vencimento: new Date('2026-12-24T00:00:00Z'), valorCentavos: 154321, numeroDocumento: '07.20.26335.0000097-1' }) } },
    });
    expect(r.status(), await r.text()).toBe(201);
    return ((await r.json()) as { id: string }).id;
  };
  const errada = await guardar('DAS errado do roteiro 97');
  const c = await page.request.post(`/api/interno/entregas/${errada}/cancelar`, { headers: { 'x-csrf-token': csrfToken }, data: { motivo: 'Guia de outro mês' } });
  expect(c.status(), await c.text()).toBe(200);
  await guardar('DAS roteiro 97');
  await guardar('Extrato roteiro 97', 'Extrato');

  const rotina = await rotinaNaJanela(page, rotinaId);
  const guia = rotina.getByTestId('documento-anexado').filter({ hasText: 'DAS roteiro 97' });
  await expect(guia.getByTestId('rastro-do-cliente')).toHaveText('Guardado: o cliente ainda não vê');
  // D559 — a aba conta o que o cliente já vê: guardado ainda não é publicado
  const publicados = async () => {
    const [, feitos, total] = /\((\d+) de (\d+) publicados?\)/.exec((await janelaDe(page).getByTestId('aba-documentos').textContent()) ?? '') ?? [];
    return { feitos: Number(feitos), total: Number(total) };
  };
  const antes = await publicados();
  expect(antes.total).toBeGreaterThan(antes.feitos);
  // D558 — um botão só para publicar, na rotina; a revisão abre por dentro dele
  await expect(rotina.getByRole('button', { name: /publicar/i })).toHaveCount(1);
  await expect(rotina.getByTestId('publicar-prontas')).toHaveText('Publicar os 2 prontos');
  await rotina.getByTestId('publicar-prontas').click();
  const lista = page.getByRole('dialog', { name: 'Publicar para o cliente' });
  await expect(lista.getByTestId('documentos-a-publicar').getByRole('listitem')).toHaveCount(2);
  await page.setViewportSize({ width: 360, height: 780 });
  await semRolagemLateral(page, 'lista do que vai ser publicado, 360');
  for (const b of await lista.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  await print(page, '620-publicar-um-botao-so-celular');
  await page.setViewportSize({ width: 1366, height: 900 });
  await lista.getByRole('button', { name: 'Revisar: DAS roteiro 97' }).click();
  await expect(lista).toHaveCount(0);
  const revisao = page.getByRole('dialog', { name: 'Revisar e publicar' });
  await revisao.getByLabel(/^Valor/).fill('1600,00');
  await revisao.getByLabel(/^Vencimento/).fill('2026-12-24'); // D563 — a guia vence depois do prazo legal (21/12)
  await print(page, '597-janela-unica-revisar-e-publicar');
  await revisao.locator('footer').getByRole('button').last().click();
  await expect(revisao).toHaveCount(0);
  await expect(guia).toContainText(/1\.600,00/);
  await expect(guia.getByTestId('rastro-do-cliente')).toHaveText('O cliente ainda não viu');
  // A guia levou o extrato junto (D542): os dois contam, e não sobra botão de publicar
  await expect.poll(publicados).toEqual({ feitos: antes.feitos + 2, total: antes.total });
  await expect(rotina.getByRole('button', { name: /publicar/i })).toHaveCount(0);
  await print(page, '621-aba-documentos-publicados');
  // D563 — as duas datas: a da guia publicada e o prazo legal, na aba Documentos e na aba Rotina
  await expect(rotina.getByTestId('datas-da-rotina')).toHaveText('guia vence 24/12/2026 · prazo legal 21/12/2026');
  await print(page, '626-duas-datas-documentos');
  await janelaDe(page).getByTestId('aba-rotina').click();
  await expect(doDas(page).getByTestId('linha-da-rotina')).toContainText('Guia vence 24/12 · prazo legal 21/12 · Prazo interno');
  await print(page, '627-duas-datas-rotina');
  await janelaDe(page).getByTestId('aba-documentos').click();

  await expect(rotina.getByTestId('canceladas-e-substituidas')).toHaveCount(0);
  await rotina.getByTestId('ver-canceladas').click();
  await expect(rotina.getByTestId('canceladas-e-substituidas')).toContainText('Guia de outro mês');
  await print(page, '598-janela-unica-canceladas');
});

test('a janela abre por cima da tela de antes, na aba do atalho, e fechar volta para ela', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  await page.goto('/interno/calendario?mes=2026-12');
  await esperarTela(page);
  await page.getByRole('button', { name: 'Lista' }).click();
  // Qualquer empresa: o calendário só mostra o que está pendente, e a guia do cenário anterior já saiu
  const evento = (tipo: string) => page.getByTestId('evento-calendario').filter({ hasText: tipo }).first();
  for (const [tipo, aba] of [
    ['Vencimento fiscal', 'documentos'],
    ['Prazo interno', 'etapas'],
  ]) {
    await evento(tipo).getByRole('link').click();
    await expect(janelaDe(page).getByTestId(`aba-${aba}`), tipo).toHaveAttribute('aria-selected', 'true');
    await expect(evento(tipo), 'o calendário continua atrás').toBeVisible();
    if (aba === 'documentos') await print(page, '599-janela-unica-sobre-o-calendario');
    await fechar(page);
    await expect(page).toHaveURL(/\/interno\/calendario/);
    await expect(evento(tipo), 'a lista continua aberta').toBeVisible();
  }

  // Sem tela anterior (como pelo e-mail): fica atrás a inicial do perfil. O link da ficha fecha a janela e leva até ela
  await page.goto(`/interno/rotinas/${rotinaId}?aba=rotina`);
  await expect(janelaDe(page).getByTestId('aba-rotina')).toHaveAttribute('aria-selected', 'true');
  await janelaDe(page).getByRole('link', { name: 'Ficha da empresa' }).click();
  await expect(page).toHaveURL(new RegExp(`/interno/empresas/${empresaId}`));
  await expect(janelaDe(page)).toHaveCount(0);
});

test('Fiscal: os outros dados e os avisos estão na aba Rotina, sem os botões do Supervisor', async ({ page }) => {
  await entrar(page, ANA);
  const rotina = await rotinaNaJanela(page, rotinaId);
  await expect(rotina.getByRole('button', { name: /^Revisar/ })).toHaveCount(0);
  await expect(rotina.getByTestId('ver-canceladas')).toHaveCount(0);
  await expect(janelaDe(page).getByRole('link', { name: 'Ficha da empresa' })).toHaveCount(0);
  await janelaDe(page).getByTestId('aba-rotina').click();
  const das = doDas(page);
  for (const nome of ['Editar datas', 'Trocar responsável', 'Reabrir / voltar etapa']) await expect(das.getByRole('button', { name: nome }), nome).toHaveCount(0);
  await das.getByTestId('ver-mais-dados').click();
  await expect(das.getByTestId('data-recomendada')).toHaveText(/\d{2}\/\d{2}\/\d{4}/);
  await das.getByTestId('ver-avisos').click();
  await expect(das.getByTestId('avisos-ao-cliente')).toBeVisible();
});

test('Gestora: a mesma janela, só para ver, com "Pedidos ao cliente"', async ({ page }) => {
  await entrar(page, GESTORA);
  await page.goto(`/interno/rotinas/${rotinaId}?aba=pedir`);
  await expect(janelaDe(page).getByTestId('aba-pedir')).toHaveText('Pedidos ao cliente');
  await emCadaAba(page, async (aba) => {
    await semBotoesQueGravam(page, `aba ${aba}`, 'dialog');
    await expect(janelaDe(page).locator('textarea, input'), aba).toHaveCount(0);
    if (aba === 'documentos') await print(page, '600-janela-unica-gestora-documentos');
  });
  await fechar(page);
  await expect(page).toHaveURL(/\/interno\/gestao/);
});

test('celular da Supervisora: as quatro abas sem rolagem lateral e com botões de 44 px', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, baseURL: URL_E2E, reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await entrar(page, SUPERVISORA);
  await page.goto(`/interno/rotinas/${rotinaId}`);
  await emCadaAba(page, async (aba) => {
    for (const b of await janelaDe(page).locator('button:visible').all()) expect.soft((await b.boundingBox())!.height, `${aba}: ${await b.innerText()}`).toBeGreaterThanOrEqual(44);
    expect.soft(await page.evaluate<boolean>(`[...document.querySelectorAll('[data-testid="janela-empresa"], [data-testid="janela-empresa"] [data-foco-inicial]')].every((e) => e.scrollWidth <= e.clientWidth)`), `${aba}: rolagem lateral`).toBe(true);
    if (aba === 'rotina') await page.screenshot({ path: 'e2e/prints/601-janela-unica-rotina-celular.png' });
  });
  await semRolagemLateral(page, 'janela 360');
  await contexto.close();
});

test('D565 — o cliente vê uma data só, a da guia, em destaque; "prazo legal" é só da equipe', async ({ page }) => {
  await entrar(page, 'responsavel@alfa.local');
  await page.goto(`/empresas/${empresaId}/rotinas/${rotinaId}`);
  await expect(page.getByTestId('vencimento-do-cliente')).toHaveText('24/12/2026');
  await expect(page.getByText('Vence em', { exact: true })).toBeVisible();
  await expect(page.getByText('Vencimento fiscal')).toHaveCount(0);
  await expect(page.getByText(/prazo legal/i)).toHaveCount(0);
  await print(page, '629-cliente-vence-em');
  // No cartão da rotina, em "Meu acompanhamento", a mesma data
  await page.goto(`/empresas/${empresaId}/rotinas?competencia=2026-11`);
  const cartao = page.getByTestId('rotina-cliente').filter({ hasText: 'Simples Nacional / DAS' });
  await expect(cartao.getByTestId('vencimento-do-cliente')).toHaveText('Vence em24/12/2026');
  await expect(cartao).not.toContainText('Vencimento fiscal');
});
