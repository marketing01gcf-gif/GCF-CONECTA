import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar } from './apoio';

/**
 * Celular da gestora (docs/CELULAR_GESTOR.md) — prints ANTES e DEPOIS de todas as telas dela a 390 px, nos dois temas.
 * Vão para e2e/prints-ui/gestor-celular/<antes|depois>/ (fora do git). PRINTS_UI=antes grava em "antes"; sem a
 * variável, em "depois". As regras de cada tela são conferidas no roteiro 50. Dados SINTÉTICOS do seed.
 */
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', 'gestor-celular', process.env.PRINTS_UI === 'antes' ? 'antes' : 'depois');

async function printTela(page: Page, nome: string, telaInteira = true) {
  fs.mkdirSync(PASTA, { recursive: true });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.evaluate('window.scrollTo(0, 0)');
  await page.screenshot({ path: path.join(PASTA, `${nome}.png`), fullPage: telaInteira, animations: 'disabled' });
}

/** Uma empresa com grupo e rotina publicada: a ficha e a rotina mais cheias. */
async function escolher() {
  const api = await apiComo('gestor@gcf.local');
  const painel = (await (await api.get('/api/interno/painel?porPagina=100')).json()) as { itens: { id: string; status: string; empresa: { id: string; grupo?: { id: string } | null } }[] };
  await api.dispose();
  const rotina = painel.itens.find((i) => i.status === 'DISPONIVEL' && i.empresa.grupo) ?? painel.itens[0];
  return { rotinaId: rotina.id, empresaId: rotina.empresa.id, grupoId: rotina.empresa.grupo?.id };
}

for (const tema of ['claro', 'escuro'] as const)
  test(`telas da gestora no celular (390 px, tema ${tema})`, async ({ browser }) => {
    test.setTimeout(180_000);
    const { rotinaId, empresaId, grupoId } = await escolher();
    const contexto = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL: 'http://localhost:3100', locale: 'pt-BR', reducedMotion: 'reduce' });
    const page = await contexto.newPage();
    await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
    await entrar(page, 'gestor@gcf.local');
    const telas: [string, string][] = [
      ['01-gestao', '/interno/gestao'],
      ['02-painel', '/interno/painel'],
      ['03-empresas', '/interno/empresas'],
      ['04-ficha-da-empresa', `/interno/empresas/${empresaId}`],
      ['05-grupos', '/interno/grupos'],
      ['06-ficha-do-grupo', `/interno/grupos/${grupoId}`],
      ['07-calendario', '/interno/calendario'],
      ['08-indicadores', '/interno/indicadores'],
      ['09-usuarios', '/interno/usuarios'],
      ['10-acessos-de-clientes', '/interno/vinculos'],
      ['11-auditoria', '/interno/auditoria'],
      ['12-notificacoes', '/notificacoes'],
      ['13-meu-perfil', '/perfil'],
      ['14-rotina', `/interno/rotinas/${rotinaId}`],
    ];
    for (const [nome, endereco] of telas) {
      await page.goto(endereco);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await printTela(page, `${nome}-${tema}`);
    }
    // A primeira tela como aparece no aparelho, com o topo e a barra de baixo; e o "Menu"
    await page.goto('/interno/gestao');
    await expect(page.getByTestId('lista-empresas').or(page.getByTestId('nada-vencendo')).first()).toBeVisible();
    await printTela(page, `00-gestao-como-no-aparelho-${tema}`, false);
    await page.getByTestId('barra-menu').tap();
    await expect(page.getByTestId('folha-menu')).toBeVisible();
    await printTela(page, `15-menu-${tema}`, false);
    // Filtros abertos no Painel e em Empresas
    for (const [nome, endereco] of [['16-filtros-do-painel', '/interno/painel'], ['17-filtros-de-empresas', '/interno/empresas']] as const) {
      await page.goto(endereco);
      await page.getByTestId('botao-filtros').tap();
      await expect(page.getByTestId('painel-filtros')).toBeVisible();
      await printTela(page, `${nome}-${tema}`, false);
    }
    await contexto.close();
  });
