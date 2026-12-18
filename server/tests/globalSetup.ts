import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** Recria o banco SQLite de teste aplicando as migrations versionadas. */
export default function setup() {
  const raiz = path.resolve(__dirname, '../..');
  const db = path.join(raiz, 'prisma', 'test.db');
  for (const f of [db, `${db}-journal`]) if (fs.existsSync(f)) fs.rmSync(f);
  fs.rmSync(path.join(raiz, 'storage-test'), { recursive: true, force: true });
  execSync('npx prisma migrate deploy', {
    cwd: raiz,
    env: { ...process.env, DATABASE_URL: 'file:./test.db' },
    stdio: 'pipe',
  });
}
