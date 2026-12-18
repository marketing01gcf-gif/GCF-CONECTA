import { expect, test, type Page } from '@playwright/test';
import { abrirFiltros, abrirVerMais, apiComo, entrar, print } from './apoio';

/**
 * D356 — prazo do comprovante: até 5 dias corridos depois do vencimento da guia. O cliente lê "Envie o comprovante até
 * DD/MM"; depois do prazo, "Comprovante atrasado" para ele, para o Fiscal e para a Gestora (só consulta). O número de cada
 * tela é o total da lista que ela abre no Painel. Dados SINTÉTICOS do seed, escolhidos pela API, porque os roteiros
 * anteriores mexem no banco do e2e. Prints a partir do 439. (O lembrete diário está no vitest prazoComprovante.)
 */
test.describe.configure({ mode: 'serial' });

const DIAS = 5;
const DIA = 24 * 60 * 60 * 1000;
const diaMes = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
const prazoDe = (vencimento: string) => new Date(new Date(vencimento).getTime() + DIAS * DIA);
const totalDeRotinas = (page: Page, n: number) => expect(page.getByText(new RegExp(`(^|\\s)${n} rotina\\(s\\)`)).first()).toBeVisible();
const sobraLateral = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth');

interface Atrasado {
  id: string;
  empresa: { id: string; razaoSocial: string };
  rotina: string;
  guias: string[];
  prazo: string;
}
interface GuiaDoCliente {
  id: string;
  titulo: string;
  vencimento: string;
  vencida: boolean;
  pagamento: { podeInformar: boolean; prazoComprovante: string | null; comprovanteAtrasado: boolean };
}

const CLIENTE_DO_GRUPO = 'grupo@cliente.local';

/** Rotinas com comprovante atrasado das empresas que o Administrador do grupo (cliente) vê, com as guias de cada uma. */
async function atrasadasDoCliente(page: Page) {
  const gestor = await apiComo('gestor@gcf.local');
  const { operacao } = (await (await gestor.get('/api/interno/visao-geral')).json()) as { operacao: { comprovantesAtrasados: Atrasado[] } };
  await gestor.dispose();
  const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string }[] };
  const lista: { item: Atrasado; guias: GuiaDoCliente[] }[] = [];
  for (const item of operacao.comprovantesAtrasados.filter((r) => me.empresas.some((e) => e.id === r.empresa.id))) {
    const r = (await (await page.request.get(`/api/cliente/empresas/${item.empresa.id}/rotinas/${item.id}`)).json()) as { entregas: GuiaDoCliente[] };
    lista.push({ item, guias: r.entregas.filter((e) => e.pagamento?.comprovanteAtrasado) });
  }
  return lista;
}

test('D356: o cliente vê até quando enviar o comprovante, no Início e no celular', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, 'financeiro@alfa.local');
  const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const alfa = me.empresas.find((x) => x.razaoSocial.startsWith('Empresa Alfa'))!;
  const { pagamentos } = (await (await page.request.get(`/api/cliente/empresas/${alfa.id}/dashboard`)).json()) as { pagamentos: GuiaDoCliente[] };
  const guia = pagamentos.find((g) => g.pagamento.prazoComprovante && !g.vencida)!;
  expect(guia, 'o seed tem guia da Alfa dentro do prazo do comprovante').toBeTruthy();
  expect(guia.pagamento.prazoComprovante).toBe(prazoDe(guia.vencimento).toISOString());

  await page.goto(`/empresas/${alfa.id}`);
  await page.getByRole('button', { name: /Pagamentos pendentes de informação/ }).click();
  const cartao = page.getByTestId('guia-pendente').filter({ hasText: guia.titulo }).first();
  await expect(cartao.getByTestId('prazo-comprovante')).toHaveText(`Envie o comprovante até ${diaMes(prazoDe(guia.vencimento))}`);
  expect(await sobraLateral(page)).toBeLessThanOrEqual(0);
  await cartao.scrollIntoViewIfNeeded();
  await print(page, '439-cliente-prazo-do-comprovante-390');
});

test('D356: depois do prazo, o cliente vê "Comprovante atrasado" na guia da rotina', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await entrar(page, CLIENTE_DO_GRUPO);
  const [alvo] = await atrasadasDoCliente(page);
  expect(alvo, 'o seed tem guia do grupo com o comprovante atrasado').toBeTruthy();
  expect(alvo.guias.map((g) => g.titulo).sort()).toEqual([...alvo.item.guias].sort());
  await page.goto(`/empresas/${alvo.item.empresa.id}/rotinas/${alvo.item.id}`);
  const prazo = page.getByTestId('prazo-comprovante').first();
  await expect(prazo).toContainText('Comprovante atrasado');
  await expect(prazo).toContainText(/O prazo era \d{2}\/\d{2}/);
  await prazo.scrollIntoViewIfNeeded();
  await print(page, '440-cliente-comprovante-atrasado');
});

