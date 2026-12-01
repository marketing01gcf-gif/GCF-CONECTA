import fs from 'node:fs';
import path from 'node:path';

/** Limpa os prints da execução anterior (e2e/prints fica fora do git). */
export default function preparar() {
  const pasta = path.resolve(process.cwd(), 'e2e', 'prints');
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta, { recursive: true });
}
