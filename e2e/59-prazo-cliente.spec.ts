import { expect, test, type APIRequestContext } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';

/**
 * D351 (A-9 da auditoria) — o cliente vê um prazo só: o do pedido e, sem ele, a data da rotina. O mesmo prazo no Início,
 * na rotina, em Documentos e no calendário. Dados do seed (SINTÉTICOS). A rotina e os documentos são preparados pela API,
 * porque os roteiros anteriores mexem no banco do e2e. Prints a partir do 427.
 */
test.describe.configure({ mode: 'serial' });

const EQUIPE = 'admin@gcf.local';
const CLIENTE = 'responsavel@beta.local';
const TITULO = 'Contrato social (prazo D351)';

const dia = (n: number) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE');
const br = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

interface RotinaApi {
  id: string;
  nome: string;
  status: string;
  prazoEnvio: string | null;
  documentosEmAtraso: boolean;
}

async function csrf(api: APIRequestContext) {
  return { 'x-csrf-token': ((await (await api.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken };
}

/** A rotina da Beta usada no roteiro: em aberto, com a data dela no passado e só o pedido do roteiro pendente. */
let empresa: { id: string };
let rotina: { id: string; nome: string };

test.beforeAll(async () => {
  const cliente = await apiComo(CLIENTE);
  const equipe = await apiComo(EQUIPE);
  const cabecalho = await csrf(equipe);
  const me = (await (await cliente.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  empresa = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Beta'))!;
  const { rotinas } = (await (await cliente.get(`/api/cliente/empresas/${empresa.id}/dashboard`)).json()) as { rotinas: RotinaApi[] };
  const aberta = rotinas.find((r) => ['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE', 'EM_ANDAMENTO'].includes(r.status));
  expect(aberta, 'a Beta tem rotina em aberto na competência atual').toBeTruthy();
  rotina = aberta!;

  // Nenhum outro pedido pendente na rotina: a equipe marca como recebido fora do portal (ação da própria tela)
  const detalhe = (await (await equipe.get(`/api/interno/rotinas/${rotina.id}`)).json()) as { solicitacoes: { id: string; status: string }[] };
  for (const s of detalhe.solicitacoes.filter((x) => x.status !== 'ACEITO')) {
    const r = await equipe.post(`/api/interno/solicitacoes/${s.id}/aceitar`, { headers: cabecalho, data: { recebidoForaPortal: true } });
    expect(r.status(), await r.text()).toBe(200);
  }
  // A data da rotina já passou; o prazo do pedido é daqui a 10 dias
  expect((await equipe.patch(`/api/interno/rotinas/${rotina.id}`, { headers: cabecalho, data: { inicioPrevisto: dia(-3) } })).status()).toBe(200);
  const { 0: tipo } = (await (await equipe.get('/api/interno/tipos-documento')).json()) as { id: string; ativo: boolean }[];
  const pedido = await equipe.post(`/api/interno/rotinas/${rotina.id}/solicitacoes`, { headers: cabecalho, data: { tipoDocumentoId: tipo.id, titulo: TITULO, obrigatorio: true, prazo: dia(10) } });
  expect(pedido.status(), await pedido.text()).toBe(201);
});

test('D351: com a data da rotina vencida, vale o prazo do pedido — sem "vencido" — no Início, na rotina, em Documentos e no calendário', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const prazo = br(dia(10));
  await entrar(page, CLIENTE);

  await page.goto(`/empresas/${empresa.id}/rotinas`);
  const cartao = page.getByTestId('rotina-cliente').filter({ has: page.locator(`a[href$="/rotinas/${rotina.id}"]`) }).first();
  await expect(cartao).toContainText(`Enviar documentos até${prazo}`);
  await page.goto(`/empresas/${empresa.id}`);
  const depende = page.getByTestId('item-depende-de-voce').filter({ hasText: `Envie até ${prazo}.` }).first();
  await expect(depende).toBeVisible();
  await expect(depende).not.toContainText('Prazo de envio vencido');
  await print(page, '427-inicio-prazo-do-pedido');

  await page.goto(`/empresas/${empresa.id}/rotinas/${rotina.id}`);
  await expect(page.getByText('Envio de documentos até').locator('..')).toContainText(prazo);
  await expect(page.getByTestId('prazo-pedido-cliente').filter({ hasText: `Enviar até ${prazo}` })).toBeVisible();
  await expect(page.getByText(/Prazo vencido/)).toHaveCount(0);

  await page.goto(`/empresas/${empresa.id}/documentos`);
  const pedido = page.getByTestId('pedido-escritorio').filter({ hasText: TITULO });
  await expect(pedido.getByTestId('prazo-pedido-cliente')).toHaveText(`Enviar até ${prazo}`);
  await print(page, '428-documentos-prazo-do-pedido');

  const eventos = (await (await page.request.get(`/api/cliente/empresas/${empresa.id}/calendario?de=${dia(-30)}&ate=${dia(30)}`)).json()) as { tipo: string; titulo: string; data: string; atraso: string | null }[];
  expect(eventos.find((e) => e.tipo === 'PRAZO_DOCUMENTOS' && e.titulo.includes(TITULO))).toMatchObject({ data: expect.stringContaining(dia(10)), atraso: null });
});

test('D351: pedido sem prazo segue a data da rotina — vencida, aparece como vencida em todas as telas (390 px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const equipe = await apiComo(EQUIPE);
  const cabecalho = await csrf(equipe);
  const { 0: tipo } = (await (await equipe.get('/api/interno/tipos-documento')).json()) as { id: string }[];
  const semPrazo = 'Extrato do banco (sem prazo D351)';
  expect((await equipe.post(`/api/interno/rotinas/${rotina.id}/solicitacoes`, { headers: cabecalho, data: { tipoDocumentoId: tipo.id, titulo: semPrazo, obrigatorio: true } })).status()).toBe(201);
  const vencido = br(dia(-3));
  await entrar(page, CLIENTE);

  await page.goto(`/empresas/${empresa.id}`);
  await expect(page.getByTestId('item-depende-de-voce').filter({ hasText: `Prazo de envio vencido em ${vencido}.` }).first()).toBeVisible();

  await page.goto(`/empresas/${empresa.id}/documentos`);
  await expect(page.getByTestId('pedido-escritorio').filter({ hasText: semPrazo }).getByTestId('prazo-pedido-cliente')).toHaveText(`Prazo vencido em ${vencido}`);
  await expect(page.getByTestId('pedido-escritorio').filter({ hasText: TITULO }).getByTestId('prazo-pedido-cliente')).toHaveText(`Enviar até ${br(dia(10))}`);
  expect(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(0);
  await print(page, '429-documentos-sem-prazo-data-da-rotina-390');
});
