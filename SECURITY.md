# Política de segurança

## Reportar uma vulnerabilidade

**Não abra uma issue pública** para reportar uma vulnerabilidade de segurança.

Reporte de forma privada em [GitHub Security Advisories](https://github.com/ManoelVictorD/backup-guard/security/advisories/new)
("Report a vulnerability"). Descreva o problema, os passos para reproduzir e,
se possível, o impacto. O reporte privado também está habilitado no
repositório (baseline A44) e o contato está em
`/.well-known/security.txt` no site publicado (baseline A50).

## O que acontece depois

1. Confirmamos o recebimento em até 5 dias úteis.
2. Investigamos, corrigimos e publicamos a correção com crédito a quem reportou
   (se desejar).
3. Divulgamos a correção no CHANGELOG e, quando aplicável, em um advisory do
   GitHub.

## Escopo

Este projeto é um app desktop 100% local: não há servidor, conta, nem dado
pessoal trafegando. O escopo de segurança cobre o código do app (main,
preload e renderer), o formato do cofre criptografado, suas dependências e o
pipeline de CI (incluindo o deploy da demonstração no GitHub Pages). O
modelo de ameaça completo está em [`THREAT-MODEL.md`](THREAT-MODEL.md) e o
teste adversário em [`docs/TESTE-ADVERSARIO.md`](docs/TESTE-ADVERSARIO.md).

## Boas práticas para quem usa o app

- **A senha do cofre é tudo.** Sem ela, NINGUÉM abre o backup — nem o autor
  do programa. Guarde-a num gerenciador de senhas. Se ela for perdida, o
  backup está perdido junto.
- **O cofre não é o único backup.** Se um ransomware cifrar a pasta do cofre
  junto com o resto do disco, o cofre cifrado vira lixo cifrado. Guarde uma
  cópia do cofre fora do computador (HD externo, outro disco) e teste a
  restauração de tempos em tempos — backup nunca testado não é backup.
- **Verifique a integridade com frequência.** Use o botão "Verificar
  integridade" nas versões: ele decifra cada blob e confere o hash. Um blob
  adulterado ou corrompido é detectado antes de você precisar restaurar.
- **Não abra cofre de origem desconhecida.** Um cofre pode ter sido criado por
  outra pessoa com outra senha — sem a senha, ele não abre (o app nem tenta
  adivinhar). Nunca rode o app como administrador/root sem necessidade.
- Os instaladores (AppImage/.deb) gerados pelo CI não são assinados por
  certificado (não há certificado de assinatura) — o sistema vai avisar
  isso na instalação. Baixe os instaladores só da aba Releases/Actions
  deste repositório.
