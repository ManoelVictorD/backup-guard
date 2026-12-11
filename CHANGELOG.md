# Changelog — Backup Guard

Todas as mudanças relevantes deste projeto, em ordem cronológica inversa.
Formato: `tipo(escopo): descrição` (commits convencionais).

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
