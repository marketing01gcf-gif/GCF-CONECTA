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
    fs: { allow: [path.resolve(raiz, '..')] },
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
