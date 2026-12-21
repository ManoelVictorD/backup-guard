// Backup Guard — guarda de navegação do Electron (auditoria 14/12,
// protocolo próprio ESP-08).
//
// Defesa em profundidade: o renderer é local e a CSP é fechada, mas sem
// handlers uma navegação induzida (link, redirect, window.open) poderia
// levar a janela para fora do bundle com a ponte IPC exposta. Regra:
// só a URL exata do app no protocolo próprio pode ser carregada;
// qualquer outra navegação, window.open e webview é negada.

/** A URL é exatamente a do app (sem fragmento de rota)? */
export function isAllowedNavigation(url: string, urlApp: string): boolean {
  const corte = url.search(/[#?]/);
  const semFragmento = corte === -1 ? url : url.slice(0, corte);
  return semFragmento === urlApp;
}
