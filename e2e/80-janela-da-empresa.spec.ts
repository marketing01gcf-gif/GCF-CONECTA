import { expect, test, type Page } from '@playwright/test';
import type { ChecklistDaEmpresa, RespostaChecklistEmpresas } from '../shared/checklistEmpresa';
import { pdfDemo } from '../prisma/seed-util';
import { apiComo, entrar, print } from './apoio';
import { ANA, SUPERVISORA, api, desfazerPasso, esperarTela, linhaDoTempo, semRolagemLateral } from './apoioPerfis';

/**
 * D519 — clicar numa empresa em Minhas atividades abre a janela dela: a linha do tempo, com um botão em cada passo, e os
 * documentos de cada rotina, que publicados ali aparecem na página do cliente. Dados sintéticos. Prints 510 a 513.
 */
const MES = '2026-11';
type Rotina = { id: string; status: string; tipoRotina: { nome: string }; documentosDaApuracao: { nome: string; situacao: string }[] };

const consultar = async (page: Page) => ((await (await page.request.get(`/api/interno/checklist-empresas?competencia=${MES}`)).json()) as RespostaChecklistEmpresas).itens;

async function abrirJanela(page: Page, razaoSocial: string) {
  await page.goto(`/interno/minha-carteira?competencia=${MES}&busca=${encodeURIComponent(razaoSocial)}`);
  await esperarTela(page);
  await page.getByTestId('linha-empresa').filter({ hasText: razaoSocial }).click();
  const janela = page.getByTestId('janela-empresa');
  await expect(janela.getByTestId('checklist-empresa')).toBeVisible();
  return janela;
}

