# Contas de um motor
> Vários logins do Claude Code ou do Codex: cada agente na sua conta ou equilibrar entre elas, e o uso de cada uma.

As contas se adicionam em **Configurações › Modelos › Contas** (veja **motores**).

## Como usar as contas
Em **Configurações › Modelos › Contas** fica **Como usar as contas**, com duas opções:
- **Cada agente na conta dele**: cada agente roda na conta dele; o **Modelo reserva** assume quando ela acaba.
- **Equilibrar entre as contas**: cada resposta vai pra conta já conectada, do motor do agente, que tem mais sobrando. Ela continua na mesma conta enquanto a diferença é pequena, porque trocar de conta reenvia a conversa inteira. Quando uma bate no limite, a resposta passa pra próxima conta; só quando todas acabam entra o modelo reserva.

**Uso e limites** mostra as janelas de cada conta. Uma conta só é escolhida depois que o Tucano sabe quanto ela tem: ao ligar **Equilibrar entre as contas** ou abrir **Uso e limites**, ele testa cada conta sem dados com uma mensagem mínima (no Codex, sem gastar nada) e mostra o resultado. Se o teste falhar, dá pra **Testar de novo** ali. Com as contas equilibradas, uma barra ao lado do título soma todas elas: a parte colorida é o uso total e a linha verde é o ritmo; **Dá até zerar** quer dizer que, nesse passo, não falta antes de zerar.

## Na barra de menus (Mac)
Um clique no tucano da barra de menus abre um painel com o uso das assinaturas (Claude e Codex): primeiro se **Dá até zerar** ou se está **Acima do ritmo**, depois a **Sessão de 5 horas** e a **Semana** de cada uma, somando as contas quando o Tucano equilibra entre elas. A linha verde é o ritmo: onde o uso estaria se fosse gasto por igual até zerar. **Ver por conta** abre cada conta; o botão de ler de novo confere todas. Embaixo, quanto o dia de hoje e os últimos 30 dias valeriam na API, e **Abrir o Tucano**. O botão direito no tucano abre o menu de sempre. Em **Configurações › Geral** › **Uso na barra de menus**, a porcentagem da semana fica ao lado do tucano, com uma seta (↑) quando passa do ritmo.

Só as assinaturas do Claude e do Codex informam limites. Com outras ferramentas (OpenCode, Cursor, Grok…), o painel mostra o **Uso**: o gasto de hoje e dos 30 dias e a lista **Por ferramenta**, com os tokens de cada uma e o valor quando ela informa o preço. Ao lado do tucano fica o gasto de hoje.
