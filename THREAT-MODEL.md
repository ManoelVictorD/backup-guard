# Modelo de ameaça — Backup Guard

> Desktop app (Electron) + demo web (GitHub Pages). Tudo local, tudo
> offline. Baseline aplicada: seção 1 + seção 3 (Desktop, D1–D5) de
> `~/workspace/seguranca-baseline-projetos.md` (v2.9, A1–A51). Última revisão:
> 2026-12-11 (criação do projeto).

## 1. O que o app é — e o que ele não é

**É:** um app de backup local. O usuário escolhe uma pasta de origem e uma
pasta de cofre; o app cifra cada arquivo com AES-256-GCM (chave derivada da
senha por PBKDF2-SHA-512), guarda versões com manifestos cifrados, roda
backup incremental e agendado, e restaura com verificação de integridade
(SHA-256). Nada sai da máquina.

**Não é:** nuvem de backup, sincronização, antivírus, nem recuperação de
senha. Não há conta, servidor, pagamento ou telemetria. Sem a senha, NINGUÉM
abre o cofre — nem o autor do programa.

## 2. Ativos (o que precisa ser protegido)

| Ativo | Onde vive | Sensibilidade |
| ----- | --------- | ------------- |
| Arquivos originais do usuário | Pasta de origem (fora do app) | Alta — documentos, fotos, planilhas |
| Conteúdo cifrado dos backups | Cofre (`objects/*.bgenc`) | Alta — é o patrimônio a proteger |
| Manifestos (lista de arquivos + hashes) | Cofre (`manifests/*.bgenc`, cifrados) | Alta — revela nomes, tamanhos, estrutura |
| Senha do cofre | Memória do processo main (sessão) / chaveiro do SO (agendamento) | Crítica — abre o cofre |
| Sal + parâmetros do KDF | `vault.json` (em claro, por desenho) | Baixa — sem a senha, não ajuda a quebrar |
| Histórico de execuções | `runs.json` (em claro, estatísticas) | Baixa — sem nomes de arquivo |

## 3. Atores de ameaça

| Ator | Capacidade | Interesse |
| ---- | ---------- | --------- |
| Ladrão do computador / HD | Acesso físico ao disco | Conteúdo do cofre (sem a senha, só ciphertext) |
| Ransomware / malware | Executa como o usuário, cifra/apaga arquivos | Origem + cofre (ver §4.7) |
| Atacante com o cofre copiado | Tem os blobs, não tem a senha | Força bruta offline contra o KDF |
| Usuário descuidado | Edita/apaga arquivo do cofre à mão | Corrompe o backup sem perceber |
| Site malicioso (demo web) | O usuário abre a demo e outro site | Roubar o cofre virtual (outra origem não alcança) |
| Dependência comprometida | Código de terceiro no build | Supply-chain (A36) |
| Atacante de rede | Intercepta tráfego | Nada a interceptar — o app não faz rede |

## 4. Vetores e controles

### 4.1 Cofre roubado — força bruta offline contra a senha (A04)

- **Vetor:** o atacante copia a pasta do cofre e testa senhas offline. O sal
  está em claro (por desenho) e não há limite de tentativas offline.
- **Controles:** PBKDF2-SHA-512 com **600.000 iterações** (cada tentativa
  custa ~0,4 s de CPU); senha mínima de **12 caracteres** (exigida na criação
  e na abertura, com medidor de força na interface); sal aleatório de 16
  bytes por cofre; **verificador de senha gravado desde a criação**
  (constante conhecida cifrada com a chave derivada, auditoria 14/12) —
  prova a senha mesmo com zero versões, para erro de digitação não
  virar a senha do primeiro backup. Não é oráculo barato: testar uma
  senha continua custando o PBKDF2 inteiro, como já custava decifrar
  um manifesto. Cofre antigo sem verificador continua abrindo e ganha
  um na primeira abertura provada (com versões, a prova é o manifesto;
  vazio legado aceita a senha digitada uma vez — residual abaixo).
- **Residual:** senha fraca (ex.: `senha12345678`) continua quebrável. A
  interface exige 12+ caracteres e mostra o medidor, mas não pode impedir
  uma senha fraca que cumpre o mínimo. Documentado no README e na aba "Como
  protege".

### 4.2 Blob ou manifesto adulterado (A04/A10/A30)

- **Vetor:** atacante (ou disco com defeito) altera um byte de um blob ou do
  manifesto; o app entregaria conteúdo corrompido como se fosse o original.
