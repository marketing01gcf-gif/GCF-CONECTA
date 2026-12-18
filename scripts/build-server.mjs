// Empacota o servidor (TypeScript) em dist/server/index.js com esbuild.
// Dependências de node_modules ficam externas (instaladas no servidor via npm install).
import { build } from 'esbuild';

// index.js = servidor; backup.js = backup/restauração pela linha de comando (npm run backup).
await build({
  entryPoints: { index: 'server/src/index.ts', backup: 'server/src/cli/backup.ts', 'verificar-producao': 'server/src/cli/verificarProducao.ts' },
  outdir: 'dist/server',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  packages: 'external',
  sourcemap: true,
  logLevel: 'info',
  banner: {
    // Permite que dependências CommonJS usem require() dentro do bundle ESM.
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
});
