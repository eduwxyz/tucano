# O Tuca
> O que o Tuca faz com um pedido, o que ele faz sozinho, quando pede licença e as conversas com ele.

## O que o Tuca faz com um pedido
Você diz ao Tuca o que precisa e ele passa pra quem do time faz. Embaixo da resposta dele aparece a quem ele pediu e como está; clicar ali abre o trabalho do colega. Quando o trabalho volta, o Tuca entrega o resultado na própria resposta e diz o que precisa de decisão sua.
- Um pedido com partes de mais de um colega vai pra todos ao mesmo tempo.
- Cada colega usa os próprios acessos e pede as próprias aprovações a você.
- Se um colega não termina (deu erro, está sem login, bateu o limite do mês), o Tuca diz por quê e onde resolver, e na mesma resposta pergunta se pode fazer aquela parte ele mesmo: **Pode fazer** (só desta vez) ou **Prefiro esperar** (a parte fica com o colega; é só pedir de novo quando estiver resolvido). Ele não faz a parte do colega por conta própria, e não pergunta quando a parte depende do que só o colega tem (o computador, os arquivos dele).
- Das conversas, o Tuca lê só o que volta dos pedidos que ele mesmo fez. O que você fala direto com um agente, ele não lê.
- Ele não tem limite do mês: segue só o freio por resposta (veja **limites**).
- Ele só age quando você escreve pra ele. Falar direto com um agente continua igual.

## A tela do Tuca
Ao lado da conversa fica **Seu time**. Quem recebeu uma parte do pedido aparece primeiro, com o que foi pedido e como está (**trabalhando**, **concluído**, **não terminou**); clicar abre o trabalho dele. O resto do time fica embaixo, pelo que cada um faz.
**Novo agente** troca o time pela proposta de um agente, que vai se montando enquanto vocês conversam, com os passos em cima. **Ver o time** volta. O **+** ao lado de Agentes já abre a tela assim.

## Quando ninguém do time faz aquilo
O Tuca não diz que não dá, e não cria um agente sem você pedir: ele mesmo faz. Ele já nasce com a web e um computador só dele (um Linux isolado, sem nada seu; sem o Docker, ele trabalha sem), e lê os conectores que um admin ligou. O seu Mac, os seus arquivos e os seus logins ele não alcança.

Escrever num conector (mandar, criar, mudar, apagar) ele pergunta antes, dizendo o que vai usar. As respostas do card:
- **Pode fazer**: só naquela conversa.
- **Pode, e não precisa perguntar de novo pra esse tipo de coisa**: vale dali em diante, em qualquer conversa, pra aquele tipo de coisa.
- **Prefiro um colega pra isso**: ele propõe um agente e, criado, passa o pedido a ele.

Só um admin libera um conector, e só pra quem é admin ele lê os conectores. O que você deixou fica na tela do Tuca, em **Liberado**, com **Retirar**: retirando, ele volta a perguntar. Na terceira vez do mesmo tipo de coisa, ele sugere um colega pra isso.

## As conversas com o Tuca
Cada pedido é uma conversa, com um título tirado do que você pediu primeiro. **Nova conversa** começa outra e mantém as anteriores, que ficam em **Conversas**, na tela dele. Qualquer caminho até o Tuca abre a conversa em que você falou por último.
