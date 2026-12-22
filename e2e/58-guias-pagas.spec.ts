import { expect, test, type APIRequestContext } from '@playwright/test';
import { abrirGuiasParaPagar, apiComo, entrar, print } from './apoio';
import { pdfDemo } from '../prisma/seed-util';

/**
 * Correção dos críticos da auditoria — a guia paga fica guardada (D345 em diante).
 * Dados do seed (SINTÉTICOS): a guia da Beta com comprovante anexado aguarda a conferência da Ana (fiscal1).
 * Os dados são escolhidos pela API, porque os roteiros anteriores mexem no banco do e2e. Prints a partir do 422.
 */
test.describe.configure({ mode: 'serial' });

const FISCAL = 'fiscal1@gcf.local';

interface GuiaPaga {
  id: string;
  titulo: string;
  rotina: { id: string };
}

async function csrf(api: APIRequestContext) {
  return { 'x-csrf-token': ((await (await api.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken };
}

/** Uma guia com pagamento informado, na carteira da Ana. Procura nas rotinas: os roteiros anteriores já deram baixa em algumas. */
async function guiaPaga(api: APIRequestContext): Promise<GuiaPaga | undefined> {
  const { itens } = (await (await api.get('/api/interno/painel?competencia=todas&porPagina=200')).json()) as { itens: { id: string; status: string }[] };
  for (const { id } of itens.filter((i) => ['DISPONIVEL', 'RECEBIMENTO_CONFIRMADO'].includes(i.status))) {
    const { entregas } = (await (await api.get(`/api/interno/rotinas/${id}`)).json()) as { entregas: { id: string; titulo: string; tipo: string; controlePagamento: boolean; pagamentoStatus: string; canceladaEm: string | null; substituidaEm: string | null }[] };
    const g = entregas.find((e) => e.tipo === 'GUIA' && e.controlePagamento && e.pagamentoStatus !== 'NAO_INFORMADO' && !e.canceladaEm && !e.substituidaEm);
    if (g) return { id: g.id, titulo: g.titulo, rotina: { id } };
  }
}

test('D345 (B-1): em "Publicar entrega", a guia paga não é oferecida para substituir, e o motivo fica à vista', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const paga = (await guiaPaga(await apiComo(FISCAL)))!;
  expect(paga, 'o seed tem guia com pagamento informado na carteira da Ana').toBeTruthy();
  await entrar(page, FISCAL);
  await page.goto(`/interno/rotinas/${paga.rotina.id}`);
  await page.getByRole('button', { name: 'Publicar entrega' }).first().click();
  const dialogo = page.getByRole('dialog', { name: 'Publicar entrega' });
  await dialogo.locator('input[type=file]').setInputFiles({ name: 'guia.pdf', mimeType: 'application/pdf', buffer: pdfDemo('Guia', ['Roteiro 58']) });
  const opcao = dialogo.getByTestId('opcao-substituir-guia');
  await expect(opcao.getByTestId('guias-pagas-nao-substituiveis')).toContainText(`Esta guia já tem pagamento informado: “${paga.titulo}`);
  await expect(opcao.getByTestId('guias-pagas-nao-substituiveis')).toContainText('como guia complementar');
  // A guia paga não vira opção de substituição (nem marcada por padrão)
  await expect(opcao.getByRole('checkbox', { name: new RegExp(`Substituir a guia anterior: ${paga.titulo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) })).toHaveCount(0);
  await print(page, '422-publicar-entrega-guia-paga');
});

test('D346 (GN2): a guia paga não se cancela — botão desabilitado com o motivo, e a API responde 409', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const api = await apiComo(FISCAL);
  const paga = (await guiaPaga(api))!;
  await entrar(page, FISCAL);
  await page.goto(`/interno/rotinas/${paga.rotina.id}`);
  const item = page.locator('li').filter({ has: page.getByTestId('guia-paga-nao-cancela') }).filter({ hasText: paga.titulo }).first();
  await expect(item.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
  await expect(item.getByTestId('guia-paga-nao-cancela')).toContainText('Esta guia já tem pagamento informado: não pode ser cancelada nem substituída');
  const r = await api.post(`/api/interno/entregas/${paga.id}/cancelar`, { data: { motivo: 'Tentativa pelo roteiro e2e' }, headers: await csrf(api) });
  expect(r.status()).toBe(409);
  expect(((await r.json()) as { codigo: string }).codigo).toBe('GUIA_COM_PAGAMENTO');
  await item.scrollIntoViewIfNeeded();
  await print(page, '423-guia-paga-nao-cancela');
});

test('D348: o cliente só informa o pagamento com o comprovante — sem arquivo, o botão não conclui', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, 'financeiro@alfa.local');
  const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const alfa = me.empresas.find((x) => x.razaoSocial.startsWith('Empresa Alfa'))!;
  const pagamentos = ((await (await page.request.get(`/api/cliente/empresas/${alfa.id}/dashboard`)).json()) as { pagamentos: { titulo: string; vencida: boolean; pagamento: { podeInformar: boolean } }[] }).pagamentos;
  const guia = pagamentos.find((g) => g.pagamento.podeInformar && !g.vencida);
  expect(guia, 'o seed tem guia da Alfa no prazo, sem pagamento informado').toBeTruthy();
  await abrirGuiasParaPagar(page, alfa.id);
  await page.getByTestId('guia-pendente').filter({ hasText: guia!.titulo }).first().getByRole('button', { name: 'Informar pagamento' }).click();
  const modal = page.getByRole('dialog', { name: 'Informar pagamento' });
  const concluir = modal.locator('footer').getByRole('button', { name: 'Informar pagamento' });
  await expect(concluir).toBeDisabled();
  await expect(modal.getByTestId('comprovante-obrigatorio')).toContainText('Anexe o comprovante para informar o pagamento');
  await print(page, '424-informar-pagamento-comprovante-obrigatorio');
  await modal.locator('input[type=file]').setInputFiles({ name: 'comprovante.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% comprovante sintético do teste\n') });
  await expect(concluir).toBeEnabled();
  await modal.locator('footer').getByRole('button', { name: 'Cancelar' }).click();
});
