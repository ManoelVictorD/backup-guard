// Testes das guardas do Electron (auditoria 14/12): trava por cofre em
// disco e guarda de navegação. Módulos puros (sem importar 'electron'):
// a fiação no main (requestSingleInstanceLock, handlers, permissões)
// é conferida por leitura — E2E desktop real segue gap da matriz A65.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isAllowedNavigation } from '../../../electron/navigation';
import { acquireVaultLock } from '../../../electron/vault-lock';

let base: string;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'backup-guard-guards-'));
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('trava por cofre em disco', () => {
  it('segunda aquisição com a trava viva é recusada; após liberar, abre', () => {
    const lock = acquireVaultLock(base);
    expect(existsSync(join(base, '.backup-guard.lock'))).toBe(true);
    expect(() => acquireVaultLock(base)).toThrow(/já está aberto em outra instância/);
    lock.release();
    expect(existsSync(join(base, '.backup-guard.lock'))).toBe(false);
    const again = acquireVaultLock(base);
    again.release();
  });

  it('trava órfã de processo morto é reclamada', () => {
    // pid improvável/morto: a trava não pode bloquear o cofre para sempre.
    writeFileSync(
      join(base, '.backup-guard.lock'),
      JSON.stringify({ pid: 2_147_483_646, token: 'orfa', createdAt: new Date().toISOString() }),
    );
    const lock = acquireVaultLock(base);
    lock.release();
  });

  it('release não apaga trava de outro dono (token diferente)', () => {
    const lock = acquireVaultLock(base);
    writeFileSync(
      join(base, '.backup-guard.lock'),
      JSON.stringify({ pid: process.pid, token: 'outro-dono', createdAt: new Date().toISOString() }),
    );
    lock.release();
    expect(existsSync(join(base, '.backup-guard.lock'))).toBe(true);
  });
});

describe('guarda de navegação', () => {
  it('só o index.html local do app é permitido', () => {
    // base só existe após o beforeEach — no corpo do describe ela ainda
    // é undefined na coleta dos testes (TypeError no CI, 14/12).
    const indexPath = join(base, 'dist', 'index.html');
    expect(isAllowedNavigation(pathToFileURL(indexPath).href, indexPath)).toBe(true);
    expect(isAllowedNavigation('https://example.com/', indexPath)).toBe(false);
    expect(isAllowedNavigation('http://127.0.0.1:5173/', indexPath)).toBe(false);
    expect(isAllowedNavigation(pathToFileURL(join(base, 'dist', 'outra.html')).href, indexPath)).toBe(false);
    expect(isAllowedNavigation('file:///etc/passwd', indexPath)).toBe(false);
    expect(isAllowedNavigation('não é url', indexPath)).toBe(false);
    expect(isAllowedNavigation('javascript:alert(1)', indexPath)).toBe(false);
  });
});
