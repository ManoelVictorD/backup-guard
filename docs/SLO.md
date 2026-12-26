# SLO e recuperação — Backup Guard

- **Objetivo:** demonstração/serviço disponível e íntegro; orçamento
  de erro mensal de 1% das verificações de uptime (quando há uptime).
- **Detecção:** workflow de uptime/console do CI; falha abre alerta e
  só fecha com recuperação verificada, nunca por silêncio.
- **Recuperação:** rollback pela release anterior (docs/ROLLBACK.md);
  dado local do usuário não é tocado pela recuperação.
- **Revisão:** SLO e orçamento revistos a cada rotação de especialistas.

## Quando chamar uma pessoa (ESP-20, 2026-12-26)

O cofre vive no aparelho, sem servidor para cair; o alerta que chama
pessoa é a página pública fora do ar na sonda horária, porque quem procura
o Backup Guard depois de perder arquivo não encontra a ferramenta, e a
ação é republicar. Falha de backup dentro do aplicativo não vira alerta
remoto: aparece para a própria pessoa, com motivo nomeado, e nenhum dado
do cofre sai do aparelho para avisar terceiros. Versão nova disponível,
cofre trancado por senha errada e disco cheio são estados do produto
tratados na tela, sem plantão.
