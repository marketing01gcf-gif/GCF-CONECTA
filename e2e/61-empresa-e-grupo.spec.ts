import { expect, test, type APIRequestContext } from '@playwright/test';
import { calcularDigitosCnpj } from '../shared/cnpj';
import { apiComo, entrar, print } from './apoio';

/**
 * D354 (D-25 da auditoria) — pôr uma empresa num grupo mostra os dados dela ao Administrador do grupo do lado do
 * cliente: a tela diz quem passará a ver e só grava com a confirmação. O campo "Grupo" tem três opções: grupo existente,
 * novo grupo e empresa solitária. As empresas do roteiro são SINTÉTICAS e criadas aqui. Prints a partir do 432.
 */
test.describe.configure({ mode: 'serial' });

const G12 = 'G12 · Grupo Exemplo Participações';
const CARLOS = 'Carlos Almeida (Adm. do grupo)';
const cnpjDe = (raiz: string) => raiz + calcularDigitosCnpj(raiz);

/** D605: cadastrar, editar e importar empresas é só do Administrador. */
let admin: APIRequestContext;
let carlos: APIRequestContext;

async function criarEmpresa(razaoSocial: string, raiz: string, responsavelFiscalId: string | null = null) {
  const { csrfToken } = (await (await admin.get('/api/auth/csrf')).json()) as { csrfToken: string };
  const r = await admin.post('/api/interno/empresas', { headers: { 'x-csrf-token': csrfToken }, data: { razaoSocial, cnpj: cnpjDe(raiz), regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís', responsavelFiscalId } });
  expect(r.status(), await r.text()).toBe(201);
  return ((await r.json()) as { id: string }).id;
}

const carlosVe = async (empresaId: string) => (await carlos.get(`/api/cliente/empresas/${empresaId}/dashboard`)).status();

test.beforeAll(async () => {
  admin = await apiComo('admin@gcf.local');
  carlos = await apiComo('grupo@cliente.local');
});
test.afterAll(async () => {
  for (const api of [admin, carlos]) await api?.dispose();
});

test('D354: pôr a empresa num grupo com cliente mostra quem passará a ver; "Voltar" não grava, e confirmar grava', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const id = await criarEmpresa('Oficina Roteiro Sessenta Ltda', '616161610001');
  expect(await carlosVe(id)).toBe(404);
  await entrar(page, 'admin@gcf.local');
  await page.goto(`/interno/empresas/${id}`);
  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  const ficha = page.getByRole('dialog', { name: 'Editar empresa' });
  const grupo = ficha.getByTestId('campo-grupo');
  await expect(grupo.getByRole('radio', { name: 'Empresa solitária (sem grupo)' })).toBeChecked();
  await grupo.getByRole('radio', { name: 'Grupo existente' }).check();
  // Sem escolher o grupo, não salva
  await expect(ficha.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  await grupo.getByLabel('Grupo empresarial').selectOption({ label: G12 });
  await ficha.getByRole('button', { name: 'Salvar' }).click();

  const aviso = page.getByRole('dialog', { name: 'Quem passará a ver os dados' });
  await expect(aviso).toContainText('Estas pessoas passarão a ver esta empresa:');
  await expect(aviso.getByTestId('acesso-grupo-empresa')).toHaveCount(1);
  await expect(aviso.getByTestId('acesso-grupo-empresa')).toContainText('Oficina Roteiro Sessenta Ltda');
  await expect(aviso.getByTestId('acesso-grupo-empresa')).toContainText(CARLOS);
  await page.screenshot({ path: 'e2e/prints/432-grupo-quem-passara-a-ver.png', animations: 'disabled' });

  // "Voltar": nada foi gravado, e a ficha continua como estava preenchida
  await aviso.getByRole('button', { name: 'Voltar' }).click();
  await expect(grupo.getByLabel('Grupo empresarial').locator('option:checked')).toHaveText(G12);
  expect(await carlosVe(id)).toBe(404);

  await ficha.getByRole('button', { name: 'Salvar' }).click();
  await aviso.getByRole('button', { name: 'Confirmar e salvar' }).click();
  await expect(page.getByText('Empresa atualizada.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await carlosVe(id)).toBe(200);

  // Empresa solitária: sai do grupo sem perguntar, e o Carlos deixa de ver
  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  await grupo.getByRole('radio', { name: 'Empresa solitária (sem grupo)' }).check();
  await ficha.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await carlosVe(id)).toBe(404);
});

test('D354: "Novo grupo" cria o grupo pelo número e pelo nome, direto no cadastro da empresa (390 px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, 'admin@gcf.local');
  await page.goto('/interno/empresas');
  await page.getByRole('button', { name: 'Nova empresa' }).click();
  const ficha = page.getByRole('dialog', { name: 'Nova empresa' });
  await ficha.getByLabel('Razão social').fill('Padaria Roteiro Sessenta Ltda');
  await ficha.getByLabel('CNPJ').fill(cnpjDe('626262620001'));
  const grupo = ficha.getByTestId('campo-grupo');
  for (const nome of ['Grupo existente', 'Novo grupo', 'Empresa solitária (sem grupo)']) {
    const caixa = (await grupo.locator('label').filter({ hasText: nome }).boundingBox())!;
    expect(caixa.height, `toque de "${nome}"`).toBeGreaterThanOrEqual(44);
  }
  await grupo.getByRole('radio', { name: 'Novo grupo' }).check();
  await grupo.getByLabel('Número do grupo').fill('12');
  await grupo.getByLabel('Nome do grupo').fill('Grupo Roteiro Sessenta');
  await ficha.getByRole('button', { name: 'Salvar' }).click();
  await expect(ficha).toContainText('O número G12 já é do grupo Grupo Exemplo Participações.');
  await grupo.getByLabel('Número do grupo').fill('6161');
  await expect(grupo).toContainText('Aparece como G6161.');
  expect(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(0);
  await grupo.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'e2e/prints/433-novo-grupo-na-ficha-390.png' });
  await ficha.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const { itens } = (await (await admin.get(`/api/interno/empresas?busca=${cnpjDe('626262620001')}`)).json()) as { itens: { grupo: { numero: number; nome: string } | null }[] };
  expect(itens[0].grupo).toMatchObject({ numero: 6161, nome: 'Grupo Roteiro Sessenta' });
});

test('D354: na importação, a linha que abre acesso pelo grupo só entra com a confirmação', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  // Com o mesmo responsável do G12 (que outros roteiros trocam), a linha não esbarra na regra de dividir o grupo
  const grupos = (await (await admin.get('/api/interno/grupos')).json()) as { numero: number | null; responsavelFiscal: { id: string } | null }[];
  const doG12 = grupos.find((g) => g.numero === 12)!.responsavelFiscal!.id;
  const id = await criarEmpresa('Mercado Roteiro Sessenta Ltda', '636363630001', doG12);
  const planilha = ['cnpj;razao_social;regime;uf;municipio;grupo', `${cnpjDe('636363630001')};Mercado Roteiro Sessenta Ltda;Simples Nacional;MA;São Luís;G12`].join('\r\n');
  await entrar(page, 'admin@gcf.local');
  await page.goto('/interno/importar?aba=empresas');
  await page.locator('input[type="file"]').setInputFiles({ name: 'empresas-sinteticas.csv', mimeType: 'text/csv', buffer: Buffer.from(planilha, 'utf8') });
  await page.getByRole('button', { name: /Validar e pré-visualizar/ }).click();
  await expect(page.getByText(`Estas pessoas passarão a ver esta empresa: ${CARLOS}.`)).toBeVisible();
  const confirmacao = page.getByTestId('acesso-grupo-importacao');
  await expect(confirmacao).toContainText('Sem confirmação, essas linhas são ignoradas.');
  await print(page, '434-importacao-quem-passara-a-ver');

  await page.getByRole('button', { name: /3\. Importar/ }).click();
  await expect(page.getByText('0 empresa(s) criada(s), 0 atualizada(s), 1 linha(s) com erro ignorada(s).')).toBeVisible();
  expect(await carlosVe(id)).toBe(404);

  await page.getByRole('button', { name: /Validar e pré-visualizar/ }).click();
  await confirmacao.getByLabel('Confirmo: estas pessoas podem ver estas empresas').check();
  await page.getByRole('button', { name: /3\. Importar/ }).click();
  await expect(page.getByText('0 empresa(s) criada(s), 1 atualizada(s), 0 linha(s) com erro ignorada(s).')).toBeVisible();
  expect(await carlosVe(id)).toBe(200);
});
