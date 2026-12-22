# Changelog — Backup Guard

## [Não lançado]

### Corrigido
- Auditoria de dependências do CI (2026-12-21): `@types/jsdom`
  28.0.1 → 28.0.3, que troca o `parse5` aninhado vulnerável
  (7.3.0, GHSA-wp8c-jm64-5g84, DoS por pareamento incorreto de
  surrogate baixo) pelo `parse5` 8.1.1 já presente na árvore.
  Advisory real corrigido na dependência, sem afrouxar o
  `npm audit --audit-level=high`.

### Adicionado
- Elevações ESP-01–21 aplicadas (2026-12-18): molde universal de especialistas, catálogo de boas práticas por disciplina, release fechada com SBOM/atestação, acessibilidade de teclado e transversal de repositório.

Todas as mudanças relevantes deste projeto, em ordem cronológica inversa.
Formato: `tipo(escopo): descrição` (commits convencionais).

## Não lançado — segurança (auditoria quíntupla 14/12/2026)

- Verificador de senha no cabeçalho: cofre vazio prova a senha na
  abertura; cofres antigos sem verificador continuam abrindo e ganham
  um na primeira abertura provada.
- Instância única do Electron + trava por cofre em disco; handlers de
  navegação/janela/permissões negando por padrão.
- Staging de restauração e temporário de verificação com nome
  aleatório exclusivo (sem colisão com o manifesto nem symlink plantado).
- KDF da demo web honra as iterações do cabeçalho (piso e teto impostos).

## [1.0.0] — 2026-12-11

Primeira versão pública (lote noturno de 11/12/2026).

### Adicionado

- App desktop (Electron 45 + React 19 + Vite 6): cofre criptografado
  (AES-256-GCM, PBKDF2-SHA-512 com 600.000 iterações), versões com manifestos
  cifrados, backup incremental com deduplicação por conteúdo, agendamento
  (diário/semanal, senha no chaveiro do sistema via safeStorage) e
  restauração com verificação de integridade (SHA-256, fail-closed em duas
  fases).
- Demo web no GitHub Pages (mesmo motor WebCrypto, cofre virtual em
  memória): criar cofre, backup completo, edição simulada, backup
  incremental, simulação de ataque (adulteração de blob), verificação de
  integridade e restauração com verificação.
- 116 testes (Vitest): motor de cripto, lógica de backup, validação Zod,
  agendamento, formatação, demo web, motor de disco (Electron), fuzzing com
  fast-check (900 execuções) e testes de interface.
- CI completo: lint, testes, build, pacote Electron (AppImage + .deb com
  teste de fumaça), npm audit, Gitleaks (com validação A51), Trivy, Semgrep
  + CodeQL security-extended (SARIF), TruffleHog verificado, dependency
  review, SBOM CycloneDX, Socket.dev (firewall-free), actions.lock, zizmor, Scorecard,
  ZAP DAST, console silencioso (A39) e monitoramento de uptime.
- Documentação: README, SECURITY.md, THREAT-MODEL.md, `docs/architecture.md`,
  `docs/TESTE-ADVERSARIO.md`, `docs/INCIDENT-RESPONSE.md`.

### Corrigido (antes da publicação)

- `zod@4.3.6` com HIGH conhecido (GHSA-mrhx-c7xc-m3w5) → atualizado para
  `4.6.7` antes do primeiro push.
- Demonstração de ataque adulterava blob compartilhado entre versões
  (deduplicação por conteúdo) e quebrava a versão 1 junto — o `tamperBlob`
  agora escolhe um blob exclusivo da versão atacada.
