import { PrismaClient } from '@prisma/client';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrirFiltros, entrar, print } from './apoio';
import { ANA, GESTORA, SUPERVISORA, esperarTela } from './apoioPerfis';

/**
 * D550 — quem vê todas as empresas (Administrador, Supervisor e Gestor) as encontra sempre na ordem do número, em ordem
 * numérica (2 antes de 10, G2 antes de G10). O Fiscal continua com a mais urgente primeiro. Dados sintéticos. Prints 602 a 605.
 */
test.describe.configure({ mode: 'serial' });

const db = new PrismaClient({ datasources: { db: { url: 'file:./e2e.db' } } });
let mudadas: { id: string; numero: string | null; grupoId: string | null }[] = [];
let grupos: string[] = [];

// O seed só tem números de três dígitos: aqui entram o 2, o 10, o G2 e o G10, com os nomes na ordem contrária
test.beforeAll(async () => {
  const soltas = await db.empresa.findMany({ where: { ativa: true, grupoId: null }, select: { id: true, numero: true, grupoId: true }, orderBy: { razaoSocial: 'asc' }, take: 4 });
  const g10 = await db.grupoEmpresarial.create({ data: { nome: 'Grupo Abacate (roteiro 98)', numero: 10 } });
  const g2 = await db.grupoEmpresarial.create({ data: { nome: 'Grupo Zimbro (roteiro 98)', numero: 2 } });
  mudadas = soltas;
  grupos = [g10.id, g2.id];
  const novos = [{ numero: '10' }, { numero: '2' }, { numero: '30', grupoId: g10.id }, { numero: '4', grupoId: g2.id }];
  for (const [i, e] of soltas.entries()) await db.empresa.update({ where: { id: e.id }, data: novos[i] });
});
test.afterAll(async () => {
  for (const { id, ...antes } of mudadas) await db.empresa.update({ where: { id }, data: antes });
  await db.grupoEmpresarial.deleteMany({ where: { id: { in: grupos } } });
  await db.$disconnect();
});

const crescente = (numeros: number[]) => [...numeros].sort((a, b) => a - b);
/** Os números à mostra, de cima para baixo. Sem número, a linha começa pelo nome (ou por "—") e vale como a última. */
const numerosDe = async (celulas: Locator) => (await celulas.allInnerTexts()).map((t) => Number(/^\s*G?(\d+)/.exec(t)?.[1] ?? Infinity));
async function conferirCrescente(celulas: Locator, onde: string) {
  await expect(celulas.nth(1), onde).toBeVisible();
  const numeros = await numerosDe(celulas);
  expect(numeros, onde).toEqual(crescente(numeros));
  return numeros;
}

test('Supervisora, Distribuição: G2 antes de G10, empresas soltas depois, e tudo pelo número', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  await page.goto('/interno/distribuicao');
  await esperarTela(page);
  const siglas = await conferirCrescente(page.getByTestId('grupo-distribuicao'), 'grupos');
  expect(siglas.slice(0, 2)).toEqual([2, 10]);
  const soltas = await conferirCrescente(page.getByTestId('empresa-distribuicao'), 'empresas soltas');
  expect(soltas.slice(0, 2)).toEqual([2, 10]);
  await print(page, '602-ordem-distribuicao');
  // Dentro do grupo também (o G12 do seed tem quatro empresas)
  await page.getByRole('button', { name: 'Abrir o grupo G12' }).click();
  await conferirCrescente(page.getByTestId('grupo-distribuicao').filter({ hasText: 'G12' }).getByTestId('empresa-distribuicao'), 'empresas do G12');
});

test('Supervisora, Empresas: agrupada, os grupos e as empresas de cada um pelo número; sem agrupar, uma lista só', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  await page.goto('/interno/empresas');
  await esperarTela(page);
  const siglas = page.getByTestId('nome-grupo');
  await expect(siglas.nth(1)).toBeVisible();
  expect((await siglas.allInnerTexts()).slice(0, 3)).toEqual(['G2', 'G10', 'G12']);
  await print(page, '603-ordem-empresas-por-grupo');
  await page.getByTestId('agrupar-por-grupo').uncheck();
  await expect(siglas).toHaveCount(0);
  expect((await conferirCrescente(page.getByTestId('numero-empresa'), 'Empresas sem agrupar')).slice(0, 4)).toEqual([2, 4, 10, 30]);

  // O filtro "Grupo" segue a mesma ordem, e a ordem por urgência continua à escolha
  await abrirFiltros(page);
  const opcoes = await page.getByLabel('Grupo', { exact: true }).locator('option').allInnerTexts();
  expect(opcoes.filter((o) => /^G\d+/.test(o)).slice(0, 3)).toEqual(['G2', 'G10', 'G12']);
  await page.getByLabel('Ordenar por').selectOption({ label: 'Ordem: mais urgente primeiro' });
  await expect(page).toHaveURL(/ordenar=urgencia/);
});

const LISTAS: [string, string][] = [
  ['Gestão', '/interno/gestao'],
  ['Painel', '/interno/painel?competencia=2026-11'],
  ['Minhas atividades', '/interno/minha-carteira?competencia=2026-11'],
];
const conferirListas = async (page: Page, listas: [string, string][]) => {
  for (const [tela, endereco] of listas) {
    await page.goto(endereco);
    await esperarTela(page);
    await conferirCrescente(page.getByTestId('numero-empresa'), tela);
  }
};

test('Supervisora: Gestão, Painel e Minhas atividades na ordem do número', async ({ page }) => {
  await entrar(page, SUPERVISORA);
  await conferirListas(page, LISTAS);
  await print(page, '604-ordem-minhas-atividades-supervisora');
});

test('Administrador e Gestora: as mesmas listas na mesma ordem', async ({ page }) => {
  for (const email of ['admin@gcf.local', GESTORA]) {
    await page.context().clearCookies();
    await entrar(page, email);
    await conferirListas(page, LISTAS.slice(0, 2));
  }
});

test('Fiscal: Minhas atividades continua com a mais urgente primeiro, e o número é uma opção', async ({ page }) => {
  await entrar(page, ANA);
  const [resposta] = await Promise.all([page.waitForResponse((r) => r.url().includes('/api/interno/painel?')), page.goto('/interno/minha-carteira?competencia=2026-11')]);
  expect(resposta.url()).toContain('ordenar=urgencia');
  await page.goto('/interno/minha-carteira?competencia=2026-11&ordenar=numero');
  await esperarTela(page);
  await conferirCrescente(page.getByTestId('numero-empresa'), 'Fiscal, pelo número');
});

test('celular (360 px): a ordem é a mesma e nada rola para o lado', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await entrar(page, SUPERVISORA);
  for (const tela of ['/interno/distribuicao', '/interno/empresas', '/interno/minha-carteira?competencia=2026-11']) {
    await page.goto(tela);
    await esperarTela(page);
    expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), tela).toBeLessThanOrEqual(0);
  }
  await conferirCrescente(page.getByTestId('numero-empresa'), 'Minhas atividades a 360 px');
  await print(page, '605-ordem-celular');
});