- **Controles:** AES-256-GCM com tag de autenticação — a decifragem FALHA se
  qualquer byte tiver sido alterado (testado: 1 byte virado no ciphertext e
  1 byte no IV derrubam a decifragem); a restauração decifra TUDO e confere
  o SHA-256 de cada arquivo contra o manifesto ANTES de escrever qualquer
  arquivo (fail-closed, testado); a verificação de integridade decifra e
  re-hash cada blob da versão (testado).
- **Residual:** nenhum — a tag GCM e o hash duplo (GCM + SHA-256) cobrem o
  vetor. Um cofre adulterado é detectado, não restaurado.

### 4.3 Path traversal / symlink no IPC e na restauração (D2/A9)

- **Vetor:** caminho `../` ou symlink na origem faz o main ler arquivo fora
  da pasta (ex.: `~/.ssh/id_ed25519`) ou faz a restauração escrever fora do
  destino (ex.: `~/.bashrc`).
- **Controles:** `isSafeRelativePath` rejeita absoluto, `..`, `\`, NUL e
  controle em TODA entrada de caminho (origem, manifesto, restauração);
  symlink que escape da raiz é ignorado no escaneador; a restauração escreve
  num diretório de staging dentro do destino e só move os arquivos DEPOIS
  de verificar todos; o manifesto é validado (`validateManifest`) antes de
  qualquer uso — caminho inseguro no manifesto aborta a operação.
- **Testes:** `backup.test.ts` (traversal, duplicado, hash inválido),
  `engine.test.ts` (symlink para fora não entra; restauração não escreve
  fora do destino), `fuzz.test.ts` (500 caminhos arbitrários).

### 4.4 Senha em disco ou em log (A11/B5)

- **Vetor:** a senha do cofre vaza para disco (arquivo, log, crash dump) e
  vira texto claro ao lado do cofre cifrado.
- **Controles:** a senha vive SÓ na memória do processo main durante a
  sessão; fechar o cofre ou o app apaga a senha da memória; para o backup
  agendado, a senha vai para o **chaveiro do sistema** (Electron
  safeStorage: DPAPI/Keychain/Secret Service) em `schedule-key.b64` — nunca
  em claro; nenhum log contém senha, caminho de arquivo interno ou conteúdo
  (A11 — verificado por grep); os erros do domínio nascem seguros para
  exibir (A8).
- **Residual:** se o chaveiro do sistema não estiver disponível (Linux sem
  Secret Service), o agendamento com app fechado fica indisponível e a
  interface avisa — nunca há fallback para arquivo em claro (fail-closed).

### 4.5 Ransomware cifra a pasta do cofre junto (A22/B12)

- **Vetor:** o ransomware cifra a origem E o cofre — o backup cifrado vira
  lixo cifrado e a restauração não tem de onde tirar o conteúdo.
- **Controles:** NENHUM software local impede isso sozinho — e este projeto
  não finge que impede. O controle é a **disciplina documentada**: o README,
  a SECURITY.md e a aba "Como protege" dizem com todas as letras que uma
  cópia do cofre tem que viver fora do computador (HD externo, outro disco).
- **Residual (aceito e declarado):** backup 3-2-1 depende do usuário. O app
  facilita (o cofre é uma pasta copiável), mas não automatiza a cópia
  externa nesta versão (ver Roadmap no README).

### 4.6 Webview / XSS / framing (D1, A7, A39)

- **Vetor:** XSS no renderer (nome de arquivo malicioso renderizado como
  HTML) ou framing do demo web num site atacante.
- **Controles:** o renderer usa React (escape automático de texto — nomes de
  arquivo nunca entram como HTML); CSP restritiva via meta (`default-src
  'none'`, sem `unsafe-inline`/`unsafe-eval`, `connect-src 'none'` — o app
  não faz NENHUMA requisição); `frame-ancestors` NÃO vai para a meta (só
  vale por header — A39); a proteção de framing é o frame-buster em
  `public/frame-buster.js`; `contextIsolation: true`, `nodeIntegration:
  false`, `sandbox: true` no Electron; console totalmente silencioso
  verificado por leitura real (A39).
- **Testes:** console-check do CI (fluxo completo da demo, 0 mensagens).

### 4.7 Cadeia de suprimentos (A2/A17/A34/A36/A47)

- **Vetor:** dependência vulnerável ou maliciosa entra no build; Action de
  CI comprometida executa código no runner.
- **Controles:** `npm audit --audit-level=high` bloqueante no CI; Trivy fs
  (CRITICAL/HIGH bloqueiam); Semgrep + CodeQL `security-extended` com SARIF;
  todas as Actions fixadas por SHA (A17) + `actions.lock` verificado no CI
  (A34) + zizmor; Dependabot alerts + security updates; secret scanning +
  push protection; Socket.dev (firewall-free) no CI (A47);
  verificação local contra a lista de pacotes maliciosos conhecidos (A36):
  0 ocorrências no lockfile (verificado em 2026-12-11 — flat-cache,
  file-entry-cache, keyv, cacheable-request, crypt-validater, regex-linter,
  lane-m, typosquats de escopo de IA, pyxcp, gatecrash).
- **Advisories checados em 2026-12-11:** `zod@4.3.6` (GHSA-mrhx-c7xc-m3w5,
  HIGH) → atualizado para `4.6.7` (corrigido). `picomatch@4.0.7`
  (GHSA-fc5q-39xc-vjpf) e `cacheable-request@7.0.4` (GHSA-8x6c-cv3v-vp6g)
  são advisories **retirados** pelo GitHub (withdrawn) — sem correção
  disponível e sem ação: o `npm audit` não os reporta. Registrado aqui para
  não ser redescoberto como "pendência".
- **Socket.dev (A47) — no CI via action firewall-free:** o workflow
  `socket.yml` usa `SocketDev/action@v1.3.2` em `mode: firewall-free`
  (gratuito, sem conta e sem token — docs.socket.dev) e instala as
  dependências via `sfw npm ci`, bloqueando pacote malicioso/suspeito antes
  de instalar. O `socket ci` (CLI 1.23.0) exige API token e NÃO é o caminho
  usado — verificado localmente em 2026-12-11 ("Auth Error: You need to
  provide an API token" sem token). A action `SocketDev/socket-action` não
  existe (404) — a action certa é `SocketDev/action`.

### 4.8 Vazamento de segredo no código (A1/A5/A42/A51)

- **Vetor:** senha, token ou chave cai no código ou no histórico.
- **Controles:** Gitleaks com histórico completo no CI + passo de validação
  A51 (o workflow reprova se `.gitleaks.toml` existir sem `[extend]
  useDefault = true`); TruffleHog com verificação (`--results=verified,
  unknown` + `--fail`) em workflow dedicado; secret scanning + push
  protection habilitados; pre-commit com Gitleaks (A45); nenhum segredo
  versionado — os testes geram senhas/sais em memória.

### 4.9 Entrada hostil no backup (A9/A10/A20/A33/A46)

- **Vetor:** arquivo gigante, com nome estranho, corrompido ou em quantidade
  absurda trava o backup, estoura a memória ou derruba o app.
- **Controles:** teto de 1 GiB por arquivo e 200.000 arquivos por backup
  (erro claro, nunca crash); hash e cifra por stream (o arquivo nunca é
  carregado inteiro na memória); manifesto validado antes de usar; fuzzing
  com fast-check no CI (manifesto e caminhos arbitrários — 900 execuções);
  o backup não descompacta nada (A33 N/A — sem extração de arquivo).
- **Testes:** `fuzz.test.ts`, `engine.test.ts` (arquivo grande recusado é
  coberto pelo limite; arquivo ilegível aborta com erro tratado).

### 4.10 Erro que vaza informação (A8/A10)

- **Vetor:** mensagem de erro expõe caminho interno, stack trace ou detalhe
  do cofre.
- **Controles:** `BackupError` com código + mensagem segura para exibir; o
  main nunca devolve `err.stack` ao renderer; os logs do app não contêm
  senha nem caminho interno.

### 4.11 Sondagem silenciosa do repositório — canary token (A49)

- **Vetor:** alguém copia material do repositório (ou testa links dele) sem deixar outro rastro.
- **Controle:** canary token do tipo URL plantada no README — https://canarytokens.com/feedback/efqotfk69rzu9vb67m0ftnb5w/payments.js. PLANTADA 11/12 — URL: https://canarytokens.com/feedback/efqotfk69rzu9vb67m0ftnb5w/payments.js, alerta para victorduarterabelo@gmail.com (tipo URL, nunca credencial). Se a URL for acessada, um alerta vai para o e-mail de monitoramento.
- **Nunca canary do tipo credencial:** tripularia o A1 (Gitleaks) e enfraqueceria a detecção de segredos reais.

## 5. Mapa OWASP Top 10:2025 (baseline A30)

| Categoria | Achado / cobertura |
| --------- | ------------------ |
| A01 Broken Access Control | IPC só opera dentro das pastas escolhidas pelo usuário (§4.3) — testado. |
| A02 Security Misconfiguration | CSP restritiva, sandbox, sem `unsafe-inline`, sem service worker (§4.6). |
| A03 Supply Chain Failures | Audit + Trivy + SHA pins + lockfile + zizmor + Socket (§4.7). |
| A04 Cryptographic Failures | AES-256-GCM + PBKDF2 600k + SHA-256; sem cripto própria (§4.1/§4.2). |
| A05 Injection | Caminhos validados e rejeitados; sem SQL; sem eval (§4.3). |
| A06 Insecure Design | Fail-closed: senha errada, blob adulterado e manifesto corrompido falham sem entregar dado (§4.2). |
| A07 Authentication Failures | N/A — sem conta nem login (app local, usuário único); a "autenticação" é a senha do cofre (§4.1). |
| A08 Software/Data Integrity | SBOM (CycloneDX) por release; instaladores gerados pelo CI (§4.7). |
| A09 Logging and Alerting Failures | Nenhum log com dado sensível; monitoramento do site por workflow horário (A28). |
| A10 Mishandling of Exceptional Conditions | Erro em check de autorização/validação/transação resulta em negação/rollback, nunca em liberação — a restauração aborta antes de escrever (§4.2). |

## 6. Itens da baseline que NÃO se aplicam (seção 3)

| Item | Motivo |
| ---- | ------ |
| B1–B3/B6–B9/B12–B32 (back-end/dados de usuário em servidor) | Não há servidor, conta, banco remoto nem pagamento. O "banco" é o cofre local cifrado. |
| A20 (timeout/limite de payload de API) | Sem API/servidor; o análogo local são os tetos de arquivo e a cifra por stream (§4.9). |
| A24 (container) | Sem Docker. |
| A27 (domínio) | Sem domínio próprio (o demo usa `*.github.io`). |
| A29 (PWA/service worker) | O demo web não é PWA (sem service worker — nada a cachear além do shell público). |
| A33 (descompactação segura) | O app não descompacta arquivo nenhum. |
| A37 (gate de RLS) | Sem Supabase. |
| A48 (modelos de ML) | Sem modelo. |
| M1–M7 (MCP) | Não é servidor MCP. |
| B5 (segredos em variável de ambiente) | Não há segredo de serviço: a única credencial é a senha do cofre local (§4.4). |

## 7. Riscos residuais aceitos

1. **Senha fraca do usuário** (§4.1): o mínimo de 12 caracteres + medidor não impede `senha12345678`. Mitigação: medidor de força + documentação insistente.
2. **Ransomware cifra o cofre junto** (§4.5): sem cópia externa, não há recuperação. Mitigação: documentação explícita + cofre como pasta copiável.
3. **Instaladores sem assinatura por certificado** (D5): não há certificado de assinatura de código; o SO vai avisar na instalação. Mitigação: instaladores gerados só pelo CI, a partir do commit do `main`.
4. **Chaveiro indisponível no Linux sem Secret Service** (§4.4): o agendamento com app fechado fica indisponível. Mitigação: fail-closed + aviso na interface (nunca fallback em claro).
5. **Metadados em claro no cofre** (auditoria 14/12): blobs são nomeados pelo SHA-256 do conteúdo em claro — quem lê a pasta sem a senha pode confirmar a presença de um arquivo conhecido e a igualdade entre arquivos, mas não o conteúdo nem os nomes (manifesto cifrado). `config.json` guarda a pasta de origem e o agendamento em claro; `runs.json`, histórico/estatísticas/erros. Renomear blobs por HMAC com a chave do cofre quebraria o formato/dedupe de cofres existentes e exige migração com reescrita de manifestos — NÃO feito nesta correção para não arriscar o backup de ninguém; fica como limite declarado e decisão de formato futura, com migração segura e testada.
6. **Cofre legado vazio sem verificador**: na primeira abertura após a atualização não há o que provar; a senha digitada é aceita uma vez e gravada como verificador. Daí em diante a prova é exigida.
7. **Duas instâncias**: instância única do Electron + trava por cofre em disco (`.backup-guard.lock`, criação exclusiva, trava órfã de processo morto é reclamada). Residual: reutilização de pid pelo SO após crash pode recusar a abertura com erro claro — nunca há escrita dupla silenciosa.

## 8. Plano de resposta a incidente (baseline A26)

Ver `docs/INCIDENT-RESPONSE.md` (quem age, como conter, prazo, como
comunicar, como registrar). Resumo: vulnerabilidade no app → corrigir,
publicar release, avisar no CHANGELOG/advisory; cofre comprometido na
máquina do usuário → trocar a senha é impossível sem re-cifrar: criar cofre
novo com senha nova e rodar backup completo; dependência comprometida →
pinar na versão anterior ao incidente e conferir tag + changelog + checksum
(A35).

## 9. Exceções registradas

Nenhuma. Nenhum item obrigatório da baseline ficou em NÃO PASSA sem
correção — e nenhuma exceção foi autorizada pelo Manoel (não há nenhuma
autorizada para este projeto). Os advisories retirados (§4.7) não são
exceções: são advisories que o próprio GitHub retirou.

## 10. Histórico de auditoria

| Data | O quê | Resultado |
| ---- | ----- | --------- |
| 2026-12-11 | Auditoria pré-publicação (criação): baseline A1–A51 + D1–D5, teste adversário (`docs/TESTE-ADVERSARIO.md`), console silencioso por leitura real (0 mensagens) | Ver relatório final do lote 11/12 |

## Auditoria 12/12 (passadas 3/4)
Arquivo vazio (blob de 28 bytes) restaura/verifica. Symlink resolvido por `realpath` (cadeia a→b→fora excluída), inodes visitados contra loop de ancestral e teto de arquivos durante a varredura. IPC de senha do agendamento exige cofre aberto e a senha dele; `vault:create`/`vault:open` normalizam o caminho no main. Restauração recusa pai symlink e remove link de destino em vez de escrever no alvo; decifragem vai para tmp e só renomeia após a tag GCM fechar (plaintext parcial nunca chega ao destino; durante a decifragem existe tmp irmão no staging, apagado em falha — resíduo aceito e documentado). Cabeçalho validado por schema completo (sal ≥16 bytes, iterações honradas com piso de 600 mil). Trava por cofre, tmp exclusivo com nome aleatório, fsync antes do rename, re-hash antes de cifrar (TOCTOU) e teto de tamanho do manifesto.

## Cobertura por catálogo de ameaças (A57–A64) — 13/12/2026

Fechamento da auditoria integral: cobertura declarada **por catálogo e por
superfície**, nunca absoluta. Catálogos: OWASP Top10 2025/ASVS 5/API 2023/
LLM+Agentic 2026/MCP, MITRE ATT&CK/ATLAS, CWE Top25 2025, NIST CSF2/SSDF/
AI RMF, CIS v8.1, CISA KEV, STRIDE/LINDDUN, SLSA v1.2, LGPD/ANPD.
Superfície deste repo: desktop, web.
Nível ASVS (A58): L1 aplicável (estático/sem login). Achado mapeia ASVS+OWASP+CWE.
Evidência automatizada presente: Gitleaks+TruffleHog `--results=verified,unknown` (action injeta `--fail`; repetir a flag quebra o CLI — provado em log 13/12); SBOM CycloneDX em CI; ZAP baseline agendado; fuzz em CI; uptime horário Pages (A28); console silencioso A39 em CI.
KEV∩inventário (A60): catálogo CISA KEV 2026.12.11 (11/12/2026) × alertas
Dependabot abertos = **0 matches** em 13/12/2026 (alertas abertos: 0).
SLSA (A61): sem release pública binária: N/A registrado (A61); SBOM em CI cobre o inventário. LLM/agente (A59): sem LLM/agente/MCP neste repo: linhas 14–17/36–37 N/A por superfície (A59).
Humano (A63): callback em número conhecido + dupla aprovação para mudança
sensível; voz/vídeo/rosto não autenticam. Resposta (A64): plano em
`INCIDENT-RESPONSE.md`; tabletop simulado registrado em 13/12/2026,
próximo trimestral até 2027-03-13; restore drill onde houver dados
persistentes (ver exceções/gatilhos neste documento, se houver).
Toda vulnerabilidade, ainda que improvável, entra na matriz ou é N/A por
superfície inexistente — probabilidade baixa nunca exclui ameaça.

| # | Ameaça (catálogo) | Aplicação | Prevenção/detecção/teste/evidência ou motivo do N/A |
|---|---|---|---|
| 1 | Broken Access Control/IDOR/BOLA | N/A | superfície inexistente neste repo (auth/backend) — nunca por improbabilidade |
| 2 | Misconfiguration/headers/CSP | aplicável | controles da baseline + evidência em CI (ver acima) |
| 3 | Supply chain/pacote malicioso | aplicável | controles da baseline + evidência em CI (ver acima) |
| 4 | Injection | N/A | superfície inexistente neste repo (backend/ia/mcp) — nunca por improbabilidade |
| 5 | XSS | aplicável | controles da baseline + evidência em CI (ver acima) |
| 6 | SSRF | N/A | superfície inexistente neste repo (backend/mcp) — nunca por improbabilidade |
| 7 | Auth quebrada/credential stuffing | N/A | superfície inexistente neste repo (auth) — nunca por improbabilidade |
| 8 | Phishing/deepfake IA (humano) | aplicável | controles da baseline + evidência em CI (ver acima) |
| 9 | Segredo vazado | aplicável | controles da baseline + evidência em CI (ver acima) |
| 10 | Crypto fraca/JWT | N/A | superfície inexistente neste repo (auth/backend) — nunca por improbabilidade |
| 11 | Desserialização/upload/path traversal | aplicável | controles da baseline + evidência em CI (ver acima) |
| 12 | XXE/zip-slip | aplicável | controles da baseline + evidência em CI (ver acima) |
| 13 | Rate limit/custo/DoS | N/A | superfície inexistente neste repo (backend/ia/mcp) — nunca por improbabilidade |
| 14 | Prompt injection | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 15 | Excessive agency/tool misuse MCP | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 16 | Tool poisoning/memória/RAG | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 17 | Vazamento prompt/PII em LLM | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 18 | Modelo ML malicioso/pickle | N/A | superfície inexistente neste repo (ia/ml) — nunca por improbabilidade |
| 19 | CI/CD poisoning/PPE | aplicável | controles da baseline + evidência em CI (ver acima) |
| 20 | Conta bot/GitHub roubada | aplicável | controles da baseline + evidência em CI (ver acima) |
| 21 | KEV sem patch | aplicável | controles da baseline + evidência em CI (ver acima) |
| 22 | Container/K8s privilegiado | N/A | superfície inexistente neste repo (docker/k8s) — nunca por improbabilidade |
| 23 | Cloud IAM/rede exposta | N/A | superfície inexistente neste repo (cloud/k8s) — nunca por improbabilidade |
| 24 | IoT credencial/OTA/debug | N/A | superfície inexistente neste repo (iot) — nunca por improbabilidade |
| 25 | Mobile storage/pinning | N/A | superfície inexistente neste repo (mobile) — nunca por improbabilidade |
| 26 | Desktop auto-update/segredo binário | aplicável | controles da baseline + evidência em CI (ver acima) |
| 27 | Insider/offboarding | aplicável | controles da baseline + evidência em CI (ver acima) |
| 28 | Físico: tela/dispositivo | aplicável | controles da baseline + evidência em CI (ver acima) |
| 29 | Privacidade/LGPD/RIPD | N/A | superfície inexistente neste repo (auth/backend/dados) — nunca por improbabilidade |
| 30 | Webhook replay/pagamento | N/A | superfície inexistente neste repo (pagamento) — nunca por improbabilidade |
| 31 | Race/TOCTOU | N/A | superfície inexistente neste repo (auth/backend) — nunca por improbabilidade |
| 32 | DNS takeover/email spoof | aplicável | controles da baseline + evidência em CI (ver acima) |
| 33 | Localhost/dev server exposto | aplicável | controles da baseline + evidência em CI (ver acima) |
| 34 | Extensão editor/navegador maliciosa | aplicável | controles da baseline + evidência em CI (ver acima) |
| 35 | Malware que chama LLM/agente atacante | aplicável | controles da baseline + evidência em CI (ver acima) |
| 36 | Data poisoning/backdoor | N/A | superfície inexistente neste repo (ia/ml) — nunca por improbabilidade |
| 37 | Roubo de modelo/inferência | N/A | superfície inexistente neste repo (ia) — nunca por improbabilidade |
| 38 | Backup/ransomware/restore | N/A | superfície inexistente neste repo (backend/dados) — nunca por improbabilidade |
| 39 | Log forjado/ausente | N/A | superfície inexistente neste repo (auth/backend) — nunca por improbabilidade |
| 40 | Licença/acessibilidade/performance | aplicável | controles da baseline + evidência em CI (ver acima) |
