# Apple Watch
> O app do Tucano no Apple Watch: falar com os agentes, aprovar, responder perguntas, ler e ouvir respostas e ver o uso do dia. Só no Tucano em servidor.

O Tucano no relógio entra como você, no seu servidor, e deixa o pulso resolver o que normalmente espera por você. O app do relógio fica em https://github.com/eialanjones/tucano-watch.

## O que ele faz
- **Falar com um agente.** Você fala e o relógio escreve. Comece pelo nome ("Nina, revisa o relatório" ou "pra Nina avisar o time") e a frase vai pra ela. Sem nome, vai pra Tuca.
- **Aprovar.** As aprovações que esperam por você aparecem no relógio, com o motivo em palavras simples. Dá pra aprovar ou recusar. Uma aprovação de **alto risco** só vale se você **segurar o botão por 2 segundos**, pra não aprovar sem querer.
- **Responder perguntas** que os agentes fazem: escolha uma opção ou responda falando.
- **Ler e ouvir respostas.** A aba de respostas guarda o que os agentes terminaram de escrever, com as não lidas primeiro. Cada uma mostra a primeira frase, dá pra ler no pulso ou ouvir em voz alta. Links ficam de fora da leitura; um link de PR do GitHub vira "PR 413".
- **Ver o uso.** Quanto os agentes que você vê gastaram hoje, comparado com ontem, e se o ritmo da assinatura do Claude está em dia ou acima do que seria um gasto parelho.
- **Avisos.** Chegam no relógio quando algo espera por você ou quando um agente termina.

Algumas coisas continuam só no app do computador: colar uma chave ou um login (Cofre) e ligar uma conta. O relógio avisa e manda você abrir o Tucano.

## Como conectar
O relógio não tem câmera, então a conexão é por seis números.
1. No Apple Watch, abra o **Tucano**. Ele mostra 6 números.
2. No Tucano, em **Configurações › Pessoas**, abra **Conectar um relógio** e digite os 6 números.
3. Em alguns segundos o relógio entra com a sua conta.

Os números valem **5 minutos** e só uma vez. Se errar ou demorar, peça outros no relógio. Várias tentativas erradas seguidas travam a tela por um tempo, pra ninguém adivinhar.

Isso só existe no Tucano **em servidor** (veja a página do servidor). No Tucano do computador, o relógio não aparece.

## O que quem cuida do servidor configura
Tudo isso são variáveis de ambiente do servidor. Nenhuma é obrigatória pra conectar; sem elas, a parte correspondente fica desligada ou usa o plano B.
- **Avisos no relógio (APNs):** `TUCANO_APNS_KEY_FILE` (o arquivo de chave `.p8` da Apple), `TUCANO_APNS_KEY_ID` e `TUCANO_APNS_TEAM_ID`; `TUCANO_APNS_TOPIC` só se o app tiver outro identificador. Sem isso o relógio funciona, mas não recebe avisos com o app fechado.
- **Transcrição da fala:** `OPENAI_API_KEY`. Sem ela, o servidor transcreve na própria máquina (whisper local), mais devagar.
- **Ler em voz alta:** `ELEVENLABS_API_KEY`. Sem ela, o relógio mostra a resposta escrita e não oferece o áudio. `TUCANO_WATCH_VOICE` escolhe a voz (todos os agentes leem com ela).

Depois de mudar uma variável, reinicie o servidor.

## Se algo não funciona
- **"Esse código não vale mais":** os números expiraram ou já foram usados. Peça outros no relógio.
- **Não ouço a resposta:** falta `ELEVENLABS_API_KEY` no servidor.
- **Sem avisos com o app fechado:** falta configurar o APNs.
- **Não vejo um agente no relógio:** o relógio mostra só os agentes que a sua conta pode ver.