test('D356: Fiscal — a gaveta "Comprovantes atrasados" abre o Painel com o mesmo número, só da carteira dele', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await entrar(page, 'fiscal1@gcf.local');
  await page.goto('/interno/minha-carteira');
  const { comprovantesAtrasados } = (await (await page.request.get('/api/interno/minha-carteira')).json()) as { comprovantesAtrasados: { total: number; itens: Atrasado[] } };
  expect(comprovantesAtrasados.total, 'o seed tem comprovante atrasado na carteira da Ana').toBeGreaterThan(0);
  const gaveta = page.getByTestId('gaveta-comprovantes');
  await expect(gaveta).toHaveText(`Comprovantes atrasados (${comprovantesAtrasados.total})`);
  if ((await gaveta.getAttribute('aria-expanded')) !== 'true') await gaveta.click();
  await expect(page.getByTestId('carteira-comprovantes').getByRole('listitem').first()).toContainText('O cliente tinha até');
  await print(page, '441-fiscal-comprovantes-atrasados');
  await page.getByTestId('gaveta-painel-comprovantes').getByRole('link', { name: 'Ver todos no Painel' }).click();
  await expect(page).toHaveURL(/competencia=todas&minhaCarteira=true&comprovanteAtrasado=true/);
  await expect(page.getByTestId('filtro-em-uso').filter({ hasText: 'Comprovante atrasado' })).toBeVisible();
  await totalDeRotinas(page, comprovantesAtrasados.total);
  // O filtro também está em "Filtros", com o mesmo número
  await abrirFiltros(page);
  await expect(page.getByTestId('filtro-comprovante-atrasado').getByRole('checkbox')).toBeChecked();
  await expect(page.getByTestId('filtro-comprovante-atrasado')).toContainText(`Comprovante atrasado (${comprovantesAtrasados.total})`);

  // Na rotina, o bloco de pagamento diz o mesmo
  await page.goto(`/interno/rotinas/${comprovantesAtrasados.itens[0].id}`);
  await expect(page.getByTestId('pagamento-guia').getByTestId('prazo-comprovante').filter({ hasText: 'Comprovante atrasado' }).first()).toBeVisible();
});

test('D356: Gestora — "Comprovantes atrasados" na Gestão, só consulta, com o número da lista do Painel', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await entrar(page, 'gestor@gcf.local');
  await page.goto('/interno/gestao');
  const { operacao } = (await (await page.request.get('/api/interno/visao-geral')).json()) as { operacao: { cartoes: { comprovantesAtrasados: number }; comprovantesAtrasados: Atrasado[] } };
  const total = operacao.cartoes.comprovantesAtrasados;
  expect(total).toBeGreaterThan(0);
  await abrirVerMais(page, 'comprovantes');
  const secao = page.getByTestId('ver-mais-painel-comprovantes');
  await expect(secao.getByTestId('comprovante-atrasado')).toHaveCount(Math.min(total, 8));
  await secao.scrollIntoViewIfNeeded();
  await print(page, '442-gestao-comprovantes-atrasados');
  // Só consulta: na rotina, a Gestora vê o atraso e não tem botão de pagamento
  const [primeira] = operacao.comprovantesAtrasados;
  await page.goto(`/interno/rotinas/${primeira.id}`);
  const bloco = page.getByTestId('pagamento-guia').filter({ hasText: 'Comprovante atrasado' }).first();
  await expect(bloco).toBeVisible();
  await expect(bloco.getByRole('button', { name: /Recusar|Conferir|Verificar/ })).toHaveCount(0);

  await page.goto('/interno/gestao');
  await abrirVerMais(page, 'comprovantes');
  await secao.getByRole('link', { name: 'Ver no Painel' }).click();
  await expect(page).toHaveURL(/competencia=todas&comprovanteAtrasado=true/);
  await totalDeRotinas(page, total);

  for (const largura of [360, 390]) {
    await page.setViewportSize({ width: largura, height: 844 });
    await page.goto('/interno/painel?competencia=todas&comprovanteAtrasado=true');
    await expect(page.getByTestId('total-painel')).toBeVisible();
    expect(await sobraLateral(page), `${largura} px`).toBeLessThanOrEqual(0);
  }
  // No celular, o filtro está na folha
  await abrirFiltros(page);
  await expect(page.getByTestId('filtro-comprovante-atrasado').getByRole('checkbox')).toBeChecked();
  await print(page, '443-painel-filtro-comprovante-390');
});

test('D356: o cliente envia o comprovante atrasado e a guia sai da lista', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await entrar(page, CLIENTE_DO_GRUPO);
  const alvo = (await atrasadasDoCliente(page)).find((r) => r.guias.some((g) => g.pagamento.podeInformar))!;
  expect(alvo, 'o seed tem guia do grupo vencida sem pagamento informado').toBeTruthy();
  const guia = alvo.guias.find((g) => g.pagamento.podeInformar)!;
  await page.goto(`/empresas/${alvo.item.empresa.id}/rotinas/${alvo.item.id}`);
  const cartao = page.locator('li').filter({ hasText: guia.titulo }).filter({ has: page.getByRole('button', { name: 'Informar pagamento' }) }).first();
  await cartao.getByRole('button', { name: 'Informar pagamento' }).click();
  const modal = page.getByRole('dialog', { name: 'Informar pagamento' });
  await modal.locator('input[type=file]').setInputFiles({ name: 'comprovante.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% comprovante sintético do teste\n') });
  await modal.locator('footer').getByRole('button', { name: 'Informar pagamento' }).click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByTestId('prazo-comprovante').filter({ hasText: 'Comprovante atrasado' })).toHaveCount(alvo.guias.length - 1);
  const depois = (await atrasadasDoCliente(page)).find((r) => r.item.id === alvo.item.id);
  expect(depois?.item.guias ?? []).not.toContain(guia.titulo);
});
