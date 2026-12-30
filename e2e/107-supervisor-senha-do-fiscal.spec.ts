import { expect, test } from '@playwright/test';
import { apiComo, entrar, print } from './apoio';
import { ADMIN, GESTORA, SUPERVISORA, api, esperarTela, semRolagemLateral } from './apoioPerfis';

/**
 * D613 — ponto 3 do Supervisor (T.I., 30/12/2026): gera a senha temporária, bloqueia e desbloqueia só usuário do perfil
 * Fiscal, sem mexer em cliente. O roteiro cria o próprio Fiscal, para não mudar o acesso dos outros roteiros.
 * Dados SINTÉTICOS. Prints 635 a 637.
 */
const FISCAL_NOVO = 'fiscal.roteiro107@gcf.local';

test('D613: o Supervisor gera a senha temporária e bloqueia e desbloqueia só o Fiscal', async ({ page }) => {
  test.setTimeout(120_000);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']); // para o botão "Copiar" da senha
  await entrar(page, SUPERVISORA);
  expect(await api(page, 'POST', '/api/interno/usuarios', { nome: 'Fiscal Roteiro Cento e Sete', email: FISCAL_NOVO, perfilInterno: 'FISCAL' })).toBe(201);
  await page.goto('/interno/usuarios');
  await esperarTela(page);

  // Na lista: o botão só na linha de quem é Fiscal
  const linha = page.getByRole('row').filter({ hasText: FISCAL_NOVO });
  await expect(linha.getByTestId('redefinir-senha')).toBeVisible();
  for (const outro of [GESTORA, 'admin@gcf.local', SUPERVISORA]) await expect(page.getByRole('row').filter({ hasText: outro }).getByTestId('redefinir-senha'), outro).toHaveCount(0);
  await print(page, '635-supervisor-usuarios-senha-do-fiscal');

  // Senha temporária: só "Gerar"; a senha aparece uma vez
  await linha.getByTestId('redefinir-senha').click();
  const janela = page.getByRole('dialog', { name: 'Redefinir senha' });
  await expect(janela.getByRole('radio', { name: /Gerar senha temporária/ })).toBeChecked();
  await expect(janela.getByRole('radio', { name: /Digitar uma senha/ })).toHaveCount(0);
  await janela.getByTestId('confirmar-redefinir-senha').click();
  await expect(janela.getByTestId('senha-temporaria')).not.toBeEmpty();
  // A senha não aparece de novo: a janela só fecha sem perguntar depois de copiada
  await janela.getByTestId('copiar-senha').click();
  await janela.locator('footer').getByRole('button', { name: 'Fechar' }).click();
  await expect(janela).toHaveCount(0);
  await expect(linha).toContainText('Senha temporária');

  // Bloquear e desbloquear, na ficha do Fiscal
  await linha.click();
  const ficha = page.getByRole('dialog', { name: 'Usuário' });
  const acoes = ficha.getByTestId('acoes-do-fiscal');
  await expect(ficha.getByRole('combobox')).toHaveCount(0);
  await expect(ficha.getByRole('button', { name: /Revogar/ })).toHaveCount(0);
  await acoes.getByRole('button', { name: 'Bloquear' }).click();
  await expect(acoes.getByRole('button', { name: 'Desbloquear' })).toBeVisible();
  await expect(ficha).toContainText('Bloqueado');
  await print(page, '636-supervisor-fiscal-bloqueado');
  await acoes.getByRole('button', { name: 'Desbloquear' }).click();
  await expect(acoes.getByRole('button', { name: 'Bloquear' })).toBeVisible();
  await page.keyboard.press('Escape');

  // Na API: nada de cliente, de Gestor nem de Administrador; e do Fiscal, só isso
  const usuarios = async (q: string) => ((await (await page.request.get(`/api/interno/usuarios?${q}`)).json()) as { itens: { id: string; email: string }[] }).itens;
  const equipe = await usuarios('tipo=INTERNO&porPagina=100');
  const id = (email: string) => equipe.find((u) => u.email === email)!.id;
  const [cliente] = await usuarios('tipo=EXTERNO&porPagina=1');
  for (const alvo of [cliente.id, id(GESTORA), id('admin@gcf.local')]) {
    expect(await api(page, 'POST', `/api/interno/usuarios/${alvo}/senha-temporaria`, { modo: 'GERAR' })).toBe(403);
    expect(await api(page, 'PATCH', `/api/interno/usuarios/${alvo}`, { status: 'BLOQUEADO' })).toBe(403);
  }
  for (const corpo of [{ status: 'REVOGADO' }, { perfilInterno: 'SUPERVISOR' }, { nome: 'Outro Nome' }]) expect(await api(page, 'PATCH', `/api/interno/usuarios/${id(FISCAL_NOVO)}`, corpo), JSON.stringify(corpo)).toBe(403);

  // Celular
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/interno/usuarios');
  await esperarTela(page);
  await semRolagemLateral(page, 'usuários do Supervisor 390');
  await print(page, '637-supervisor-usuarios-390');

  // Para os roteiros seguintes não acharem um fiscal a mais nas listas, o Administrador revoga o acesso criado aqui
  const admin = await apiComo(ADMIN);
  const { csrfToken } = (await (await admin.get('/api/auth/csrf')).json()) as { csrfToken: string };
  expect((await admin.patch(`/api/interno/usuarios/${id(FISCAL_NOVO)}`, { headers: { 'X-CSRF-Token': csrfToken }, data: { status: 'REVOGADO' } })).status()).toBe(200);
  await admin.dispose();
});
