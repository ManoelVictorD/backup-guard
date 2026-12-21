// Protocolo próprio privilegiado `backupguardapp://` (ESP-08, item 18 do
// checklist de segurança do Electron): a interface é servida por este
// protocolo, nunca por file:// — é o que permite desligar o fuse
// grantFileProtocolExtraPrivileges no binário empacotado. Só serve
// arquivo de dentro do dist, com extensão da allowlist e CSP em toda
// resposta (src/lib/protocoloApp.ts, testado). Sem servidor de rede.
import { protocol } from 'electron';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { MIME_ESTATICO, resolverArquivoEstatico } from '../src/lib/protocoloApp';

export const ESQUEMA_APP = 'backupguardapp';
export const URL_APP = 'backupguardapp://app/index.html';
export const CSP_APP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' data: blob:; connect-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Registra o esquema como privilegiado. Chamar ANTES do app pronto. */
export function registrarEsquemaApp(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ESQUEMA_APP,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false },
    },
  ]);
}

/** Instala o handler do protocolo. Chamar com o app pronto. */
export function instalarProtocoloApp(): void {
  const raizDist = join(__dirname, '..', '..', 'dist');
  protocol.handle(ESQUEMA_APP, (pedido) => {
    const cabecalhos = {
      'Content-Security-Policy': CSP_APP,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    };
    let url: URL;
    try {
      url = new URL(pedido.url);
    } catch {
      return new Response('Pedido inválido', { status: 400, headers: cabecalhos });
    }
    if (url.hostname !== 'app') {
      return new Response('Não encontrado', { status: 404, headers: cabecalhos });
    }
    const caminho = url.pathname === '/' || url.pathname === '' ? '/index.html' : url.pathname;
    const arquivo = resolverArquivoEstatico(raizDist, caminho);
    if (!arquivo) {
      return new Response('Não encontrado', { status: 404, headers: cabecalhos });
    }
    try {
      const corpo = readFileSync(arquivo);
      return new Response(corpo, {
        status: 200,
        headers: {
          ...cabecalhos,
          'Content-Type': MIME_ESTATICO[extname(arquivo).toLowerCase()] ?? 'application/octet-stream',
        },
      });
    } catch {
      return new Response('Não encontrado', { status: 404, headers: cabecalhos });
    }
  });
}
