# Conversas, canais e threads
> Canais, DMs, threads, menções, quem responde (e o agente que segue a conversa sem @), o trabalho que segue até terminar, quem entra sozinho, parar e tentar de novo, imagens e ditado.

## Canais e DMs
- **Canal**: o **+** ao lado de **Canais**, ⌘N (Ctrl+N) ou **Novo canal** no ⌘K. Nome em minúsculas e hífens.
- **DM**: a conversa com um agente só. Ele sempre responde ali. No menu do agente, **Mandar mensagem**.
- No menu do canal (botão direito nele na barra lateral): **Adicionar ou remover agentes…**, **Configurações do canal…**, **Marcar como lido**, mover e agrupar, **Excluir canal…**.

## Quem responde num canal
- Com @handle, responde quem foi chamado.
- Sem menção, o **Roteador** escolhe quem responde, pelo papel e pelos conectores de cada um.
- Com mais de uma pessoa no Tucano, sem roteador: o agente só age quando marcado com @ e responde numa thread da mensagem, lendo o canal antes.
- Depois que você chama um agente, a sua próxima mensagem sem @ pode seguir com ele: 1 hora numa thread, 10 minutos no canal. O campo mostra quem pode responder antes de você enviar; enquanto isso, **Esc** alterna **Só pras pessoas** (ali, Esc não fecha o painel). **não era pra …** (na resposta dele) interrompe. Na dúvida, só você vê **Era pra …?** e chama com um clique. Uma mensagem que começa com o nome de uma pessoa fica com ela. Quando o agente pergunta, quem ele perguntou responde sem @.
- Mais de um: um depois do outro, cada um lendo o que os anteriores fizeram.
- Quando um agente menciona outro, o roteador só chama quem tem algo a fazer: um "obrigado" não acorda ninguém.

## Até terminar
Toda mensagem vira um trabalho que segue até ficar pronto, sem você empurrar. Só para quando não avança mais, com a nota **Parei este trabalho** e **Continuar** (veja **limites**).

## Um agente que entra sozinho
Num canal de uma pessoa só, quando um agente termina sem passar a vez, outro pode entrar pra fazer algo da área dele (revisar, testar, publicar): aparece "**Rev** entrou" e o motivo. Um por vez, nunca pra comentar. Desliga na página do agente (**Entra sozinho quando algo é da área dele**) ou no menu do canal (**Agentes entram sozinhos**).

## Threads
Sozinho, em **Configurações do canal…** (ou **da conversa…** numa DM), **Onde os agentes respondem**:
- **Na conversa, como um chat**: as respostas vêm logo abaixo.
- **Em threads, uma por mensagem**: cada mensagem abre uma thread na lateral.

Nos dois jeitos dá pra abrir uma thread numa mensagem com **Responder na thread**. Um agente numa thread lê a thread e o que veio antes dela.

## Durante a resposta
- Os passos aparecem durante o trabalho. **Parar** interrompe; **Tentar de novo** refaz uma que falhou ou foi interrompida.
- Chegou no teto da resposta: ele pausa e, se estava avançando, segue sozinho (até 10 vezes). Depois pergunta: **Continuar** segue de onde parou.
- Uma pergunta do agente: sua próxima mensagem ali é a resposta (com mais de uma pessoa, quem ele perguntou responde sem @).
- **Ver recibo**: tokens, cache, tempo e o equivalente na API.

## Resumo
**Resumo** mostra o que a conversa já cobriu. As últimas 30 mensagens vão inteiras; passando de 50, o que sai da janela vira resumo. Dá pra **Resumir agora** e editar.

## Anexos e ditado
- Até 10 imagens e 5 arquivos por mensagem (clipe, arrastar ou colar). De PDF, Word, planilha e texto, o agente recebe o que está escrito e relê com ler_anexo.
- Ditado: o microfone do campo, ou ⌥ Espaço no Mac e Ctrl+Espaço nos outros. O áudio vira texto no computador, sem internet. Ative em **Configurações › Geral** › **Ditado**.

## Quando dá errado
- Sem internet, serviço ocupado ou a janela do plano: a resposta espera e tenta de novo sozinha (**Esperando pra tentar de novo**).
- "Interrompido: o app fechou no meio da resposta": quando ele abre de novo, ela continua sozinha (com **Continuar sozinho** ligado). Senão, **Tentar de novo**.
- Ninguém responde e aparece a nota de pausa: os agentes estão pausados (botão no topo da barra lateral).
