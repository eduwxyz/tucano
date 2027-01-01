[English](local-node.md) · **Português**

# O seu computador emprestado a um Tucano num servidor

Quando o Tucano roda num servidor ([Tucano on a server](server.md)) ou no Tucano Pro, os agentes perdem o que só existe no seu computador: o terminal, os seus projetos, o navegador com os seus logins, os apps e os conectores locais. Emprestar o computador devolve isso: os agentes do servidor usam o seu computador como um conector, com as mesmas aprovações de sempre.

Obrigado ao [@pedrojaques99](https://github.com/pedrojaques99), que desenhou e construiu o nó.

## Como ligar

1. No app de desktop, abra o Tucano do servidor (o nome no pé da barra lateral lista ele; na primeira vez, **Configurações › Computador › Adicionar um Tucano do servidor**, com o link que ele dá).
2. Nas **Configurações › Computador** dele, em **Este computador**, clique em **Liberar**. O app pede a sua confirmação.
3. Na mesma página, ligue cada agente que vai usá-lo e escolha as pastas em que eles abrem e salvam arquivos.

Para tirar, **Parar de usar este computador**, na mesma página. A página do servidor só pede: emprestar, usar a internet e cada pasta são confirmados numa janela do próprio app, que mostra o endereço do servidor. As pastas são do seu computador: todo servidor que usa ele alcança elas.

O mesmo fica nas **Configurações › Computador** do app, na página do servidor, com os apps que ele empresta e o que o servidor rodou nele (**Pastas, programas e histórico**).

Também dá pra liberar um agente só, na página dele (**Ferramentas › Computador › Seu computador**). Você escolhe os agentes do seu computador mesmo sem ser admin do servidor: um agente só alcança o seu computador quando trabalha pra você.

Pronto. Não precisa abrir porta, configurar rede nem copiar chave: o app liga para o servidor, com o mesmo acesso que ele já usa para abrir o servidor nesta janela. Funciona de qualquer rede (casa, escritório, 4G) e atravessa qualquer roteador.

O computador fica disponível enquanto o app estiver aberto. Se você fechar o app, o computador dormir ou a rede cair, o conector aparece como não conectado no servidor (com a última vez em que foi visto), e o que o agente faz então é escolha sua (abaixo). Se você tiver outro computador conectado, o agente avisa e diz como liberar o acesso a ele. Quando o computador volta, o app liga de novo sozinho.

## Só a internet dele

Muitos sites recusam um endereço de datacenter, que é onde fica um servidor (ou o Tucano Pro). Medido em 28/12/2026 com 24 sites, 15 pararam o navegador dos agentes num servidor do Pro; por uma internet de casa, 12 desses abriram.

**Abrir sites por esta internet**, uma chave própria na página do servidor, nas **Configurações › Computador** do app, deixa os agentes do servidor abrirem os sites pelo seu computador. Ela funciona sozinha: não precisa emprestar o computador.

- **Quando é usada.** Em todos os sites, enquanto o app estiver aberto. O que uma internet de casa não abre sai pelo servidor: as páginas do próprio servidor (`localhost`, a rede dele) e endereços em outras portas.
- **Onde a página fica.** O navegador, os logins e os cookies ficam no servidor. O seu computador só repassa os bytes e não consegue lê-los: a criptografia é entre o navegador e o site.
- **O que ela alcança.** Endereços públicos, nas portas 80 e 443. Nunca o seu computador, a rede dele (o roteador, uma impressora, outra máquina), o Tailscale, nem o seu roteador pelo endereço público. Os nomes são resolvidos no seu computador, e o endereço conferido é o mesmo em que ele conecta.
- **Pra quem.** Só agentes que trabalham pra você, como no resto do computador. Num time, o perfil de navegador do time não usa a internet de ninguém.
- **O que o site vê.** O seu endereço, como se você tivesse aberto em casa. O que um agente faz ali sai da sua conexão.
- **O que você vê.** Embaixo da chave, quanto passou e os últimos sites. No painel do navegador do agente, **Pela internet de MacBook Pro de Eduardo**.
- **Se o app fechar** ou o computador dormir, vale a conexão do servidor até ele voltar. Um site em que o agente está logado pode notar a troca de endereço e pedir o login de novo.

Nem todo site abre: alguns recusam um navegador novo de qualquer lugar. Um proxy seu faz o mesmo papel com o computador desligado: **Configurações › Avançado › Navegador**, em qualquer Tucano. O app testa antes de salvar, e usa só nos sites que recusarem, ou sempre, se você quiser. Um proxy que falha nunca volta pro endereço de sempre.

Pra quem cuida do servidor: essa linha é um WebSocket em `<endereço do servidor>/node/net`. O Caddy não precisa de nada; o nginx precisa dos cabeçalhos `Upgrade` e `Connection` de sempre.

## O seu computador ou o do servidor

Um agente que também tem computador no servidor (na página dele, **Ferramentas › Onde trabalha**) tem dois lugares pra trabalhar, e **Onde fazer o trabalho** diz qual:

- **Seu computador primeiro**: trabalha nele. Se não estiver conectado, continua pelo servidor e diz na primeira frase o que não dá pra fazer: o servidor não tem a sua tela, os seus logins nem os seus arquivos, e simulador de iPhone só existe em Mac.
- **Só no seu computador**: se não estiver conectado, avisa e para. Nos seus pedidos, ele nem recebe o computador do servidor.
- **No servidor**: usa o seu computador só quando você pedir.
- **Ele escolhe**: a cada pedido.

Um agente que ganha o primeiro computador emprestado começa em **Seu computador primeiro**. O que já tinha um antes dessa escolha existir fica em **Ele escolhe**, como era. Quem muda é um admin. Num time, "seu computador" é o de quem pediu; pra quem não emprestou nenhum, o agente trabalha no servidor.

No começo de cada resposta, o Tucano diz ao agente se o computador está conectado; se ele cair no meio, a chamada que falha diz como seguir. Os arquivos não são copiados entre os dois: o que foi feito num fica nele.

## Só para você

Num servidor com várias pessoas, o seu computador é seu. Um agente só alcança o seu computador quando trabalha para você: numa conversa sua, numa rotina sua, ou quando foi você quem pediu num canal. Se outra pessoa pede algo ao mesmo agente, ele não vê o seu computador.

O que pede aprovação no seu computador (um push, um clique arriscado) só você aprova: nem um admin, nem o dono do Tucano, nem o Telegram dele. Uma rotina do time (do canal) não alcança o computador de ninguém, e um computador emprestado não serve de gatilho de rotina ("quando aparece algo novo").

No servidor, o computador de outra pessoa aparece com o nome dela (ex.: "iMac · computador de Maria"). Cada pessoa empresta até 5 computadores; um sexto substitui, dos seus, o que está há mais tempo sem se conectar.

## O que o servidor recebe

| Ferramenta | O que faz | Como o servidor julga |
|---|---|---|
| `node_bash` | Roda um comando num terminal do seu computador | Como um comando local: ler roda sozinho; push, apagar e publicar seguem as regras de cada agente. Nunca abaixo de "escrever". |
| `node_read_file`, `node_list` | Lê e lista arquivos | **Só dentro das pastas que você empresta** |
| `node_write_file`, `node_edit_file` | Grava e edita arquivos | Só dentro das pastas emprestadas, e nunca em `.git`, `.husky`, `.envrc`, perfis do terminal ou LaunchAgents. Nunca abaixo de "escrever". |
| `node_show_file` | Mostra um arquivo do seu computador na conversa: imagem, vídeo, PDF, HTML, Markdown, CSV ou texto | Como ler um arquivo: **só dentro das pastas que você empresta** e da pasta de trabalho do nó |
| `node_screenshot` | Tira um print de uma página como o seu computador a vê (`http://localhost:5173`) e mostra na conversa | Como abrir uma página no navegador. Nunca abaixo de "escrever". A página abre numa janela à parte, sem os seus logins |
| `node_approved` | Um clique ou tecla arriscada no navegador ou num app | Julgado como ação de navegador ou de apps: "Nunca" recusa, "Faz sozinho" roda, senão pede aprovação. Nunca fica "sempre permitido". |
| `<conector>__<ferramenta>` | Os conectores ligados no seu computador (Figma desktop, Premiere…) | No mínimo a classe que você deu aqui; a marca de "alto risco" posta aqui continua ligada |

São as mesmas travas de um agente que trabalha neste computador. O terminal é um terminal de verdade: um comando alcança o que você alcança, e passa pelas mesmas regras de comando. Os pisos de classe são garantidos pelo núcleo do servidor, não só pela tela: baixar `node_bash` para "ler" no cartão do conector não faz os comandos pularem a aprovação.

## Imagens e arquivos na conversa

O que um agente faz no seu computador (a tela do simulador, um gráfico, um PDF) aparece embaixo da resposta dele, como os arquivos do computador próprio, no app, no navegador e no celular. O agente também recebe a imagem, pra conferir. Os prints do navegador (`browser_screenshot` com `show`) chegam do mesmo jeito.

- **Onde o arquivo precisa estar.** Numa pasta emprestada, ou na pasta de trabalho do nó. A pasta temporária do sistema não é emprestada, porque outros programas deixam arquivos lá. Um comando começa na pasta de trabalho, então um agente que salva `tela.png` pode mostrar `tela.png`. As ferramentas dizem isso, e mostrar algo de uma pasta temporária responde com essa instrução.
- **Tamanho.** Até 6 MB por arquivo. Um PNG ou JPEG com mais de 4,5 MB, ou com mais de 8000 pixels num lado, é reduzido antes. O que ainda for grande demais é recusado, com o tamanho dele e o limite, e o computador continua ligado.
- **O que o servidor confere.** Ele se guia pelo conteúdo do arquivo, não pelo nome nem pelo tipo que o computador disse: uma página chamada `.png` abre como texto puro. HTML abre isolado, como qualquer arquivo que um agente mostra. Um valor do Cofre sai mascarado num arquivo de texto; qualquer outro arquivo com um deles não é guardado.
- **Versões.** O app e o servidor precisam estar atualizados. Com um dos dois antigo, essas duas ferramentas não aparecem e o resto funciona como antes. Num computador que já estava emprestado, elas vêm ligadas se `node_read_file` e `node_bash` estiverem.

## Trabalho demorado, e uma cópia separada do projeto

- **Comandos que demoram.** Um agente pode deixar um build ou testes longos rodando no seu computador e encerrar a resposta. A conversa mostra o que ele está esperando, com um botão **Parar**, e o agente continua sozinho quando o comando termina. Se o seu computador cair ou o app fechar no meio, o comando segue rodando, e o servidor olha de novo quando o computador voltar. Depois de 12 horas ele é parado. Na lista do que o servidor rodou, cada olhada aparece como um comando que cita `tucano-background`.
- **Uma cópia pra cada trabalho.** Antes de mudar o código de um projeto com Git, um agente pode abrir uma cópia separada dele na pasta de trabalho do nó (`copies/`), num branch novo a partir do mais recente do repositório. A sua pasta fica como está, com o que você ainda não tinha salvo no Git. O Tucano apaga a cópia, e o branch que criou, quando tudo o que há nela já está no branch principal do repositório. Uma cópia com algo não salvo ou que ainda não entrou fica, e também uma em que um programa ainda está trabalhando. As cópias precisam do Git e, no Windows, do Git Bash.

## Pastas emprestadas

As ferramentas de arquivo só alcançam as pastas que você empresta, mais a pasta de trabalho do próprio nó. Os caminhos são resolvidos de verdade, então `..` e symlinks não escapam. Algumas pastas não podem ser emprestadas, e a tela diz qual e por quê:

- `/`, a sua pasta pessoal inteira, ou qualquer coisa fora dela
- `~/Library`, `AppData` e qualquer pasta que começa com ponto (`.ssh`, `.aws`, `.config`…)
- os dados do próprio Tucano

## O que o servidor rodou aqui

A lista **O que o servidor rodou aqui** mostra cada chamada que o servidor fez no seu computador, da mais nova para a mais antiga: hora, ferramenta, um resumo curto (comando, caminho ou argumentos, com segredos mascarados; o texto digitado aparece só como tamanho) e se deu certo. Ela fica no seu computador (`<dados do Tucano>/node/log.jsonl`, as últimas 2000 chamadas) e só você vê.

## Para não rodar duas vezes

Se os seus agentes passaram a morar no servidor, pause este computador (a tela oferece). Os agentes daqui param de responder e de rodar rotinas, e o computador continua emprestado.

## Para quem cuida do servidor

- O app liga para `<endereço do servidor>/node/link`, um fluxo contínuo como o `/events` das páginas, e responde por POST no mesmo endereço. Com Caddy não precisa de nada. Com nginx, desligue o buffer das respostas nesse caminho como no `/events` (`proxy_buffering off`), ou mande o cabeçalho `X-Accel-Buffering`, que o Tucano já manda. Ponha também `client_max_body_size 8m`: o padrão do nginx, 1 MB, recusa a maioria das imagens.
- Cada link entra com a chave de um aparelho (a que o app ganhou ao conectar o servidor). Tirar a pessoa em **Pessoas**, ou tirar a chave daquele aparelho, corta o computador dela na hora.
- O computador guarda a identidade dele em `node-device.json`, na pasta de dados do app, fora do banco: apagar ou restaurar os dados não faz dele outro computador. O arquivo só vale na máquina em que foi criado. Se a identidade se perder mesmo assim, o servidor reconhece o computador pela chave do aparelho: a mesma pessoa ligando com a mesma chave recebe o mesmo conector, com o acesso dos agentes e as regras. Se o computador que estava nele ainda responde, a chave está em dois computadores e cada um fica com o seu. O token do próprio servidor não prova nada, porque vários computadores podem usar o mesmo.
- O app nunca segue um redirecionamento: a chave e o que o computador responde só vão pro endereço que a pessoa conectou. Conectar o mesmo servidor de novo, com outro link, desliga o empréstimo até a pessoa ligar outra vez.
- O servidor não alcança o computador sozinho: só o app abre a ligação, e só para servidores em que ela está ligada.

## Limites

- As aprovações acontecem no servidor. O computador obedece ao servidor em que a pessoa ligou o empréstimo, e registra tudo o que roda.
- Todos os agentes do servidor usam a mesma identidade no computador: a mesma pasta de trabalho, o mesmo perfil do Chrome, os mesmos logins.
- Só o workspace principal do app empresta o computador.
