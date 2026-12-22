import { expect, test } from '@playwright/test';
import { entrar, print } from './apoio';
import { ADMIN, ANA, api, esperarTela } from './apoioPerfis';

/**
 * D518 — a virada para a CBS e o IBS: ao abrir 01/2027, as empresas do Lucro Presumido e do Real recebem as duas rotinas sem
 * ninguém cadastrar, e o checklist da apuração muda. Último roteiro: abre uma competência nova. Dados sintéticos. Print 509.
 */
type Checklist = { itens: { id: string; razaoSocial: string; regime: string; etapas: { rotulo: string }[] }[] };

test('abrir 01/2027 traz CBS e IBS no lugar de PIS/Cofins, e o checklist acompanha; o Simples continua no DAS', async ({ page }) => {
  await entrar(page, ADMIN);
  expect(await api(page, 'POST', '/api/interno/competencias/abrir', { competencia: '2027-01' })).toBe(200);
  await page.context().clearCookies();

  await entrar(page, ANA);
  const { itens } = (await (await page.request.get('/api/interno/checklist-empresas?competencia=2027-01')).json()) as Checklist;
  const passos = (regime: RegExp) => itens.filter((e) => regime.test(e.regime)).map((e) => e.etapas.map((x) => x.rotulo).join(' | '));
  expect(passos(/^LUCRO/).length).toBeGreaterThan(0);
  for (const p of passos(/^LUCRO/)) {
    expect(p).toContain('CBS e IBS');
    expect(p).toContain('saldo definitivo da CBS até 31/03/2027');
    expect(p).not.toContain('Apuração do ICMS, ISS, PIS');
  }
  for (const p of passos(/^SIMPLES/)) expect(p).not.toContain('saldo definitivo');

  const lucro = itens.find((e) => /^LUCRO/.test(e.regime))!;
  await page.goto(`/interno/minha-carteira?competencia=2027-01&busca=${encodeURIComponent(lucro.razaoSocial)}`);
  await esperarTela(page);
  await page.getByTestId('linha-empresa').first().click();
  await expect(page.getByText('Gerar a guia do saldo definitivo da CBS até 31/03/2027')).toBeVisible();
  await print(page, '509-checklist-cbs-2027');
  await page.getByTestId('aba-documentos').click();
  const rotinas = page.getByTestId('rotina-da-empresa');
  await expect(rotinas.filter({ hasText: /^CBS/ }).first()).toContainText('26/02/2027');
  await expect(rotinas.filter({ hasText: /^IBS/ }).first()).toContainText('30/04/2027');
  await expect(rotinas.filter({ hasText: 'PIS/Cofins' })).toHaveCount(0);
});
