# Backup Guard

[![CI](https://github.com/ManoelVictorD/backup-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/ManoelVictorD/backup-guard/actions/workflows/ci.yml)
[![Pages](https://github.com/ManoelVictorD/backup-guard/actions/workflows/pages.yml/badge.svg)](https://github.com/ManoelVictorD/backup-guard/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Backup manual ou pago; quando precisa, não existe. O Backup Guard resolve.**

> Demonstração no ar: **https://manoelvictord.github.io/backup-guard/** · app desktop (Electron) com instaladores Linux (AppImage + .deb) gerados pelo CI.

Backup criptografado, com versões, backup incremental, agendamento e restauração com verificação de integridade — 100% local, grátis, em pt-BR. Sem conta, sem nuvem, sem telemetria. Se a senha for perdida, nem o autor do programa abre o backup: é assim que tem que ser.

## O problema

- Quem faz backup manual esquece — e descobre na hora da perda.
- Quem paga por backup em nuvem entrega os arquivos (e a senha, muitas vezes) para um terceiro.
- Quem "tem backup" nunca testou restaurar — e backup nunca testado não é backup.
- Quando o HD morre, o ransomware cifra tudo ou o notebook é roubado, o backup não existe.

## O que o Backup Guard faz

| Recurso | Como funciona |
|---|---|
| **Cofre criptografado** | Pasta no seu computador; cada arquivo é cifrado com **AES-256-GCM** e a chave vem da sua senha por **PBKDF2-SHA-512 (600.000 iterações)**. O manifesto (lista de arquivos + hashes SHA-256) também é cifrado. |
| **Versões** | Cada backup é uma versão numerada com manifesto próprio. Volte a qualquer versão. |
| **Backup incremental** | Só o que mudou é cifrado de novo; o resto é reutilizado do cofre. Arquivos idênticos compartilham o mesmo blob (deduplicação por conteúdo). |
| **Agendamento** | Todo dia ou toda semana, no horário que você escolher. No desktop, a senha vai para o **chaveiro do sistema** (Electron safeStorage) e o backup roda mesmo com o app fechado. |
| **Restauração com verificação** | Antes de escrever qualquer arquivo, o app decifra tudo e confere o SHA-256 de cada arquivo contra o manifesto. Um arquivo adulterado aborta a restauração inteira (fail-closed). |
| **Verificação de integridade** | Verifique qualquer versão quando quiser: o app decifra cada blob e confere o hash. |
| **Retenção automática** | Guarde as últimas N versões (padrão: 7); as antigas são apagadas e os blobs órfãos limpos. |

## Demonstração (sem instalar nada)

Abra **https://manoelvictord.github.io/backup-guard/** e teste o fluxo completo no navegador — o mesmo motor de criptografia do desktop, numa pasta virtual em memória:

1. **Crie o cofre de demonstração** (a senha forte já vem preenchida).
2. **Faça backup agora** → versão 1, backup completo com 4 arquivos.
3. **Simule a edição de um arquivo** e faça backup de novo → versão 2, incremental (só 1 arquivo alterado).
4. Na aba **Versões e restauração**, clique em **Simular ataque** na versão 2 e depois em **Verificar integridade** — o app detecta o blob adulterado.
5. **Restaure a versão 1** e veja o conteúdo exato de volta, com o hash conferido.

Nada sai do navegador: nenhum arquivo, senha ou conteúdo é enviado para lugar nenhum.

## App de desktop (Linux)

Baixe o **AppImage** ou o **.deb** da aba [Releases](https://github.com/ManoelVictorD/backup-guard/releases) (gerados pelo CI a cada push no `main`) ou empacote localmente:

```bash
npm ci
npm run dist   # gera release/Backup Guard-1.0.0.AppImage e .deb
```

Para rodar o app em desenvolvimento:

```bash
npm ci
npm run dev:electron   # build do main + abre o Electron
```

### Como usar (desktop)

1. **Criar um cofre**: escolha a pasta de origem (o que será copiado), a pasta do cofre (precisa estar vazia) e uma senha com ao menos 12 caracteres. Guarde a senha num gerenciador de senhas — **sem ela, o backup está perdido**.
2. **Fazer backup**: clique em "Fazer backup agora". O primeiro é completo; os seguintes são incrementais.
3. **Agendar**: na aba Agendamento, ative o backup diário/semanal e, se quiser que rode com o app fechado, guarde a senha no chaveiro do sistema.
4. **Restaurar**: na aba Versões e restauração, escolha a versão e a pasta de destino. O app verifica tudo antes de escrever.

## Formato do cofre (para auditar)

```
meu-cofre/
├── vault.json            # cabeçalho: id, sal (base64), KDF, verificador de senha cifrado
├── LEIA-ME.txt           # aviso: não edite os arquivos à mão
├── config.json           # origem + agendamento (sem segredo)
├── runs.json             # histórico de execuções (estatísticas, sem segredo)
├── schedule-key.b64      # senha do agendamento, cifrada pelo chaveiro do SO
├── manifests/
│   └── v0001.bgenc       # manifesto da versão 1, CIFRADO (AES-256-GCM)
└── objects/
    └── <sha256>.bgenc    # conteúdo cifrado, endereçado pelo hash do claro
```

Um blob cifrado é `[IV de 12 bytes][ciphertext + tag GCM de 16 bytes]`. O manifesto cifrado é o mesmo formato. Há um verificador de senha no cabeçalho (constante conhecida cifrada com a chave derivada): ele prova a senha mesmo com zero versões, para um erro de digitação não virar a senha do primeiro backup. Testar uma senha continua custando o KDF inteiro (600.000 iterações). Cofres antigos sem verificador continuam abrindo e ganham um na primeira abertura provada. Limite declarado: os blobs são nomeados pelo SHA-256 do conteúdo em claro (dedupe), então quem lê a pasta sem a senha pode confirmar a presença de um arquivo conhecido — nunca o conteúdo nem os nomes (ver THREAT-MODEL).

## Segurança

- **Criptografia**: AES-256-GCM + PBKDF2-SHA-512 (600.000 iterações, sal de 16 bytes) + SHA-256. Só primitivas do WebCrypto / node:crypto — nada inventado.
- **Fail-closed**: senha errada, blob adulterado ou manifesto corrompido → a operação falha e nada é entregue como válido.
- **Sem rede**: o app não faz nenhuma requisição. A demo web tem `connect-src 'none'` na CSP.
- **Caminhos seguros**: symlink que escape da origem é ignorado; restauração só escreve dentro do destino; `..` nunca atravessa a raiz.
- **Instaladores não são assinados** por certificado de código: o sistema pode avisar na instalação. Baixe só dos releases do repositório oficial e confira o hash publicado quando houver.
- **Limites declarados**: 1 GiB por arquivo, 200.000 arquivos por backup — acima disso, erro claro, nunca crash.
- Detalhes, modelo de ameaças e o teste adversário: [THREAT-MODEL.md](THREAT-MODEL.md), [docs/TESTE-ADVERSARIO.md](docs/TESTE-ADVERSARIO.md), [SECURITY.md](SECURITY.md).
- **Canary token (A49):** tripwire de detecção — https://canarytokens.com/feedback/efqotfk69rzu9vb67m0ftnb5w/payments.js — se alguém acessar essa URL, um alerta vai para o e-mail de monitoramento do mantenedor.

## Desenvolvimento

```bash
npm ci
npm test          # 125 testes (Vitest) — motor de cripto, lógica, demo, disco, fuzz, UI
npm run lint      # ESLint
npm run typecheck # TypeScript (app + Electron)
npm run build     # build do Electron + build web
npm run console-check  # verificação A39: console silencioso no Chromium headless
```

Requisitos: Node ≥ 24.24.0 (ver `scripts/setup-env.sh` se o Node do sistema estiver abaixo).

## O que o Backup Guard NÃO faz

- Não recupera senha perdida.
- Não protege contra ransomware que cifra a pasta do cofre junto — guarde uma cópia do cofre fora do computador (HD externo, outro disco).
- Não cifra arquivos com mais de 1 GiB cada.
- Não envia nada para lugar nenhum.

## Roadmap

- [ ] Sincronização opcional do cofre cifrado (o cofre continua cifrado antes de sair da máquina).
- [ ] Backup para HD externo com detecção de conexão.
- [ ] Verificação agendada de integridade (relatório semanal).
- [ ] Instaladores Windows e macOS no CI.
- [ ] Argon2id como KDF alternativa (hoje: PBKDF2-SHA-512, 600.000 iterações).

## Licença

MIT — ver [LICENSE](LICENSE).


Matriz de camadas de testes (baseline A65): [docs/MATRIZ-TESTES.md](docs/MATRIZ-TESTES.md).
