# Arquitetura — Backup Guard

> Decisões de arquitetura (ADRs) com contexto, decisão e consequências.
> Atualizar este documento no mesmo commit que mudar o código.

## Visão geral

```
┌─────────────────────────────────────────────────────────────┐
│  Renderer (React + Vite) — src/                             │
│  Painel · Arquivos · Versões e restauração · Agendamento    │
│  src/lib: crypto (WebCrypto) · backup (lógica pura) ·       │
│  demo (cofre virtual) · validate (Zod) · schedule · format  │
├─────────────────────────────────────────────────────────────┤
│  Preload (contextBridge) — electron/preload.ts              │
│  Única ponte renderer ↔ main; o main revalida tudo          │
├─────────────────────────────────────────────────────────────┤
│  Main (Electron) — electron/                                │
│  main.ts (janela + IPC + agendador) · engine.ts (disco:     │
│  varredura, hash, cifra por stream, manifesto, restauração) │
│  vault.ts (criação/abertura + safeStorage) · paths.ts       │
└─────────────────────────────────────────────────────────────┘
  Sem servidor. Sem rede. O cofre é uma pasta no disco do usuário.
```

## ADR-1: Electron em vez de Tauri

- **Contexto:** o programa diário usa Tauri como referência de desktop, e o
  guarda-segredos foi feito em Tauri.
- **Decisão:** Electron 45.
- **Por quê:** a VM de build não tem toolchain Rust (`cargo`/`rustc`
  ausentes); o binário do Electron baixa do GitHub (alcançável) e o
  empacotamento (AppImage + .deb) foi testado nesta VM e no CI — inclusive
  com teste de fumaça que abre o AppImage extraído sob Xvfb. Tauri continua
  sendo a referência de desktop do arsenal — a escolha aqui é pragmática,
  não de princípio.
- **Consequência:** pacote maior (~128 MB) que o Tauri; em compensação, o
  build é reproduzível no CI sem dependência de sistema.

## ADR-2: PBKDF2-SHA-512 (600.000 iterações) em vez de Argon2id

- **Contexto:** a senha precisa virar chave de 256 bits com custo alto para
  força bruta offline.
- **Decisão:** PBKDF2-SHA-512, 600.000 iterações, sal de 16 bytes (OWASP
  recomenda ≥ 600.000 iterações para PBKDF2-HMAC-SHA-512).
- **Por quê:** o Argon2id exigiria módulo nativo (`argon2`/`node-argon2`,
  compilação no build e no CI) e não roda no WebCrypto do navegador — e a
  demo web precisa usar o MESMO motor do desktop. O PBKDF2 existe no
  WebCrypto e no node:crypto, sem dependência nativa, com o mesmo formato de
  cofre nos dois lados.
- **Consequência:** Argon2id fica no Roadmap como KDF alternativa; o
  cabeçalho do cofre já registra o algoritmo (`kdf.algo`), então uma
  migração futura é possível sem quebrar o formato.

## ADR-3: manifesto cifrado + blobs endereçados por hash

- **Contexto:** o backup precisa de versões, incremental e deduplicação, sem
  banco de dados.
- **Decisão:** cada versão é um manifesto JSON cifrado com AES-256-GCM
  (`manifests/vNNNN.bgenc`); cada conteúdo é um blob cifrado
  (`objects/<sha256>.bgenc`), endereçado pelo SHA-256 do conteúdo em claro.
- **Por quê:** o manifesto cifrado esconde até a lista de arquivos; o
  endereço por hash dá deduplicação de graça (mesmo conteúdo, um só blob) e
  torna a verificação trivial (decifra → SHA-256 → compara com o manifesto).
- **Consequência:** a restauração precisa do manifesto da versão (que lista
  TODOS os arquivos daquela versão — o manifesto é o estado completo, não
  um delta); a retenção apaga manifestos antigos e os blobs órfãos são
  limpos depois, com o cofre aberto.

## ADR-4: restauração em duas fases (staging + verificação)

- **Contexto:** restaurar um backup corrompido não pode deixar metade dos
  arquivos no destino.
- **Decisão:** fase 1 decifra tudo para um diretório de staging dentro do
  destino e confere o SHA-256 de cada arquivo; só se TODOS passarem, a fase
  2 move os arquivos para o destino final.
- **Por quê:** fail-closed de verdade — um arquivo ruim aborta a restauração
  inteira antes de escrever qualquer byte no destino.
