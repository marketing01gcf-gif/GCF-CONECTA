import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { apiComo, entrar } from './apoio';

/**
 * Área do gestor (D296 em diante): prints ANTES e DEPOIS de todas as telas que o gestor vê, a 1366 px e a 390 px, nos
 * temas escuro e claro. Vão para e2e/prints-ui/gestor/<antes|depois>/ (fora do git). PRINTS_UI=antes grava em "antes";
 * sem a variável, em "depois". Dados SINTÉTICOS do seed (gestor@gcf.local).
 */
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', 'gestor', process.env.PRINTS_UI === 'antes' ? 'antes' : 'depois');
const TELAS = [
  { nome: '1366', largura: 1366, altura: 900 },
  { nome: '390', largura: 390, altura: 844 },
] as const;
const TEMAS = ['escuro', 'claro'] as const;

async function printTela(page: Page, nome: string, telaInteira = true) {
  fs.mkdirSync(PASTA, { recursive: true });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.locator('[data-testid="carregando"], [aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 }).catch(() => undefined);
  await page.evaluate('window.scrollTo(0, 0)');
  await page.screenshot({ path: path.join(PASTA, `${nome}.png`), fullPage: telaInteira });
}

/** Uma rotina com entrega publicada (a tela de detalhe mais cheia) e a empresa dela. */
async function escolherRotina() {
  const api = await apiComo('gestor@gcf.local');
  const painel = (await (await api.get('/api/interno/painel?porPagina=50')).json()) as { itens: { id: string; status: string; empresa: { id: string } }[] };
  await api.dispose();
  const rotina = painel.itens.find((i) => i.status === 'DISPONIVEL') ?? painel.itens[0];
  return { rotinaId: rotina.id, empresaId: rotina.empresa.id };
}

for (const tela of TELAS) {
  for (const tema of TEMAS) {
    test(`telas do gestor (${tela.nome} px, tema ${tema})`, async ({ page }) => {
      test.setTimeout(180_000);
      const { rotinaId, empresaId } = await escolherRotina();
      await page.setViewportSize({ width: tela.largura, height: tela.altura });
      await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
      await entrar(page, 'gestor@gcf.local');

      const telas: [string, string][] = [
        ['01-gestao', '/interno/gestao'],
        ['02-painel', '/interno/painel'],
        ['03-empresas', '/interno/empresas'],
        ['04-documentos', '/interno/documentos'],
        ['05-documentos-tributacao', '/interno/documentos?aba=tributacao'],
        ['06-importar-documentos', '/interno/importar?aba=documentos'],
        ['07-importar-demandas', '/interno/importar?aba=demandas'],
        ['08-importar-sem-movimento', '/interno/importar?aba=sem-movimento'],
        ['09-importar-empresas', '/interno/importar?aba=empresas'],
        ['10-notificacoes', '/notificacoes'],
        ['11-rotina', `/interno/rotinas/${rotinaId}`],
        ['12-empresa', `/interno/empresas/${empresaId}`],
        ['13-divergencias', '/interno/divergencias'],
        ['14-conferencia', '/interno/conferencia'],
        ['15-calendario', '/interno/calendario'],
        ['16-indicadores', '/interno/indicadores'],
        ['17-grupos', '/interno/grupos'],
        ['18-rotinas', '/interno/rotinas'],
        ['19-competencias', '/interno/competencias'],
        ['20-acessos', '/interno/vinculos'],
      ];
      for (const [nome, endereco] of telas) {
        await page.goto(endereco);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await printTela(page, `${tela.nome}-${tema}-${nome}`);
      }

      // Menu: no celular, a folha que abre pela barra de baixo; no computador, o menu lateral
      await page.goto('/interno/gestao');
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      if (tela.largura < 768) {
        await page.getByTestId('barra-menu').click();
        await expect(page.getByTestId('folha-menu')).toBeVisible();
      }
      await printTela(page, `${tela.nome}-${tema}-21-menu`, false);
    });
  }
}
