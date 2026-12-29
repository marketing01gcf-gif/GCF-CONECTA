import { expect, type APIRequestContext, type Page } from '@playwright/test';
import type { EtapaChecklist, LinhaDoTempoDaEmpresa } from '../shared/checklistEmpresa';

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

/** D549 — passa pelas quatro abas da janela da empresa aberta (no celular, a lista de escolha), com o que está fechado até o clique aberto. */
export async function emCadaAba(page: Page, conferir: (aba: string) => Promise<void>) {
  const janela = page.getByTestId('janela-empresa');
  for (const aba of ['etapas', 'documentos', 'pedir', 'rotina']) {
    const lista = janela.getByTestId('abas-no-celular');
    await expect(janela.getByTestId(`aba-${aba}`).or(lista)).toBeVisible();
    if (await lista.count()) await lista.selectOption(aba);
    else await janela.getByTestId(`aba-${aba}`).click();
    await expect(janela.locator('[aria-busy="true"]')).toHaveCount(0);
    for (const ver of await janela.locator('[data-testid^="ver-"][aria-expanded="false"]').all().then((l) => l.reverse())) await ver.click();
    await conferir(aba);
  }
}

/** D546 — a rotina na janela da empresa, na aba Documentos: a do endereço vem primeiro, quando a empresa tem mais de uma no mês. */
export async function rotinaNaJanela(page: Page, rotinaId: string) {
  await page.goto(`/interno/rotinas/${rotinaId}?aba=documentos`);
  const rotina = page.getByTestId('janela-empresa').getByTestId('rotina-da-empresa').first();
  await expect(rotina.locator('[aria-busy="true"]')).toHaveCount(0);
  return rotina;
}

/** D546 — o "Publicar entrega" do Fiscal: "Anexar documento", sem dizer qual da lista. Devolve a janela de anexar. */
export async function abrirAnexar(page: Page, rotinaId: string) {
  await (await rotinaNaJanela(page, rotinaId)).getByRole('button', { name: /^Anexar (outro )?documento$/ }).click();
  return page.getByRole('dialog', { name: 'Anexar documento' });
}

/** D544 — a linha do tempo de uma empresa no mês, pela API: o estado de partida e o de chegada dos roteiros. */
export const linhaDoTempo = async (quem: APIRequestContext, empresaId: string, mes = '2026-11') => (await (await quem.get(`/api/interno/checklist-empresas/${empresaId}?competencia=${mes}`)).json()) as LinhaDoTempoDaEmpresa;

async function noPasso(quem: APIRequestContext, metodo: 'PUT' | 'POST', caminho: string, data: object) {
  const { csrfToken } = (await (await quem.get('/api/auth/csrf')).json()) as { csrfToken: string };
  const r = await quem.fetch(`/api/interno/checklist-empresas/${caminho}`, { method: metodo, headers: { 'x-csrf-token': csrfToken }, data });
  return { status: r.status(), corpo: await r.text() };
}

export const marcarPasso = (quem: APIRequestContext, empresaId: string, etapa: EtapaChecklist, extras: object = {}) =>
  noPasso(quem, 'PUT', `${empresaId}/${etapa}`, { competencia: '2026-11', ...(etapa.startsWith('APURAR') && { apuradoEm: 'SITTAX' }), ...extras });

/** Só o último passo feito, com motivo: na sessão da Supervisora ou do Administrador. */
export const desfazerPasso = (quem: APIRequestContext, empresaId: string, etapa: EtapaChecklist, motivo = 'Roteiro de teste') => noPasso(quem, 'POST', `${empresaId}/${etapa}/desfazer`, { competencia: '2026-11', motivo });

/** Desfaz do último para o primeiro, até não sobrar passo feito. */
export async function zerarLinhaDoTempo(supervisora: APIRequestContext, empresaId: string) {
  const feitos = (await linhaDoTempo(supervisora, empresaId)).etapas.filter((e) => e.situacao === 'FEITA').reverse();
  for (const { etapa } of feitos) expect(await desfazerPasso(supervisora, empresaId, etapa), etapa).toMatchObject({ status: 200 });
}
