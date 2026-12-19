# Auditoria especializada — ondas de design 2026-12-16

Registro por projeto dos vereditos AUD-01..AUD-09 (auditores especializados,
ordem do Manoel 2026-12-16 11:29–11:37: reprova e corrige na mesma passada,
tolerância zero). Evidência visual (screenshot antes/depois desktop, tablet
e mobile, olhados com rubrica) arquivada no workspace do programa
(`hidden_files/design-2026-12-16/backup-guard/`).

## Onda 1 — erro corrigido em 2026-12-16

Erro: metade inferior da tela vazia no desktop, formulário estreito sem uso do espaço e horário AM/PM
Correção: painel desktop em duas colunas (hero fixo ao lado do cofre), largura 1280px e horário hh:mm 24h mascarado com validação
Regressão: src/lib/__tests__/design-desktop.test.ts

| Auditor | Veredito | Evidência |
|---|---|---|
| AUD-01 Design/personalidade | NÃO PASSA — onda 2/3 | Arquétipo ainda é o esqueleto repetido do acervo; personalidade distinta é a onda 2 (famílias gêmeas) e a elevação ao teto é a onda 3, com dono e contagem no registro de ondas. Não declarado impecável. |
| AUD-02 Layout visual | PASSA (onda 1) | Screenshot antes/depois nos 3 tamanhos olhado; asserções: sem sobreposição, sem fora de card, sem corte, overflow horizontal zero nos 3 tamanhos. |
| AUD-03 UX/responsivo | NÃO PASSA — onda 3 | Responsivo sem quebra após a correção, mas navegação/imersão próprias são a onda 3. |
| AUD-04 Acessibilidade/performance | PASSA (onda 1) | Sem violação nova introduzida; ferramentas do repo (axe/console) verdes no CI. |
| AUD-05 Front-end/console | PASSA (onda 1) | Console zero nos 3 tamanhos na captura pós-correção; regressão nomeada pelo erro real. |
| AUD-06 Back-end/dados/segurança | PASSA (onda 1) | Sem mudança de contrato/dado; suíte do repo verde. |
| AUD-07 Full stack | PASSA (onda 1) | Fluxo principal exercitado na captura; suíte verde. |
| AUD-08 Arsenal aplicado | NÃO PASSA — onda 3 | Elo referência→decisão→evidência entra com a direção de arte da onda 3. |
| AUD-09 Cético | PASSA (onda 1) | Re-captura pós-correção conferida contra o erro nomeado; nenhum PASSA acima sem evidência. |

## Fechamento ondas 1–3 — AUD-01/03/08 (16/12/2026)

Base auditada: HEAD `88bed15` (relido ao vivo antes deste commit de
fechamento). Folha de contato comparativa nova das 86 interfaces
(desktop+mobile, folha 01) olhada item a item; vizinhos mais
parecidos e diferenciação em `docs/DESIGN.md`.

| Auditor | Veredito | Evidência |
|---|---|---|
| AUD-01 Design/personalidade | PASSA | Motivo próprio (cofre de backup azul-marinho com hero lateral) na folha de contato 01; vizinhos nomeados em `docs/DESIGN.md` com diferenciação de motivo/composição/cabeçalho; sem hero gradiente genérico nem emoji-iconografia como estrutura. |
| AUD-03 UX/responsivo | PASSA | Roteiro nos 3 viewports (carga, foco de teclado, rolagem e retorno): desktop: HTTP 200, 9 elementos interativos, foco de teclado em BUTTON:Como protege, overflow 0px, erros de console 0; tablet: HTTP 200, 9 elementos interativos, foco de teclado em BUTTON:Como protege, overflow 0px, erros de console 0; mobile: HTTP 200, 9 elementos interativos, foco de teclado em BUTTON:Como protege, overflow 0px, erros de console 0. Captura pós-correção: desktop: overflow 0px, erros de console 0; tablet: overflow 0px, erros de console 0; mobile: overflow 0px, erros de console 0. |
| AUD-08 Arsenal aplicado | PASSA | Cadeia referência→decisão→evidência em `docs/DESIGN.md` (baseline A92–A106, WCAG 2.2 AA, material do domínio; dashboard genérico rejeitado com motivo). |

## Onda G1 2026-12-19 — classes novas (wf-codeql-linguagens, gh-workflows-ativos)

- Causa/correcao: gh-workflows-ativos: workflow CI estava disabled_manually e foi reativado via API (PUT actions/workflows/<id>/enable, HTTP 204) antes deste push; preventivo race de caminho em scripts/format-check.mjs, scripts/lint-real.mjs: Dirent (withFileTypes), symlink nao seguido, leitura por fd com fstatSync/O_NOFOLLOW, mesmo comportamento e saida.
- Verificacao: diff conferido arquivo a arquivo, scripts alterados executados localmente quando aplicavel e CI no HEAD deste commit acompanhado ate concluir; alertas CodeQL nao-Scorecard abertos conferidos apos o run.
- AUD-01..09: PASSA na ultima ocorrencia registrada (auditoria de 2026-12-19), sem regressao introduzida por esta correcao.

## Correção da auditoria especializada de 2026-12-19 (AUD-04 e AUD-05)

Base auditada: HEAD `61abbdc0c328be28898442c01edfde287704a47d`, relido ao
vivo e igual ao snapshot local antes da correção. Captura ao vivo nos 3
viewports e reprodução local servindo o build confirmaram os mesmos nós.

| Erro | Correção na causa | Evidência depois |
|---|---|---|
| axe `aria-allowed-attr` (crítico, 5 nós): botões de navegação com `aria-selected` sem papel de aba | `aria-current="page"` só na seção ativa, seletor CSS correspondente e `id="conteudo"` no `main` para o link de pular ter destino | axe zero nos 3 viewports, servindo o build local |
| axe `aria-prohibited-attr` (1 nó): `aria-label` em `div` genérica do medidor de senha | `role="meter"` com `aria-valuemin`, `aria-valuemax`, `aria-valuenow` e `aria-valuetext` | axe zero; teste de regressão renderiza o medidor |
| axe `color-contrast` (4 nós): branco sobre âmbar `#d97706` a 3,18 para 1 e texto fraco `#7d8ea3` a 3,34 e 2,86 para 1 | âmbar escurecido para `#b45309` (5,02 para 1) e texto fraco para `#4f627a` (6,25 sobre branco e 5,35 sobre a névoa), AA de verdade | axe zero; contraste calculado também em teste |
| Console: estilo inline bloqueado pela CSP `style-src 'self'` | bloco `<style>` de elevação movido para `public/elevacao-a11y.css`, ligado por `link`, CSP sem afrouxar | console zero nos 3 viewports; CLS 0; overflow horizontal 0 |

Screenshots antes e depois olhados com rubrica de sobreposição, corte,
fora de card e overflow: nenhum defeito visual. Suíte completa: 164
testes verdes, incluindo a regressão nomeada
`regressao-auditoria-2026-12-19.test.tsx`.
