import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar } from './apoio';

/**
 * Padronização com o layout do GCF Processos (D308 em diante): prints ANTES e DEPOIS das telas principais de cada perfil
 * (cliente, fiscal e gestor) e das telas de entrada, a 1366 px e a 390 px, nos temas claro e escuro. Vão para
 * e2e/prints-ui/layout-processos/<antes|depois>/ (fora do git). PRINTS_UI=antes grava em "antes"; sem a variável, em
 * "depois". Dados SINTÉTICOS do seed.
 */
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', 'layout-processos', process.env.PRINTS_UI === 'antes' ? 'antes' : 'depois');
const TELAS = [
  { nome: '1366', largura: 1366, altura: 900 },
  { nome: '390', largura: 390, altura: 844 },
] as const;
const TEMAS = ['claro', 'escuro'] as const;

async function printTela(page: Page, nome: string, telaInteira = true) {
  fs.mkdirSync(PASTA, { recursive: true });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.locator('[data-testid="carregando"], [aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 }).catch(() => undefined);
  await page.evaluate('window.scrollTo(0, 0)');
  await page.screenshot({ path: path.join(PASTA, `${nome}.png`), fullPage: telaInteira });
}

/** Uma rotina com entrega publicada, a empresa dela e um grupo que a pessoa vê. */
async function dadosDaEquipe(email: string) {
  const api = await apiComo(email);
  const painel = (await (await api.get('/api/interno/painel?porPagina=50')).json()) as { itens: { id: string; status: string; empresa: { id: string } }[] };
  const grupos = (await (await api.get('/api/interno/grupos')).json()) as { id: string }[];
  await api.dispose();
  const rotina = painel.itens.find((i) => i.status === 'DISPONIVEL') ?? painel.itens[0];
  return { rotinaId: rotina.id, empresaId: rotina.empresa.id, grupoId: grupos[0]?.id ?? null };
}

async function dadosDaAlfa() {
  const cli = await apiComo('responsavel@alfa.local');
  const me = (await (await cli.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
  const alfaId = me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id;
  const painel = (await (await cli.get(`/api/cliente/empresas/${alfaId}/dashboard`)).json()) as { rotinas?: { id: string }[] };
  await cli.dispose();
  return { alfaId, rotinaId: painel.rotinas?.[0]?.id ?? null };
}

async function percorrer(page: Page, prefixo: string, telas: [string, string | null][]) {
  for (const [nome, endereco] of telas) {
    if (!endereco) continue;
    await page.goto(endereco);
    await expect(page.getByRole('heading').first()).toBeVisible();
    await printTela(page, `${prefixo}-${nome}`);
  }
}

async function printMenu(page: Page, prefixo: string, endereco: string, largura: number) {
  await page.goto(endereco);
  await expect(page.getByRole('heading').first()).toBeVisible();
  if (largura < 768) {
    await page.getByTestId('barra-menu').click();
    await expect(page.getByTestId('folha-menu')).toBeVisible();
  }
  await printTela(page, `${prefixo}-99-menu`, false);
}

for (const tela of TELAS) {
  for (const tema of TEMAS) {
    test.describe(`${tela.nome} px, tema ${tema}`, () => {
      test.beforeEach(async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize({ width: tela.largura, height: tela.altura });
        await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
      });

      test('cliente', async ({ page }) => {
        const prefixo = `cliente-${tela.nome}-${tema}`;
        await page.goto('/login');
        await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
        await printTela(page, `${prefixo}-00-login`, false);
        const { alfaId, rotinaId } = await dadosDaAlfa();
        await entrar(page, 'responsavel@alfa.local');
        const base = `/empresas/${alfaId}`;
        await percorrer(page, prefixo, [
          ['01-inicio', base],
          ['02-documentos', `${base}/documentos`],
          ['03-guias', `${base}/documentos?aba=guias`],
          ['04-rotina', rotinaId && `${base}/rotinas/${rotinaId}`],
          ['05-calendario', `${base}/calendario`],
          ['06-notificacoes', '/notificacoes'],
        ]);
        await printMenu(page, prefixo, base, tela.largura);
      });

      test('fiscal', async ({ page }) => {
        const prefixo = `fiscal-${tela.nome}-${tema}`;
        const { rotinaId, empresaId, grupoId } = await dadosDaEquipe('fiscal1@gcf.local');
        await entrar(page, 'fiscal1@gcf.local');
        await percorrer(page, prefixo, [
          ['01-minhas-atividades', '/interno/minha-carteira'],
          ['02-painel', '/interno/painel'],
          ['03-conferencia', '/interno/conferencia'],
          ['04-documentos', '/interno/documentos'],
          ['05-divergencias', '/interno/divergencias'],
          ['06-calendario', '/interno/calendario'],
          ['07-empresas', '/interno/empresas'],
          ['08-empresa', `/interno/empresas/${empresaId}`],
          ['09-rotina', `/interno/rotinas/${rotinaId}`],
          ['10-grupos', '/interno/grupos'],
          ['11-grupo', grupoId && `/interno/grupos/${grupoId}`],
        ]);
        await printMenu(page, prefixo, '/interno/minha-carteira', tela.largura);
      });

      test('gestor', async ({ page }) => {
        const prefixo = `gestor-${tela.nome}-${tema}`;
        const { rotinaId, empresaId, grupoId } = await dadosDaEquipe('gestor@gcf.local');
        await entrar(page, 'gestor@gcf.local');
        await percorrer(page, prefixo, [
          ['01-gestao', '/interno/gestao'],
          ['02-painel', '/interno/painel'],
          ['03-empresas', '/interno/empresas'],
          ['04-sem-acesso', '/interno/conferencia'], // D321
          ['07-calendario', '/interno/calendario'],
          ['09-indicadores', '/interno/indicadores'],
          ['10-grupos', '/interno/grupos'],
          ['11-grupo', grupoId && `/interno/grupos/${grupoId}`],
          ['12-empresa', `/interno/empresas/${empresaId}`],
          ['13-rotina', `/interno/rotinas/${rotinaId}`],
          ['14-importar-empresas', '/interno/importar?aba=empresas'],
        ]);
        await printMenu(page, prefixo, '/interno/gestao', tela.largura);
      });

      test('administrador', async ({ page }) => {
        const prefixo = `admin-${tela.nome}-${tema}`;
        const { rotinaId } = await dadosDaEquipe('admin@gcf.local');
        await entrar(page, 'admin@gcf.local');
        // D320: as telas de operação e de configuração que saíram do gestor
        await percorrer(page, prefixo, [
          ['01-gestao', '/interno/gestao'],
          ['04-documentos', '/interno/documentos'],
          ['05-conferencia', '/interno/conferencia'],
          ['06-divergencias', '/interno/divergencias'],
          ['08-competencias', '/interno/competencias'],
          ['13-rotina', `/interno/rotinas/${rotinaId}`],
          ['14-importar', '/interno/importar'],
        ]);
        await printMenu(page, prefixo, '/interno/gestao', tela.largura);
      });
    });
  }
}
