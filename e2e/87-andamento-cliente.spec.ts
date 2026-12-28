import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';
import type { EtapaChecklist } from '../shared/checklistEmpresa';
import { desfazerPasso, esperarTela, marcarPasso, semRolagemLateral } from './apoioPerfis';

/** D526 — a barra de andamento do Início do cliente sobe conforme a equipe marca os passos da empresa. Dados SINTÉTICOS. Prints 555 e 556. */
const percentual = async (page: Page) => Number((await page.getByTestId('andamento-percentual').innerText()).replace('%', ''));

test('a equipe marca um passo e a barra do cliente sobe; desfazer volta', async ({ page }) => {
  await entrar(page, 'responsavel@alfa.local');
  const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const id = me.empresas.find((e) => e.razaoSocial.includes('Alfa'))!.id;
  await page.goto(`/empresas/${id}?competencia=2026-11`);
  await esperarTela(page);
  await expect(page.getByTestId('andamento-do-mes')).toContainText('Andamento de 11/2026');

  const equipe = await apiComo('admin@gcf.local');
  type Item = { id: string; finalizada: boolean; feitas: number; total: number; etapas: { etapa: EtapaChecklist; situacao: string }[] };
  const doMes = async () => ((await (await equipe.get('/api/interno/checklist-empresas?competencia=2026-11&todas=true')).json()) as { itens: Item[] }).itens.find((e) => e.id === id)!;
  const antes = await doMes();
  const esperado = (e: Item) => (e.finalizada ? 100 : Math.round((e.feitas / e.total) * 100)); // a Alfa tem guia publicada no mês: o limite de 50% (D535) não vale
  expect(await percentual(page)).toBe(esperado(antes));
  // O último passo que o Administrador pode marcar sem escolher o lugar nem conferir arquivo: só o último feito se desfaz (D544)
  const passo = antes.etapas.filter((e) => e.situacao === 'A_FAZER' && !['APURAR', 'APURAR_LUCRO', 'ENVIAR_ARQUIVOS'].includes(e.etapa)).at(-1)!;
  // Se a rotina ainda espera documento do cliente, começar pede justificativa (D540)
  expect(await marcarPasso(equipe, id, passo.etapa, { justificativa: 'Roteiro 87: documentos recebidos' })).toMatchObject({ status: 200 });
  await page.reload();
  await esperarTela(page);
  const subiu = await percentual(page);
  expect(subiu).toBeGreaterThan(esperado(antes));
  await expect(page.getByRole('progressbar', { name: 'Andamento de 11/2026' })).toHaveAttribute('aria-valuenow', String(subiu));
  await page.waitForTimeout(800); // fim da animação da barra, só para o print
  await print(page, '555-cliente-andamento');
  await page.setViewportSize({ width: 390, height: 844 });
  await semRolagemLateral(page, 'Início com a barra 390');
  await print(page, '556-cliente-andamento-celular');
  expect(await desfazerPasso(equipe, id, passo.etapa)).toMatchObject({ status: 200 });
  await page.reload();
  await esperarTela(page);
  expect(await percentual(page)).toBe(esperado(antes));
  await equipe.dispose();
});
