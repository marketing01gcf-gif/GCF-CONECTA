import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const raiz = path.dirname(fileURLToPath(import.meta.url));
const porta = Number(process.env.PORT ?? 3000);

export default defineConfig({
  root: raiz,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@shared': path.resolve(raiz, '../shared'),
    },
  },
  server: {
    port: 5173,
    // Só o que a tela usa. A pasta do projeto também tem o banco, backups e o .env, e o `dev:rede` abre este servidor para a
    // rede do escritório: com a raiz liberada, qualquer aparelho do Wi-Fi baixaria esses arquivos por /@fs/.
    fs: { allow: [raiz, path.resolve(raiz, '../shared'), path.resolve(raiz, '../node_modules')] },
    proxy: {
      '/api': { target: `http://localhost:${porta}`, changeOrigin: false },
    },
  },
  build: {
    outDir: path.resolve(raiz, '../dist/web'),
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
