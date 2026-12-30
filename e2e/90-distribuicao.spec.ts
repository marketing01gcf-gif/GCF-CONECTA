import { expect, test, type Page } from '@playwright/test';
import type { RespostaDistribuicao } from '../shared/distribuicao';
import { entrar, print } from './apoio';
import { ADMIN, ANA, GESTORA, SUPERVISORA, api, conferirSemAcesso, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D533 — o Supervisor do fiscal distribui as empresas e os grupos entre os fiscais. Cada roteiro devolve as empresas a quem
 * as tinha, para não mudar os outros. Dados SINTÉTICOS do seed. Prints 566 a 568.
 */
const consultar = async (page: Page) => (await (await page.request.get('/api/interno/carteira/distribuicao')).json()) as RespostaDistribuicao;

test('o Supervisor atribui uma empresa a outro fiscal, que passa a vê-la; quem a tinha deixa de ver', async ({ page, browser }) => {
  await entrar(page, SUPERVISORA);
  await page.getByTestId('menu-lateral').getByRole('link', { name: 'Distribuição', exact: true }).click();
  await esperarTela(page);
  const antes = await consultar(page);
  const ana = antes.fiscais.find((f) => f.nome === 'Ana Fiscal')!;
  const bruno = antes.fiscais.find((f) => f.nome === 'Bruno Fiscal')!;
  const empresa = antes.empresas.find((e) => !e.grupoId && e.responsavel?.id === ana.id)!;
  await print(page, '566-distribuicao');

  const botao = page.getByTestId('barra-distribuir').getByRole('button');
  await expect(botao).toBeDisabled();
  await page.getByLabel('Buscar empresa ou grupo').fill(empresa.razaoSocial);
  const linha = page.getByTestId('empresa-distribuicao').filter({ hasText: empresa.razaoSocial });
  await expect(linha).toContainText('Ana Fiscal');
  await linha.getByRole('checkbox').check();
  await expect(botao).toBeDisabled(); // falta escolher o fiscal
  await page.getByLabel('Fiscal', { exact: true }).selectOption(bruno.id);
  await expect(botao).toHaveText('Atribuir 1 empresa');
  await botao.click();
  await expect(page.getByText('1 empresa com Bruno Fiscal.')).toBeVisible();
  await expect(linha).toContainText('Bruno Fiscal');

  const fiscal = await (await browser.newContext()).newPage();
  await entrar(fiscal, ANA);
  expect((await fiscal.request.get(`/api/interno/empresas/${empresa.id}`)).status()).toBe(404);
  await fiscal.context().close();

  expect(await api(page, 'POST', '/api/interno/carteira/distribuir', { responsavelId: ana.id, empresaIds: [empresa.id] })).toBe(200);
  expect((await consultar(page)).empresas.find((e) => e.id === empresa.id)!.responsavel?.id).toBe(ana.id);
});

test('o grupo abre, marca tudo ou só uma parte, e o filtro mostra as de um fiscal', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  await page.goto('/interno/distribuicao');
  await esperarTela(page);
  const d = await consultar(page);
  const grupo = d.grupos.find((g) => g.numero && d.empresas.filter((e) => e.grupoId === g.id).length > 1)!;
  const total = d.empresas.filter((e) => e.grupoId === grupo.id).length;
  await page.getByLabel('Buscar empresa ou grupo').fill(`G${grupo.numero}`);
  const bloco = page.getByTestId('grupo-distribuicao');
  await expect(bloco).toHaveCount(1);
  await expect(bloco).toContainText(`${total} empresas`);
  const doGrupo = bloco.getByRole('checkbox', { name: `Marcar o grupo G${grupo.numero}` });
  await doGrupo.check();
  await bloco.getByTestId('abrir-grupo-distribuicao').click();
  await expect(bloco.getByTestId('empresa-distribuicao')).toHaveCount(total);
  await bloco.getByTestId('empresa-distribuicao').first().getByRole('checkbox').uncheck();
  await expect(doGrupo).toBeChecked({ indeterminate: true });
  await print(page, '567-distribuicao-grupo');

  await page.getByLabel('Buscar empresa ou grupo').fill('');
  const ana = d.fiscais.find((f) => f.nome === 'Ana Fiscal')!;
  await page.getByLabel('Mostrar').selectOption(ana.id);
  await expect(page.getByText(`Marcar todas (${ana.empresas})`)).toBeVisible();
});

