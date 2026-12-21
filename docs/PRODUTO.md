# Produto: Backup Guard

Backup criptografado (AES-256-GCM, PBKDF2), com versões, backup incremental, agendamento e restauração com verificação de integridade: 100% local, grátis, em pt-BR.

## Persona
Quem sente a dor que este projeto resolve, no contexto de uso real
descrito no README. Sem persona inventada além do uso documentado.

## Métrica de sucesso
A tarefa principal conclui sem erro e sem vazamento: suíte verde,
console limpo, demonstração abrindo e fluxo principal executável de
ponta a ponta por um usuário novo seguindo o "Como usar".

## Critérios de aceite
- Fluxo principal funciona como documentado, com estados de erro claros.
- Nenhum dado sai do dispositivo/serviço sem necessidade declarada
  (ver PRIVACY.md quando aplicável).
- Acessível por teclado, com foco visível e movimento reduzido.
- Regressão coberta por teste automatizado no CI.

## Produto, persona e métricas (ESP-01)

Jobs-to-be-done (JTBD): quando guardo os arquivos que não posso perder, quero backup cifrado que roda sozinho e restauração provada, para descobrir na hora da perda que o backup existe e abre.

Métrica North Star: versões de backup criadas e verificadas com integridade conferida, por cofre ativo. Definição registrada neste documento; o produto é local e sem telemetria, então nenhum valor é afirmado sem o histórico de execuções do próprio cofre.

Métrica de guarda: senha perdida não abre o cofre nem para o autor do programa, arquivo adulterado aborta a restauração inteira e nenhum dado sai da máquina sem o cofre já cifrado.

## Árvore de oportunidade e solução (ESP-01, baseline A131)

Método de Teresa Torres (Product Talk): resultado mensurável no topo, oportunidades do cliente no meio, soluções comparadas embaixo e teste de suposição antes de construir a próxima evolução.

Resultado: aumentar as versões criadas e verificadas por cofre, que é a North Star acima, sem entregar arquivo nem senha a terceiro.

Oportunidades derivadas da dor documentada no README:

- Quem faz backup manual esquece e descobre na hora da perda, quando o HD morre, o ransomware cifra ou o notebook some.
- Quem paga nuvem entrega os arquivos, e muitas vezes a senha, para um terceiro.
- Quem tem backup nunca testou restaurar, e backup nunca testado não é backup.
- Backup completo toda vez demora e ocupa tanto que a pessoa desiste de rodar com frequência.

Soluções comparadas:

| Solução | Como ataca a oportunidade | Custo e risco | Decisão |
|---|---|---|---|
| Cofre local cifrado com versões, incremental, agendamento e restauração com verificação de hash | Roda sozinho, só cifra o que mudou e prova a integridade antes de escrever qualquer arquivo | Senha perdida perde o cofre, por desenho; disco do cofre continua sendo responsabilidade de quem usa | Adotada: resolve esquecimento, privacidade e prova de restauração no mesmo produto |
| Backup manual em HD externo, arrastando pasta | Cópia simples e conhecida | Esquece, não cifra, não versiona e ninguém verifica; é a dor original | Descartada como rota principal: continua útil como destino, não como método |
| Nuvem paga com sincronização automática | Roda sozinho e sobrevive à perda do aparelho | Arquivo e, em muitos planos, a chave ficam com terceiro; mensalidade permanente | Descartada nesta etapa: quebra a promessa de 100% local e grátis; sincronização do cofre já cifrado é candidata separada |
| Imagem completa do disco em ferramenta de sistema | Restaura a máquina inteira | Pesada para rodar sempre, restauração tudo ou nada e pouca prova arquivo a arquivo | Descartada: resolve desastre total e perde o uso frequente de arquivo |

Teste de suposição da próxima evolução (verificação agendada de integridade com relatório semanal, hoje no roadmap): hipótese declarada de que cofre parado apodrece em silêncio, com blob adulterado ou disco falhando, e a pessoa só descobre na restauração. Método barato antes de construir: registrar, em cofres de uso real, quantas verificações manuais encontram problema e quanto tempo o cofre ficou sem verificação. Limiar declarado antes, como hipótese e não como fato: só priorizar a verificação agendada antes dos instaladores de outros sistemas se aparecer pelo menos um cofre com integridade quebrada descoberta fora da hora da restauração, ou cofre sem verificação por mais de um mês de uso. Sem esse sinal, instalador vem primeiro.

## Classificação de Kano das funcionalidades (ESP-01, baseline A158)

Método de Kano e outros (1984): cada funcionalidade é classificada pelo efeito assimétrico de presença e ausência sobre a satisfação. Origem desta classificação: hipótese registrada com evidência do uso documentado no README, sem amostra de usuários; por isso nenhum coeficiente de satisfação ou de insatisfação é afirmado. Quando houver amostra, aplica-se o par de perguntas funcional e disfuncional e registram-se os coeficientes.

| Funcionalidade | Situação | Classe | Justificativa |
|---|---|---|---|
| Cifragem forte com chave derivada da senha e manifesto cifrado | Existente | Obrigatória | Cofre legível sem senha não é cofre; presença não encanta, ausência reprova |
| Restauração que verifica tudo antes de escrever e aborta no arquivo adulterado | Existente | Obrigatória | Restaurar por cima com arquivo corrompido transforma perda em dano maior |
| Agendamento diário ou semanal, rodando com o app fechado no desktop | Existente | Desempenho | Quanto menos depender de memória humana, mais versão recente existe na hora da perda |
| Backup incremental com deduplicação por conteúdo | Existente | Desempenho | Quanto mais rápido e leve rodar, mais frequente o backup de verdade |
| Versões numeradas com retenção automática | Existente | Desempenho | Voltar no tempo vale na proporção das versões guardadas sem encher o disco |
| Demonstração no navegador com simulação de ataque ao blob | Existente | Atrativa | Quem avalia espera tela de backup; ver o adulterado ser detectado antes de instalar surpreende e prova a guarda |
| Senha do agendamento no chaveiro do sistema | Existente | Atrativa | Rodar sozinho sem guardar senha em texto claro não é esperado de ferramenta gratuita local |
| Verificação agendada de integridade com relatório | Candidata | Desempenho | Vale na proporção do apodrecimento silencioso que revela; entra conforme o teste de suposição acima |
| Backup para HD externo com detecção de conexão | Candidata | Atrativa | Plugou, fez backup: encanta quem já tem o disco, sem ser o mínimo do produto |
| Sincronização opcional do cofre já cifrado | Candidata | Atrativa | Sobreviver à perda do aparelho sem entregar arquivo legível agrada, desde que cifrado antes de sair |
| Instaladores Windows e macOS no CI | Candidata | Desempenho | Amplia quem pode usar sem mudar a promessa; valor proporcional ao público alcançado |
| Recuperação de senha esquecida pelo suporte | Candidata | Reversa | Se alguém recupera, o cofre não era só de quem usa; fere a guarda declarada; fora sem justificativa registrada |
| Tema visual do app por usuário | Candidata | Indiferente | Não muda cifragem, versão nem restauração; fora do plano sem justificativa registrada |

Regra de decisão: funcionalidade obrigatória incompleta reprova o lançamento, mesmo com atrativas prontas. Indiferente e reversa não entram sem justificativa registrada neste documento.
