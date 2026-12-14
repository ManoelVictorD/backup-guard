// Backup Guard — guarda de navegação do Electron (auditoria 14/12).
//
// Defesa em profundidade: o renderer é local e a CSP é fechada, mas sem
// handlers uma navegação induzida (link, redirect, window.open) poderia
// levar a janela para fora do bundle com a ponte IPC exposta. Regra:
// só o arquivo local do app pode ser carregado; qualquer outra
// navegação, window.open, webview e permissão é negada por padrão.

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A URL é exatamente o index.html local do app? */
export function isAllowedNavigation(url: string, appIndexPath: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'file:') return false;
  try {
    return resolve(fileURLToPath(parsed)) === resolve(appIndexPath);
  } catch {
    return false;
  }
}
