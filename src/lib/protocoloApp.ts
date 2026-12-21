// Resolução segura de arquivo estático do protocolo próprio do app
// (ESP-08, item 18 do checklist de segurança do Electron: interface
// servida por protocolo privilegiado próprio, nunca por file://).
// Módulo puro e testável: recebe a raiz do bundle (dist) e o caminho
// pedido na URL e devolve o caminho absoluto SOMENTE se ele ficar
// dentro da raiz, com extensão da allowlist. Traversal codificado
// (%2e%2e%2f), caminho absoluto, byte nulo e extensão fora da lista
// são recusados aqui, antes de qualquer leitura de disco no main.
import { extname, join, resolve, sep } from 'node:path';

export const EXTENSOES_ESTATICAS: readonly string[] = [
  '.html', '.js', '.css', '.json', '.png', '.jpg', '.jpeg', '.webp',
  '.svg', '.woff2', '.woff', '.ico', '.wasm', '.bin', '.avif', '.bmp',
  '.gif', '.txt', '.map',
];

export const MIME_ESTATICO: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

/**
 * Caminho absoluto do arquivo pedido, ou null se o pedido sair da
 * raiz, tiver extensão fora da allowlist ou for malformado. A raiz
 * nunca é servida como diretório: '/' vira '/index.html' no main.
 */
export function resolverArquivoEstatico(
  raiz: string,
  caminhoPedido: string,
): string | null {
  if (caminhoPedido.includes('\0')) return null;
  let decodificado: string;
  try {
    decodificado = decodeURIComponent(caminhoPedido);
  } catch {
    return null;
  }
  if (decodificado.includes('\0') || decodificado.includes('\\')) return null;
  const extensao = extname(decodificado).toLowerCase();
  if (!EXTENSOES_ESTATICAS.includes(extensao)) return null;
  const raizAbsoluta = resolve(raiz);
  const alvo = resolve(join(raizAbsoluta, `.${decodificado.startsWith('/') ? '' : '/'}${decodificado}`));
  if (alvo !== raizAbsoluta && !alvo.startsWith(`${raizAbsoluta}${sep}`)) return null;
  return alvo;
}
