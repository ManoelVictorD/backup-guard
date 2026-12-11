import '@testing-library/jest-dom/vitest';
import { webcrypto } from 'node:crypto';

// O jsdom não expõe crypto.subtle; os testes do motor WebCrypto usam o
// WebCrypto do Node (mesma API, mesmos algoritmos — só o ambiente muda).
if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
}
