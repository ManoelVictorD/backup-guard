// ESP-08: o protocolo próprio só serve arquivo dentro do dist, com
// extensão da allowlist. Traversal (cru ou codificado), caminho
// absoluto do sistema e extensão executável são recusados.
import { describe, expect, it } from 'vitest';
import { join, resolve } from 'node:path';
import { MIME_ESTATICO, resolverArquivoEstatico } from '../protocoloApp';

const RAIZ = resolve('/app/dist');

describe('resolverArquivoEstatico (protocolo próprio ESP-08)', () => {
  it('resolve index e assets dentro da raiz', () => {
    expect(resolverArquivoEstatico(RAIZ, '/index.html')).toBe(join(RAIZ, 'index.html'));
    expect(resolverArquivoEstatico(RAIZ, '/assets/app-abc.js')).toBe(
      join(RAIZ, 'assets', 'app-abc.js'),
    );
    expect(resolverArquivoEstatico(RAIZ, 'favicon.svg')).toBe(join(RAIZ, 'favicon.svg'));
  });

  it('recusa traversal cru e codificado para fora da raiz', () => {
    expect(resolverArquivoEstatico(RAIZ, '/../package.json')).toBeNull();
    expect(resolverArquivoEstatico(RAIZ, '/%2e%2e%2fpackage.json')).toBeNull();
    expect(resolverArquivoEstatico(RAIZ, '/assets/../../segredo.json')).toBeNull();
    expect(resolverArquivoEstatico(RAIZ, '/..%2f..%2fetc/passwd.txt')).toBeNull();
  });

  it('recusa extensão fora da allowlist e caminho malformado', () => {
    expect(resolverArquivoEstatico(RAIZ, '/app.exe')).toBeNull();
    expect(resolverArquivoEstatico(RAIZ, '/script.sh')).toBeNull();
    expect(resolverArquivoEstatico(RAIZ, '/sem-extensao')).toBeNull();
    expect(resolverArquivoEstatico(RAIZ, '/%E0%A4%A.html')).toBeNull();
    expect(resolverArquivoEstatico(RAIZ, '/index.html\0.png')).toBeNull();
    expect(resolverArquivoEstatico(RAIZ, '\\servidor\\share\\index.html')).toBeNull();
  });

  it('mime conhecido para toda extensão servida', () => {
    for (const ext of ['.html', '.js', '.css', '.svg', '.woff2']) {
      expect(MIME_ESTATICO[ext]).toBeTruthy();
    }
  });
});
