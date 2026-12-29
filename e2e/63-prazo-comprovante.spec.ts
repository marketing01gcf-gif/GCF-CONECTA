import { expect, test, type Page } from '@playwright/test';
import { abrirFiltros, abrirGuiasParaPagar, abrirVerMais, apiComo, entrar, print } from './apoio';

/**
 * D356 — prazo do comprovante: até 5 dias corridos depois do vencimento da guia. O cliente lê "Envie o comprovante até
 * DD/MM"; depois do prazo, "Comprovante atrasado" para o Fiscal e para a Gestora (só consulta). Desde a D520, a guia que venceu
 * sem pagamento sai da página do cliente. O número de cada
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

type GuiaVencida = { id: string; titulo: string; podeInformar: boolean };

const CLIENTE_DO_GRUPO = 'grupo@cliente.local';

/** Rotinas com comprovante atrasado das empresas que o Administrador do grupo (cliente) vê, com as guias de cada uma. */
async function atrasadasDoCliente(page: Page) {
  const gestor = await apiComo('gestor@gcf.local');
  const { operacao } = (await (await gestor.get('/api/interno/visao-geral')).json()) as { operacao: { comprovantesAtrasados: Atrasado[] } };
  await gestor.dispose();
  const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string }[] };
  const lista: { item: Atrasado; guias: GuiaVencida[] }[] = [];
  for (const item of operacao.comprovantesAtrasados.filter((r) => me.empresas.some((e) => e.id === r.empresa.id))) {
    const r = (await (await page.request.get(`/api/cliente/empresas/${item.empresa.id}/rotinas/${item.id}`)).json()) as { guiasVencidas: GuiaVencida[] };
    lista.push({ item, guias: r.guiasVencidas.filter((g) => item.guias.includes(g.titulo)) });
  }
  return lista;
}

test('D356: o cliente vê até quando enviar o comprovante, em "Guias para pagar" e no celular', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, 'financeiro@alfa.local');
  const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const alfa = me.empresas.find((x) => x.razaoSocial.startsWith('Empresa Alfa'))!;
  const { pagamentos } = (await (await page.request.get(`/api/cliente/empresas/${alfa.id}/dashboard`)).json()) as { pagamentos: GuiaDoCliente[] };
  const guia = pagamentos.find((g) => g.pagamento.prazoComprovante && !g.vencida)!;
  expect(guia, 'o seed tem guia da Alfa dentro do prazo do comprovante').toBeTruthy();
  expect(guia.pagamento.prazoComprovante).toBe(prazoDe(guia.vencimento).toISOString());

  await abrirGuiasParaPagar(page, alfa.id);
  const cartao = page.getByTestId('guia-pendente').filter({ hasText: guia.titulo }).first();
  await expect(cartao.getByTestId('prazo-comprovante')).toHaveText(`Envie o comprovante até ${diaMes(prazoDe(guia.vencimento))}`);
  expect(await sobraLateral(page)).toBeLessThanOrEqual(0);
  await cartao.scrollIntoViewIfNeeded();
  await print(page, '439-cliente-prazo-do-comprovante-390');
});

test('D356: depois do prazo, a guia já não está com o cliente (D520); fica o aviso de que vem outra', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await entrar(page, CLIENTE_DO_GRUPO);
  const alvo = (await atrasadasDoCliente(page)).find((r) => r.guias.length > 0)!;
  expect(alvo, 'o seed tem guia do grupo com o comprovante atrasado').toBeTruthy();
  await page.goto(`/empresas/${alvo.item.empresa.id}/rotinas/${alvo.item.id}`);
  const aviso = page.getByTestId('guia-vencida-cliente').filter({ hasText: alvo.guias[0].titulo });
  await expect(aviso).toContainText('O escritório vai enviar outra guia');
  await expect(page.getByTestId('prazo-comprovante').filter({ hasText: 'Comprovante atrasado' })).toHaveCount(0);
  await print(page, '440-cliente-guia-vencida-na-rotina');
});

test('D356: Fiscal — o filtro "Comprovante atrasado" da lista, só com a carteira dele', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await entrar(page, 'fiscal1@gcf.local');
  const { total, itens } = (await (await page.request.get('/api/interno/painel?competencia=todas&comprovanteAtrasado=true')).json()) as { total: number; itens: { id: string }[] };
  expect(total, 'o seed tem comprovante atrasado na carteira da Ana').toBeGreaterThan(0);
  await page.goto('/interno/minha-carteira?competencia=todas&comprovanteAtrasado=true');
  await expect(page.getByTestId('filtro-em-uso').filter({ hasText: 'Comprovante atrasado' })).toBeVisible();
  await totalDeRotinas(page, total);
  await print(page, '441-fiscal-comprovantes-atrasados');

  // Na janela da empresa, a guia diz o mesmo
  await page.goto(`/interno/rotinas/${itens[0].id}?aba=documentos`);
  await expect(page.getByTestId('documento-anexado').getByTestId('prazo-comprovante').filter({ hasText: 'Comprovante atrasado' }).first()).toBeVisible();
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
  await page.goto(`/interno/rotinas/${primeira.id}?aba=documentos`);
  const bloco = page.getByTestId('documento-anexado').filter({ hasText: 'Comprovante atrasado' }).first();
  await expect(bloco).toBeVisible();
  await expect(bloco.getByRole('button', { name: /Recusar|Dar baixa|Conferir|Verificar/ })).toHaveCount(0);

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

test('D356: quem já tinha pago envia o comprovante pelo aviso, e a guia sai das atrasadas', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await entrar(page, CLIENTE_DO_GRUPO);
  const alvo = (await atrasadasDoCliente(page)).find((r) => r.guias.some((g) => g.podeInformar))!;
  expect(alvo, 'o seed tem guia do grupo vencida sem pagamento informado').toBeTruthy();
  const guia = alvo.guias.find((g) => g.podeInformar)!;
  await page.goto(`/empresas/${alvo.item.empresa.id}/rotinas/${alvo.item.id}`);
  const aviso = page.getByTestId('guia-vencida-cliente').filter({ hasText: guia.titulo }).first();
  await aviso.getByRole('button', { name: 'Enviar comprovante' }).click();
  const modal = page.getByRole('dialog', { name: 'Enviar comprovante' });
  await modal.locator('input[type=file]').setInputFiles({ name: 'comprovante.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% comprovante sintético do teste\n') });
  await modal.locator('footer').getByRole('button', { name: 'Enviar comprovante' }).click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByTestId('guia-vencida-cliente')).toHaveCount(alvo.guias.length - 1);
  await expect(page.getByTestId('entrega-cliente').filter({ hasText: guia.titulo })).toContainText('Comprovante anexado');
  const depois = (await atrasadasDoCliente(page)).find((r) => r.item.id === alvo.item.id);
  expect(depois?.item.guias ?? []).not.toContain(guia.titulo);
});
