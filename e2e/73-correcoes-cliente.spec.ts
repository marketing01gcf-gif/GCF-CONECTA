import { expect, test, type APIRequestContext } from '@playwright/test';
import { formatarCnpj } from '../shared/cnpj';
import { apiComo, entrar, print, SENHA_SEED } from './apoio';
import { empresaDaSessao, pdfSintetico } from './apoioEnvios';

/**
 * Correções da área do cliente vindas da auditoria: o aviso de documento abre a competência do pedido (D403), a guia
 * cancelada com a tela aberta explica o que houve (D404) e o acesso aprovado aparece sem recarregar a página (D407).
 * Dados SINTÉTICOS. Prints 486 a 488.
 */
const TITULO = 'Contrato de frete de outubro';
const NOVO_CLIENTE = 'acesso.novo@exemplo.local';

const csrf = async (ctx: APIRequestContext) => ({ 'x-csrf-token': ((await (await ctx.get('/api/auth/csrf')).json()) as { csrfToken: string }).csrfToken });
const corpo = async <T>(ctx: APIRequestContext, url: string) => (await (await ctx.get(url)).json()) as T;

test('D403: o aviso de um pedido de outra competência abre o Início, com o pedido à vista (D524)', async ({ page }) => {
  await entrar(page, 'responsavel@alfa.local');
  const alfa = (await empresaDaSessao(page.request, 'Empresa Alfa')).id;
  const central = (competencia?: string) => corpo<{ competencia: { chave: string }; rotinas: { id: string }[] }>(page.request, `/api/cliente/empresas/${alfa}/documentos${competencia ? `?competencia=${competencia}` : ''}`);
  expect((await central()).competencia.chave).not.toBe('2026-10'); // a mais recente é outra: era nela que o aviso abria

  const admin = await apiComo('admin@gcf.local');
  const tipos = await corpo<{ id: string; ativo: boolean }[]>(admin, '/api/interno/tipos-documento');
  const r = await admin.post(`/api/interno/rotinas/${(await central('2026-10')).rotinas[0].id}/solicitacoes`, { headers: await csrf(admin), data: { tipoDocumentoId: tipos.find((t) => t.ativo)!.id, titulo: TITULO } });
  expect(r.status(), await r.text()).toBe(201);

  await page.goto('/notificacoes');
  await page.getByText(`Novo documento solicitado — ${TITULO}`).first().click();
  await expect(page).toHaveURL(new RegExp(`/empresas/${alfa}#documentos-pedidos$`));
  await expect(page.getByTestId('pedido-escritorio').filter({ hasText: TITULO })).toBeVisible();
  await print(page, '486-aviso-abre-a-competencia-do-pedido');
});

test('D404: guia cancelada com a tela do cliente aberta: a aba diz que foi cancelada, e a guia some da tela', async ({ page }) => {
  const admin = await apiComo('admin@gcf.local');
  const painel = await corpo<{ itens: { id: string; empresa: { id: string; razaoSocial: string }; rotina: { codigo: string } }[] }>(admin, '/api/interno/painel?competencia=2026-11&minhaCarteira=false&porPagina=200&busca=Empresa%20Alfa');
  const rotina = painel.itens.find((l) => l.rotina.codigo === 'PARCELAMENTO' && l.empresa.razaoSocial.startsWith('Empresa Alfa'))!;
  const titulo = 'Guia que será cancelada';
  const publicada = await admin.post(`/api/interno/rotinas/${rotina.id}/entregas`, {
    headers: await csrf(admin),
    multipart: { arquivo: { name: 'guia-cancelada.pdf', mimeType: 'application/pdf', buffer: pdfSintetico('cancelada') }, tipo: 'GUIA', titulo, vencimento: '2026-12-28', valorCentavos: '1234' },
  });
  expect(publicada.status(), await publicada.text()).toBe(201);
  const { id } = (await publicada.json()) as { id: string };

  await entrar(page, 'responsavel@alfa.local');
  await page.goto(`/empresas/${rotina.empresa.id}/rotinas/${rotina.id}`);
  const guia = page.getByTestId('entrega-cliente').filter({ hasText: titulo });
  await expect(guia).toBeVisible();
  const cancelada = await admin.post(`/api/interno/entregas/${id}/cancelar`, { headers: await csrf(admin), data: { motivo: 'Cancelada pelo roteiro 73' } });
  expect(cancelada.ok(), await cancelada.text()).toBeTruthy();

  const [aba] = await Promise.all([page.waitForEvent('popup'), guia.getByTitle(/^Visualizar /).first().click()]);
  await expect(aba.getByText('Este documento foi cancelado pelo escritório')).toBeVisible();
  await expect(aba.locator('body')).not.toContainText(/perfil|ENTREGA_CANCELADA|[{}]/);
  await print(aba, '487-guia-cancelada-mensagem');
  await expect(guia).toHaveCount(0); // a tela da rotina se atualiza sozinha
});

