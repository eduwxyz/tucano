# Cofre
> Chaves de API, tokens e logins de sites que os agentes usam sem ver o valor: quem pode usar, aprovação por uso, pedido no chat, sessões do navegador, registro e .env.

O Cofre fica no pé da barra lateral, embaixo de **Conectores**. Cada chave tem um nome de variável de ambiente (`STRIPE_KEY`) e um valor, cifrado no chaveiro do sistema, que nunca mais aparece: só o final (`••••a1b2`). No lugar do valor, vale uma referência do 1Password (`op://Cofre/Item/campo`), lida a cada uso.

## Como o agente usa
Um agente com computador usa uma chave pedindo pelo nome no comando: o Tucano confere se foi liberada pra ele, põe o valor como variável de ambiente **só naquele comando** e troca por `[cofre:STRIPE_KEY]` no que o comando imprimir, antes de o agente ler. Nos passos, o comando aparece com a chave que usou. Um serviço (`start_service`) também leva chaves, no ambiente dele enquanto roda.

Sem computador, usa só pelos conectores.

## Logins de sites
Na aba **Logins**: site, usuário e senha (ou `op://`). Liberado pra um agente com navegador, o app digita no endereço exato do site, e ele nunca vê a senha. Um login por site pra cada agente; dá pra salvar também na página dele.

## Sessões
A aba **Sessões** lista onde o navegador de cada agente está logado: num time, as suas e, pra admin, as do time. **Sair** fecha um site; **Sair de todas**, tudo, até o de antes desta versão, que a lista não mostra.

## Quando falta uma chave
O agente pede no chat, num card com o nome da chave (ou o site) e o motivo. Qualquer pessoa da conversa cola ali: vai direto pro Cofre, sem passar pela conversa nem pelo agente, que continua sozinho. Colada, fica entre as suas (só um admin marca **Salvar no time**). Se a chave já existe, o card oferece **Liberar**: a do time, só um admin.

## Quem pode usar
Uma chave nova não vale pra nenhum agente. Na própria chave (Editar) ou na página do agente (**Ferramentas › Chaves do Cofre**), marque quem pode usar. Com uma chave que não é dele, o agente não roda o comando e fica sabendo quais tem.

## Pedir aprovação a cada uso
Ligado numa chave, todo comando que a usa espera alguém aprovar, com o comando inteiro à vista. Bom pra chaves de dinheiro ou produção. Uma chave assim não entra num serviço.

## Do time e minhas
Num Tucano com pessoas, o Cofre tem duas gavetas:
- **Do time:** só um admin cria, muda e libera. Os agentes usam em qualquer trabalho.
- **Minhas:** qualquer pessoa cria as suas. Ninguém mais vê que existem, e um agente só usa uma num trabalho que aquela pessoa pediu. Uma chave sua com o mesmo nome de uma do time vale no lugar dela, nos seus pedidos. Nos conectores é parecido: veja **conectores**.

## Importar um .env
**Importar .env** mostra cada linha antes de guardar: nova, já existe (só troca o valor se você marcar) ou não entra. Nenhuma é liberada pra agente nenhum.

## Nos conectores
Uma variável de conector pode apontar pra uma chave do time: `cofre:STRIPE_KEY`. Trocou no Cofre, troca no conector na próxima conexão.

## Registro
A aba **Registro** mostra cada uso: qual chave ou login, qual agente, pra quem era o trabalho e um link pra conversa. Nunca o valor. Um admin vê os usos do que é do time; cada pessoa, os seus.

## Nomes que não podem
Nomes do próprio terminal (`PATH`, `HOME`, `LD_…`, `TUCANO_…` e parecidos) não podem ser chaves.
