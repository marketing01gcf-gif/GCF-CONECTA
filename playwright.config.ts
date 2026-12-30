import './e2e/relogio.cjs'; // D330 — o "hoje" dos testes é fixo (vale para os roteiros e, por herança, para o servidor)
import { createRequire } from 'node:module';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/** D561 — a porta do e2e é a 3100, ou a de PORTA_E2E quando a 3100 estiver ocupada neste computador (e2e/porta.cjs). */
const { URL_E2E } = createRequire(path.join(process.cwd(), 'package.json'))('./e2e/porta.cjs') as { URL_E2E: string };

/**
 * Testes de ponta a ponta (Playwright) — roteiros de revisão de cada bloco.
 * Uso: npm run e2e  (faz o build, recria prisma/e2e.db com o seed e sobe o servidor na porta 3100).
 * Prints de cada etapa: e2e/prints/ (fora do git).
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  outputDir: './e2e/resultados',
  globalSetup: './e2e/preparar.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: 'e2e/relatorio', open: 'never' }]],
  use: {
    baseURL: URL_E2E,
    locale: 'pt-BR',
    timezoneId: 'America/Fortaleza',
    viewport: { width: 1366, height: 900 },
    acceptDownloads: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } } }],
  webServer: {
    command: 'node e2e/servidor.mjs',
    url: `${URL_E2E}/api/saude`,
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
