# Limites, uso e pausa
> Limite mensal de cada agente, teto por resposta, quando um trabalho para, respostas cortadas ou que tentam de novo, Uso e limites, Boletim, pausar tudo e horário de silêncio.

## Limite do mês
Por padrão, um agente não tem limite no mês. Pra pôr, ligue **Pôr limite no mês** na aba **Perfil** dele (sugere 2 milhões de tokens). Pra agentes novos: **Configurações › Agentes** › **Limites** › **Limite padrão por agente**. Conferido antes de cada resposta; ler do cache conta 10%. Passou de 80%, aparece uma linha na conversa (sem notificação). Bateu, o agente para até o mês virar ou você subir o limite, por **Aumentar o limite de …**.

## Teto por resposta
**Limite por resposta (% do limite do mês)**, 10% por padrão. Chegou nele, o agente pausa. Se estava avançando, segue sozinho até 10 vezes seguidas, enquanto o mês tiver espaço; depois pergunta: **Continuar** segue de onde parou. Desligue em **Continuar sozinho**, no mesmo lugar.

## Quando um trabalho para
Uma mensagem segue até o trabalho ficar pronto, sem número de respostas pra parar (**Respostas seguidas entre agentes** não existe mais). O freio é a falta de avanço:
- 3 respostas seguidas que não mudaram nada;
- a mesma resposta, ou o mesmo pedido ao mesmo agente, voltando 3 vezes;
- 2 horas sem nada novo;
- 100 respostas no mesmo trabalho.

Aí fica a nota **Parei este trabalho**: por quê, o que ficou pronto e onde parou. **Continuar** retoma dali; ou escreva na conversa o que mudar.

## Respostas cortadas
- **Considerar travado após (min sem sinal)**, 20 min por padrão: sem texto nem ferramenta terminando nesse tempo, a resposta é cortada. Trabalho longo que anda não é cortado.
- Um agente que repete a mesma coisa, com o mesmo resultado, várias vezes, é parado ("Parecia um loop").
- Falha passageira (sem internet, serviço ocupado, janela do plano, computador desligado): a resposta espera e tenta de novo por umas 2 horas, em **Esperando pra tentar de novo**. Outros erros voltam na hora.
- O app fechou no meio: ao abrir, o trabalho continua, faça o tempo que for (com **Continuar sozinho** ligado).

## Uso e limites
A tela **Uso e limites** (Usage and limits) mostra o total bruto de tokens do mês e do gráfico diário (com a parte relida do cache), o uso por agente e onde vai fechar, o uso por modelo, os **Bastidores** (roteador, memória e Tuca) e os **Recibos recentes**. Como o limite conta o cache a 10%, as linhas dos agentes não somam o total do mês. Na assinatura do Claude ou do Codex, mostra a **Janela de 5 horas** e a **Semana**. **Valeria na API** estima o custo na API; na assinatura, não é cobrado.

## Boletim
O **Boletim** (Report) mostra a semana: quantas respostas terminaram bem, por agente e por tarefa, e o que falhou, foi cortado ou recusado, com link pra resposta. Setas ← → trocam a semana.

## Pausar tudo
**Pausar o time**, no menu da conta (pé da barra lateral), pausa tudo: nenhum agente começa a trabalhar e nenhuma rotina roda. O que já está rodando termina. Ali também retoma.

## Horário de silêncio
Em **Configurações › Agentes** › **Rotinas** › **Horário de silêncio**: rotinas e gatilhos esperam e rodam quando ele acaba. O que você mandar continua sendo respondido.

## Quando dá errado
- "Parou no limite": suba o limite do agente ou espere o mês virar.
- A assinatura acabou: a resposta passa pra próxima conta do motor; acabaram todas, os **Modelos reserva**, na ordem (veja **motores**).
