// Backup Guard — trava por cofre em disco (auditoria 14/12).
//
// Segunda barreira além do requestSingleInstanceLock do Electron: duas
// instâncias (perfis/userData diferentes, outro usuário do SO com
// acesso à pasta) não disputam versão, manifesto, prune e agendamento
// do mesmo cofre. A trava em memória (withVaultLock) só vale dentro de
// um processo.
//
// Formato: arquivo `.backup-guard.lock` criado com exclusividade ('wx')
// contendo {pid, token, createdAt}. Se já existe e o pid está vivo,
// a abertura é recusada. Se o pid morreu (crash), a trava é reclamada.
// Residual honesto: pid pode ser reutilizado pelo SO após crash — nesse
// caso raro a abertura é recusada com erro claro e a pessoa pode fechar
// a outra instância; nunca há duas escritas silenciosas. A liberação só
// apaga o arquivo se o token for o nosso (não apaga trava alheia).

import { randomBytes } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BackupError } from '../src/lib/types';

export interface VaultLock {
  lockPath: string;
  token: string;
  release: () => void;
}

function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM = processo existe, mas é de outro usuário: está vivo.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function acquireVaultLock(vaultDir: string): VaultLock {
  const lockPath = join(vaultDir, '.backup-guard.lock');
  const token = randomBytes(16).toString('hex');
  const content = `${JSON.stringify({ pid: process.pid, token, createdAt: new Date().toISOString() })}\n`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(lockPath, content, { encoding: 'utf-8', flag: 'wx' });
      return {
        lockPath,
        token,
        release: () => {
          try {
            const current = JSON.parse(readFileSync(lockPath, 'utf-8')) as { token?: unknown };
            if (current.token === token) rmSync(lockPath, { force: true });
          } catch {
            /* já removida ou ilegível: nada a liberar */
          }
        },
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      let holderPid = 0;
      try {
        const parsed = JSON.parse(readFileSync(lockPath, 'utf-8')) as { pid?: unknown };
        if (typeof parsed.pid === 'number') holderPid = parsed.pid;
      } catch {
        holderPid = 0;
      }
      if (pidAlive(holderPid)) {
        throw new BackupError(
          'vault-in-use',
          'Este cofre já está aberto em outra instância do Backup Guard. Feche a outra instância e tente de novo.',
        );
      }
      // Trava órfã (processo morreu): remove e tenta criar de novo.
      rmSync(lockPath, { force: true });
    }
  }
  throw new BackupError('vault-in-use', 'Não foi possível travar o cofre para uso exclusivo.');
}
