import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar } from './apoio';

/**
 * Ajustes visuais de 10/12 (D279–D281): prints ANTES e DEPOIS de
 *  1. a janela "Você tem N notificações não lidas" da equipe e a página "Ver todas";
 *  2. Minhas atividades com uma empresa aberta (sub-linhas das rotinas), nos dois temas;
 *  3. uma tela no tema claro (Painel de apuração).
 * Vão para e2e/prints-ui/ajustes-visuais/<antes|depois>/ (fora do git). PRINTS_UI=antes grava em "antes";
 * sem a variável, em "depois". Dados SINTÉTICOS do seed.
 */
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', 'ajustes-visuais', process.env.PRINTS_UI === 'antes' ? 'antes' : 'depois');

async function semCarregando(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.locator('[data-testid="carregando"], [aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 }).catch(() => undefined);
}

async function printTela(page: Page, nome: string, telaInteira = true) {
  fs.mkdirSync(PASTA, { recursive: true });
  await semCarregando(page);
  await page.screenshot({ path: path.join(PASTA, `${nome}.png`), fullPage: telaInteira });
}

async function comTema(page: Page, tema: 'escuro' | 'claro') {
  await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
}

/** O cliente manda um documento: a fiscal da carteira tem ao menos um aviso não lido, seja qual for a ordem dos roteiros. */
async function garantirAvisoNaoLido() {
  const cliente = await apiComo('responsavel@alfa.local');
  const me = (await (await cliente.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const alfa = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!;
  const central = (await (await cliente.get(`/api/cliente/empresas/${alfa.id}/documentos`)).json()) as { rotinas: { id: string }[] };
  const { csrfToken } = (await (await cliente.get('/api/auth/csrf')).json()) as { csrfToken: string };
  const pdf = Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n%roteiro-32-${Date.now()}`);
  const r = await cliente.post(`/api/cliente/empresas/${alfa.id}/documentos/avulso`, {
    headers: { 'X-CSRF-Token': csrfToken },
    multipart: { rotinaCompetenciaId: central.rotinas[0].id, descricao: 'Documento do roteiro 32', arquivo: { name: 'documento-32.pdf', mimeType: 'application/pdf', buffer: pdf } },
  });
  expect(r.status(), await r.text()).toBe(201);
  await cliente.dispose();
}

test.describe('Ajustes visuais: prints antes e depois', () => {
  test('janela de notificações da equipe e página "Ver todas"', async ({ page }) => {
    await garantirAvisoNaoLido();
    await comTema(page, 'escuro');
    await entrar(page, 'fiscal1@gcf.local', { avisosAoEntrar: true });
    const janela = page.getByRole('dialog').filter({ has: page.getByTestId('avisos-ao-entrar') });
    await expect(janela).toBeVisible();
    await semCarregando(page);
    await printTela(page, '1-equipe-janela-notificacoes', false);
    // A página "Ver todas" (a janela continua aberta até ser fechada nesta sessão)
    await page.goto('/notificacoes');
    await expect(page.getByRole('heading', { name: /Notificações/ }).first()).toBeVisible();
    await printTela(page, '2-equipe-ver-todas');
  });

  for (const tema of ['escuro', 'claro'] as const) {
    test(`Minhas atividades com uma empresa aberta (${tema})`, async ({ page }) => {
      await comTema(page, tema);
      await entrar(page, 'fiscal1@gcf.local');
      await page.goto('/interno/minha-carteira');
      await expect(page.getByRole('heading', { name: 'Minhas atividades' })).toBeVisible();
      const abrir = page.getByTestId('abrir-empresa').first();
      await expect(abrir).toBeVisible();
      await abrir.click();
      await expect(page.getByTestId('janela-empresa').getByTestId('checklist-empresa')).toBeVisible(); // D519
      await printTela(page, `3-minhas-atividades-empresa-aberta-${tema}`);
    });
  }

  test('Painel de apuração no tema claro', async ({ page }) => {
    await comTema(page, 'claro');
    await entrar(page, 'gestor@gcf.local');
    await page.goto('/interno/painel?competencia=2026-11');
    await expect(page.getByRole('heading', { name: 'Painel de apuração fiscal' })).toBeVisible();
    const abrir = page.getByTestId('abrir-empresa').first();
    await expect(abrir).toBeVisible();
    await abrir.click();
    await printTela(page, '4-painel-tema-claro');
  });
});
