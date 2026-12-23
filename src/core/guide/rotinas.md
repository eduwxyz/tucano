# Rotinas
> Um agente trabalhando sozinho: num horário, quando aparece algo novo num conector, quando chamado (daqui ou de fora), ou quando a conversa para.

Uma rotina é um pedido que o app manda pra um agente sozinho, numa DM ou num canal em que ele está. A resposta aparece na conversa, marcada como rotina.

Num time, uma rotina **Só pra mim** usa as contas do dono dela, na conversa dele; uma **Do canal**, só os conectores do time (veja **conectores**).

## Criar
1. Em **Rotinas** (um calendário da semana), clique num horário ou em **Nova rotina** (N).
2. **Nome**, **Agente** e **O que fazer**: escreva como numa mensagem. Ele usa as ferramentas, os conectores e o computador que já tem.
3. **Quando roda**:
   - **Num horário**: como repete, os dias e **Às**, na hora do seu computador. **+ horário** põe mais de um no dia (9h, 13h e 17h), em **Toda semana** e **Todo mês**; o × tira.
     - **Toda semana**: nos **Dias** escolhidos (seg a sex, todo dia ou escolhidos).
     - **Uma vez**: no próximo dia marcado em que o horário ainda não passou; depois de rodar, desliga sozinha.
     - **Numa data**: num dia do calendário (ex.: 17/11 às 9h); roda uma vez e desliga.
     - **Todo mês**: num dia do mês (ex.: todo dia 5). Num mês sem esse dia (31 em novembro), roda no último.
   - **Quando aparece algo novo**: escolha um **Conector**, uma **Ferramenta de leitura**, os **Argumentos (JSON)** (o filtro da busca) e **Olhar a cada**. O que já existe agora não dispara: roda uma vez pra cada item novo, um de cada vez. **Testar agora** mostra o que ela vê.
   - **Quando um serviço chamar**: **Só deste computador** dá um endereço local; um script chama com `curl -d "o que aconteceu" <endereço>` e o texto chega pro agente. Se ainda estiver rodando, a próxima é recusada. GitHub, Stripe, Zapier: **receber-de-fora**.
   - **Quando a conversa parar**: acorda o agente pra seguir o trabalho após **Parada por** esse tempo sem nada acontecer; se desliga após 3 rodadas sem nada andar.
4. **Onde postar** e **Criar rotina**.

Quando um serviço chama ou aparece algo novo num conector, uma rotina nova recebe o pedido e o evento sem as mensagens, os anexos ou o resumo da conversa. Ligue **Incluir histórico da conversa** se o pedido depender do que já foi dito. Nas rotinas antigas essa opção já vem ligada. **Rodar agora** sem um evento continua usando o histórico.

Os agentes também agendam pra si quando você pede algo pra depois ("todo dia às 9h"); a conversa mostra **Agendou uma rotina**; clique pra ver **Ver** e **Desfazer**.

## No calendário
Clique numa rotina: **Rodou** / **Vai rodar**, **Rodar agora**, **Ver a resposta**, **Editar** e **Apagar**. Setas ← → trocam a semana, T volta pra esta. **Mostrar só as de um agente** filtra.

## Quando roda (e quando não)
- As rotinas rodam enquanto o app está aberto, mesmo com a janela fechada. Pra não depender de abrir, ligue **Abrir ao ligar o computador** em **Configurações › Agentes** › **Rotinas** (só no app instalado).
- App fechado no horário: roda quando abrir, até 12 h depois, marcada como atrasada.
- **Horário de silêncio** (mesmo lugar): rotinas e gatilhos esperam e rodam quando ele acaba. O que você mandar continua sendo respondido.
- Agentes pausados (botão no topo da barra lateral): nenhuma rotina roda, e uma chamada pelo endereço avisa disso.
- Resposta que falha: nova tentativa após 1 e 5 minutos; se a anterior ainda roda, a nova pula.
- Cada agente tem um **Máx. rotinas ligadas** (na página dele, 10 por padrão).

## Quando dá errado
- Não rodou: app fechado por mais de 12 h, horário de silêncio, agentes pausados ou agente arquivado (arquivar desliga as rotinas).
- "Não deu pra ler o conector": o conector está desconectado ou pede login (veja **conectores**).
- Ficou esperando aprovação: decida em **Aprovações** ou pelo Telegram.
