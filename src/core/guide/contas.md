# Contas de um motor
> Mais de um login do Claude Code ou do Codex: cada agente na conta dele ou equilibrar entre as contas, o teste de cada conta e as barras de Uso e limites.

As contas se adicionam em **Configurações › Modelos › Contas** (veja **motores**).

## Como usar as contas
Em **Configurações › Modelos › Contas** fica **Como usar as contas**, com duas opções:
- **Cada agente na conta dele**: cada agente roda na conta dele; o **Modelo reserva** assume quando ela acaba.
- **Equilibrar entre as contas**: cada resposta vai pra conta já conectada, do motor do agente, que tem mais sobrando. Ela continua na mesma conta enquanto a diferença é pequena, porque trocar de conta reenvia a conversa inteira. Quando uma bate no limite, a resposta passa pra próxima conta; só quando todas acabam entra o modelo reserva.

**Uso e limites** mostra as janelas de cada conta. Uma conta só é escolhida depois que o Tucano sabe quanto ela tem: ao ligar **Equilibrar entre as contas** ou abrir **Uso e limites**, ele testa cada conta sem dados com uma mensagem mínima (no Codex, sem gastar nada) e mostra o resultado. Se o teste falhar, dá pra **Testar de novo** ali. Com as contas equilibradas, uma barra ao lado do título soma todas elas: a parte colorida é o uso total e a linha verde é o ritmo; **Dá até zerar** quer dizer que, nesse passo, não falta antes de zerar.
