// Servidor dos testes de ponta a ponta (iniciado pelo Playwright em "webServer").
//
// 1. Recria um banco PRÓPRIO do e2e (prisma/e2e.db) — o dev.db nunca é tocado;
// 2. aplica as migrations e roda o seed de demonstração (armazenamento em ./storage-e2e);
// 3. sobe o build de produção (dist/) na porta 3100 (ou na de PORTA_E2E, D561), com a interface e a API no mesmo processo.
//
// Pré-requisito: "npm run build" (o script "npm run e2e" já faz isso).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import './relogio.cjs'; // D330 — o "hoje" dos testes é fixo
import porta from './porta.cjs'; // D561 — 3100, ou a porta de PORTA_E2E

const { PORTA_E2E, URL_E2E } = porta;

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(raiz);

const env = {
  ...process.env,
  NODE_ENV: 'development',
  PORT: PORTA_E2E,
  APP_URL: URL_E2E,
  DATABASE_URL: 'file:./e2e.db',
  STORAGE_DIR: './storage-e2e',
  COOKIE_SECURE: 'false',
  TRUST_PROXY: '0',
  JOBS_ATIVOS: 'false',
  EMAIL_ATIVO: 'false',
  ENVIO_EMAILS: 'desligado',
  BACKUP_DIR: './backups-e2e',
  RATE_LIMIT_DESATIVADO: 'true',
};
Object.assign(process.env, env);

if (!fs.existsSync(path.join(raiz, 'dist', 'server', 'index.js'))) {
  console.error('[e2e] Build não encontrado. Rode "npm run build" (ou use "npm run e2e").');
  process.exit(1);
}

for (const f of ['prisma/e2e.db', 'prisma/e2e.db-journal']) fs.rmSync(path.join(raiz, f), { force: true });
console.log('[e2e] Aplicando migrations no banco do e2e...');
execSync('npx prisma migrate deploy', { cwd: raiz, env, stdio: 'inherit' });
console.log('[e2e] Rodando o seed de demonstração...');
execSync('npx tsx --require ./e2e/relogio.cjs prisma/seed.ts', { cwd: raiz, env, stdio: 'inherit' });

console.log(`[e2e] Subindo o servidor na porta ${PORTA_E2E}...`);
await import(pathToFileURL(path.join(raiz, 'dist', 'server', 'index.js')).href);