test('D407: com o portal aberto, o acesso aprovado pelo escritório aparece sem recarregar', async ({ page }) => {
  test.setTimeout(180_000); // a tela confere a sessão a cada minuto
  const admin = await apiComo('admin@gcf.local');
  const { itens } = await corpo<{ itens: { cnpj: string; razaoSocial: string }[] }>(admin, '/api/interno/empresas?porPagina=100');
  const delta = itens.find((e) => e.razaoSocial.startsWith('Empresa Delta')) ?? itens[0];

  await page.goto('/cadastro');
  await page.getByLabel('Nome completo').fill('Cliente Novo Exemplo');
  await page.getByLabel('E-mail').fill(NOVO_CLIENTE);
  const senhas = page.locator('input[autocomplete="new-password"]');
  await senhas.nth(0).fill(SENHA_SEED);
  await senhas.nth(1).fill(SENHA_SEED);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Criar conta' }).click();
  await expect(page).toHaveURL(/solicitar-acesso/);
  await page.getByLabel('CNPJ').fill(formatarCnpj(delta.cnpj));
  await page.getByRole('button', { name: 'Solicitar acesso' }).click();
  await expect(page.getByRole('row').filter({ hasText: formatarCnpj(delta.cnpj) })).toContainText('Em análise');
  await page.evaluate('window.__semRecarregar = true');

  const pedidos = await corpo<{ itens: { id: string; usuario: { email: string } }[] }>(admin, `/api/interno/vinculos?status=SOLICITADO&busca=${encodeURIComponent(NOVO_CLIENTE)}`);
  const pedido = pedidos.itens.find((v) => v.usuario.email === NOVO_CLIENTE)!;
  const r = await admin.post(`/api/interno/vinculos/${pedido.id}/aprovar`, { headers: await csrf(admin), data: { perfil: 'RESPONSAVEL' } });
  expect(r.ok(), await r.text()).toBeTruthy();

  const linha = page.getByRole('row').filter({ hasText: formatarCnpj(delta.cnpj) });
  await expect(linha).toContainText('Aprovado', { timeout: 75_000 });
  await expect(linha).toContainText(delta.razaoSocial);
  // O aviso também chega sozinho, na janela das notificações não lidas (a primeira desta sessão)
  await expect(page.getByTestId('avisos-obrigatorios')).toContainText('Acesso aprovado');
  await print(page, '488-acesso-aprovado-sem-recarregar');
  await page.getByTestId('aviso-abrir').click();
  await page.getByTestId('aviso-confirmar').click();
  await page.getByTestId('aviso-voltar').click();
  await expect(page.getByTestId('avisos-obrigatorios')).toHaveCount(0);
  // A empresa entrou no menu, que antes só tinha "Meu perfil" e "Solicitar acesso"
  await page.getByRole('navigation', { name: 'Menu principal' }).getByRole('link', { name: 'Início' }).click();
  await expect(page.getByTestId('inicio-cartoes')).toBeVisible();
  expect(await page.evaluate('window.__semRecarregar')).toBe(true); // a mesma página, sem F5
});
