// Frame-buster (baseline A7/A39): o GitHub Pages não permite header
// Content-Security-Policy, então `frame-ancestors` não pode ir para a meta
// CSP (o navegador ignora e emite mensagem no console). A proteção real
// contra framing aqui é este script: se a página estiver dentro de um
// frame, ela quebra para fora.
if (window.top !== window.self) {
  window.top.location.href = window.self.location.href;
}