- **Consequência:** a restauração usa o dobro do espaço em disco durante a
  operação (staging + destino); o staging é apagado no `finally`, mesmo em
  caso de erro.

## ADR-5: sem verificador de senha

- **Contexto:** um valor que permita testar a senha (hash da senha, token)
  vira oráculo de força bruta offline.
- **Decisão:** o cabeçalho do cofre (`vault.json`) guarda só id, sal e
  parâmetros do KDF. Não há hash da senha nem token de verificação.
- **Consequência:** com zero versões, a senha só é "provada" no primeiro
  backup (não há o que decifrar antes); com versões, abrir o cofre decifra
  o manifesto mais recente — senha errada falha na tag GCM. O usuário
  precisa entender que senha errada = cofre que não abre, sem mensagem
  diferente para "cofre corrompido" (a mensagem é a mesma, por desenho).

## ADR-6: mesmo renderer no desktop e na web

- **Contexto:** o Manoel precisa testar sem instalar; o GitHub Pages
  precisa de um demo.
- **Decisão:** o renderer detecta `window.backupGuard` (preload) e escolhe
  o adaptador: Electron (IPC, disco real) ou web (cofre virtual em memória,
  mesmo motor WebCrypto).
- **Consequência:** a demo web prova o fluxo completo sem instalar nada; o
  app desktop é o produto completo (disco real, agendamento, chaveiro).

## ADR-7: senha do agendamento no chaveiro do sistema, nunca em arquivo

- **Contexto:** o backup agendado precisa da senha quando o app não está
  aberto.
- **Decisão:** a senha vai para o chaveiro do sistema via Electron
  safeStorage (DPAPI/Keychain/Secret Service) e é guardada cifrada em
  `schedule-key.b64`.
- **Consequência:** no Linux sem Secret Service, o agendamento com app
  fechado fica indisponível (fail-closed, avisado na interface) — nunca há
  fallback para arquivo em claro.

## ADR-8: processo main em CommonJS — package.json SEM "type": "module"

- **Contexto:** o `tsconfig.electron.json` compila o main em CommonJS
  (`__dirname`), porque o main usa `__dirname` nos caminhos do app.
- **Decisão:** o `package.json` NÃO tem `"type": "module"`. Com ele, o
  Electron trata `dist-electron/electron/main.js` como ESM e o app morre
  na abertura com `ReferenceError: exports is not defined in ES module
  scope` — defeito real encontrado no teste de fumaça do AppImage do
  fotos-agrupa em 10/12/2026 (o build e o CI passavam; só o app empacotado
  quebrava).
- **Consequência:** o renderer não é afetado (o Vite empacota o bundle e o
  navegador o carrega como módulo pelo `<script type="module">`), os
  scripts `.mjs` continuam ESM explícito, e o CI tem um teste de fumaça que
  abre o AppImage extraído sob Xvfb e falha se o processo main registrar
  erro — para esse defeito nunca mais passar batido.

## Estrutura de pastas

```
electron/            processo main + preload (IPC, motor de disco, cofre)
src/
  lib/               núcleo puro e testado (crypto, backup, demo, validate,
                     schedule, format)
  components/        React (medidor de senha, testes de UI)
  App.tsx            shell: estado, telas, demo web + desktop
  main.tsx           entrada
public/
  frame-buster.js    proteção de framing (A7/A39)
  favicon.svg        ícone do app (azul-aço + âmbar)
  .well-known/security.txt   contato de reporte (A50)
scripts/             console-check.mjs (A39), setup-env.sh
.github/workflows/   CI, Pages, Scorecard, uptime, secret-scan, zap, actions.lock
docs/                architecture.md, TESTE-ADVERSARIO.md, INCIDENT-RESPONSE.md
```

## Fluxo de dados (backup)

1. Usuário escolhe origem + cofre + senha → main cria `vault.json` (sal + KDF).
2. Backup: main varre a origem (sem seguir symlink que escape), calcula o
   SHA-256 de cada arquivo e planeja (completo x incremental) com a lógica
   pura de `src/lib/backup.ts`.
3. Arquivos novos/alterados são cifrados por stream (AES-256-GCM) para
   `objects/<sha256>.bgenc`; inalterados reutilizam o blob.
4. O manifesto da nova versão é cifrado e gravado em
   `manifests/vNNNN.bgenc`; `latest.json` aponta a versão.
5. Retenção: manifestos antigos apagados; blobs órfãos limpos com o cofre
   aberto.
6. Nenhum passo toca a rede: o `console-check` do CI prova isso.
