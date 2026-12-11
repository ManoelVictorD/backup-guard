# Plano de resposta a incidente — Backup Guard (baseline A26)

## Quem age

- **Responsável:** Manoel Victor Duarte (mantenedor) + Pôti (agente).
- **Canal de reporte:** GitHub Security Advisories (privado) — ver
  `SECURITY.md`. Nunca issue pública para vulnerabilidade.

## Contenção (primeiras 24h para item crítico)

| Cenário | Contenção imediata |
| ------- | ------------------ |
| Vulnerabilidade no app (ex.: traversal na restauração) | Corrigir, publicar release, avisar no CHANGELOG + advisory. |
| Dependência comprometida (A35/A36) | Pinar na versão anterior ao incidente; conferir tag + changelog + checksum antes de qualquer atualização. |
| Cofre do usuário comprometido (máquina roubada/invadida) | Orientar: a senha NÃO pode ser trocada sem re-cifrar — criar cofre novo com senha nova e rodar backup completo; apagar o cofre antigo; trocar a senha do SO. |
| Senha do cofre vazada | Tratar o cofre como comprometido: criar cofre novo com senha nova e backup completo; apagar o cofre antigo (a senha antiga continua abrindo o cofre antigo enquanto ele existir). |
| Vazamento de segredo no repo | Revogar/rotacionar (não há segredo de serviço neste projeto — se aparecer, tratar como comprometido e remover do histórico). |
| Demo web fora do ar | Verificar o workflow Deploy Pages + uptime; o app desktop não depende do demo. |

## Prazos

- Crítico (vazamento de dado, RCE, traversal): correção em até 24h.
- Alto: correção na próxima janela de trabalho.
- Médio/baixo: próximo ciclo.

## Comunicação

- Usuário afetado (se houver): aviso no CHANGELOG + advisory do GitHub,
  com o que aconteceu, o que foi feito e o que o usuário deve fazer.
- Sem usuário afetado: registro no CHANGELOG.

## Registro (post-mortem)

Todo incidente gera uma entrada em `docs/TESTE-ADVERSARIO.md` (vetor novo)
e, se mudar o padrão, uma atualização na baseline do workspace — a baseline
é viva e cresce com cada incidente.
