import { expect, test } from '@playwright/test';
import { calcularDigitosCnpj } from '../shared/cnpj';
import { abrirFichaEmpresa, abrirVerMais, entrar, print } from './apoio';
import { ADMIN, api, esperarTela } from './apoioPerfis';

/**
 * D560 — o GCF não atende MEI (T.I., 29/12/2026): o cadastro de empresa, Competências, Rotinas e a importação não oferecem a
 * tributação. Desde a D567 a API de cadastro também recusa, e o seed não tem mais empresa MEI (a ficha de uma MEI antiga
 * continua abrindo: isso é conferido no teste do servidor, `semMeiNoCadastro`). Dados SINTÉTICOS.
 * Os filtros de tributação estão no roteiro 35, e os Tipos de entrega, no 71. Prints 622 e 623.
 */
const ATENDIDAS = ['Simples Nacional', 'Lucro Presumido', 'Lucro Real'];
const cnpjDe = (base: string) => `${base}${calcularDigitosCnpj(base)}`;

test('cadastro: a empresa nova não pode ser MEI, nem pela tela nem pela API (D567)', async ({ page }) => {
  await entrar(page, ADMIN);
  await page.goto('/interno/empresas');
  await page.getByRole('button', { name: 'Nova empresa' }).click();
  const nova = page.getByRole('dialog', { name: 'Nova empresa' });
  await expect(nova.getByLabel('Regime tributário').locator('option')).toHaveText(ATENDIDAS);
  await print(page, '622-empresa-nova-sem-mei');
  await nova.getByRole('button', { name: 'Cancelar' }).click();
  await expect(nova).toBeHidden();

  // D567 — a microempresa de exemplo que era MEI agora é do Simples Nacional, e a ficha só oferece as três tributações
  await abrirFichaEmpresa(page, 'Costura', 'Maria José Costura ME');
  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  const ficha = page.getByRole('dialog', { name: 'Editar empresa' });
  await expect(ficha.getByLabel('Regime tributário')).toHaveValue('SIMPLES_NACIONAL');
  await expect(ficha.getByLabel('Regime tributário').locator('option')).toHaveText(ATENDIDAS);
  await ficha.getByRole('button', { name: 'Cancelar' }).click();
  await expect(ficha).toBeHidden();

  // D567 — pela API, o cadastro e a edição também recusam o MEI
  const { itens } = (await (await page.request.get('/api/interno/empresas?busca=Costura')).json()) as { itens: { id: string }[] };
  expect(await api(page, 'POST', '/api/interno/empresas', { razaoSocial: 'Bordados Roteiro Cento e Dois', cnpj: cnpjDe('102102120001'), regime: 'MEI', uf: 'MA', municipio: 'São Luís' })).toBe(422);
  expect(await api(page, 'PATCH', `/api/interno/empresas/${itens[0].id}`, { regime: 'MEI' })).toBe(422);

  // A ficha de uma empresa atendida não oferece o MEI
  await abrirFichaEmpresa(page, 'Alfa', 'Empresa Alfa Comércio Ltda');
  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  await expect(ficha.getByLabel('Regime tributário')).toHaveValue('SIMPLES_NACIONAL');
  await expect(ficha.getByLabel('Regime tributário').locator('option')).toHaveText(ATENDIDAS);
});

test('Competências e Rotinas: abrir "somente MEI" e atribuir uma rotina ao MEI não são oferecidos', async ({ page }) => {
  await entrar(page, ADMIN);
  await page.goto('/interno/competencias');
  await esperarTela(page);
  await expect(page.locator('main').getByLabel('Empresas', { exact: true }).locator('option')).toHaveText(['Todas as empresas ativas', ...ATENDIDAS.map((n) => `Somente ${n}`)]);

  await page.goto('/interno/rotinas');
  await esperarTela(page);
  await page.getByRole('tab', { name: 'Atribuir em lote' }).click();
  await expect(page.locator('main').getByLabel('Regime', { exact: true }).locator('option')).toHaveText(ATENDIDAS);
});

test('importação: a linha com MEI fica de fora, com o motivo, e as outras seguem', async ({ page }) => {
  const planilha = [
    'cnpj;razao_social;regime;uf;municipio',
    `${cnpjDe('102102100001')};Mercearia Roteiro Cento e Dois Ltda;Simples Nacional;MA;São Luís`,
    `${cnpjDe('102102110001')};Bordados Roteiro Cento e Dois;MEI;MA;São Luís`,
    `${cnpjDe('102102120001')};Doces Roteiro Cento e Dois;Microempreendedor Individual;MA;São Luís`,
  ].join('\r\n');
  await entrar(page, ADMIN);
  await page.goto('/interno/importar?aba=empresas');
  await page.locator('input[type="file"]').setInputFiles({ name: 'empresas-sinteticas.csv', mimeType: 'text/csv', buffer: Buffer.from(planilha, 'utf8') });
  await page.getByRole('button', { name: /Validar e pré-visualizar/ }).click();

  const linha = (nome: string) => page.getByRole('row').filter({ hasText: nome });
  const motivo = 'MEI: o GCF não atende esta tributação. A linha não será importada.';
  for (const nome of ['Bordados Roteiro Cento e Dois', 'Doces Roteiro Cento e Dois']) {
    await expect(linha(nome)).toContainText('Erro');
    await expect(linha(nome)).toContainText(motivo);
  }
  await expect(linha('Mercearia Roteiro Cento e Dois Ltda')).toContainText('Criar');
  await expect(linha('Mercearia Roteiro Cento e Dois Ltda')).not.toContainText('MEI');
  // Só a linha atendida entra; a prévia não grava nada, e este roteiro não confirma (não muda a lista dos outros)
  await expect(page.getByRole('button', { name: '3. Importar 1 empresa(s)' })).toBeEnabled();
  await print(page, '623-importacao-recusa-mei');

  // As instruções da tela dizem o mesmo
  await abrirVerMais(page, 'formato-empresas');
  await expect(page.locator('main')).toContainText('O GCF não atende MEI: a linha com MEI fica de fora, e as outras seguem.');
});
