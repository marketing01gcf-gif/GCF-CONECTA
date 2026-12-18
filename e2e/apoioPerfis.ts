import { expect, type Page } from '@playwright/test';

/**
 * Apoio dos roteiros por perfil da equipe (66 a 69, D600 a D605): a regra precisa valer na TELA (o botão some) e na API
 * (403). Dados SINTÉTICOS do seed.
 */
export const ADMIN = 'admin@gcf.local';
export const GESTORA = 'gestor@gcf.local';
export const SUPERVISORA = 'supervisor@gcf.local';
export const ANA = 'fiscal1@gcf.local';

export type Metodo = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/** Chama a API na sessão da página aberta (com o CSRF) e devolve o status. */
export async function api(page: Page, metodo: Metodo, caminho: string, data?: object): Promise<number> {
  const { csrfToken } = (await (await page.request.get('/api/auth/csrf')).json()) as { csrfToken: string };
  return (await page.request.fetch(caminho, { method: metodo, headers: { 'x-csrf-token': csrfToken }, data })).status();
}

export async function esperarTela(page: Page) {
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

export async function semRolagemLateral(page: Page, onde: string) {
  expect.soft(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), `${onde}: rolagem lateral`).toBeLessThanOrEqual(0);
}

/** Textos de botão que gravam alguma coisa (cadastro, configuração, operação). */
export const GRAVAM = /^(Nov[ao]( |$)|Adicionar|Editar|Salvar|Remover|Excluir|Inativar|Reativar|Importar|Aprovar|Recusar|Revogar|Bloquear|Desbloquear|Alterar|Definir|Gerar|Criar|Trocar|Redistribuir|Redefinir|Publicar|Pedir|Aceitar|Conferir|Resolver|Selecionar|Reabrir|Iniciar|Mover)/i;

/** Nenhum botão da tela (ou da janela aberta) grava alguma coisa. */
export async function semBotoesQueGravam(page: Page, onde: string, dentro: 'main' | 'dialog' = 'main') {
  const textos = await page.getByRole(dentro).getByRole('button').allInnerTexts();
  expect.soft(textos.map((t) => t.trim()).filter((t) => GRAVAM.test(t)), `${onde}: botões que gravam`).toEqual([]);
}

/** Abre cada endereço e confere a página "sem acesso", com o caminho de volta do perfil. */
export async function conferirSemAcesso(page: Page, enderecos: string[], volta: string) {
  for (const endereco of enderecos) {
    await page.goto(endereco);
    await expect(page.getByTestId('sem-acesso'), endereco).toBeVisible();
    await expect(page.getByTestId('sem-acesso').getByRole('link', { name: volta }), endereco).toBeVisible();
  }
}

type Linha = { id: string; status: string; responsavel: { id: string; nome: string } | null; empresa: { id: string; razaoSocial: string; grupo?: { id: string } | null } };

/** Rotinas do Painel (todas as que a sessão enxerga), para achar uma da carteira da Ana e uma do Bruno. */
export async function rotinasDoPainel(page: Page): Promise<Linha[]> {
  return ((await (await page.request.get('/api/interno/painel?competencia=todas&porPagina=100')).json()) as { itens: Linha[] }).itens;
}
