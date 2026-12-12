// Backup Guard — segurança de caminhos no processo main (baseline D2).
//
// Nenhum handler de IPC lê ou escreve arquivo fora de uma raiz aprovada:
// a pasta de origem escolhida pelo usuário, a pasta do cofre ou a pasta
// de destino da restauração. Symlink que escape da raiz é rejeitado
// (realpath + prefixo) e `..` não atravessa a raiz. O renderer nunca
// decide um caminho sozinho: o main revalida tudo (nunca se confia no
// renderer).

import { existsSync, realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';

export function isPathInsideRoot(root: string, candidate: string): boolean {
  try {
    const realRoot = realpathSync(root);
    const realCandidate = realpathSync(candidate);
    const prefix = realRoot.endsWith(sep) ? realRoot : realRoot + sep;
    return realCandidate === realRoot || realCandidate.startsWith(prefix);
  } catch {
    return false;
  }
}

/** Resolve um caminho pedido pelo renderer; null quando fora da raiz. */
export function resolveSafeDir(requestedPath: string): string | null {
  if (typeof requestedPath !== 'string' || requestedPath.length === 0 || requestedPath.length > 4096) {
    return null;
  }
  let absolute: string;
  try {
    absolute = resolve(requestedPath);
  } catch {
    return null;
  }
  if (!existsSync(absolute)) return null;
  try {
    return realpathSync(absolute);
  } catch {
    return null;
  }
}

/**
 * Resolve uma pasta de cofre que pode ainda não existir (criação): o pai
 * tem que existir (realpath) e o nome final tem que ser um segmento
 * simples — nunca raiz do sistema nem caminho com travessia.
 */
export function resolveSafeNewDir(requestedPath: string): string | null {
  if (typeof requestedPath !== 'string' || requestedPath.length === 0 || requestedPath.length > 4096) {
    return null;
  }
  const absolute = resolve(requestedPath);
  const existing = resolveSafeDir(absolute);
  if (existing) return existing;
  const parent = resolve(absolute, '..');
  const name = absolute.slice(parent.length).replace(/^[/\\]+/, '');
  if (!name || name.includes('/') || name.includes('\\') || name === '.' || name === '..') return null;
  const realParent = resolveSafeDir(parent);
  if (!realParent) return null;
  return resolve(realParent, name);
}
