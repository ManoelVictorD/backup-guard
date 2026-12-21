# Desktop (ESP-08): Backup Guard

Estado da resolução integral ESP-08 de 2026-12-21. Tudo que é gratuito
está aplicado e provado no CI dos 3 sistemas; o que exige certificado
pago está nomeado no fim, com a fonte, sem fingimento.

## Aplicado e provado

- **Interface por protocolo próprio privilegiado** `backupguardapp://app/`
  (item 18 do checklist de segurança do Electron), nunca `file://`:
  o handler só serve arquivo de dentro do `dist`, com allowlist de
  extensão, recusa de traversal codificado e CSP em toda resposta
  (`electron/protocolo.ts` + `src/lib/protocoloApp.ts`, com teste).
  Com isso o fuse `grantFileProtocolExtraPrivileges` está **desligado**
  no binário empacotado, provado pelo fuse wire lido no CI nos 3 SOs
  (`scripts/verificar-fuses.mjs`): runAsNode desligado, criptografia
  de cookie ligada, `NODE_OPTIONS` e inspeção do Node desligados,
  integridade do asar ligada, app só pelo asar, privilégio extra de
  `file://` desligado.
- **Permissão negada por padrão**: `setPermissionRequestHandler` e
  `setPermissionCheckHandler` negam toda permissão de plataforma
  (nenhuma é estritamente necessária; lista vazia nomeada no main).
  Permissão nova só entra nomeada, no quadro principal e na URL
  própria.
- **IPC validado por remetente e esquema** (baseline A159, item 17):
  todo canal passa por `canalProtegido` (`src/lib/ipcSeguranca.ts`):
  quadro principal sem pai, URL exatamente a do próprio app, mesmo
  `webContents` da janela principal e argumento validado por esquema
  antes de qualquer efeito. Teste automatizado chama o canal com
  origem estranha, quadro embutido, remetente trocado e argumento
  fora do esquema.
- **Matriz Windows/macOS/Linux no CI** (runners gratuitos do GitHub):
  build + fumaça com o app aberto de verdade nos 3 SOs. Alvos:
  Linux AppImage + deb, Windows NSIS + portable, macOS dmg + zip.
  No Windows a fumaça instala o NSIS em silêncio e abre o executável
  instalado; no macOS verifica a assinatura ad-hoc com
  `codesign --verify` e abre o bundle; no Linux abre o AppImage
  extraído sob Xvfb.
- **Atualização pelo `electron-updater`** nas Releases do GitHub, só
  no app empacotado, com download automático e instalação ao fechar.
  O atualizador confere o **sha512** do pacote publicado no
  `latest.yml` / `latest-mac.yml` / `latest-linux.yml` da Release,
  servido por HTTPS. O deb e o portable são instalação manual.
- **Release assinada sem chave longa**: o workflow de release gera
  `SHA256SUMS` de todos os artefatos dos 3 SOs, SBOM SPDX por SO,
  atestação de proveniência SLSA e **assinatura cosign keyless**
  (Sigstore, identidade OIDC do workflow, registrada no Rekor) do
  `SHA256SUMS` e de cada instalador, verificada na mesma passada.
  Para conferir um download:
  `cosign verify-blob --bundle SHA256SUMS.sigstore.json --certificate-identity "https://github.com/ManoelVictorD/backup-guard/.github/workflows/release.yml@refs/tags/<tag>" --certificate-oidc-issuer https://token.actions.githubusercontent.com SHA256SUMS`
  e depois `sha256sum -c SHA256SUMS`.
- **macOS com assinatura ad-hoc** (`mac.identity: "-"`, hardened
  runtime ligado, entitlements do V8 em `build/entitlements.mac.plist`):
  o bundle tem assinatura íntegra verificável, mas sem Team ID da
  Apple, então o Gatekeeper ainda pede confirmação manual na
  primeira abertura de um download.
- **Segredo com safeStorage**: a senha do backup agendado só é
  guardada cifrada pelo chaveiro do sistema via `safeStorage`
  (`schedule-key.b64`); sem chaveiro, não guarda. A senha do cofre
  vive só na memória do processo main enquanto o cofre está aberto.

## Impossível sem pagar (nomeado, com prova)

- **Windows Authenticode**: certificado de assinatura de código é
  pago (autoridade certificadora) ou via Microsoft Azure Artifact
  Signing, a partir de US$ 9.99/mês e, para pessoa física, restrito
  a EUA/Canadá. Sem ele, o SmartScreen pode avisar na instalação.
  A rota gratuita para código aberto é a **SignPath Foundation**
  (certificado da fundação, gratuito para projeto OSS elegível):
  exige cadastro/aplicação do mantenedor, política de assinatura
  pública no projeto, MFA e aprovação manual de cada release pela
  fundação. Condições oficiais: https://signpath.org/terms.html .
  Enquanto a aplicação não for feita e aprovada, o instalador
  Windows sai sem Authenticode, com integridade por sha512 do
  updater, SHA256SUMS e assinatura cosign acima. Nenhum documento
  deste repo declara assinatura Authenticode.
- **macOS Developer ID + notarização**: exige Apple Developer
  Program, US$ 99 por ano de associação (fonte oficial:
  https://developer.apple.com/programs/enroll/ ), para emitir o
  certificado Developer ID e notarizar. Sem isso não há
  notarização; vale a assinatura ad-hoc descrita acima.
