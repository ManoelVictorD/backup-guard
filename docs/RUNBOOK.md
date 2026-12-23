# Runbook de operação: Backup Guard

Procedimento de operação derivado do README, dos workflows em
`.github/workflows/` e de `docs/ROLLBACK.md` e `docs/SLO.md` deste
repositório. Sem endpoint, contato ou etapa inventados: o que não
existe aqui não está neste roteiro.

## Escopo

Backup local criptografado com versões, incremental, agendamento e restauração com verificação de integridade: demonstração web no navegador e aplicativo desktop Electron com instaladores Linux. Sem conta, sem nuvem e sem telemetria, conforme o README.

## Subida local

- `npm ci` e `npm run dev` sobem a interface Vite na porta 5173 do
  `vite.config.ts`; `npm run preview` serve o build em `127.0.0.1:4173`.
- Desktop: `npm run dev:electron` compila o processo principal e abre
  o Electron; `npm run dist` gera AppImage e `.deb` em `release/`.
- Verificação: `npm test`, `npm run lint`, `npm run typecheck` e
  `npm run console-check`.

## Publicação

- Push na `main` dispara `.github/workflows/pages.yml` (Deploy Pages),
  que publica o `dist/` em https://manoelvictord.github.io/backup-guard/ .
- Release sai por tag no padrão `v*.*.*`, pelo workflow `release.yml`,
  com instaladores e SBOM na página de releases.

## Saúde e verificação

- `uptime.yml` roda de hora em hora contra o site publicado, confere
  também a CSP da página e abre uma única issue de alerta em falha.
- `docs/SLO.md` fixa orçamento de erro mensal de 1% das verificações
  de uptime e recuperação pela release anterior, sem tocar dado local.
- Antes de publicar: suíte verde, console silencioso e fluxo da demo
  conferido, do cofre de demonstração à restauração com hash.

## Incidente

- Senha perdida não tem recuperação, nem pelo autor do programa: nunca peça a senha do usuário para diagnóstico. Blob adulterado ou hash divergente aborta a restauração inteira, de propósito: trate como incidente de integridade, preserve o cofre como está e corrija com teste antes de qualquer nova versão.
- Registre o que foi observado, o commit em produção e o horário
  antes de corrigir; correção entra pelo fluxo normal, com CI verde,
  nunca por edição direta no artefato publicado.
- Vulnerabilidade ou segredo exposto nunca vai para issue pública:
  siga o canal privado de `SECURITY.md` e o roteiro de
  `INCIDENT-RESPONSE.md` quando ele existir na raiz.

## Rollback

- Identifique a última release ou tag boa em GitHub Releases.
- Restaure o artefato dela (no Pages, redeploy do commit da tag; em
  serviço ou binário, a imagem ou o instalador da release), sem tocar
  dado do usuário, conforme `docs/ROLLBACK.md`.
- Verifique depois da restauração: página ou serviço abrindo, console
  limpo e suíte verde no commit restaurado.
- Registre causa e correção no `CHANGELOG.md` antes de nova release.

## Contatos e papéis

- Mantenedor: conta `ManoelVictorD` no GitHub, dona deste repositório.
- Dúvida de uso e bug: templates de issue do repositório, sem dado
  pessoal nem segredo, conforme `SUPPORT.md`.
- Segurança: somente o relato privado descrito em `SECURITY.md`.
- Não há plantão, telefone nem e-mail de suporte publicados neste
  repositório; não prometa prazo de resposta que não esteja em
  `SUPPORT.md` ou `docs/SLO.md`.