/** Uma rotina da Alfa em que falta a guia; a apuração começa pela API, se ainda não começou. */
async function rotinaSemGuia(page: Page) {
  const alfa = (await consultar(page)).find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!;
  for (const { id } of alfa.rotinas) {
    const r = (await (await page.request.get(`/api/interno/rotinas/${id}`)).json()) as Rotina;
    if (!r.documentosDaApuracao.some((d) => /^Guia/.test(d.nome) && d.situacao === 'A_ENVIAR')) continue;
    if (['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE'].includes(r.status)) expect(await api(page, 'POST', `/api/interno/rotinas/${id}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Roteiro 80' })).toBe(200);
    return { empresa: alfa, id, nome: alfa.rotinas.find((x) => x.id === id)!.nome };
  }
  throw new Error('nenhuma rotina da Alfa sem guia');
}

test('a janela tem a linha do tempo, os documentos, o pedido ao cliente e a rotina; cada passo tem o botão "Feito"', async ({ page }) => {
  await entrar(page, ANA);
  // Sem documento do cliente pendente (senão o "Feito" pede justificativa, roteiro 94) e sem passo feito depois deste
  let empresa: ChecklistDaEmpresa | undefined;
  for (const e of await consultar(page)) {
    const feitos = e.etapas.map((p) => p.situacao === 'FEITA');
    const n = e.etapas.findIndex((p) => p.etapa === 'CONFERIR_NOTAS');
    if (e.etapas[n]?.situacao !== 'A_FAZER' || feitos.lastIndexOf(true) > n || (await linhaDoTempo(page.request, e.id)).esperaCliente) continue;
    empresa = e;
    break;
  }
  if (!empresa) throw new Error('nenhuma empresa da Ana com "Conferir as notas" por fazer');
  const janela = await abrirJanela(page, empresa.razaoSocial);
  await expect(janela.getByRole('tab')).toHaveText(['Linha do tempo', /^Documentos/, 'Pedir ao cliente', 'Rotina']);
  for (const fora of ['Movimento na competência', 'Evidência e entrega', 'Dados', 'Observações', 'Histórico de status']) await expect(janela.getByText(fora, { exact: true })).toHaveCount(0);
  await expect(janela.getByRole('checkbox')).toHaveCount(0);

  const passo = janela.getByTestId('passo-CONFERIR_NOTAS');
  await passo.getByTestId('feito-passo').click();
  await expect(passo).toHaveAttribute('data-situacao', 'FEITA');
  await expect(passo).toContainText('Ana Fiscal');
  await expect(janela.getByTestId('progresso-da-janela')).toContainText(`${empresa.feitas + 1} de ${empresa.total}`);
  await print(page, '510-janela-linha-do-tempo');
  // A lista atrás acompanha
  await page.keyboard.press('Escape');
  await expect(janela).toHaveCount(0);
  await expect(page.getByTestId('checklist-progresso')).toContainText(`${empresa.feitas + 1} de ${empresa.total}`);
  await page.getByTestId('abrir-empresa').click();
  await expect(passo).toHaveAttribute('data-situacao', 'FEITA');
  // D544 — o Fiscal não desfaz
  await expect(janela.getByTestId('desfazer-passo')).toHaveCount(0);
  const supervisora = await apiComo(SUPERVISORA);
  await desfazerPasso(supervisora, empresa.id, 'CONFERIR_NOTAS');
  await supervisora.dispose();
});

test('a guia anexada na janela aparece na página do cliente certo, e só dele', async ({ page, browser }) => {
  await entrar(page, ANA);
  const { empresa, id, nome } = await rotinaSemGuia(page);
  const janela = await abrirJanela(page, empresa.razaoSocial);
  await janela.getByTestId('aba-documentos').click();
  await expect(janela.getByTestId('rotina-da-empresa')).toHaveCount(empresa.rotinas.length);
  const rotina = janela.getByRole('region', { name: nome, exact: true });
  const guia = rotina.getByTestId('documento-da-apuracao').filter({ hasText: /^Guia/ }).first();
  await expect(guia).toContainText('Falta enviar');
  await print(page, '511-janela-documentos');

  await guia.getByRole('button', { name: /^Anexar/ }).click();
  const anexar = page.getByRole('dialog', { name: /^Anexar: Guia/ });
  // O Esc fecha só a janela de cima
  await page.keyboard.press('Escape');
  await expect(anexar).toHaveCount(0);
  await expect(janela).toBeVisible();
  await guia.getByRole('button', { name: /^Anexar/ }).click();
  await anexar.locator('input[type="file"]').setInputFiles({ name: 'guia-roteiro-80.pdf', mimeType: 'application/pdf', buffer: pdfDemo('Guia', ['Roteiro 80']) });
  await anexar.getByRole('button', { name: 'Alterar' }).click();
  await anexar.getByLabel('Título').fill('Guia do roteiro 80');
  await anexar.getByRole('button', { name: 'Publicar para o cliente' }).click();
  await expect(anexar).toHaveCount(0);
  await expect(guia).toContainText('Disponível ao cliente');
  await expect(rotina.getByTestId('anexados-da-rotina')).toContainText('guia-roteiro-80.pdf');

  const cliente = await (await browser.newContext()).newPage();
  await entrar(cliente, 'responsavel@alfa.local');
  await cliente.goto(`/empresas/${empresa.id}/rotinas/${id}`);
  await expect(cliente.getByText('Guia do roteiro 80').first()).toBeVisible();
  await cliente.context().close();
  const outro = await (await browser.newContext()).newPage();
  await entrar(outro, 'responsavel@beta.local');
  expect((await outro.request.get(`/api/cliente/empresas/${empresa.id}/rotinas/${id}`)).status()).toBe(404);
  await outro.context().close();
});

test('o Supervisor abre a janela de qualquer carteira', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  await page.goto(`/interno/minha-carteira?competencia=${MES}`);
  await esperarTela(page);
  await page.getByTestId('linha-empresa').last().click();
  await expect(page.getByTestId('janela-empresa').getByTestId('checklist-empresa')).toBeVisible();
});

test('celular: a janela ocupa a tela, com botões de 44 px e sem rolagem lateral', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', reducedMotion: 'reduce' });
  const page = await contexto.newPage();
  await entrar(page, ANA);
  const janela = await abrirJanela(page, (await consultar(page)).find((e) => !e.finalizada && e.rotinas.length > 0)!.razaoSocial);
  const medir = async (onde: string) => {
    for (const b of await janela.locator('button:visible').all()) expect.soft((await b.boundingBox())!.height, `${onde}: ${await b.innerText()}`).toBeGreaterThanOrEqual(44);
    expect.soft(await page.evaluate<boolean>(`[...document.querySelectorAll('[data-testid="janela-empresa"], [data-testid="janela-empresa"] [data-foco-inicial]')].every((e) => e.scrollWidth <= e.clientWidth)`), `${onde}: rolagem lateral`).toBe(true);
  };
  await medir('linha do tempo');
  await page.screenshot({ path: 'e2e/prints/512-janela-celular-linha-do-tempo.png' });
  // Com quatro partes, as abas viram uma lista de escolha no celular (D338)
  await janela.getByTestId('abas-no-celular').selectOption('documentos');
  await expect(janela.getByTestId('documento-da-apuracao').first()).toBeVisible();
  await medir('documentos');
  await semRolagemLateral(page, 'janela 360');
  await page.screenshot({ path: 'e2e/prints/513-janela-celular-documentos.png' });
  await contexto.close();
});
