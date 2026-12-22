import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { entrar } from './apoio';

/**
 * D333 e D334 — prints ANTES e DEPOIS do login (equipe e cliente) e do calendário com o dia aberto, a 1366 e 390 px,
 * nos dois temas. Vão para e2e/prints-ui/login-calendario/<antes|depois>/ (fora do git). PRINTS_UI=antes grava em
 * "antes"; sem a variável, em "depois". Dados SINTÉTICOS do seed.
 */
const PASTA = path.resolve(process.cwd(), 'e2e', 'prints-ui', 'login-calendario', process.env.PRINTS_UI === 'antes' ? 'antes' : 'depois');
const TELAS = [
  { nome: '1366', largura: 1366, altura: 900 },
  { nome: '390', largura: 390, altura: 844 },
] as const;

async function printTela(page: Page, nome: string) {
  fs.mkdirSync(PASTA, { recursive: true });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.screenshot({ path: path.join(PASTA, `${nome}.png`), animations: 'disabled' });
}

const semRolagemLateral = async (page: Page, nome: string) =>
  expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), `${nome}: rolagem lateral`).toBeLessThanOrEqual(0);

for (const tela of TELAS)
  for (const tema of ['claro', 'escuro'] as const)
    test(`login e calendário: ${tela.nome} px, tema ${tema}`, async ({ browser }) => {
      test.setTimeout(120_000);
      const contexto = await browser.newContext({ viewport: { width: tela.largura, height: tela.altura }, baseURL: 'http://localhost:3100', locale: 'pt-BR', reducedMotion: 'reduce' });
      const page = await contexto.newPage();
      await page.addInitScript(`try { localStorage.setItem('gcf:tema', '${tema}') } catch (e) {}`);
      const fim = `${tela.nome}-${tema}`;

      for (const [nome, endereco] of [['login-cliente', '/login'], ['login-equipe', '/equipe/login'], ['cadastro', '/cadastro'], ['esqueci-senha', '/esqueci-senha']] as const) {
        await page.goto(endereco);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await semRolagemLateral(page, nome);
        await printTela(page, `${nome}-${fim}`);
      }

      for (const [nome, email, endereco] of [['calendario-gestor', 'gestor@gcf.local', '/interno/calendario'], ['calendario-cliente', 'responsavel@alfa.local', '']] as const) {
        await contexto.clearCookies();
        await entrar(page, email);
        if (endereco) await page.goto(endereco);
        else {
          const me = (await (await page.request.get('/api/auth/me')).json()) as { empresas: { id: string; razaoSocial: string }[] };
          await page.goto(`/empresas/${me.empresas.find((e) => e.razaoSocial.startsWith('Empresa Alfa'))!.id}/calendario`);
        }
        // D525: o calendário do cliente é só o mês
        if (endereco) await page.getByRole('group', { name: 'Visualização' }).getByRole('button', { name: 'Mês' }).click();
        await expect(page.getByTestId('dia-calendario').first()).toBeVisible();
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await printTela(page, `${nome}-mes-${fim}`);
        // O dia 15/12 é o mais cheio do seed; no cliente, o primeiro dia com evento
        const dia = page.locator('[data-testid="dia-calendario"][data-dia="2026-12-15"]');
        await ((await dia.count()) ? dia : page.getByTestId('dia-calendario').first()).click();
        await expect(page.getByTestId('painel-dia')).toBeVisible();
        await semRolagemLateral(page, nome);
        await printTela(page, `${nome}-dia-aberto-${fim}`);
      }
      await contexto.close();
    });
