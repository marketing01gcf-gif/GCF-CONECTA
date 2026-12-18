import fs from 'node:fs';
import path from 'node:path';

/**
 * Limpa os prints da execução anterior (e2e/prints fica fora do git).
 * Preserva e2e/prints/visual/ (prints "antes" e "depois" da identidade visual, Bloco 8.1):
 * o roteiro visual sobrescreve só os da etapa que estiver rodando.
 */
export default function preparar() {
  const pasta = path.resolve(process.cwd(), 'e2e', 'prints');
  fs.mkdirSync(pasta, { recursive: true });
  for (const item of fs.readdirSync(pasta)) {
    if (item === 'visual') continue;
    fs.rmSync(path.join(pasta, item), { recursive: true, force: true });
  }
}
