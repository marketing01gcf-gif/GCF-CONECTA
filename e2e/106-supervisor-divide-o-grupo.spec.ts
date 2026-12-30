import { expect, test, type Page } from '@playwright/test';
import type { RespostaDistribuicao } from '../shared/distribuicao';
import { darMotivo, entrar, print } from './apoio';
import { SUPERVISORA, api, esperarTela } from './apoioPerfis';

/**
 * D612 — ponto 4 do Supervisor (T.I., 30/12/2026): ao distribuir, o Supervisor pode dividir um grupo entre fiscais
 * ("continuar mesmo assim"), com motivo. O roteiro devolve a empresa a quem a tinha. Dados SINTÉTICOS do seed. Print 638.
 */
const consultar = async (page: Page) => (await (await page.request.get('/api/interno/carteira/distribuicao')).json()) as RespostaDistribuicao;

test('D612: ao distribuir, o Supervisor divide o grupo ("continuar mesmo assim"), com motivo', async ({ page }) => {
  test.setTimeout(120_000);
  await entrar(page, SUPERVISORA);
  await page.goto('/interno/distribuicao');
  await esperarTela(page);
  const d = await consultar(page);
  // Um grupo inteiro com um fiscal só, e outro fiscal para receber uma das empresas
  const grupo = d.grupos.find((g) => {
    const doGrupo = d.empresas.filter((e) => e.grupoId === g.id);
    return g.numero && g.responsavel && doGrupo.length > 1 && doGrupo.every((e) => e.responsavel?.id === g.responsavel!.id);
  })!;
  expect(grupo, 'o seed deve ter um grupo inteiro com um fiscal só').toBeTruthy();
  const empresa = d.empresas.find((e) => e.grupoId === grupo.id)!;
  const outro = d.fiscais.find((f) => f.id !== grupo.responsavel!.id)!;

  await page.getByLabel('Buscar empresa ou grupo').fill(`G${grupo.numero}`);
  const bloco = page.getByTestId('grupo-distribuicao');
  await expect(bloco).toHaveCount(1);
  await bloco.getByTestId('abrir-grupo-distribuicao').click();
  await bloco.getByTestId('empresa-distribuicao').filter({ hasText: empresa.razaoSocial }).getByRole('checkbox').check();
  await page.getByLabel('Fiscal', { exact: true }).selectOption(outro.id);
  await page.getByTestId('barra-distribuir').getByRole('button').click();

  const janela = page.getByRole('dialog');
  const dividir = janela.getByRole('radio', { name: /Continuar mesmo assim/ });
  await expect(dividir).toBeEnabled();
  await expect(janela).not.toContainText('Somente o');
  await dividir.check();
  await darMotivo(janela, 'Este fiscal já atende esta empresa do grupo');
  await print(page, '638-supervisor-divide-o-grupo');
  await janela.getByRole('button', { name: 'Continuar mesmo assim' }).click();
  await expect(janela).toHaveCount(0);

  const depois = await consultar(page);
  expect(depois.empresas.find((e) => e.id === empresa.id)!.responsavel?.id).toBe(outro.id);
  expect(depois.grupos.find((g) => g.id === grupo.id)!.responsavel?.id).toBe(grupo.responsavel!.id);

  // Devolve a empresa ao fiscal do grupo
  expect(await api(page, 'POST', '/api/interno/carteira/distribuir', { responsavelId: grupo.responsavel!.id, empresaIds: [empresa.id] })).toBe(200);
  expect((await consultar(page)).empresas.find((e) => e.id === empresa.id)!.responsavel?.id).toBe(grupo.responsavel!.id);
});
