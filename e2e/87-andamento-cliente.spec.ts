import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';
import { esperarTela, semRolagemLateral } from './apoioPerfis';

/** D526 — a barra de andamento do Início do cliente sobe conforme a equipe marca os passos da empresa. Dados SINTÉTICOS. Prints 555 e 556. */
const percentual = async (page: Page) => Number((await page.getByTestId('andamento-percentual').innerText()).replace('%', ''));

test('a equipe marca um passo e a barra do cliente sobe; desmarcar volta', async ({ page }) => {
  await entrar(page, 'responsavel@alfa.local');
  const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const id = me.empresas.find((e) => e.razaoSocial.includes('Alfa'))!.id;
  await page.goto(`/empresas/${id}?competencia=2026-11`);
  await esperarTela(page);
  await expect(page.getByTestId('andamento-do-mes')).toContainText('Andamento de 11/2026');

  const equipe = await apiComo('admin@gcf.local');
  type Item = { id: string; finalizada: boolean; feitas: number; total: number; etapas: { etapa: string; situacao: string }[] };
  const doMes = async () => ((await (await equipe.get('/api/interno/checklist-empresas?competencia=2026-11&todas=true')).json()) as { itens: Item[] }).itens.find((e) => e.id === id)!;
  const antes = await doMes();
  const esperado = (e: Item) => (e.finalizada ? 100 : Math.round((e.feitas / e.total) * 100)); // a Alfa tem guia publicada no mês: o limite de 50% (D535) não vale
  expect(await percentual(page)).toBe(esperado(antes));
  // Um passo só da empresa: não mexe nas rotinas
  const passo = antes.etapas.find((e) => e.etapa === 'CONFERIR_NOTAS')!;
  expect(passo.situacao).toBe('A_FAZER');
  const { csrfToken } = (await (await equipe.get('/api/auth/csrf')).json()) as { csrfToken: string };
  const marcar = async (feito: boolean) => {
    const r = await equipe.put(`/api/interno/checklist-empresas/${id}/CONFERIR_NOTAS`, { headers: { 'X-CSRF-Token': csrfToken }, data: { competencia: '2026-11', feito } });
    expect(r.ok(), await r.text()).toBe(true);
    await page.reload();
    await esperarTela(page);
  };
  await marcar(true);
  const subiu = await percentual(page);
  expect(subiu).toBeGreaterThan(esperado(antes));
  await expect(page.getByRole('progressbar', { name: 'Andamento de 11/2026' })).toHaveAttribute('aria-valuenow', String(subiu));
  await page.waitForTimeout(800); // fim da animação da barra, só para o print
  await print(page, '555-cliente-andamento');
  await page.setViewportSize({ width: 390, height: 844 });
  await semRolagemLateral(page, 'Início com a barra 390');
  await print(page, '556-cliente-andamento-celular');
  await marcar(false);
  expect(await percentual(page)).toBe(esperado(antes));
  await equipe.dispose();
});
