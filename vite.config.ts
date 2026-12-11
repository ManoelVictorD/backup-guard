import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Backup Guard — build web (demo navegável, publicada no GitHub Pages) e
// renderer do app Electron (o main carrega o mesmo `dist/`).
// base relativa: a demo roda em /backup-guard/ no Pages e em file:// no
// Electron, sem depender de origem absoluta.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
    host: '127.0.0.1',
  },
});
