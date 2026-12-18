import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['server/tests/**/*.test.ts', 'shared/**/*.test.ts'],
    globalSetup: ['server/tests/globalSetup.ts'],
    // D330 — o "hoje" dos testes é fixo
    setupFiles: ['e2e/relogio.cjs'],
    // Os testes de integração compartilham um único banco SQLite de teste.
    fileParallelism: false,
    pool: 'forks',
    testTimeout: 30000,
    hookTimeout: 60000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'file:./test.db',
      STORAGE_DIR: './storage-test',
      COOKIE_SECURE: 'false',
      JOBS_ATIVOS: 'false',
      EMAIL_ATIVO: 'false',
      ENVIO_EMAILS: 'desligado',
      BACKUP_DIR: './backups-test',
      CHAVE_CRIPTOGRAFIA: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
      APP_URL: 'http://localhost:5173',
      RATE_LIMIT_DESATIVADO: 'true',
    },
  },
});