test('D617: com só uma parte marcada, o grupo e o "Marcar todas" dizem quantas ("1 de 10 marcadas")', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  await page.goto('/interno/distribuicao');
  await esperarTela(page);
  const d = await consultar(page);
  const grupo = d.grupos.find((g) => g.numero && d.empresas.filter((e) => e.grupoId === g.id).length > 1)!;
  const total = d.empresas.filter((e) => e.grupoId === grupo.id).length;
  await page.getByLabel('Buscar empresa ou grupo').fill(`G${grupo.numero}`);
  const bloco = page.getByTestId('grupo-distribuicao');
  await expect(bloco).toHaveCount(1);
  const texto = page.getByTestId('parte-marcada');
  // Nada marcado: sem texto
  await expect(texto).toHaveCount(0);

  // Uma empresa do grupo: as duas caixas ficam com o tracinho, e o texto diz que é só uma parte
  await bloco.getByTestId('abrir-grupo-distribuicao').click();
  await bloco.getByTestId('empresa-distribuicao').first().getByRole('checkbox').check();
  const doGrupo = bloco.getByRole('checkbox', { name: `Marcar o grupo G${grupo.numero}` });
  await expect(doGrupo).toBeChecked({ indeterminate: true });
  await expect(page.getByRole('checkbox', { name: `Marcar todas (${total})` })).toBeChecked({ indeterminate: true });
  await expect(texto).toHaveCount(2);
  await expect(texto.first()).toHaveText(`1 de ${total} marcadas`);
  await expect(bloco.getByTestId('parte-marcada')).toHaveText(`1 de ${total} marcadas`);
  await print(page, '642-distribuicao-parte-marcada');

  // No celular o texto cabe, sem rolagem lateral
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(bloco.getByTestId('parte-marcada')).toBeVisible();
  expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true);
  await print(page, '643-distribuicao-parte-marcada-celular');
  await page.setViewportSize({ width: 1366, height: 900 });

  // Com o grupo inteiro marcado, o texto some: a caixa marcada já diz tudo
  await doGrupo.check();
  await expect(doGrupo).toBeChecked();
  await expect(texto).toHaveCount(0);
});

test('o Administrador abre pelo endereço, sem item no menu; o Fiscal e a Gestora não têm a tela', async ({ page, browser }) => {
  await entrar(page, ADMIN);
  await expect(page.getByTestId('menu-lateral').getByRole('link', { name: 'Distribuição' })).toHaveCount(0);
  await page.goto('/interno/distribuicao');
  await expect(page.getByTestId('barra-distribuir')).toBeVisible();
  for (const [email, volta] of [[ANA, 'Ir para Minhas atividades'], [GESTORA, 'Ir para a Gestão']]) {
    const outra = await (await browser.newContext()).newPage();
    await entrar(outra, email);
    await conferirSemAcesso(outra, ['/interno/distribuicao'], volta);
    expect(await api(outra, 'GET', '/api/interno/carteira/distribuicao'), email).toBe(403);
    await outra.context().close();
  }
});

test('celular: toques de 44 px e nenhuma rolagem lateral', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await entrar(page, SUPERVISORA);
  await page.goto('/interno/distribuicao');
  await esperarTela(page);
  const grupo = page.getByTestId('grupo-distribuicao').first();
  await grupo.getByTestId('abrir-grupo-distribuicao').click();
  const alvos = [page.getByTestId('barra-distribuir').getByRole('button'), page.getByLabel('Fiscal', { exact: true }), grupo.getByTestId('abrir-grupo-distribuicao'), grupo.locator('label').first(), page.getByTestId('empresa-distribuicao').first().locator('label')];
  for (const [i, alvo] of alvos.entries()) expect((await alvo.boundingBox())!.height, `alvo ${i}`).toBeGreaterThanOrEqual(44);
  await semRolagemLateral(page, 'distribuição 360');
  await page.screenshot({ path: 'e2e/prints/568-distribuicao-celular.png' });
});
