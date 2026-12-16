import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    // O PBKDF2 com 600.000 iterações é propositalmente lento (~0,4 s por
    // derivação): os testes de disco derivam a chave várias vezes por
    // execução e precisam de folga.
    testTimeout: 60_000,
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/lib/**', 'src/components/**'],
      // Onda 6: threshold ratchet medido no CI em 16/12/2026 (90,38/86,11/92,95/92,35); piso = inteiro medido.
      thresholds: { statements: 90, branches: 86, functions: 92, lines: 92 },
    },
  },
});
