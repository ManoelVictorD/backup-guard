# Teste adversário — Backup Guard (baseline A21)

> Executado antes da primeira publicação (2026-12-11). Método: tentar
> quebrar o sistema como atacante — injeção, traversal, bypass, vazamento
> de dado, negação de serviço — e registrar vetor, resultado e correção.
> Vetor burlado sem correção = projeto não sobe.

## Vetores tentados

| # | Vetor | Como foi tentado | Resultado | Correção |
| - | ----- | ---------------- | --------- | -------- |
| 1 | Path traversal na origem | Arquivo `../fora.txt` na lista de origem | **Bloqueado** — `isSafeRelativePath` rejeita; `planBackup` lança `BackupError` (teste `backup.test.ts`) | — |
| 2 | Path traversal no manifesto | Manifesto forjado com `../fora.txt` | **Bloqueado** — `validateManifest` rejeita caminho inseguro (teste `backup.test.ts`) | — |
| 3 | Symlink escapando da origem | Symlink na origem apontando para `/tmp/fora.txt` | **Bloqueado** — `realpath` + prefixo ignora o link (teste `engine.test.ts`) | — |
| 4 | Restauração fora do destino | Manifesto com caminho que escaparia do destino | **Bloqueado** — staging dentro do destino + checagem de prefixo antes de mover (teste `engine.test.ts`) | — |
| 5 | Blob adulterado (1 byte no ciphertext) | Virar o último byte de um blob em disco | **Bloqueado** — tag GCM falha; restauração recusada e NADA é escrito (teste `engine.test.ts` + `demo.test.ts`) | — |
| 6 | Blob adulterado (1 byte no IV) | Virar o primeiro byte de um blob | **Bloqueado** — decifragem falha (teste `crypto.test.ts`) | — |
| 7 | Senha errada | Abrir manifesto com outra senha | **Bloqueado** — tag GCM falha, "senha errada ou manifesto adulterado" (teste `engine.test.ts`) | — |
| 8 | Cofre lido em claro | Abrir `vault.json`, manifesto e blob num editor | **Bloqueado** — manifesto e blobs cifrados; só o cabeçalho (sal + KDF) é legível, por desenho (teste `engine.test.ts`) | — |
| 9 | Verificação com blob ausente | Apagar um blob do cofre e verificar a versão | **Detectado** — verificação aponta "blob ausente"; restauração recusa (teste `demo.test.ts`) | — |
| 10 | Arquivo gigante | Arquivo de 2 GiB na origem | **Tratado** — recusado com erro claro antes de ler (limite 1 GiB, `engine.ts`) | — |
| 11 | Nome de arquivo com `<script>` | Arquivo chamado `<img src=x onerror=alert(1)>.txt` | **Bloqueado** — React escapa o texto; o caminho passa na validação mas nunca vira HTML (teste de UI: o nome aparece como texto) | — |
| 12 | Requisição externa | Abrir a demo e observar a rede | **Bloqueado** — `connect-src 'none'` + `console-check` falha se houver requisição fora de localhost | — |
| 13 | Framing (clickjacking) | Embutir a demo num `<iframe>` | **Bloqueado** — frame-buster quebra para fora (modo web); Electron não permite framing | — |
| 14 | Dependência maliciosa | Grep no lockfile pelas versões comprometidas (A36) | **Limpo** — nenhuma versão comprometida conhecida (verificado 2026-12-11) | — |
| 15 | Segredo no código | Gitleaks (histórico completo) + TruffleHog verificado + secret scanning | **Limpo** — 0 alertas | — |
| 16 | Manifesto forjado (fuzz) | 900 entradas arbitrárias no validador | **Bloqueado** — ou é válido, ou é recusado com `BackupError`, nunca com crash (teste `fuzz.test.ts`) | — |
| 17 | Senha fraca | Criar cofre com `123456789012` | **Aceito com aviso** — cumpre o mínimo de 12 caracteres; o medidor marca "Fraca" e a documentação insiste em senha forte (risco residual §7 do THREAT-MODEL) | — |
| 18 | Restauração com manifesto de outro cofre | Manifesto com `vaultId` diferente | **Bloqueado** — `validateManifest` recusa "manifesto de outro cofre" (teste `backup.test.ts`) | — |

## Conclusão

18 vetores tentados, 0 burlados sem correção (o vetor 17 é risco residual
aceito e documentado, não vetor aberto). O projeto sobe.
