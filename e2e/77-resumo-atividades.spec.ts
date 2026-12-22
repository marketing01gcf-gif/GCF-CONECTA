import { expect, test } from '@playwright/test';
import { entrar, print } from './apoio';
import { ANA, GESTORA, SUPERVISORA, esperarTela, semRolagemLateral } from './apoioPerfis';
import type { RespostaChecklistEmpresas } from '../shared/checklistEmpresa';

/** D516 — o resumo no alto de Minhas atividades: o mês, as entregas no prazo e os contadores. Dados sintéticos. Prints 504 a 506. */
test('Fiscal: o resumo confere com o servidor, cabe numa linha e segue o mês escolhido', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await entrar(page, ANA);
  await page.goto('/interno/minha-carteira');
  await esperarTela(page);
  const { resumo, competencias } = (await (await page.request.get('/api/interno/checklist-empresas')).json()) as RespostaChecklistEmpresas;
  const mes = page.getByTestId('resumo-do-mes');
  await expect(mes).toContainText(`${resumo!.entregues} de ${resumo!.total} rotinas entregues`);
  await expect(page.getByTestId('resumo-desempenho')).toContainText(`${resumo!.prazo.noPrazo} de ${resumo!.prazo.total}`);
  // Compacto: uma linha só, e a lista continua na primeira tela
  const altura = (await page.getByTestId('resumo-atividades').boundingBox())!.height;
  expect(altura).toBeLessThan(165);
  await print(page, '504-resumo-atividades-fiscal');
  const anterior = competencias[1];
  await page.getByLabel('Competência', { exact: true }).selectOption(anterior);
  await expect(mes).toContainText(`Atividades de ${anterior.slice(5)}/${anterior.slice(0, 4)}`);
});

test('Supervisor: o resumo é da equipe e muda com o responsável escolhido; a Gestora não tem o resumo', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  await page.goto('/interno/minha-carteira');
  await esperarTela(page);
  const ler = async (filtro: string) => ((await (await page.request.get(`/api/interno/checklist-empresas?todas=true${filtro}`)).json()) as RespostaChecklistEmpresas).resumo!;
  const equipe = await ler('');
  const mes = page.getByTestId('resumo-do-mes');
  await expect(mes).toContainText(`de ${equipe.total} rotinas`);
  const responsavel = page.getByLabel('Responsável', { exact: true });
  const ana = (await responsavel.locator('option').filter({ hasText: /^Ana Fiscal/ }).first().getAttribute('value'))!;
  await responsavel.selectOption(ana);
  const daAna = await ler(`&responsavelId=${ana}`);
  expect(daAna.total).toBeLessThan(equipe.total);
  await expect(mes).toContainText(`de ${daAna.total} rotinas`);
  await print(page, '505-resumo-atividades-supervisor');

  await page.context().clearCookies();
  await entrar(page, GESTORA);
  await page.goto('/interno/painel?competencia=2026-11');
  await expect(page.getByTestId('cartoes-painel')).toBeVisible();
  await expect(page.getByTestId('resumo-atividades')).toHaveCount(0);
});

test('celular e tablet: o resumo cabe na largura, sem rolagem lateral', async ({ page }) => {
  await entrar(page, ANA);
  for (const largura of [360, 390, 768, 1024, 1920]) {
    await page.setViewportSize({ width: largura, height: 844 });
    await page.goto('/interno/minha-carteira');
    await esperarTela(page);
    await expect(page.getByTestId('resumo-atividades')).toBeVisible();
    await semRolagemLateral(page, `resumo ${largura}`);
    if (largura === 390) await print(page, '506-resumo-atividades-celular');
  }
});
