// Empacota o servidor (TypeScript) em dist/server/index.js com esbuild.
// Dependências de node_modules ficam externas (instaladas no servidor via npm install).
import { build } from 'esbuild';

await build({
  entryPoints: ['server/src/index.ts'],
  outfile: 'dist/server/index.js',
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
