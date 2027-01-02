# Changelog

What changed in each version of Tucano. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org) (while in 0.x, a minor version may change things). Each section is also the release's notes on GitHub, which is what the app's "What's new" link opens.

## [Unreleased]

> **Em português:**
> - **Novo:** Tucano na tela. Aperte Ctrl+Espaço no Mac, ou Ctrl+Shift+Espaço no Windows e no Linux, em qualquer programa, e clique no que você quer perguntar ou arraste para selecionar uma área. Um agente responde ali do lado, escreve no campo que você clicou e a conversa fica na DM dele. Em Configurações › Geral você muda o atalho ou desliga. No Linux com Wayland, em vez de clicar, você seleciona uma área na foto da tela.
> - **Melhorado:** o texto que você digitou e não enviou agora continua no campo depois de fechar ou recarregar o Tucano. Imagens e arquivos anexados ainda precisam ser anexados de novo.
> - **Corrigido:** um agente com um modelo Gemini ligado por Endpoint não falha mais com o erro 400 ao usar uma ferramenta.
> - **Melhorado:** quando você pede um formato exato (só uma letra, um número, um JSON), o agente é orientado a mandar só isso.

### Added

- **Tucano on screen.** Press Ctrl+Space on a Mac, or Ctrl+Shift+Space on Windows and Linux, in any app: what is under the pointer lights up, and a click on it, or an area you drag over, is what you ask about. An agent answers in a balloon right beside it, can put a text in the field you clicked (with an undo), and the conversation stays in its DM. It sends a picture of the window or of the area and the text on screen only when you ask. Settings › General changes the shortcut or turns it off. On a Mac it asks for Accessibility and Screen Recording; on Linux with Wayland, where no app sees a click outside its own windows, you select an area on a picture of the screen. New on Windows and Linux: tell us what doesn't work in your apps.

### Changed

- **Unsent text survives closing the app.** What you typed in a conversation or thread and didn't send is kept on your computer and is back in the field after a restart or a reload. Attached pictures and files still have to be added again.
- **An exact format asked for comes first.** Agents are told to send just the letter, the number or the JSON you asked for, with no sentence around it.

### Fixed

- **Gemini on an Endpoint can use tools.** Gemini 3 and later refused the call after a tool with an error 400, because the signature they send with it wasn't sent back.

## [0.9.6] - 2027-01-01

> **Em português:**
> - **Novo:** Configurações e Conectores abrem numa janela por cima da conversa, com um menu curto e uma linha para cada coisa. Tudo o que você já tinha escolhido continua igual.
> - **Novo:** o que vale para todos os agentes fica em Configurações, e o que é de um só fica na página dele. Agora dá para trocar o modelo ou o limite mensal de todos de uma vez; quem tem uma escolha própria aparece logo embaixo e não muda.
> - **Melhorado:** para os agentes de um Tucano no servidor usarem o seu computador, é uma página só: Liberar, quem usa e quais pastas. Antes era preciso ir ao Tucano do computador e voltar.
> - **Novo:** Entrar em outro computador, em Configurações › Computador, dá um link que vale uma vez.
> - **Melhorado:** a lista de workspaces é a mesma em todo lugar, com o nome de cada um e onde ele fica, neste computador ou no servidor.
> - **Novo:** ao conectar um serviço, o Tucano pergunta na hora quem vai usar. E um agente que precisa de um serviço que ainda não está conectado pede por ele na conversa, com o botão de conectar ali mesmo.
> - **Segurança:** corrigidas 14 falhas encontradas numa auditoria. Recomendamos atualizar, principalmente num servidor ou com mais pessoas no time.
> - **Corrigido:** o link de conectar um aparelho vale mesmo uma vez só.

### Added

- **Settings in a window.** It opens over the conversation: nine pages in a short menu, one line per thing, and a page of its own behind what needs more room. The search also finds agents by name. Nothing you had chosen changes.
- **A model for the whole team.** Changing it in Settings › AI models changes every agent that follows the team. On the first start it is the model most of your agents already use, and no agent changes what it runs on.
- **Open on another computer.** Settings › Computer, on a Tucano on a server, gives one link that signs in there, good once, in a browser or pasted in the app.
- **An agent asks for a service that isn't connected yet.** A card in the conversation connects it right there. The yes counts only once it is connected, and gives the access to that agent alone. Only an admin can connect it.

### Changed

- **Connectors in the same kind of window.** One list with a search. Right after the sign-in it asks who will use the service, and what it may do is three lines: read, change, send and delete. Tool by tool is still there, folded.
- **The team's monthly limit reaches every agent that follows it.** It was only for agents created later. One with a limit of its own keeps it.
- **An agent's page is the same window.** Its model, how far it goes alone and its limit say whether they follow the team. Whoever is out of a team rule shows right under it.
- **Lending your computer to a server, on one page.** In the desktop app, Settings › Computer on the server lends it, picks its agents, folders and internet, and takes it back. The server's page only asks: the app confirms each thing in a dialog of its own, naming the server by its address. A computer that was set up again takes its agents over in one click ([docs](docs/local-node.md)).
- **One list of workspaces.** The same order wherever you are, each with its name and where it is. With more than one, the foot of the sidebar says which one is on screen.

### Security

- **Fourteen findings of an audit (#1280), each with a test.** Commands hidden behind another (`sudo`, `xargs`, `env` and others) are read for what they do; agents' page fetches can't reach this computer's network by another way of writing an address; who can see or approve what was tightened on a team, the lent computers included; and the wiki's links, `.zip` files, webhooks, Telegram pairing and the Store had gaps closed. Updating is recommended, above all on a server or with a team.

### Fixed

- **A link that connects a device works once.** Used at the same moment by two processes, it could work twice.
- **Renewing a GitHub sign-in** asked for twice at the same time no longer signs it out.
- **The limit of five lent computers** holds when several connect at once.

## [0.9.5] - 2027-01-01

> **Em português:**
> - **Corrigido:** o Gemini (Antigravity CLI) volta a responder pra quem entrou na conta há pouco tempo. O app dizia "Demorou demais pra responder" mesmo com o login feito no terminal: o login novo do Google não chegava ao agente. Vale no Mac, no Linux e no Windows.
> - **Corrigido:** o agente no Gemini trabalhava e terminava sem escrever nada quando tentava abrir um arquivo fora do alcance dele. Agora ele continua de onde parou, sem refazer o que já fez.
> - **Corrigido:** agentes que ainda estavam no Gemini 4 Argon ou no Gemini 3.8 Flash, que o Google tirou do Antigravity, seguem sozinhos no modelo que veio depois.
> - **Melhorado:** o modelo reserva agora assume também quando o login do principal cai ou o serviço dele sai do ar, e não só quando o limite acaba. O passo da resposta diz o motivo e qual modelo respondeu.
> - **Corrigido:** uma resposta não fica mais presa em "Pensando" numa tarefa cancelada, e o Parar funciona nela.
> - **Corrigido:** o agente volta a responder depois que você aprova ou recusa algo numa tarefa que já tinha terminado.
> - **Corrigido:** um clique duplo responde uma coisa só. Antes ele podia aprovar dois pedidos, ou apagar sem perguntar.
> - **Corrigido:** o arquivo alterado aparece na resposta que mexeu nele, e não na de antes.

### Added

- **The reserve model over MCP.** `get_state` shows each agent's `reserve_models`, and `create_agent` and `update_agent` take a `reserve_model`.

### Changed

- **The reserve model steps in for more than a plan's limit.** It also takes a reply when the main model is signed out, isn't installed or its service is down, as long as the reply has done and said nothing yet. The step says why, and which model answered. With no internet on this computer, the reply still waits and tries again.

### Fixed

- **Gemini, through the Antigravity CLI, for a recent sign-in.** Each reply runs in a folder of its own, and the marker newer versions of `agy` ask for wasn't taken there: the reply failed with "It took too long to answer", though the terminal was signed in. It is now, also on a Windows without Developer Mode, and a missing sign-in is called that.
- **Agents on Antigravity that worked and ended without an answer.** A built-in tool aimed at a file out of its reach, such as one on the agent's own computer, made `agy` end the turn. The reply now goes on in the same conversation, without doing anything twice.
- **Agents on models Google took out of Antigravity.** Gemini 4 Argon goes on as Gemini 4 Carbon, and Gemini 3.8 Flash as Gemini 4 Hydrogen. A model with nothing to go on with is named in the error.
- **A reply stuck in "Thinking" in a thread whose request was cancelled.** It runs as any other, and Stop clears one that was already stuck.
- **An approval decided in a thread whose request had already ended.** The agent goes on with your answer instead of staying silent.
- **A double click answers one thing.** The second click used to land on what took the first one's place: another request to approve, or the "are you sure?" itself.
- **A changed file shows in the reply that wrote it.** With replies close together, it could show under the one before, which had only read.

## [0.9.4] - 2026-12-31

> **Em português:**
> - **Corrigido:** no Mac, o agente entra em sites que pedem "Confirme que é humano" no meio do login, como o ERP da Olist. Quando o site recusa o navegador sem janela, o Tucano abre a página numa janela de verdade, por trás das suas e sem tirar o foco do que você está fazendo. Vale também no Windows e no Linux.
> - **Corrigido:** o Tucano dizia ao agente que a caixinha do Cloudflare tinha passado quando ela só tinha sumido por dois segundos, e ele travava no login sem saber por quê.
> - **Corrigido:** o agente clica em botões que o site desenha como uma caixa comum, como o seletor de loja do Gestão Click. Antes ele via na tela e não conseguia clicar. O que ainda assim não entra na lista, como um mapa, ele clica pelo ponto do print; quando a página não diz o que há ali, ou o clique compra, envia ou apaga, ele pede antes.
> - **Corrigido:** o login que você faz ao assumir o navegador continua valendo quando você devolve ao agente, também nos sites que só guardam a sessão até o navegador fechar.
> - **Corrigido:** quando algo de fora inicia uma rotina, como um aviso do GitHub, o agente recebe o conteúdo quase sempre inteiro. Se ainda assim faltar um pedaço, ele fica sabendo, em vez de responder como se tivesse lido tudo.
> - **Novo:** na conversa, uma linha mostra onde o dia muda: Hoje, Ontem ou a data.
> - **Melhorado:** ligados a um Tucano num servidor, os apps de iPhone e Android abrem bem mais rápido, principalmente no 3G e no 4G: baixam menos de um terço do que baixavam.
> - **Corrigido:** os números de 1 a 5 de uma pesquisa ficam no meio dos botões, e não encostados à esquerda.
> - **Corrigido:** num servidor (o Tucano Pro também), conectar Gmail, Agenda, Drive, Docs ou Sheets parava no Google com "Erro 400: redirect_uri_mismatch". O passo a passo pedia o tipo errado de cliente: agora pede o certo e mostra o endereço pra copiar. Se você já criou o cliente do jeito antigo, ele também funciona: depois de permitir, copie o endereço em que a página terminou e cole no Tucano.

### Added

- **Where the day turns in a conversation.** A thin line over the first message of each day says Today, Yesterday or the date, in channels, DMs and threads.
- **Your Tucanos, on tucano.sh.** On a Tucano we host with sign-in by email, tucano.sh/entrar opened by itself lists every Tucano your email is in, with your role and how many people it has. tucano.sh keeps no team's list: it asks each Tucano when you open the page, so one you left is gone from it at once.

### Changed

- **The phone apps open faster on a server.** The server now compresses what it sends them, as it did for browsers: less than a third of the bytes on an account like a real one. The apps already installed gain from it as they are. `TUCANO_PHONE_GZIP=0` turns it off ([docs](docs/server.md)).

### Fixed

- **A captcha inside a login form, on a Mac.** A Cloudflare box that refuses a browser with no window now has the page opened again in a real one, as a page that is only the check already did; many sites then show no box. On a Mac no window ever opened by itself, because it took the focus: it now starts behind the others and never comes to the front. The agent is told the page is a new one, to fill it in again.
- **An agent clicks what a page draws as a button without saying so.** Many systems make theirs from a plain box a script listens to: the agent saw it in the screenshot and had no way to press it. Those are on its list now, by the hand the cursor turns into over them, after the page's own controls and never in their place. For what no list can have (a map, a drawing, a frame), `browser_click` takes a point of the last screenshot. The click is judged by the page's words under it, never the agent's: with none there, or one that buys, sends or deletes, it asks first, and once approved it only goes ahead if the same thing is still there. A captcha still has its own tool and permission.
- **A Cloudflare box that goes away while it thinks is not taken for passed.** Refused, it comes back unticked some two seconds later.
- **A login survives the browser being handed back.** Sessions a site ends when the browser closes were lost each time the app started Chrome again: taking over, handing back, a window for a site, closing for idling. They now go along, in memory only. Closing the agent's browser still ends them. A window a site needed stays open, out of sight, when it is handed back.
- **The numbers of a panel's 1 to 5 rating** are in the middle of their buttons, not at the left edge.
- **Google's connectors on a server with its https address.** Signing in ended on Google's "Error 400: redirect_uri_mismatch": the steps asked for a Desktop app client, which takes no address but the computer's own. On such a server they now ask for a Web application client and give the address to add, with a button to copy it. A Desktop app client already made works too: the person pastes the address the page ended on. A client that takes neither is told which address to add, instead of being sent to Google's error page.
- **A long event that starts a routine.** What came from outside was cut at 6,000 characters and nobody was told, so the agent could answer without the comment that mattered. The limit is now 16,000, a GitHub call arrives without its API addresses, and when something is still missing the agent is told how much, to fetch it or say so.
- **A device you signed out can sign in again.** On a Tucano with sign-in by email, opening it there said "You no longer have access", with no way back. It now asks for your email.

## [0.9.3] - 2026-12-30

> **Em português:**
> - **Corrigido:** o Cursor virou Grok Build, e quem migrou aparecia como "não conectado" no Tucano, por mais que entrasse de novo. Agora ele é reconhecido, e os seus agentes seguem com os mesmos modelos.
> - **Novo:** quando algo muda (o produto chegou, o problema foi resolvido, o preço baixou), o agente lembra de quem tinha ficado sem resposta e traz a mensagem pronta. Você envia, muda o texto ou deixa pra depois: nada vai sem o seu sim.
> - **Novo:** os agentes passam por captcha. O agente espera o teste passar, marca a caixinha uma vez e, se sobrar um enigma, pede pra resolver os captchas daquele site; no Sem travas, resolve sem pedir. Depois de 3 respostas erradas, ele chama você. Nada vai pra um serviço de resolver captcha, e alguns sites continuam recusando o navegador.
> - **Novo:** num servidor, você arrasta na página do navegador do agente, também pelos apps de celular: antes só dava pra clicar, e um captcha de deslizar era impossível.
> - **Melhorado:** num servidor, o navegador dos agentes é uma janela de verdade e abre os sites no idioma do seu workspace, então menos sites desconfiam dele. A verificação do Cloudflare é reconhecida em qualquer idioma: antes, só em inglês.
> - **Novo:** deixe o seu Tucano no servidor usar a internet do seu computador, em Configurações › Servidores. Muitos sites recusam o endereço de um servidor: Reddit, Instagram, OLX, Mercado Livre e YouTube, por exemplo. Com o app aberto, o agente abre os sites pelo seu computador, só nos seus pedidos, sem alcançar a rede da sua casa. O navegador e os logins continuam no servidor.
> - **Novo:** se você contrata um proxy, cole o endereço em Configurações › Agentes › Navegador. O app testa antes de salvar e usa só quando um site recusar, ou sempre.
> - **Novo:** painéis dentro do app. De vez em quando, no máximo uma vez por dia, quem faz o Tucano pode avisar de uma novidade ou fazer uma pergunta, sem precisar de atualização. O app decide sozinho se o painel serve pra você, sem mandar nada, e dá pra desligar em Configurações › Pesquisas e avisos.
> - **Mudou:** se você deixou ligado "Ajudar a melhorar o Tucano", agora vai também o caminho que você faz no app: os botões que usa, em ordem, o nome dos modelos de IA e o tipo do computador. O que você escreve, os nomes que você dá e os arquivos continuam sem ir. Para desligar: Configurações › Geral.
> - **Corrigido:** no Mac, com a barra lateral escondida, o botão que traz ela de volta não funcionava em Conhecimento, Operação, Loja e Configurações.
> - **Corrigido:** quando uma tela não carrega, o app continua aberto, com a barra lateral e um botão de recarregar. Antes, a janela ficava em branco.
> - **Corrigido:** ao arquivar ou apagar um agente, a pergunta usa o nome que ele tem, e não o que está no campo sem salvar.

### Added

- **Going back to who left without.** Someone hears "we're out of it", and days later it arrives. An agent now notices who would get a better answer today and brings the message written, with what changed and who was waiting. Send it, change the text or say not now: nothing goes without a yes. It follows the switch and the limits of agents writing first, reads no conversation from before the update, and never takes a text from outside the team as news.
- **Agents get past captchas.** `browser_captcha` waits for a check to pass, ticks its box once and, when a puzzle is left (reCAPTCHA, hCaptcha, a slider), gives the agent a picture of it to answer. A puzzle asks first, site by site, on an approval card that can allow it for good; an agent with No guardrails doesn't ask. One that goes on asking after right answers is answered on, up to 16 times, and a box that comes back unticked is ticked again. Three wrong answers hand it to the person. When a solved one expires before the person approves the click that follows, it is solved again and the app makes that click, with no second question; a form that changed meanwhile asks again. Presses land on the captcha or nowhere, and nothing goes to a solving service.
- **Dragging in an agent's browser on a server.** Taken over, its picture takes a press, its moves and its release, on the web and in the phone apps: a slider can be solved by hand.
- **A real window on a server.** Where Xvfb is installed (the Docker image has it), the agents' browsers are windows from the start, on a screen in memory with a password of its own, and ask for pages in the workspace's language. With no window, Chrome told sites of a screen smaller than itself and of no mouse, and captchas got harder for it. It costs about 70 MB more for each agent browsing.
- **A server's agents can use your computer's internet.** Many sites refuse a data center's address. With **Use this computer's internet** on (Settings › Servers), every site opens through your computer while the app is open, and through the server while it isn't. The browser and its sign-ins stay on the server, the bytes stay encrypted end to end, and only public addresses on ports 80 and 443 are reached, never your own network. It works without lending the computer, and only for agents working for you ([docs](docs/local-node.md)).
- **Your own proxy for the agents' browsers.** HTTP, HTTPS or SOCKS5, with or without a password, in Settings › Agents › Browser. Tried before it is saved; used only on the sites that refuse, or always. When it fails, the page doesn't open another way.
- **Panels in the app.** A notice, an invitation or a short form from the people who make Tucano, with no update: one a day at most, only in a quiet moment, and only to the owner. The list is the same for everyone and is matched on your computer, so nothing about you is sent unless you answer; an email you leave is stored apart from the answers. Off in Settings › Surveys and notices ([docs](docs/panels.md)).

### Changed

- **The usage data tells the path.** With "Help improve Tucano" on, it also tells each control used, in order and by its name in the code, the visit it was in, whether a new agent got to its first reply, the kind of computer, and the model's name, less whatever isn't from a published one. That includes whoever already had it on: nobody is asked again, and it can be turned off in Settings › General ([docs](docs/telemetry.md)).

### Fixed

- **Cursor after it became Grok Build.** Whoever moved showed as not signed in, however many times they signed in, and replies failed. The new CLI is now recognized, also when it changes with the app open, and Cursor agents keep the models they had. On it they run with Grok's limits: Cursor's own no longer held there, and an agent could create a file outside what Tucano allows. When only the list of models fails, Settings says so instead of "not signed in".
- **The button that brings the sidebar back on a Mac.** With the sidebar hidden, it did nothing in Knowledge, Operations, Store and Settings: the window took the click as a drag.
- **A screen that doesn't load no longer takes the app down.** The sidebar stays, and in the screen's place there is a message with a button to reload.
- **Archiving or deleting an agent asks by the name it has.** The question used what was in the name field, even when it wasn't saved; with the field empty, deleting for good asked for no name.
- **The order of what people do in the usage data.** Everything a window saw in ten seconds took the same time as it was handed over; now each has the time it happened.
- **Cloudflare's check in any language.** The page of the check was recognized by its English words, so a browser in Portuguese never got the window that passes it. It now goes by the script that runs it.

## [0.9.2] - 2026-12-28

> **Em português:**
> - **Novo:** um trabalho mais longo agora aparece num cartão só na conversa: quem está nele, o que cada agente está fazendo e há quanto tempo. Clique pra abrir ao lado as etapas, os arquivos que mudaram, com o antes e o depois de cada linha, e as imagens. No fim, o cartão vira o resultado, com o que ficou pronto e como foi feito. Uma pergunta rápida continua uma linha, como sempre.
> - **Novo:** peça mudanças apontando. Clique num ponto da imagem ou numa linha do código, escreva o que quer ali, junte quantos pedidos quiser e envie tudo numa mensagem. A versão anterior da imagem fica guardada, e dá pra comparar as duas.
> - **Novo:** peça várias coisas de uma vez e acompanhe cada uma. Peça quatro vídeos a quem lidera o time e o cartão mostra os quatro, um por linha: quem está em cada um, o que já ficou pronto (pesquisa, roteiro, capa) e quantos faltam. Clique num deles pra ler só o que foi feito pra ele.
> - **Melhorado:** coisas diferentes pedidas ao mesmo agente andam ao mesmo tempo, em vez de uma por vez, e cada uma segue pra próxima parte assim que a dela volta, sem esperar as outras.
> - **Corrigido:** com vários pedidos na mesma thread, um agente podia fazer o trabalho de outro pedido no lugar do seu. Agora cada um lê só o que é dele.
> - **Corrigido:** num canal, quem responde a um líder era chamado de novo por fora quando o líder já ia passar a parte dele, e o trabalho saía em dobro.
> - **Corrigido:** temas mandados em mensagens seguidas, ou um em cada thread, não se misturam mais nem saem em dobro: cada resposta faz só o que a mensagem dela pede.
> - **Melhorado:** falou de um dos trabalhos no meio do caminho ("no do avião, capa em preto e branco")? O recado vai pra aquele trabalho e vale pro que falta, sem parar os outros.
> - **Novo:** com a próxima atualização dos apps de iPhone e Android, eles mostram o mesmo cartão, com uma linha por coisa pedida e o que foi feito em cada uma a um toque.
> - **Novo:** quando um agente pergunta qual imagem você prefere, elas aparecem lado a lado no cartão pra escolher.
> - **Melhorado:** o que você escreve no meio de um trabalho dividido chega também aos colegas que estão com uma parte dele.
> - **Novo:** um agente não fica mais preso esperando um trabalho demorado, como os testes de um projeto ou o GitHub conferir uma mudança. Ele deixa rodando, encerra a resposta e continua sozinho quando termina. Enquanto isso, a conversa mostra o que ele está esperando e há quanto tempo, com um botão Parar, e o trabalho não aparece como terminado.
> - **Novo:** antes de mudar o código de um projeto com Git no seu computador, o agente pode abrir uma cópia separada só pra aquele trabalho. A sua pasta fica como está, e dois trabalhos no mesmo projeto não se atropelam. O Tucano apaga a cópia sozinho quando o trabalho entra no repositório ou o PR é fechado. Uma cópia parada há 3 dias perde só o que estava instalado nela, e aos 5 dias o agente pergunta se pode jogar fora o que só existe ali.
> - **Novo:** o 1Password Environments entra na loja de conectores, em Desenvolvimento: o agente vê os nomes dos segredos dos seus Environments, sem nunca ver os valores. Precisa do app do 1Password no computador que roda o conector; escritas e montagens locais de .env começam desligadas.
> - **Novo:** arquive várias skills de uma vez, em Conhecimento › Skills: marque as que não quer mais e confirme uma vez só. Dá pra reativar cada uma depois.
> - **Novo:** o Monid entra na loja de conectores, em Pesquisa: dados e endpoints de pesquisa do TikTok, YouTube e Reddit. Ele é um gateway pago: algumas consultas gastam saldo da sua carteira pré-paga no Monid, e o aviso aparece antes de conectar.
> - **Melhorado:** quando você escreve no meio de um trabalho, na conversa direta com o agente, a resposta já sabe o que está em andamento. Se a mensagem é sobre aquele trabalho, ela chega até ele. Se é outro assunto, ele responde ao lado, sem parar o trabalho.
> - **Melhorado:** um agente num endpoint próprio, com muitos conectores, não manda mais todas as ferramentas em cada chamada ao modelo. As que ele não usou nos últimos dias ficam atrás de uma busca: cada chamada fica bem menor, e a primeira vez que ele usa uma delas numa resposta custa uma chamada a mais.
> - **Melhorado:** quem ligou "Ajudar a melhorar o Tucano" passa a mandar também o uso das telas novas: se o cartão do trabalho foi aberto, quais botões dele e quantos pedidos de mudança saíram, sempre em números. O que está escrito, os nomes dos arquivos e o código nunca vão.
> - **Corrigido:** num endpoint próprio, uma ferramenta que demorava mais de um minuto era dada como falha, mesmo continuando a rodar, e o agente podia tentar de novo. Agora ele espera até 15 minutos.
> - **Melhorado:** quando uma resposta cai por uma falha passageira e tenta de novo sozinha, o agente sabe o que já tinha feito, pra não fazer duas vezes. E num endpoint próprio, a recusa por limite de uso é tentada de novo com o app em qualquer idioma.
> - **Corrigido:** planilhas do Excel com texto formatado, link, fórmula com erro, hora ou data são lidas certo pelos agentes. Uma data podia sair com um dia a menos. Planilhas com mais de 100 mil linhas não falham mais.
> - **Corrigido:** um emoji cortado ao meio num texto longo podia travar todas as respostas de um agente no Codex.
> - **Corrigido:** o Tucano no navegador não fica mais preso na tela de abertura quando a conexão cai na hora errada, nem usa um arquivo antigo depois que o servidor é atualizado.
> - **Corrigido:** uma rotina de uma vez só, que já rodou, pode ser ligada de novo com outra data.
> - **Corrigido:** no Safari, a foto de perfil ou do workspace não é mais recusada por ser grande demais; no celular, o nome da conversa aparece inteiro quando há espaço; e um conector não perde mais todas as ferramentas por causa do nome de uma delas.
> - **Corrigido:** uma trava breve na pasta não impede mais a pasta antiga de dados de mudar de lugar. Quando o rename falha com EPERM, EACCES ou EBUSY, ele tenta de novo por um instante antes de desistir.

### Added

- **One card for a longer piece of work.** When a request takes several agents, leaves something running or takes a while, one card in the conversation follows it: who is on it, what each one is doing and for how long. It opens a panel beside the conversation with the stages and the real time of each (every step an agent takes carries the stage it is in, `_stage`, so none can be left behind), the files that changed, line by line, and the pictures. Once over, the card becomes the result, with a way back into how it was done. A quick reply stays the line it always was. Files come from Git in a work copy and from the file tools anywhere else, and only whoever asked and admins can open them.
- **Follow several things asked at once.** Ask whoever leads a team for four videos and the card has a line for each: who is on it, which of its parts are ready (research, script, cover) and how many are done. A line opens what was made for that one alone, part by part, with the others a step away. The agent that splits the work names both on each request (`subject` and `piece`, on `delegate`), and how each stands is read off the replies.
- **The same card on the phone.** With their next update, the iPhone and Android apps show the things asked on one card under your message: a line each, who is on it and which parts are ready. A tap opens what was made, part by part, pictures and videos first. The requests between agents no longer fill the conversation or the thread; "See backstage" shows them.
- **Point at what to change.** Click a spot on a picture or a line of code, write what you want there, gather as many as you like and send them in one message; a click never sends anything. A picture done again keeps its earlier versions, side by side when you want to compare.
- **Choose between pictures.** A question whose options are pictures shows them side by side.
- **Long work without holding the conversation.** An agent can leave a command running (`background` on its terminal and on a lent computer's) and end its reply. A line under the reply says what it waits for and for how long, with Stop. When the command ends, the agent gets the turn again in the same place, with the end of the output, and goes on. It works across an app that closes and a computer that drops, for up to 12 hours. Until then the work isn't counted as finished: not in the sidebar, on the Board, in notifications, or for whoever handed it over.
- **A separate copy for each piece of work.** Before changing a Git project on your computer, an agent can open a copy of its own (`work_copy`): a Git worktree on a new branch off the latest in the repository. Your folder keeps what you have open and uncommitted, and the agent is told what it left out. Tucano deletes the copy once everything in it is in the main branch, also when a pull request was merged as one commit, or once its pull request is closed. A copy nobody touched for 3 days loses what was installed in it (`node_modules` and the like), and after 5 it goes if the server has all of it. When part of it exists only there, the agent asks once whether it can be thrown away, and nothing goes without a yes.
- **1Password Environments in the connector store.** Runs the 1Password desktop app's MCP server on the machine running the connector, in Development. The agent can list Environments and secret names (never values) after authorizing in 1Password; writes and local .env mounts start off until turned on.
- **Archive several skills at once.** In Knowledge › Skills, an owner or admin ticks the ones to go, or all of them and unticks the ones to keep, and confirms once. Any that was refused stays ticked, and each can be brought back from Archived.
- **Monid in the connector store.** TikTok, YouTube and Reddit data and research endpoints, in Research. It signs in through the browser with OAuth. Monid is a paid gateway: some queries cost money from your prepaid Monid wallet, and the store says so before connecting.

### Changed

- **Different things asked of the same agent run side by side.** Several requests made in one thread to the same agent used to wait for each other, even when it was asked for them "in parallel". Different things now run side by side, and each goes on to its next part as soon as the one before is back, without waiting for the others. Two requests on the same thing still go in order. A reply may hand on up to 10 requests (it was 5), with 24 open per agent (it was 12).
- **One row per request over the message field.** The list of what is under way there had a row for each reply an agent gave on the way; it has one for each thing you asked.
- **A word about one of several works goes to that one.** Write "on the plane's, make the cover black and white" while four videos are being made and it is kept in that work's thread, where whoever goes on with it reads it. The agent used to answer beside it and ask the team for the same things again. A part already being done in work under way isn't asked for twice.
- **A new piece of work goes to whoever leads.** The channel's router now knows who leads whom, and picks the lead for new work instead of one of their team.
- **A folder for each thing.** An agent with a computer that does several things at once keeps the files of each in a folder of its own: four videos saved as `video.mp4` no longer overwrite each other. In the panel, what was made shows before what was said of it.
- **Fewer questions in the middle.** An agent that splits work goes on with a sensible choice and says which it made, and asks only what it can't go on without.
- **What you write halfway reaches everyone on it.** When the work was handed on in parts, the colleagues still on theirs read your message at their next step. If one ends before reading it, the agent that asked is told.
- **Claude Code may split a big job on its own.** Agents on Claude Code can use its subagents when it judges they're worth it. Nothing changes on the screen: it's the same reply, with the same access, approvals and Stop, and all of it counts in the receipt.
- **Writing in the middle of a direct message's work.** The reply to your second message now knows what the first is doing and what was left running. If you wrote about that work, it passes your words on to it instead of starting over; if not, it answers beside it.
- **Usage data covers the new screens.** For whoever turned on "Help improve Tucano": whether the card of a longer piece of work is opened, what is pressed in it, how long its panel stays open, how many notes go in one change request, and how big each piece of work was, in counts. Never what was written, a file's name or a line of code. The whole list is in [docs/telemetry.md](docs/telemetry.md).
- **Smaller calls on your own endpoint.** An agent on an endpoint sent every connector tool, schema and all, with every model call. When that adds up to more than about 6k tokens, the connector tools it hasn't used lately now wait behind a search, as they already do on Claude Code: with 217 tools from public MCP servers the first call goes from about 82k tokens to 8k. Using one of them costs one more call for the search. Calls still go through the same approvals.
- **An automatic retry knows what already ran.** When a reply fails on something that passes and tries again by itself, it keeps the steps it had done and the model is told not to do them again, and to check any that failed.

### Fixed

- **A request left without its title.** The model that names a request sometimes did the work instead of naming it, when the request was a list of things to do. A title that listed the things asked was also thrown away for its length. The card then showed the request's own words, cut.
- **An agent did another request's work.** With several requests in one thread, each reply was told that "the message above" was its request, and the last one there was someone else's: a research on one subject came back about another, and had to be asked again. Each reply now reads its own request, and what was already delivered for the same thing.
- **Messages in a row got each other's work.** A reply that started after you had already written the next message read that one too, and did it: of four subjects sent one after the other, one was researched three times and another by nobody. Each reply now answers its own message and knows the ones before it are taken. A colleague at work on the first is no longer told of the second as if it changed theirs.
- **The same work twice from a thread.** What you wrote in a thread while its first message was still being picked up started a second reply beside the first. It now goes into that one.
- **The turn passed on with the wrong subject.** An agent called in by another's reply went by the last message of the channel, which could be about something else.
- **"Stopped" on work that was finished.** One request called off along the way marked the whole piece of work as stopped.
- **An earlier batch told as still under way.** Asked for more once the first things were done, a lead could say those were still to come: it now sees what is over.
- **The iPhone stays at the end of the conversation.** What grows by more than a line at the end, like a card, no longer ends up under the message field.
- **A team was called twice for one message.** In a channel, picking whoever leads and also the agents that answer to them had the team do the work next to what the lead handed them. Now the lead is called alone, and an agent already handed its part isn't called again.
- **Long tools on your own endpoint.** A tool that took more than a minute was reported to the model as failed while it was still running, so the agent could run it again. It is now waited for up to 15 minutes, as on Claude Code and Codex, and stopping the reply no longer waits for the tool to finish.
- **A rate-limited endpoint is tried again in any language.** With the app in Portuguese or Turkish, a 429 or a 5xx from your own endpoint wasn't recognized as something that passes: the reply failed instead of waiting, or going to the reserve model.
- **Spreadsheet cells read as what they show.** Formatted text, links, errors and some formulas in an `.xlsx` came out as `[object Object]`, a date could read as the day before, and a time alone as a date. Sheets with well over 100,000 rows no longer fail, and formulas saved without a result are pointed out instead of read as empty.
- **Half of an emoji no longer blocks an agent.** A long text cut in the middle of an emoji made Codex, and some endpoints, refuse or never answer the whole message.
- **A page that stayed on the opening screen.** When only the answer to its first request was lost, the page never opened. It now opens as soon as the state arrives.
- **The browser runs the version the server does.** A proxy could keep the script that connects the page to the server, so a new page ran with the old one for a while after an update.
- **A one-off routine can run again.** Given a new date after it ran, it can be turned on, and shows in the week.
- **Photos picked in Safari.** A profile or workspace photo could be refused for being too long. It is now saved as a JPEG when needed.
- **A conversation's name isn't cut with room beside it.** On a phone or in a narrow window, it takes the whole line when nothing is next to it.
- **A connector with a tool named `constructor`.** It stayed in error, with none of its tools. They all show now.
- **A brief folder lock no longer stops the old data folder from moving.** When the rename of the folder fails with EPERM, EACCES or EBUSY, it retries for a moment before giving up.

## [0.9.1] - 2026-12-26

> **Em português:**
> - **Novo:** quando um agente termina um trabalho, ele entrega com a prova: uma imagem, o antes e depois, ou o que conferiu e o que deu. O app só aceita como prova algo que aconteceu de verdade naquele trabalho. Se ele não conferiu, o cartão diz, e por quê. O aviso agora conta o que ficou pronto e o que falta você fazer, e a barra lateral mostra "terminou" até você abrir a conversa.
> - **Novo:** num Tucano em servidor, escolha onde cada agente trabalha: no seu computador primeiro, só nele ou no servidor. Se o seu computador não estiver conectado, o agente continua pelo servidor e avisa logo o que não vai dar pra fazer ou testar. Fica na página do agente, em Ferramentas › Onde trabalha. Quem já usava um computador emprestado continua como estava até você mudar.
> - **Novo:** um agente que trabalha no seu computador, a partir de um servidor, agora mostra na conversa o que fez lá: a tela do simulador, um gráfico, um PDF, uma página que só abre no seu computador. Aparece embaixo da resposta, também no celular. O app e o servidor precisam estar atualizados.
> - **Novo:** os agentes entram em grupos do WhatsApp, nos números ligados por QR code. Você escolhe grupo por grupo, na página do agente ou em Configurações › Celular. O agente responde quando alguém marca o número com @, responde a uma mensagem dele ou escreve o nome dele; se preferir, a cada mensagem. "Todas as conversas" continua sem incluir grupos.
> - **Mais rápido:** com o Codex instalado, o Tucano inteiro parava por uns 2 segundos antes de cada resposta de um agente no Codex, e por uns 4 ao abrir, mesmo sem nenhum agente usando o Codex. Agora não para, e usa bem menos memória. Quem instalou o Codex pelo npm não tinha esse problema.
> - **Mais rápido:** o Tucano gasta menos do seu computador: respostas longas aparecem com menos esforço, abrir uma conversa só pra ler não inicia mais o Claude Code, e o Quadro e o modo Leve ficaram mais leves. Workspaces grandes e servidores abrem antes.
> - **Melhorado:** o agente não perde mais o fio quando você aperta **Parar**, quando manda o primeiro print ou arquivo da conversa, ou quando volta depois de uma hora. Antes, a resposta seguinte só via o que tinha sido escrito na conversa: o que ele tinha lido e feito se perdia, e ele lia tudo de novo. Parar guarda o fio no Claude Code e no Codex; depois de uma hora, uma conversa muito longa ainda recomeça do resumo.
> - **Corrigido:** quando um conector para no meio de uma resposta, o agente fica sabendo na hora, em vez de esperar até 2 minutos. E um conector com defeito não fica mais reiniciando sem parar.
> - **Corrigido:** na página do agente, a janela de adicionar contato do WhatsApp abria dentro do bloco, cortada, e o menu de como ele responde sumia perto do fim da tela.
> - **Corrigido:** um agente que editava um arquivo com mais de 200 mil caracteres apagava o que vinha depois disso e dizia que tinha editado. Agora ele edita o arquivo inteiro. O que ele não consegue mudar sem estragar (mais de 10 MB, ou um texto que não é UTF-8) ele recusa, e diz por quê.
> - **Corrigido:** o seu computador emprestado a um servidor continua sendo o mesmo depois que os dados do app são apagados ou trocados. Antes ele aparecia de novo com o mesmo nome, e os agentes diziam que estava desligado, com ele ligado. Se você já tem repetidos, Conectores mostra qual está conectado agora e quando cada um foi visto por último, e o agente diz qual falta liberar.

### Added

- **Agents in WhatsApp groups.** On a number linked by QR code, give an agent a group the way you give it a contact, on the agent's page or in Settings › Phone. By default it answers only when called: someone mentions the number with @, replies to a message the agent sent, or writes the agent's name (you can do that from your own phone too). It then gets the group's latest messages, each with who wrote it, and answers quoting the message it is answering. Each group can also be set to answer at every message. "Every conversation" still leaves groups out, and of a group no agent was given only the name and the time of its last message are kept.
- **Pictures and files from a lent computer, in the conversation.** An agent on a server that works on your computer can now show what it made there: a file from a lent folder or its working folder (`node_show_file`), or a page as your computer sees it, `localhost` included (`node_screenshot`). It appears under the reply like any other file, and the agent gets the picture back to check it. The browser's screenshots there arrive too. Files go up to 6 MB, and a bigger PNG or JPEG is made smaller first. The server goes by a file's content, not its name. An answer too big to send now says so at once, instead of leaving the agent waiting. Both the app and the server need this version.
- **Your computer first, the server as backup.** On a server, an agent that has both the server's computer and one you lent it now has a choice on its page (Tools › Where it works): your computer first, only your computer, the server, or it picks. At the start of each reply Tucano tells the agent whether your computer is connected and what the server can't do (your screen, sign-ins and files, an iPhone simulator), so it goes on from the server and says what is left out, or stops if you chose only yours. If the computer drops in the middle, the call that fails says how to go on. On a team it is always the computer of whoever asked. Agents that already had a lent computer keep picking for themselves; one given its first starts on your computer first.
- **Results come with proof.** When an agent changes or makes something, it hands it over in a card with what shows it works: a picture, the before and after, or the check it ran and what came out. The proof has to be something the app saw happen in that work, a picture it showed or a step that ran, and a click shows the step's output. What wasn't checked says so, with why, and is never green. A card can also say the work stopped halfway and what is left for you, and open a page or a pull request. The reply's other pictures fold into one line. Notifications say what is ready and what is left, and a click goes to the reply. In the sidebar, an agent that finished while you were away says so until you open its conversation. Routines and work handed to another agent can end in a card too.

### Changed

- **Tucano no longer stops because of Codex.** It read the whole Codex program, almost 300 MB, as text before every reply from an agent on Codex and at each check of the harnesses: when the app opens, in the introduction and while a sign-in is waited for. All of Tucano stood still meanwhile, about two seconds a reply and four at the start on a recent Mac, more on an older computer. Now it reads the first 4 KB. Codex installed with npm was never slow. (#1094)
- **Reading a conversation starts nothing.** Opening one started its Claude Code process again, for a message that most often doesn't come. The first thing you write starts it now. (#1102)
- **Long replies draw with less work.** While the words arrive, only the end of the reply that is still open is read again, not all of it, and the server no longer reads the whole reply for each piece of it. The line of an agent at work no longer paints a light nobody saw. (#1074, #1092, #1093)
- **The Board and Leve do less.** An open Board leaves its cards alone while agents only take steps, and Leve's Home asks for its numbers once instead of fifty times. (#1095, #1097, #1098)
- **Big workspaces and servers open sooner and answer sooner.** The server's start, a person's opening, each message and the checks made by the clock read only what they use. (#1076, #1079, #1080, #1081, #1089, #1090)
- **Agents keep what they read and did after a Stop, a first attachment or a break.** The next reply used to start over from the words of the conversation alone, without the files it had opened or the commands it had run. Stop now asks Claude Code and Codex to end the turn instead of ending their session, and if a call was under way the agent is told it may have happened, so it isn't done twice. The tools to look at an attachment again are there from the first reply, so the first screenshot no longer changes the agent's list of tools and ends its session. And a session no bigger than 60,000 tokens goes on for up to 7 days, instead of 55 minutes; a bigger one still starts over from the summary, since resuming it would cost more.

### Fixed

- **A connector that stops is told at once.** A reply waited up to two minutes for a connector that had died in the middle of a call. It hears about it right away now, and a connector that keeps ending is no longer started again and again. (#1105)
- **The window to add a WhatsApp contact opens over the whole page again.** On an agent's page it opened inside the block it came from, cut by the end of the screen. The menu to choose how an agent answers also opened off the screen when it was near the bottom.
- **Editing a long file no longer cuts it.** `edit_file` wrote back what `read_file` shows the model, which stops at 200,000 characters: the rest of the file was lost, and the agent was told the edit went fine. It now edits the file as it is on disk, on this computer, on a connected one and in the Linux computer. A file it would spoil (over 10 MB, or text that isn't UTF-8) is refused and left as it was.
- **A lent computer stays the same computer when its app loses its data.** Its id lived in the app's database: once that was deleted or replaced, the server made a second connector with the same name, and the agents kept their access to the first, which never connected again. The id now has a file of its own, and the server also knows the computer by its device's key, so it gets its connector back with the agents' access and the rules. Repeated ones from before aren't merged, since nothing proves they are the same: Connectors says which is connected now and when each was last seen, and an agent says "not connected" instead of "off", and which computer to give it access to. People who don't own the server now see their own computer in Connectors too.

## [0.9.0] - 2026-12-24

> **Em português:**
> - **Novo:** o Tucano tem 8 temas: Mata, Praia, Ipê, Sertão, Serra, Cidade, Olinda e Papel. Cada um tem um lado claro, um escuro e uma paisagem no alto da barra lateral. Na primeira vez que você abre esta versão, uma janela deixa experimentar todos. Depois, mude quando quiser em Configurações › Você › Aparência.
> - **Novo:** o agente fala com você primeiro quando um prazo que você deu chega, uma pergunta dele fica parada por mais de um dia ou uma rotina sua vive falhando. São no máximo 3 mensagens por dia, das 9h às 19h. Para desligar: Configurações › Você › Notificações.
> - **Novo:** edite a sua última mensagem pelo lápis, e o agente responde de novo. A versão anterior fica guardada nas setas "1/2". O que ele já tinha feito, como enviar um e-mail, continua feito, e ele fica sabendo para não repetir.
> - **Novo:** no "…" de uma mensagem, dá para apagar, com a thread inteira e os arquivos dela, ou arquivar uma thread resolvida. A arquivada vira uma linha e volta sozinha quando alguém escreve nela.
> - **Novo:** edite um conector adicionado à mão sem remover e adicionar de novo, e traga várias skills e servidores MCP do Claude Code e do Codex de uma vez.
> - **Novo:** por agente, as skills que ele propõe podem entrar sozinhas, com aviso e Desfazer. Se ele leu algo de fora antes, ainda espera o seu ok.
> - **Mudou:** um agente **Sem travas** não pergunta mais nada. A proteção "depois de ler algo de fora, pedir antes" fazia ele pedir em quase tudo; agora ela vem desligada nesse nível, inclusive nos agentes que já estavam nele. Continua pedindo só o que você marcou pra pedir (alto risco, uma regra sua). Pra ter a proteção de volta, ligue na página do agente, em Autonomia. Num time, isso vale quando quem pede é quem cuida do agente, quem cobre essa pessoa ou um admin: num pedido de outra pessoa, o que é sensível continua esperando o ok de quem cuida.
> - **Melhorado:** os agentes em feltro agora são de pelúcia, de pelo comprido, no rosto padrão e nos 22 personagens. Eles notam o mouse, pulam quando você clica e vestem o gorro de Natal na cabeça. Quem usava feltro ou o acabamento Felpudo, que saiu, muda sozinho.
> - **Melhorado:** a barra lateral foi refeita: o papel de cada agente fica sempre à vista, os rostos são maiores e a sua conta fica no pé. Num time, ela não lista mais todas as pessoas: a busca (Cmd+K ou Ctrl+K) acha qualquer uma, e os convites enviados ficam em Configurações › Workspace › Pessoas.
> - **Melhorado:** o que espera por você virou um bilhete: aprovações, perguntas e pedidos de acesso têm o mesmo desenho, com o motivo em destaque e o resto em "Ver detalhes". Comandos e ações de alto risco continuam aparecendo inteiros.
> - **Melhorado:** o sino virou Notificações: em cima, o que espera por você; embaixo, o que os agentes fizeram, por dia. Os arquivos entregues abrem e salvam dali.
> - **Melhorado:** o menu da sua conta diz em palavras o que há de novo nos outros workspaces. O lápis abre a janela de um workspace para mudar o nome e a imagem, pausar, duplicar ou excluir, mesmo sem trocar para ele. "Enviar feedback" também foi para lá.
> - **Melhorado:** a página de um agente começa por ele, com o rosto, o nome e o papel editados ali mesmo. As janelas e as Configurações estão mais leves, e num canal uma coluna mostra quem está nele.
> - **Melhorado:** os dados de uso, para quem deixou ligado, agora também contam quais telas e botões são usados, para a gente ver onde as pessoas se perdem. Nunca o que você escreve, procura ou o nome de nada. Para desligar: Configurações › Você › Conversas. Quem ainda não ligou vê um convite no canto, uma vez só.
> - **Corrigido:** "Sempre permitir" agora vale sempre: num comando, depois de o agente ler algo de fora, no nível Cuidadoso ou com uma regra de pedir antes. Só "Nunca" ainda impede. E "nunca enviar" passa a barrar também comentar, compartilhar e convidar.
> - **Corrigido:** no gráfico da wiki, o clique não pega mais a página vizinha. O nome de um canal não aparece mais cortado, a página do agente conta só o que pede aprovação de verdade, e dá para tirar o Tuca de uma skill que ele propôs.

### Added

- **Agents write to you first.** When a deadline you set arrives with no sign it was met, a question of an agent's waits for more than a day, or a routine of yours keeps failing, the agent whose conversation it lives in writes to you there, with the next step it can take. At most three messages a day for the whole team, between 9am and 7pm, never twice about the same thing, never in the middle of a conversation of yours, and never where someone else reads. **Why now?** under the message shows your own words it goes on, and **Don't bring this up again** closes the subject. Private matters and what you told in confidence are left alone, an email or a page can't make a reminder, and the message is written with no tools: nothing is done until you answer. Finding what is stopped uses no model. If the messages go unanswered for more than a day, agents stop on their own and say so. On by default; each person turns it off in **Settings › Notifications**.
- **Edit a message, and it is answered again.** The pencil on your last message sends it again with its new words; a reply still being written to the old ones stops. What it said before stays, with its answers, behind the arrows under it ("1/2"), and the version on screen is the one the conversation goes on from: what you write next follows it, and agents read that one alone, with what they learned from it. What an agent really did in the other version (an email sent, a routine made) is told to it as done, so it isn't done twice. Once someone writes after it, a message can no longer be edited; words meant for people alone are simply corrected.
- **Delete a message.** From its "…", for good. Deleting takes its whole thread and the files in it, stops a reply still being written to it and cancels what was asked of colleagues from there. Each person deletes their own messages and the answers to them; in an open channel, admins delete any.
- **Archive a thread.** From the "…" or the thread's header, a thread that is done becomes one line in the conversation, for everyone who reads it. It comes back by hand, when something new is said in it, or when an agent there needs an answer.
- **Edit a connector added by hand.** Its address and sign-in, or its command, arguments and variables, change in Connectors › the connector › Settings. Agents keep their access and tools their classes. Saved values never show; on another server's address, what was saved to sign in is dropped, never sent there.
- **Bring many skills at once.** "Find existing skills" ticks several, or all that match a search ("bmad-"), says what they add to every message, and brings them for the same agents. "Import MCP" has "Add all" too.
- **An agent's skills can apply on their own.** Per agent (Channels and skills), off by default: a new skill or a change is in use right away, you are told, and the reply carries a tag with Undo. After the agent reads something from outside (a page, an email), it still waits for a yes.
- **A window that shows the looks.** The first time an install from before them opens in Completo, its own Tucano, small, wears each look as it is clicked, and so does the app behind. Nothing is saved until "Keep", and then it shows the way back: Settings › You › Appearance.
- **Eight looks.** Forest, Beach, Ipe, Backlands, Highlands, City, Olinda and Paper, in Settings › You › Appearance: each has its own colors and a landscape over the sidebar, with a light and a dark side, and is each person's own choice. A new install starts in Forest; one you already have starts in Paper, the closest to what it was.

### Changed

- **No guardrails means no questions.** The guard that asks before what can't be undone after reading something from outside is off for an agent with no guardrails, including the ones already at that level: any page, app or connector answer counted as outside, so it asked nearly every time. It still asks for what the person marked to ask: a high-risk tool, a rule by kind of action, a connector given asking before each use. A Composio call that can't be placed (code, a raw request) runs too, unless a rule asks about or turns off some kind of action. The prompt no longer tells such an agent that a send or a post is the person's to decide. The guard can be switched back on, on the agent's page or in Settings. With several people, it holds for whoever may approve the agent's actions (its person, whoever covers for them, admins): on anyone else's request the agent acts as at Normal, and what's sensitive waits for its person's ok.
- **A new sidebar.** Each agent's role is always in sight, your account is at the foot with the light and dark switch, the org chart is an icon beside "Agents", and what waits on you is a dot in the look's color. Send feedback moved to the account's menu.
- **Agents in plush.** The felt finish is now long fur, in the agent's color, on the default face and all 22 characters, and it is called Plush. Agents in felt change by themselves.
- **Agents answer you.** In plush, an agent notices the pointer, jumps at a click and celebrates a new color or character, in the sidebar too.
- **A larger team in the sidebar.** Agents, the Tuca and people are drawn at 34 px instead of 24, in taller rows.
- **The Christmas hat is worn.** It is made for each character's head, with fur coming out from under the rim, instead of one picture laid on top.
- **The search finds people.** In a team, Cmd+K (Ctrl+K) lists everyone by name and opens your conversation with them.
- **The introduction's previews show the new faces.**
- **An agent's page starts with the agent.** Its face is large, over a band of its color, and its name, role and @handle are typed right there; the face opens how it looks. What it does comes next, as tall as what is written, the channels are pressed on and off, and what few people change is folded in "More settings".
- **Lighter windows.** A new routine is named in its own title, its agent is picked by the face, and who sees it and where it posts is one folded line. A connector that failed has the way to try again beside the reason, a skill's page says its name and who follows it before the recipe, and the lists of a channel's agents and people lose their boxes.
- **A calmer Settings.** Soft blocks instead of boxes in boxes, one color for the subjects' marks, the look's, and the harnesses as rows. In Models, each agent is one line, Save shows once something changed, and changing several at once is folded under them.
- **Who is in a channel, beside it.** A column lists its agents and the people who read it, with a way to add to it; the icon in the header opens and closes it. It takes the place of the faces in the header.
- **No list of everyone in the sidebar.** In a team, a colleague is under the channels while they wrote something new or your conversation is open. Cmd+K finds everyone, including what was said with someone who left. "Invite people" is always at the sidebar's foot, and the invites waiting are in Settings › Workspace › People.
- **An account menu that starts with you.** It says in words what is new in each workspace instead of two numbers, and a pencil opens a workspace's own window: the name typed where it stands (also of one that isn't on screen), the picture, pausing, duplicating and deleting it. It takes the place of Manage workspaces, which stays in Leve.
- **The bell is Notifications.** One list instead of four tabs and a filter: what waits on you, then what the agents did, by day, each with its face, and the files they delivered to open or save. The bell shows a dot, since the number is beside "For you".
- **What waits on you is a ticket.** Approvals, questions and requests for access share one design: the reason leads, the action and its target are right under it, and the rest is behind "See details". Commands and high-risk calls still show in full. The line over the message field only shows while the card is off the screen.
- **Green only means it worked.** "Approve" on the Board and switches that are on take the look's color.
- **Usage data shows where people get lost.** For whoever left it on: which screens, windows and buttons are used, by which way and for how long, which actions and settings, and signs of not finding something, such as a search with no result. Ids from closed lists, never what anyone wrote, searched or named. Turn it off in Settings › You › Conversations ([the full list](docs/telemetry.md)).
- **Turning the usage data on is a card in the corner.** Whoever has it off is invited once, over nothing, instead of by a full-screen question; "Not now" is the last time.
- **Usage data counts the looks.** For whoever left it on: which of the eight looks and whether light or dark, once a day, and when a person picks another. Still nothing anyone wrote or named ([the full list](docs/telemetry.md)).

### Fixed

- **"Always allow" on a command holds.** It saved the kind of action as automatic, which the outside-content guard still stopped, so `npm publish` asked again every time. It is now a rule for that kind of action on that computer, listed with the agent's other always-allowed tools.
- **"Always allow" works at every level.** At Careful, or where a rule asks first, the button was offered, the choice saved, and then ignored. "Never" and high-risk tools still win.
- **Phones offer "always allow" only where it counts.** iPhone and Android showed the switch on browser clicks and other requests that ask each time by design.
- **An agent's page counts the tools that really ask.** A connector's line said "1 asks for approval" at any level, even with no guardrails, and left out the writes that ask at Careful. The hints about sensitive tools, and the phones' warning before no guardrails, say what happens now too.
- **Commenting, sharing and inviting count as sending.** A connector tool like `create_issue_comment` was sensitive but matched no kind of action, so the rule for sending didn't reach it: "Never" let it through on an agent with no guardrails, and "Automatic" still asked.
- **Take the Tuca off a skill he proposed.** "Who uses it" lists him, so he can be unticked; an archived agent no longer holds the last place with nothing to untick.
- **A short channel or agent name is no longer cut in the conversation's header.**
- **The wiki's map takes the page you point at.** Pages close together covered each other with the invisible ring around them, so a click or a drag could take the neighbor.
- **A conversation between two people is no channel.** It showed as one on an agent's page and card.
- **An agent's card keeps its buttons inside**, and the count on a picked filter of the skills can be read.

### Removed

- **The Fluffy finish.** The plush takes its place, and agents in Fluffy wear it from now on.
- **The Christmas lights in the sidebar.** The hat and the snow stay.

## [0.8.5] - 2026-12-23

> **Em português:**
> - **Novo:** agentes em feltro. O rosto padrão e os 22 personagens ganham um acabamento de pelo, na cor do agente, com olhos que mostram o que ele está fazendo: lendo, esperando você, terminou. Agente novo já vem assim; os que você já tem não mudam, e dá para trocar em Aparência.
> - **Novo:** o gorro de Natal foi refeito em feltro e agora está em todos os personagens.
> - **Melhorado:** rostos maiores na barra lateral, com todos os nomes alinhados.
> - **Melhorado:** ao criar o primeiro agente, a tela acompanha a cor dele.
> - **Melhorado:** a wiki lê uma conversa quando ela termina (uns 10 minutos sem mensagem nova), e não a cada pausa, o que gasta bem menos tokens. Se a conversa for longa ou você pedir "guarda isso", ela lê antes.
> - **Melhorado:** no Pi (0.76 ou mais novo), o agente continua de onde parou em vez de receber a conversa inteira a cada resposta, o que gasta menos tokens.
> - **Melhorado:** no Cursor, a resposta começa antes e o agente continua de onde parou, em vez de receber a conversa inteira a cada vez.
> - **Melhorado:** quando há memórias demais para o prompt, as antigas que têm a ver com a sua mensagem (até 3) voltam sozinhas naquela resposta.
> - **Melhorado:** dá para apagar conversas antigas com o Tuca no menu de conversas dele, com confirmação.
> - **Corrigido:** uma aprovação "perguntando antes de cada uso" vale só na conversa e na thread em que foi dada.
> - **Corrigido:** uma entrega de webhook do GitHub ou do Linear que chega de novo dispara a rotina uma vez só.
> - **Corrigido:** no app conectado a um servidor, um PDF ou outro arquivo do servidor abre numa janela própria, em vez de tomar o lugar da conversa sem ter como voltar.
> - **Corrigido:** no OpenCode 2, o esforço escolhido para o agente chega ao modelo.
> - **Corrigido:** "Importar MCP" diz quando está procurando, quando não achou nada e quando não conseguiu procurar, em vez de abrir uma janela vazia.
> - **Corrigido:** uma skill que chega num time importado com nome de título ("Checklist de Lançamento") agora abre para os agentes, inclusive as que já tinham sido importadas assim.
> - **Corrigido:** ao escolher um modelo, o nome que aparece cortado é mostrado inteiro ao passar o mouse.
> - **Corrigido:** no celular, dá para salvar um agente sem limite mensal (chega com a próxima versão do app do celular).

### Added

- **Agents in felt.** A new finish for the default face and all 22 drawn characters: a body of fur in the agent's color with two patches of cream felt for eyes. It reads while the agent works, calls when something waits on the person, hops when the work is done, and now and then blinks, winks or looks around. New agents come in it; the ones there are keep their look, and flat, fluffy, glass and a picture of your own are still a click away. (#1032)

### Changed

- **Larger faces in the sidebar.** Agents, the Tuca and people are drawn at 24 px instead of 18, and the names of every row line up. (#1032)
- **The agents' Christmas hat.** Drawn again in felt, with a fur rim and a bobble, and now on every drawn character and finish, set on each one's head; before, only the default face and pictures had it. (#1032)
- **The first agent's screen takes its color.** In the introduction, the background and what's picked follow the agent's color and change with it, instead of always being lilac. How much it does on its own marks only the answer picked: the one under the pointer gets a quiet gray edge. (#1032)
- **The wiki reads a conversation once it's over.** The curator waits for 10 minutes of quiet instead of 20 seconds, so a conversation with pauses is read once, with far fewer tokens. Twelve waiting messages are read right away, and asking to keep something ("save this") is still read after 20 seconds. A reading the app closed on resumes at the next start. (#1010)
- **Pi goes on from its last reply.** An agent on Pi 0.76 or later gets only what's new in the conversation instead of all of it at every reply, as on Claude Code and Codex. Its sessions are kept in the app's data and survive a restart. (#1006, #1007)
- **Cursor starts sooner and goes on from its last reply.** An agent on Cursor gets only what's new in the conversation, and its sessions survive a restart. Each reply also skips start-up work that an agent here doesn't need, and Cursor's cloud plugins no longer load their rules and skills into it. (#984, #987)
- **Older memories come back when a message is about them.** With more memories than fit in the prompt, an old one reached a reply only if the agent thought of searching. Now up to three that share words with the message come with it, under the same privacy rules. (#1011, #1013)
- **Delete older conversations with the Tuca.** Each one in his conversation menu, but the open one, has a delete button that asks first. (#961, #963)

### Fixed

- **An access approved "asking before each use" counts where it was approved.** The one change it lets go without a card now has to come from the same conversation (and thread) where the access was approved; anywhere else, the change waits for its own card. (#1021)
- **A GitHub or Linear webhook delivery sent again fires its routine once.** (#1022)
- **Skills from an imported team can be read.** A team file that names a skill as a title ("Release checklist") now keeps it under the name agents read it by, as a skill made in the app is. Before, the agent saw the skill in its list but reading it said there was no such skill. Skills already imported that way open too. (#988)
- **A server's file opens in a window of its own.** In the desktop app connected to a server, a link to one of the server's files (a PDF an agent made) replaced the page, with no way back to the conversation. It now opens in a window with that server's sign-in. (#1019, #1004)
- **The agent's effort reaches OpenCode 2.** Low, High and Extra high all ran on the model's default. The agent now runs on the nearest level the model has; Medium stays on the default when the model has no medium. (#1005, #1008)
- **Import MCP is never an empty window.** It says when it's looking, when no harness has a server to import, and when it couldn't look. (#964, #1020)
- **Read a long model name.** In a model picker, a name that is cut shows whole on hover and on keyboard focus. (#960, #962)
- **Save an agent with no monthly limit on the phone.** The agent editor on Android and iPhone refused 0, which is no limit and what agents come with, so nothing on the screen could be saved. It arrives with the next version of the phone apps. (#1015, #1016)

## [0.8.4] - 2026-12-22

> **Em português:**
> - **Melhorado:** numa thread, o que os agentes pedem uns aos outros vira uma linha só ("5 etapas com 3 agentes"), que mostra quem está trabalhando e abre em cada etapa, com o pedido e a resposta inteiros. Fora dela fica só o que é pra você: respostas, perguntas, aprovações e o que não terminou.
> - **Melhorado:** o cartão da thread no canal mostra mais da resposta que fecha o trabalho e a mesma linha, no lugar da lista de pedidos, que abre com um clique.
> - **Corrigido:** resumos de mensagens mostram o texto de um link, não o endereço.

### Changed

- **Work between agents is one line in a thread.** The requests agents make of each other in a person's thread, the work on them and what the asking agent says on the way read as one line that says who is at work ("Dev and QA are working") and, once it's over, how many steps it took. It opens to the steps, and each step to the whole request, the replies with their files and activity, and those notes. What needs the person stays out of it: a question, an approval, a step that failed and nobody picked up. The replies count and the unread count leave that work out too. (#1017)
- **The thread's card says the result.** The card under a message in a channel shows more of the answer that closed the work and the same one line instead of a row per request; the requests open from it. Only what asks something of the person is in colour. (#1017)

### Fixed

- **One-line summaries show a link's text.** A request's row, the Board and the thread's card no longer show a Markdown link's address. (#1017)

## [0.8.3] - 2026-12-21

> **Em português:**
> - **Novo:** o agente lê um .zip anexado à mensagem: recebe a lista dos arquivos e o texto de cada um que consegue ler (PDF, Word, planilhas, CSV, texto e código). Um .zip dentro dele e arquivos com senha aparecem só na lista. Vale também para documentos que chegam pelo WhatsApp.
> - **Corrigido:** no Mac, com um servidor aberto, a página deste computador não arrasta mais a janela quando você clica no topo da página do servidor, como no link "‹ Conversa com…" dos ajustes de um agente.

### Added

- **Read a .zip attached to a message.** The agent gets the list of the files inside it and the text of each one it can read (PDF, Word, spreadsheets, CSV, text and code), all in memory, with caps on the number of files and on what is unpacked. A .zip inside it and files behind a password are only listed. Works for files attached in a conversation and documents that arrive on WhatsApp. (#999)

### Fixed

- **This computer's page no longer drags the window from under a server's page.** On macOS, its drag strips, drawn under a server's page, could catch the mouse meant for the top of that page, such as the "‹ Chat with…" link of an agent's settings. While a server's page is shown, only its own strips and the app's bar over it move the window. (#970, #1001)

## [0.8.2] - 2026-12-21

> **Em português:**
> - **Novo:** um agente pode postar no próprio nome em outro canal de que participa (por exemplo, um PR pronto em #pra-merge), em vez de pedir a um colega.
> - **Novo:** os cartões de pergunta dizem por que cada decisão é pedida e têm um botão "Não entendi".
> - **Novo:** a DM de um agente, ainda vazia, lista o que ele fez nas últimas 24 horas.
> - **Melhorado:** o cartão de uma thread vira um cartão de trabalho: título do pedido, como está o trabalho todo e os passos em linha do tempo. Pedidos entre agentes viram uma linha só também nos canais e threads.
> - **Melhorado:** as janelas (busca, novo canal, confirmações) abrem crescendo e fecham suavemente, os avisos saem pelo mesmo caminho por onde entraram e menus e dicas aparecem crescendo de leve.
> - **Corrigido:** uma mensagem para um agente que está trabalhando entra nesse trabalho, em vez de abrir uma segunda resposta ao lado.
> - **Corrigido:** uma resposta que trabalhou e terminou sem dizer nada não conta mais como pronta: ela continua uma vez para escrever a resposta.
> - **Corrigido:** a resposta depois de uma aprovação continua no mesmo trabalho, que não fica mais "em andamento" para sempre.
> - **Corrigido:** o aviso de núcleo fora do ar não pula mais para o lado ao aparecer.

### Added

- **Agents post in another channel.** A new `post_in_channel` tool lets an agent post a message of its own at the root of another channel it's in (a PR ready to merge in #pra-merge), instead of asking a colleague to post it. Offered from a channel, or in a workspace of one person. (#990)
- **Answer cards say why.** `ask_user` takes an optional context per decision (why it's asked and what changes with each answer), shown above the options, and the card has a "Não entendi" button that asks the agent to explain again with an example. (#990)
- **An agent's DM shows what it did.** An agent's DM with nothing said in it yet lists the requests it worked on in the last 24 hours, where each came from and how it ended, each opening the thread where it was done. (#990)

### Changed

- **The thread card is a work card.** Under a request, the card shows the request's title, how the whole work stands (under way, needs you, done, stopped) and its steps as a timeline of who did what, instead of a stack of chips. (#990)
- **Requests between agents fold into one line** in channels and threads too, as they already did in DMs: who asked whom, how it stands, and the whole request one click away. (#990)
- **Steps that errored on a reply that ended well show in grey** ("1 passo deu erro no caminho"), not as a red "com falha". (#990)
- **The auto-join note says who called the agent in:** "O Tucano chamou **Rev**: …" instead of "**Rev** entrou: …". (#990)
- **The channel name stays in the header** when a thread is open beside it; the "runs on your computer" tag gives way first. (#990)
- **Dialogs open and close with motion.** Search, new channel, confirmations and forms grow in from 96% (they had pointed at an animation that didn't exist, so they appeared at once) and fade out in 150ms on Esc, a click outside or the X, instead of vanishing. Toasts leave the way they came, menus and popovers grow in from 97%, hints from 98%, and a hovered button lights up quickly and fades out slowly. Every timing now comes from one motion scale. (#995)

### Fixed

- **A message to an agent that's working goes into that work.** Written in a thread where its agent has a reply running, a message is read by that reply at its next tool call, instead of starting a second reply of the same agent beside it (a "stop" answered by a new reply while the running one kept pushing). If the reply ends before reading it, the message gets its own reply after it. (#990)
- **A reply that worked and ended without a word isn't counted as done.** It goes on once by itself to write the answer, told not to redo what it did; a second time it fails and says so, so a request handed to it no longer closes empty. (#990)
- **The reply after an approval goes on in the same job,** so the job that asked no longer stays "running" forever. (#990)
- **The "core is down" banner no longer jumps sideways** as it appears. (#995)

## [0.8.1] - 2026-12-21

> **Em português:**
> - **Novo:** a documentação do servidor mostra como rodar vários workspaces no mesmo servidor, um subdomínio para cada.
> - **Melhorado:** em Uso e limites, o total do mês e o gráfico diário mostram os tokens reais, com a porcentagem relida do cache logo abaixo. Os limites de cada agente continuam contando o cache a 10%.
> - **Melhorado:** quando um agente guarda uma memória ou agenda uma rotina, a conversa mostra só uma etiqueta discreta ("Guardou na memória", "Agendou uma rotina"). Um clique abre o texto, com Desfazer.
> - **Corrigido:** o custo de API das respostas do Claude Code em conversas longas agora conta só o de cada resposta, sem somar de novo o que já tinha sido gasto na sessão. Os custos já gravados não mudam.
> - **Corrigido:** a rotina "Quando a conversa parar" se desliga sozinha quando as rodadas não mexem em nada, mesmo num time: só uma pessoa escrevendo ou decidindo uma aprovação zera a contagem. Enquanto espera alguém, ela não é mais gravada a cada 30 segundos, e uma janela do plano quase cheia não segura mais o agente até a semana virar.
> - **Corrigido:** a lista de Rotinas descreve certo a rotina "Quando a conversa parar".

### Added

- **Several workspaces on one server.** `docs/server.md` shows how to run one container per workspace behind a reverse proxy, with one subdomain each, and what to set for it to work (`TUCANO_URL`, `TUCANO_TRUST_PROXY`, the `Host` header). (#978)

### Changed

- **Usage shows the month's real tokens.** The big number and the daily chart in Uso e limites now show the raw token total, matching what Claude Code reports, with the share re-read from the cache underneath. Each agent's limit still counts cache reads at 10%, so per-agent rows no longer add up to the month's total. (#976)
- **Quieter notice for saved memories and scheduled routines.** Under an agent's reply, the boxed "Guardou: …" and "Agendou: …" become one small grey pill ("Guardou na memória" / "Guardou N memórias", "Agendou uma rotina" / "Agendou N rotinas"). Click it to read the text and use Desfazer (and Ver for routines). "Quer guardar" is unchanged. (#975)

### Fixed

- **Claude Code's API cost in long conversations.** Each reply in a kept or resumed Claude Code session now records only its own API cost, instead of adding the whole session's running total on every turn. Costs already recorded are not changed. (#974)
- **"When the conversation goes quiet" stops when nothing moves, even in a team.** Only a person writing or deciding an approval resets the count of runs that moved nothing, so a teammate's reply no longer keeps such a routine going. A routine waiting on someone is no longer saved every 30 seconds, and a plan window read at 98–99% no longer holds the agent until the week resets. (#959)
- **Routines list describes "When the conversation goes quiet" correctly.** A routine with that trigger was listed as "when something new shows up in a connector"; it now reads "when the conversation is quiet for 30 min", the same as in the form. (#980)

## [0.8.0] - 2026-12-20

> **Em português:**
> - **Novo:** no Tucano em servidor que a gente cuida (Pro, Pro + IA, Empresas), você entra com o seu e-mail: chega um código e pronto, sem link novo quando troca de navegador.
> - **Novo:** o convite em servidor pede o e-mail da pessoa, e só esse e-mail entra por ele.
> - **Novo:** quem ainda não tem e-mail vê um aviso pra confirmar o seu, sem perder o acesso.
> - **Novo:** em Pessoas, "Pedir e-mail" grava o e-mail com que alguém do time que ainda não confirmou o seu vai entrar e mostra uma mensagem pronta pra mandar pra ela. A pessoa confirma num aparelho que já usava antes.
> - **Novo:** um passo da conversa mostra a saída inteira de um comando ou ferramenta num clique em "Expandir", só pra quem pediu e pros admins, com as senhas e as chaves do Cofre mascaradas.
> - **Novo:** o navegador do agente rola para os lados, e o gesto do trackpad para os lados funciona quando você assume o navegador.
> - **Novo:** no celular, o filtro "Não lidas" ao lado de "Tudo" nas conversas.
> - **Novo:** no celular, fixar uma conversa ou canal no topo, pelo menu da conversa.
> - **Novo:** o Tucano fala turco. Dá pra escolher o idioma na primeira tela ou em Configurações.
> - **Novo:** no celular, a tela de Uso mostra quanto sobra do limite de 5 horas e do semanal do Claude, do Codex e do OpenCode.
> - **Novo:** no celular, "Mídias e arquivos" no menu da conversa lista o que os agentes mandaram ali.
> - **Novo:** no celular, salvar uma mensagem nos favoritos e voltar a ela pela lista "Mensagens favoritas" no menu da conversa.
> - **Novo:** o Linear pode disparar uma rotina em "Quando um serviço chamar", com a assinatura própria dele. Antes toda chamada do Linear era recusada.
> - **Novo:** no celular, a aparência "Preto OLED", com fundo preto de verdade.
> - **Novo:** no celular, as conversas silenciadas mostram um sino cortado na lista.
> - **Novo:** quem usa NixOS pode rodar e desenvolver o Tucano com o flake do repositório.
> - **Novo:** o DeepSeek Harness (`dsh`) como harness, na API da DeepSeek ou no OpenCode Go (DeepSeek, Kimi, GLM, Qwen, MiniMax e outros).
> - **Novo:** a rotina "Quando a conversa parar" acorda o agente pra continuar o trabalho quando nada acontece na conversa por um tempo.
> - **Novo:** os agentes sabem o que ainda espera por alguém na conversa (aprovações e perguntas sem resposta) e não pedem de novo.
> - **Novo:** os classificadores (quem responde no canal, o que o agente clica) podem rodar no gateway da sua empresa.
> - **Melhorado:** no celular, as dicas pequenas ficaram mais legíveis nos temas claro e escuro.
> - **Melhorado:** uma resposta que esgotou o plano em todas as contas espera o plano voltar, na hora que ele volta, em vez de desistir depois de duas horas.
> - **Melhorado:** o Cursor CLI começa a responder mais rápido e mostra o raciocínio enquanto pensa.
> - **Melhorado:** o Tucano acha os CLIs instalados pelo npm numa pasta própria do usuário (o `prefix` do `~/.npmrc`).
> - **Corrigido:** no celular, um agente com cor própria aparece com ela no editor, e escolher uma das cores prontas tira a cor própria.
> - **Corrigido:** o app não sai mais sem o ditado quando o Whisper não foi preparado antes do build.
> - **Corrigido:** no Windows, o navegador do agente abre sites com cache de service worker mesmo quando a pasta do usuário tem um nome comprido.
> - **Corrigido:** o espaçamento do card de chaves do Cofre na aba Ferramentas do agente.
> - **Segurança:** uma resposta juntada de pedidos de várias pessoas roda só com o que todas elas podem, e não com a identidade de uma delas; e o pedido na fila guarda o acesso de quem pediu.

### Added

- **Sign in to a Tucano server with your email.** Opening a Tucano server without being signed in now goes to the Tucano account's sign-in on tucano.sh: type your email, get a 6-digit code, and you're back in, as yourself. Lost your browser or changed devices? Sign in again with the same email, no new link needed. A browser already signed in on tucano.sh goes straight back. The owner's email comes from the purchase (`TUCANO_OWNER_EMAIL`) or from `node out/main/server.js email <address>`. It's on for the servers Tucano runs (`TUCANO_ACCOUNT=on`); a server you run yourself stays as before unless you set it; the owner's token link, pair codes and the phone's QR code still work.
- **Invites by email.** On a server, an invite asks for the person's email and works only with it: whoever opens the link signs in with that email to come in. Invites made before keep working.
- **"Confirme seu e-mail".** Someone on a server with no email yet sees a card on the home to confirm one; "Agora não" hides it for a week. People lists show each person's email to admins and to the person, and "Sem e-mail" for whoever has none.
- **"Pedir e-mail".** In People, whoever looks after someone writes the email they'll sign in with (admins for members, the owner for admins too; never the owner's), for someone with no email or one written for them that they haven't confirmed. An email the person confirmed is never changed by anyone else. The person is told, and says yes from a device they had before; a no takes the email away along with the devices that came in through it. Their devices stay signed in, and the app hands over a message to send them. It's how someone who lost access before confirming their email gets back in, without leaving the team. (#955)
- **Expand a step's output.** A command or tool step that summed up its output ("→ 10 lines of text") has an Expand button that shows the whole of it, masked like the rest of the step and clipped at 16,000 characters. The full output stays out of the message: it's served when asked, only to whoever made the request and to admins. (#940, #955)
- **The agent's browser scrolls sideways.** `browser_scroll` takes `left` and `right`, and a sideways trackpad gesture reaches the page when you take over the browser. (#888)
- **Unread filter on the phone.** Chats on Android and iPhone have "Não lidas" next to "Tudo", using the same count as the unread badge. (#897)
- **Pinned chats on the phone.** Pin a chat or channel from its menu to keep it at the top of Chats, on Android and iPhone. Pins stay on the device. (#898)
- **Turkish.** The app speaks Turkish too: pick it on the first screen or in Settings. Text that isn't translated yet shows in English. (#943)
- **Plan limits on the phone.** Usage on Android and iPhone shows what is left of the five-hour and weekly windows of Claude, Codex and OpenCode, from what the server already reports. (#916)
- **Media and files on the phone.** "Mídias e arquivos" in a conversation's menu lists what agents sent there, newest first, and opens it in the usual viewers. (#907)
- **NixOS.** A Nix flake runs and builds Tucano on x86_64 Linux with nixpkgs' Electron (see `docs/nixos.md`). Commands find `bash` on the PATH where there is no `/bin/bash`. (#936)
- **Favorite messages on the phone.** Long-press a message on Android or iPhone to save it, and find it again under "Mensagens favoritas" in the conversation's menu. Favorites stay on the device. (#906)
- **OLED black on the phone.** Appearance on Android and iPhone has "Preto OLED" next to System, Light and Dark: the dark palette on a true black background. (#893)
- **Muted chats show it on the phone.** A muted chat has a crossed-out bell next to its unread count in Chats, on Android and iPhone. (#900)
- **Linear can start a routine.** "Quando um serviço chamar" has Linear next to GitHub and Stripe: create a webhook in Linear's Settings › API with the routine's address, paste its signing secret, and each issue, comment or project change Linear sends runs the routine, shown as "Linear · Issue create". Linear signs its calls its own way (`Linear-Signature`, the body's `webhookTimestamp`), which none of the existing choices took: every call was refused, and "Outro serviço" turned its secret down when saving. (#879)
- **DeepSeek Harness.** `dsh` (`npm install -g @deepseek-ai/dsh`) joins the harnesses in Settings › Models. It runs on DeepSeek's API (`deepseek-flash`, `deepseek-v4-pro`) or on OpenCode Go (`opencode-go/<model>`: DeepSeek, Kimi, GLM, Qwen, MiniMax and more), with each key where dsh keeps it: `dsh web` › Models, or `DEEPSEEK_API_KEY` / `OPENCODE_API_KEY`. Each reply runs in a folder of its own with only Tucano's tools (and dsh's web search with the web on); dsh's own shell, files, subagents and skills stay off, and so do the session log it sends DeepSeek by default and its telemetry. An agent's effort goes to the nearest level the model takes. (#966)
- **"Quando a conversa parar".** A routine trigger that wakes its agent once nothing has run and no message has come in its conversation for the chosen time, to keep the work going there. It waits while a reply runs and while every login is out of its plan, runs at most 48 times a day, and turns itself off (saying so in the conversation) after three runs in a row that moved nothing. (#956)
- **Agents know what still waits on people.** Approvals not decided and questions not answered stay in the agent's context while they wait (the newest eight), so the next reply doesn't ask again and goes on with what doesn't depend on them. (#956)
- **Classifiers on your own gateway.** Settings › Classifiers has a provider for a company gateway: its address, the API it speaks (TypeSafe's, OpenAI's or Google's), the model and an optional key, checked before saving. It decides who replies in a channel and what an agent clicks, like the others. (#967)

### Changed

- **Small hints on the phone are easier to read.** The faintest text color on Android and iPhone reaches at least 4.5:1 contrast on every surface, in light and dark. (#889)
- **A reply waits for the plan to come back.** A reply that runs out of its plan on every login it could use waits until the earliest of those plans resets, as their windows tell, and tries again then, instead of giving up after about two hours. A login that ran out sits out until its own reset. (#956)
- **Cursor CLI starts faster and thinks out loud.** Turns share the plugin cache and stream the model's thinking as it goes, and each turn keeps its own folder, so an agent can answer in parallel. (#881)
- **npm CLIs under your own prefix are found.** A harness installed with `npm install -g` into a user-level prefix (`prefix=` in `~/.npmrc`, or `NPM_CONFIG_PREFIX`) shows as installed, even when the app opens from the Dock. (#924)

### Fixed

- **An agent's own color on the phone.** The editor on Android and iPhone shows the agent's custom color as its own swatch instead of the preset under it, and picking a preset clears the custom color even when it is the same base. (#890)
- **The agent's browser on Windows with a long user folder.** Chrome needs 133 more characters for a service worker's cache: above a 126-character profile path, each Chrome gets a short junction to its folder, and falls back to the long path where there are no junctions. (#957)
- **The Cofre keys card on an agent's Tools tab** has its padding back. (#965)
- **Dictation can't go missing from a build.** Packaging stops when Whisper wasn't prepared for the target or is older than the script that prepares it, and checks the copy in the app. Local Mac and Windows builds prepare it like the releases do, the Linux ARM64 package keeps its CPU library, and the Debian package depends on `libgomp1`. (#938)

### Security

- **A reply made of several people's requests** runs with only what all of them can see, never as one of them or as the owner: it saves no one's personal memory and opens no one's DM, and work it hands on stays within the same bounds. A queued follow-up keeps the access of whoever asked, so a later message can't change it, and re-reads the person when it starts. (#937, #955)
- **Secrets in step outputs and connector results.** More secret patterns are masked (`PASSWORD=`, `TOKEN=`, `API_KEY=`, Stripe keys, PEM blocks), and connector results and errors get the Cofre's masking. (#955)
- **Server sign-in.** Sign-in tickets are bound to the sign-in that asked for them, linking an email asks for confirmation, and one address can hold at most 20 sign-ins waiting. (#955)

## [0.7.1] - 2026-12-17

> **Em português:**
> - **Melhorado:** o card de pergunta na conversa voltou a chamar atenção. "Esperando você" em laranja com um ponto pulsando, os números das opções de novo numa caixinha e a opção recomendada já destacada. No Natal ele continua laranja, porque em vermelho uma pergunta parecia erro.
> - **Melhorado:** menos coisa no card. Fechar sem responder virou um × no canto; "Usar a recomendada" só aparece quando há duas ou mais perguntas; a dica de teclado só aparece enquanto você escreve.
> - **Corrigido:** numa pergunta de múltipla escolha, a opção marcada voltou a aparecer marcada.

### Changed

- **The question card asks for attention again.** In a conversation, "Esperando você" is in the accent with a live dot, the option keys are framed again, the recommended option is highlighted until you point at another, and its tag is a pill. During Christmas the card stays orange: in red, a question read as an error. (#921)
- **Less on the question card.** Closing without answering is a ✕ in the corner (same action: nothing sent, the agent isn't woken). "Usar a recomendada" shows only with two or more decisions, where it answers them all at once. The key hint shows only while writing, and on next steps, where it says why "Fazer estes" starts disabled. (#921)

### Fixed

- **A ticked option shows as ticked** on a multiple-choice question in a conversation. (#921)

## [0.7.0] - 2026-12-16

> **Em português:**
> - **Novo:** a conversa com um agente virou um chat corrido. Uma pergunta não some mais numa thread, cada pedido vira uma resposta só, e o que o agente fez no caminho fica embaixo, em "Trabalhou por 34s".
> - **Novo:** pedido de acesso honesto. O agente não pede um nível que não lhe daria nenhuma ferramenta, e o cartão diz o que ele vai poder fazer, com três escolhas: "Perguntar a cada uso", "Liberar sempre" e "Agora não".
> - **Novo:** delegação que dá pra acompanhar. Quem recebe um pedido pode dizer que não consegue e por quê, e isso aparece como "Não conseguiu". A DM de quem está trabalhando mostra uma faixa só, as Execuções dizem "a pedido de" e o cartão do agente tem "O que ele fez".
> - **Novo:** Conectores em três abas: por serviço, por agente e Marketplace. O acesso de cada agente a um conector muda ali mesmo.
> - **Novo:** o WhatsApp funciona em qualquer workspace, não só no padrão. Cada workspace tem os próprios números.
> - **Melhorado:** os níveis de acesso viraram uma etiqueta colorida com um menu curto que explica cada escolha. A janela do conector ganhou abas (Agentes, Ferramentas, Configurações), e o passo a passo do app próprio do Google e do Slack vai um passo de cada vez.
> - **Melhorado:** quem pediu algo a outro agente pode cancelar o pedido na conversa ou no Quadro.
> - **Corrigido:** um pedido antigo a outro agente não volta mais a ser enviado numa conversa nova.
> - **Corrigido:** o Antigravity tenta de novo uma vez quando termina sem resposta e sem ter usado ferramentas.
> - **Corrigido:** quando o grupo do GitLab não libera o MCP, o conector explica o que fazer e para de tentar sozinho.
> - **Corrigido:** o Tuca recusa tirar o time inteiro de uma skill para todos, como a página do agente já fazia.

### Added

- **A DM with an agent reads as a chat.** DMs no longer have a threads option: what used to go into a thread (a delegating reply, what came back, old threads) shows in the conversation, in order. A reply woken by an approval or by handed work coming back continues the same answer, and the earlier replies fold into it: their steps, what they wrote on the way and a colleague's line go under the answer as "Trabalhou por 34s". While a reply works, the live line says what it's doing, or "Esperando você" when it waits on an approval. An empty DM shows the agent's face. (#884)
- **Access requests that give something.** An agent can't ask for a level that would give it no tool: it's told why before anyone is asked (reading gives nothing on a service whose tools all change things). The card says what the level lets the agent do and offers "Perguntar a cada uso" (every change on that connector waits for a yes, except the one just approved), "Liberar sempre" and "Agora não". Each later use gets the same plain card. (#884)
- **Delegation you can follow.** An agent handed work can say it can't do it and why; the request ends as "Não conseguiu · reason" instead of a green done. The doer's DM shows one strip while it works, Execuções says who asked for each run, and an agent's card links to "O que {name} fez". (#884)
- **Connectors in three tabs: by service, by agent and Marketplace.** By service shows each connector with the agents that use it, and its window lists every agent's access to change in place. By agent shows each agent with its services. Marketplace has the search, the categories, the popular services first and Import MCP and Add custom. A Tucano with nothing added starts on Marketplace. (#882)
- **WhatsApp in any workspace.** It used to work only in the default workspace. Each workspace now keeps its own numbers, conversations, QR sessions and Meta keys; a copied workspace doesn't bring them along. (#904)
- **Cancel request.** Whoever asked another agent for something, or an admin, can cancel the request from the conversation or the Board. It stops the work, keeps queued work from starting and cancels the requests that came from it. (#857)

### Changed

- **Access levels as a pill.** The current level is a colored pill with a short menu where each choice says what it means. It replaces the row of three buttons on connectors, the Mac's apps and lent folders, the action rules, WhatsApp and documents. The connector window has a head and three tabs (Agents, Tools, Settings), and the own-app setup for Google and Slack goes one step at a time. (#883)

### Fixed

- **An old request to a colleague no longer comes back.** In a DM or a channel without threads, an unrelated turn could see an older delegation among its open requests and send it again. Open requests now follow the agent, the conversation and where they started; the agent's other open requests there are listed apart. (#857)
- **Antigravity tries once more after an empty answer.** A turn that ended successfully with no text and no tool call used to be saved as an empty reply; it now runs once more. A turn that used a tool is never run again. (#870)
- **GitLab's group setting.** When gitlab.com refuses MCP because no group allows it, the connector says to ask a top-level group owner to allow MCP access, stops retrying on its own and keeps Reconnect. (#886)
- **The Tuca refuses taking the whole team off a skill for all,** as the agent page already did, instead of answering "Nada mudaria" or dropping the change without a word. (#829)

## [0.6.1] - 2026-12-16

> **Em português:**
> - **Melhorado:** voltar pra um Tucano num servidor ficou bem mais leve, no navegador e no app do computador. Antes, cada volta depois do sono, de trocar de rede ou de uma atualização baixava o app e o workspace inteiros de novo, sem compressão: minutos de tela preta numa conexão lenta. Agora o app fica guardado, o resto vai comprimido, e no lugar da tela preta aparece o Tuca trabalhando com "Carregando seu Tucano".
> - **Corrigido:** uma página que nunca recebia o workspace (conexão morta depois do sono, resposta perdida) recomeça sozinha em vez de ficar em branco.
> - **Corrigido:** no Linux, cada notificação travava o app por alguns segundos em alguns sistemas (COSMIC). Agora usa um ícone pequeno e sai na hora.
> - **Corrigido:** o Antigravity num servidor com o agy 1.5.30 entrava, mas falhava em toda conversa com "authentication failed".
> - **Corrigido:** cancelar um pedido delegado fecha a pergunta que era dele, e ela sai de "Pra você". Perguntas de outros assuntos na mesma conversa continuam lá.
> - **Corrigido:** uma resposta do Pi que deu certo depois de uma nova tentativa não termina mais como erro.
> - **Corrigido:** perguntas pendentes antigas aparecem completas pro MCP do Tucano.

### Changed

- **Coming back to a Tucano on a server is much lighter**, in a browser and in the desktop app. Every return after a sleep, a network change or a server update reloads the page, and it used to download the app's 4.2 MB script and styles again and the whole workspace (11.7 MB on a large team), all uncompressed: minutes of a black window on a slow connection. The built files are now kept by the browser for good (their names change with each version), the rest answer "unchanged", text goes compressed (brotli or gzip), and the event stream that carries the workspace goes gzip to pages (the phone apps read it as before). While it waits, the page shows an opening screen in place of the blank window: the Tuca at work, a progress bar and "Carregando seu Tucano", and after 8 s a word that it's taking longer than usual. The server's page has it before the app's script arrives, and the app keeps the same screen until the workspace comes, so nothing flashes between the two. (#877)

### Fixed

- **A page whose first state never came starts over instead of staying blank.** If the request for the workspace failed, hung (a dead connection after a sleep, now cut at 20 s) or its answer was lost, the page waited until someone reloaded it by hand. (#877)
- **Linux notifications no longer freeze the app.** They used the 1024 px app icon, sent as about 4 MB of raw pixels with every notification; on some notification servers (COSMIC) each one blocked the app for about 9 s. They now use the 64 px tray icon. (#872)
- **Antigravity on a server with agy 1.5.30.** Its new login files (`antigravity-oauth-token-unified` and `-session`) weren't linked into each turn's home, so sign-in worked but every turn failed with "authentication failed or timed out". They are linked now, and agents still can't read them. (#859)
- **Cancelling a delegated request closes its own question.** It used to end every waiting question by that agent in a shared thread and leave the question open, so the card stayed in For you and couldn't be removed. Now only the request's question ends, it closes with it and leaves For you. (#867)
- **Pi turns recovered by an automatic retry end well.** A turn whose retry delivered a reply ended as an error; Pi's retry result now clears it, or shows the final error when retries run out. (#842)
- **Older pending questions over MCP.** `get_state` now includes the question and partial answers of cards stored the older way. (#871)

## [0.6.0] - 2026-12-15

> **Em português:**
> - **Novo:** a Loja, na barra lateral. Agentes e times prontos, de graça, que você revisa antes de adicionar: quem entra, as rotinas, o canal e o que precisa ligar. Começa com o Otto, que confere a segurança das dependências dos seus repositórios e abre o pull request da correção. Agentes novos chegam pela Loja, sem precisar atualizar o app.
> - **Novo:** publique os seus agentes e times na Loja. Eles passam por revisão antes de aparecer, com o seu nome e as suas redes, e você acompanha tudo em Loja › Minhas.
> - **Novo:** a conta do Tucano, opcional, só pra publicar. Entra com um código por e-mail, sem senha, e mostra os seus Tucanos. Nada dos seus agentes, conversas ou chaves vai pra ela.
> - **Novo:** o GitLab na loja de conectores.
> - **Melhorado:** as contas de assinatura conectadas podem ser renomeadas e mostram quais agentes usam cada uma.

### Added

- **The Loja, a store of ready-made agents and teams.** In the sidebar, after Operação, and in Leve from "Alguém novo": free official and community items, one kind at a time, each with a page that says how the work goes, what has to be connected and what stays with you; a team's member can be taken alone. Nothing is created before a review that shows who comes in (an agent whose @ is taken gets another, never touching the one that exists), the routines and the channel, and which services are already connected. "Já ligar as rotinas" is on by default for official items and off for community items. A service that isn't connected yet doesn't hold anything back: the agent remembers what it needs, and the day a connector for it is added the access comes in by itself. A service that needs no sign-in comes in as an ordinary connector. An official item's agent that comes with a computer uses yours, as you (no Docker); a community item's gets an isolated Linux one. It starts with Otto (dependency security on GitHub or GitLab with cve.now: opens the fix as a pull request, never merges). New items, official ones included, come from tucano.sh's catalog with no app update; an item this version can't read is left out on its own, and the last catalog stays available offline. With people in a Tucano, only admins see it. (#873)
- **Publishing in the Loja.** "Publicar na Loja" picks agents from your Tucano, writes the page, shows it as it will look and asks you to agree to the Loja's rules before it goes to review; keys and passwords are caught before anything leaves. Loja › Minhas shows each publication's status and versions, sends a new version (also brought up to date from the agent as it is now) and takes an item out. Your name and handles on X, LinkedIn, Instagram, YouTube, GitHub and TikTok show by your items; only handles are kept. (#873)
- **An optional Tucano account.** Configurações › Geral › Conta do Tucano signs in with an email code, no password; nothing needs it except publishing. When a Tucano's owner signs in, that Tucano is linked to the account and the card lists the account's Tucanos, each of which can be taken out (which signs it out there). Linking sends only a random id made for it (never the usage telemetry id), the Tucano's name, platform and version: no agents, conversations, memories or keys. Someone else on a team's server signs in for themselves, and a copied workspace never carries the session or the link. (#873)
- **GitLab in the connector store.** GitLab's own MCP server (free on every tier): the sign-in registers Tucano by itself and asks only for the `mcp` scope, and agents read files, create branches, commit and open merge requests. On gitlab.com a group owner has to allow MCP access in the top-level group's settings once. (#873)

### Changed

- **Connected subscription accounts can be renamed** in Configurações › Modelos › Contas, and each one shows which agents use it. (#874)

## [0.5.0] - 2026-12-14

> **Em português:**
> - **Novo:** mini-apps. Quando uma resposta fica melhor como algo pra usar do que como texto (muitos itens pra decidir, opções lado a lado, números pra mexer, uma lista que você vai marcando), o agente monta um app embaixo da resposta. Ele abre em tela cheia, pode ficar fixado na barra e busca os dados de novo cada vez que abre, sem gastar IA. O app guarda os próprios dados: uma lista de tarefas continua lá amanhã e, num canal, o time inteiro vê e marca a mesma lista. Um botão "Pedir" escreve o pedido pro agente na conversa pra você enviar. Tudo o que o app manda pra um serviço de fora pede sua confirmação antes. Funciona no modo completo e no Leve.
> - **Novo:** no computador, ⌘F busca só na conversa aberta, o ⌘K mostra as conversas recentes, ⌘/ lista os atalhos e Ctrl+Tab alterna entre as conversas recentes.
> - **Novo:** o sino de atividade mostra o que espera por você, o que os agentes estão fazendo e o que entregaram. Arrastar um arquivo pra um canal ou agente na barra anexa no rascunho dele.
> - **Melhorado:** o app volta de onde você parou de ler, a barra lateral recolhe por inteiro (⌘⇧B), tem modo foco (⌘⇧F) e densidade de leitura em Configurações › Aparência.
> - **Melhorado:** conversas longas e várias respostas chegando ao mesmo tempo ficaram bem mais leves.

### Added

- **Mini-apps.** When a reply works better as something to use than as text (many items to go through, options side by side, numbers to play with, a list to keep), the agent makes a small app under its reply. It opens full screen, can be pinned to the sidebar, and fetches its data each time it opens, with no model call. It keeps data of its own in Tucano: a to-do list is still there tomorrow, and in a channel the whole team sees and ticks the same list. A button can write a request to the agent in the conversation for the person to send, and the agent can change the app's data from the chat. Anything the app sends to a service is shown in full and confirmed in Tucano's own dialog first, and is recorded as an approval. The page runs isolated, with no network. Apps show in the full view and in Leve, with a **See all** page and shortcuts on Leve's Home. (#868)
- **Find in a conversation, recent conversations and shortcuts.** ⌘F (Ctrl+F) searches only the open conversation, ⌘K lists recent conversations and quick actions, ⌘/ (Ctrl+/) shows every shortcut, and Ctrl+Tab cycles through recent conversations. (#861, #862)
- **Activity inbox and file drops.** A bell in the sidebar header shows what waits for you, what the agents are doing and what they delivered. Dropping a file on a channel or agent in the sidebar attaches it to that conversation's draft. Bursts of routine notifications come grouped. (#862)

### Changed

- **The app reopens where you were reading**, with the thread and window size you left. (#851)
- **Adaptive sidebar, focus mode and reading density.** The sidebar collapses fully (⌘⇧B), focus mode (⌘⇧F) gives the conversation the whole window, and reading density moved to Settings › Appearance. (#860)
- **Lighter long chats.** Long histories keep only the rows near the screen mounted, finished replies reuse their rendered Markdown, streaming slows its updates when frames arrive late, and secondary screens load on demand. (#863)

## [0.4.1] - 2026-12-12

> **Em português:**
> - **Melhorado:** o app abre mais rápido e trocar de canal ficou bem mais leve em workspaces com muita conversa.
> - **Corrigido:** agentes num Endpoint que repete o uso a cada pedaço da resposta (vLLM) contavam milhões de tokens numa resposta curta e paravam no limite. Agora cada chamada conta uma vez.
> - **Corrigido:** backup e restauração mais seguros: uma restauração interrompida continua de onde parou e o workspace anterior fica guardado até terminar.
> - **Corrigido:** rascunhos não se perdem quando o envio ou o upload falha, e documentos movidos de pasta continuam legíveis pelo agente.
> - **Corrigido:** chamadas de webhook ficam guardadas até serem entregues, e rotinas não começam de novo com um pedido velho.

### Changed

- **Faster startup and channel switching in large workspaces.** History loads with indexed reads per conversation, the message list draws the latest 16 rows first and adds older ones as you scroll, and the production renderer is minified (main bundle 5.86 MB → 3.57 MB). On a Mac with 30,000 messages, switching channels went from about 60 ms to 24 ms. (#850)

### Fixed

- **Endpoint usage counted once per call.** A server that repeats the running usage on every streamed chunk (vLLM with continuous usage stats) had a short answer counted as millions of tokens, which stopped the agent at its limit. Each call now counts the last usage it sent. (#848)
- **Safer backups and restores.** The swap plan is saved before files move, an interrupted restore resumes, the previous workspace is kept through recovery, daily snapshots are published only after they succeed, and archives are checked for size, length and CRC. (#844)
- **Documents and drafts survive failures.** Documents stay readable after a folder move, uploads reserve their names and clean up partial writes, and a draft whose send or upload fails stays there to try again. (#845)
- **Webhook deliveries and routine starts.** Deliveries are kept until handed to the agent and retried on temporary refusals, stale routine starts are cancelled, and outdated connector baselines are ignored. (#846)
- **Weekly reports, ports and test runs.** Weekly reports read only their own window, MCP ports are reserved next to the Git and webhook ones, and the Helm chart's `appVersion` follows the app's version. (#847)

## [0.4.0] - 2026-12-11

> **Em português:**
> - **Novo:** agente especialista. Ao criar um agente (ou um colega, no Leve), você diz o que ele vai fazer e ele estuda antes de começar: pesquisa o assunto, lê os links e arquivos que você passar e guarda o que aprendeu como habilidades. Você acompanha numa tela o que ele está lendo e aprendendo, e pode passar mais fontes no meio. Enquanto estuda ele não atende ninguém. No fim, ele escreve como vai trabalhar e você aprova. Um agente que já existe também pode se especializar, e dá pra deixar ele estudando toda semana.
> - **Novo:** "Ajudar a melhorar o Tucano": números de uso anônimos, nunca o que você escreve, nomes, arquivos ou quem você é. Vem desligado pra quem atualiza (o app pergunta uma vez) e marcado no fim da introdução de quem instala. Dá pra mudar em Configurações.
> - **Corrigido:** agentes no Antigravity (Gemini) voltaram a ver a imagem anexada.

### Added

- **Specialist agents.** Creating an agent (or a colleague in Leve) starts from what it will do. Tucano drafts the agent and the topics to study, and with **Study before starting** on, the agent researches each topic, reads the links and files you give it (PDF, Word, spreadsheets, CSV, text), and keeps what it learned as skills. "Your case" is always one of the topics. A screen of its own shows what it's reading and what it learned, and takes more sources while it studies. A studying agent answers no one until it's done, or until you stop it. At the end it proposes its own instructions in its DM, which you apply, edit or undo. Existing agents can be specialized from their page, and **Keep studying** re-studies every week. (#840)
- **Opt-in anonymous usage data.** **Help improve Tucano** sends counts, durations and choices from closed lists to Tucano's own server in Brazil: how many agents and routines there are, how many replies they make and how long they take, which engine and model, which kind of error. It never sends what anyone wrote, a name, a file, an address or who someone is. It's off for installs that update (the owner is asked once), checked on the last screen of a new install's introduction, and can be changed in Settings. `DO_NOT_TRACK=1` or `TUCANO_TELEMETRY=off` force it off. Everything sent is listed in `docs/telemetry.md`. (#839)

### Fixed

- **Antigravity agents see attached images again.** agy 1.5.29 keeps the images it hands the model in a new folder, which Tucano's permissions blocked, so a screenshot never reached a Gemini agent. (#838)

## [0.3.9] - 2026-12-11

> **Em português:**
> - **Novo:** o ⌘K busca nas mensagens. A partir de 2 letras aparece o grupo "Mensagens", com o trecho achado, quem escreveu e onde; clicar abre a conversa naquela mensagem (ou a thread). Ignora acento e mostra só o que você pode ver.
> - **Melhorado:** agente novo vem sem limite de tokens no mês. Quem quiser um teto liga "Pôr limite no mês", na página do agente ou nas Configurações.
> - **Melhorado:** agentes no Endpoint próprio (OpenRouter, Ollama, LM Studio…) não param mais depois de 60 chamadas ao modelo numa resposta.
> - **Corrigido:** num servidor, entrar de novo no Claude Code (ou em outro programa) com o login antigo ainda lá não fecha mais a tela antes de você colar o código.

### Added

- **⌘K finds messages.** From two letters on, a **Messages** group lists the messages that have the words, with the words around them, who wrote it and where; a click opens the conversation on that message, and a reply in a thread opens the thread. It ignores accents and case, shows only what each person may see (the history's rule in a team), and covers the newest 20,000 messages of the last 180 days, one search at a time, so it never holds the app up for others. (#833)

### Changed

- **New agents come with no monthly token limit.** The default used to be 2 million, and the field read 0 as "no limit". A switch, **Cap the month**, now sits on the agent's page and in Settings › Agents › Limits: off, the agent uses what it needs; on, the figure appears, starting at 2 million. Agents that already exist keep the limit they have. (#831)
- **Agents on an endpoint have no cap on model calls.** An agent on OpenRouter, Ollama, LM Studio, vLLM or a company proxy stopped after 60 model calls in one reply; it now goes on until it answers, or until you stop it. (#830)

### Fixed

- **Signing in again on a server waits for the code.** With the old login still there (a Claude plan at its weekly limit, say), the sign-in screen counted as done after a few seconds and ended the CLI while the code was being copied, so the next try's code was refused ("That code wasn't accepted"). Now it waits for the CLI to finish, and a refused code shows the CLI's words. (#835)

## [0.3.8] - 2026-12-10

> **Em português:**
> - **Novo:** agentes no WhatsApp. Ligue um número pelo QR code (o seu ou um só dos agentes) ou pela API oficial da Meta e escolha, na página de cada agente, com quem ele fala lá: manda sozinho, pergunta antes com o texto exato ou só lê. Ele escreve como você, mostra "digitando…" e fica quieto um tempo quando você responde pelo celular. Ligar pelo QR não é o jeito oficial da Meta, e o WhatsApp pode banir o número.
> - **Novo:** agentes podem rodar no GitHub Copilot CLI, no seu plano do Copilot.
> - **Novo:** entrar no GitHub com um código, sem colar token.
> - **Melhorado:** convidar alguém cabe numa janela só, e a pessoa chega com boas-vindas.
> - **Melhorado:** as ferramentas dos agentes têm nomes em inglês, e os textos do app ficam em catálogos de idioma.
> - **Melhorado:** as Configurações ficam no meio da janela.
> - **Corrigido:** agentes no OpenCode mostram o que o modelo está pensando.
> - **Corrigido:** no Mac, os botões laterais do mouse voltam e avançam.
> - **Corrigido:** o Pi roda no Windows quando instalado pelo instalador oficial.

### Added

- **Agents on WhatsApp.** Link a WhatsApp number by QR code in Settings › Phone (your own number or one just for the agents), then choose on each agent's page, under Channels and skills, which contacts it answers there: it sends on its own, asks you first with the exact text, or only reads. The agent writes as the number's owner, shows "typing…" and keeps a person's pace; one agent answers each contact; "sends on its own" holds even for someone who never wrote, and the number's page says plainly that linking by QR can get the number banned; when you answer from the phone, the agents stay quiet in that conversation for a while (30 minutes by default). A message that would go alone waits for you when the reply read anything from outside other than that conversation. Each contact's messages wake the agent in a thread of their own in its DM with you. Only admins reach WhatsApp through an agent. A number can also be on Meta's official WhatsApp Cloud API: Tucano checks its keys, keeps them encrypted and subscribes the webhook by itself (through tucano.sh on the desktop), and outside 24 h of the contact's last message agents send only its approved templates. One-to-one conversations only for now; no groups. The link runs in a separate program built on whatsmeow, licensed GPL-3.0 (`native/whatsapp`). (#823, #827)
- **GitHub Copilot CLI.** Agents can run on [GitHub Copilot CLI](https://github.com/features/copilot/cli), on your Copilot plan, with the same governance as the other harnesses: only Tucano's tools reach the model (plus page reading when the agent has the web), so Copilot's own shell, file tools and skills stay off. Each reply runs with a `COPILOT_HOME` of its own and hooks off, so your settings, MCP servers, plugins and hooks don't load; the login stays in your system's credential store, and git's search stops at the reply's folder, so a repository around Tucano's data folder can't bring its instructions in. The card says the login isn't checked (no command does it without spending a request): a missing login shows on the first reply, as the sign-in error. The model list is the one `copilot help config` gives, and a model that takes no reasoning effort runs without one. Spend comes from the usage file Copilot writes at the end of each reply, so the per-reply budget can't pause a Copilot reply midway (Copilot's own `--max-ai-credits` caps in AI credits, which the budget's tokens don't convert to). Images attached in the chat go along with the message. Thanks [@LittleGuava](https://github.com/LittleGuava)! ([#149](https://github.com/eduwxyz/tucano/pull/149)) (#149)
- **Sign in to GitHub with a code instead of a token.** Adding GitHub from the connector store, its page and each person's own account have **Sign in with GitHub**: Tucano shows a code, you type it at github.com/login/device and allow **Tucano Agents**, Tucano's own GitHub App. The agents then reach only the repositories you install the app on, with write access to contents, pull requests and issues and read access to actions and checks. The access lasts 8 hours and Tucano renews it by itself, with no app secret on your computer (the device flow takes none); after six months without use, or if the access is taken back on GitHub, the connector says to sign in again. When the app isn't installed anywhere yet, the window says where to install it. A pasted token still works as before. (#820)

### Changed

- **Inviting someone takes one window, and they arrive to a welcome.** In the full view, **+ Invite someone** sits in the sidebar's PEOPLE; in Leve, Home offers it while you're alone on a server. The first invite asks the team's name, so nothing reads "Eduardo's team" any more. An invite takes the person's name, what they do and the role (what they see starts at everything), and comes back as a ready message with WhatsApp, e-mail and copy. It stays in PEOPLE (Leve: Pessoas) until used, with **Make another link** and **Cancel invite**, and whoever invited gets a notice with **Say hi** when the person joins. The person sees one entry page in their browser's language (the team, who invited them, who's already there, the agents, their name filled in) instead of two screens asking their name twice, then lands in a conversation with the Tuca that introduces the team (Leve: a first-day Home). An empty channel or group with more than one person now says the same as its message field: an agent only acts when you @ it. (#825)
- **Settings sits in the middle of the window.** Its narrow column no longer hugs the left edge. (#815)
- **Agents' tools and their arguments have English names.** Old names still work for agents and saved rules that use them. (#821)
- **Interface text lives in versioned locale catalogs** (`locales/en.json`, `locales/pt.json`), so a translation can be added or fixed without touching code. (#819)

### Fixed

- **A mouse's side buttons go back and forward on a Mac when they play the page swipe.** Logi Options+ maps an MX Master's side buttons to macOS's swipe back and forward, which reach the window as a gesture and never as a click, so they did nothing in the app. The window's swipe now takes the same step as ⌘[ / ⌘] and the side buttons that send clicks. A trackpad set to swipe between pages with three fingers moves too. Thanks [@GianCdM](https://github.com/GianCdM)! ([#818](https://github.com/eduwxyz/tucano/pull/818)) (#818)
- **OpenCode agents show what the model is thinking.** Models on OpenCode sent no reasoning at all, so the block never appeared, even with **What the model is thinking** turned on. The engine now asks the CLI for it (`--thinking`, which the CLI only takes as on or off) and shows each reasoning part apart from the reply, as Pi agents already do. A thought arrives whole once it ends, so the block appears complete instead of growing. Thanks [@amphetamarina](https://github.com/amphetamarina)! ([#824](https://github.com/eduwxyz/tucano/pull/824)) (#824)
- **Pi runs on Windows when installed with its official installer.** That installer writes `pi.cmd` as `"%node%" "%~dp0pi-launcher.js" %*`, which Tucano didn't read as a shim, so the agent's multi-line instructions went to cmd.exe and every reply failed before it began with "pi.cmd is a script that cmd.exe would run". Tucano now runs `pi-launcher.js` with Node directly, as it does for npm's shims, and with the Node the installer put in `%LOCALAPPDATA%\pi-node` when it installed one. Thanks [@Gujiassh](https://github.com/Gujiassh)! ([#817](https://github.com/eduwxyz/tucano/pull/817)) (#817)

## [0.3.7] - 2026-12-08

> **Em português:**
> - **Novo:** o Tuca lê as rotinas e os agentes como estão antes de mudar alguma coisa. Trocar o horário de uma rotina edita a mesma rotina, em vez de deixar cópias ligadas. Ele também apaga, liga ou desliga várias rotinas num cartão só, arquiva agentes e troca o @ de um agente, tudo com Desfazer.
> - **Novo:** o pedido longo de uma rotina aparece inteiro com "Ver tudo", nas telas de Rotinas e no Leve.
> - **Novo:** as respostas de uma thread aparecem num cartão alinhado com as mensagens dos agentes, com uma prévia da última resposta.
> - **Novo:** dá pra rodar o Tucano num servidor com `docker compose` e no Kubernetes com um chart Helm.
> - **Melhorado:** a primeira vez no app ficou mais curta. Você vê uma prévia do Leve e do Completo antes de entrar, o tour não abre sozinho (fica em "Fazer o tour", embaixo do Tuca) e a primeira mensagem pro agente se escreve e se envia sozinha.
> - **Melhorado:** no Leve: "Nova conversa" nos pedidos ao Tuca, os últimos pedidos na barra, microfone e anexo no campo, os números com Hoje · Semana · Mês, "Precisa de você" fechado quando não tem nada e dicas ao passar o mouse nos números.
> - **Melhorado:** no Completo: o Tuca virou o primeiro da lista de agentes, tem uma linha "Organograma", os canais ganharam "Tirar da barra", o "+" de agentes abre os modelos, a tela de criar agente cabe sem rolar e a página do agente ficou centralizada.
> - **Melhorado:** o texto cinza mais claro ficou mais fácil de ler nos dois temas.
> - **Corrigido:** um agente no Antigravity consegue olhar a imagem que ele mesmo pediu pra ver.
> - **Corrigido:** no Leve, o menu "…" dos números fecha com um clique fora ou com Esc.

### Added

- **The Tuca reads what exists and edits it in place.** New read tools give the Tuca every routine (with its full request and rule) and an agent as it is now (instructions, model, access, connectors, skills). Changing a routine's time now edits that routine instead of adding a copy next to it, and a second routine with the same name for the same agent is refused. New cards delete, turn on or turn off several routines at once and archive agents; a handle can be changed, with mentions in routines and instructions rewritten. Every card has Undo. (#810)
- **A long routine request shows whole.** The Routines panels and Leve's routine screens show the first lines of a long request with Show all / Show less. (#810)
- **Thread replies in a card.** Under a message, the replies in its thread and the requests it started show in one card aligned with the agents' messages, with a preview of the latest reply or its live state. (#812)
- **Run Tucano with Docker Compose or on Kubernetes.** A `docker-compose.yml` (hardened like the Pro servers, port bound to localhost) and a Helm chart in `charts/tucano` (one pod with its own volume, optional Gateway route and OpenTelemetry sidecar, `helm test` suites). The chart refuses more than one replica, since one Tucano is one SQLite database. (#798, #807, #811)

### Changed

- **A shorter first run.** The Tuca's first words are plainer, "Build from scratch" is one of the options, and the step that picks Simple or Complete shows a large preview of each one, which grows into the app after Enter. The tour no longer opens by itself: it waits behind "Take the tour" under the Tuca. The first message to the new agent types itself and is sent. (#813)
- **Simple mode.** "New chat" in conversations with the Tuca; the latest requests under "Requests to Tuca"; dictation and attach in the composer; the numbers card switches with Today · Week · Month, keeps one height and shows zeros on empty days; "Needs you" is collapsed when empty; hints on the numbers. (#813)
- **Complete mode.** The Tuca is the first agent in the sidebar and the back/forward arrows are gone (⌘[ and ⌘] still work). An "Org chart" row, "Remove from sidebar" on channels, and the sidebar checklist moved from the workspace menu to Settings › Appearance. The agents "+" opens the templates; that screen fits without scrolling. The agent page is centered and its monthly limit reads in millions of tokens. (#813)
- **More readable gray text.** The lightest text color passes the WCAG AA contrast ratio in both themes. (#813)

### Fixed

- **An agent on Antigravity can look at an image it asked for.** The CLI saves the image to a file and asks the model to read it; that read was blocked. It's now allowed for that folder only. (#812)
- **The numbers menu in Simple mode closes on an outside click and on Escape.** (#813)

## [0.3.6] - 2026-12-07

> **Em português:**
> - **Novo:** um vídeo anexado toca direto na conversa, e um link do YouTube ganha um cartão com a capa que abre o vídeo no navegador.
> - **Novo:** um pedido que outro agente fez aparece na DM como uma linha dobrada, no lugar em que chegou, e não conta mais como mensagem não lida.
> - **Novo:** "Atualizar modelos" em Ajustes › Modelos dos agentes busca de novo a lista de modelos de cada programa e avisa o que entrou e o que saiu.
> - **Corrigido:** um agente no Antigravity com a Web ligada agora lê a página, em vez de só pesquisar.
> - **Corrigido:** num computador ligado a um servidor, o app abre no servidor em vez de voltar sempre pra tela de boas-vindas.
> - **Corrigido:** quando uma skill não pode ser desmarcada num agente, o app diz por quê, em vez de a caixa voltar sem aviso.
> - **Corrigido:** numa lista da resposta, um detalhe longo quebra à direita e não espreme mais o nome.

### Added

- **Videos play in the conversation, and YouTube links get a card.** A video attached to a message plays in an inline card (paused until you press play, Open and Save kept); in the composer a waiting video shows a play glyph. A finished message with a YouTube link (watch, youtu.be, shorts, live, embed) gets one card per video with its thumbnail, which opens the video in the browser. The message text is left as written. (#717).
- **A request between agents is a folded line in the DM.** A request another agent made to a DM's agent shows as one line where it came in: who asked, when, its state, the start of the request, what is new in its thread and the deadline. Opened, it shows the whole request and a way into the answers. The request and its thread no longer raise the unread count; an approval asked there still does. (#519).
- **Refresh models.** Settings › Agent models has a Refresh Models button: it rechecks the signed-in harnesses, forgets their cached model lists and says in a toast what was added or removed for each one. (#748).

### Fixed

- **An agent on Antigravity reads a page.** With Web on it could search and nothing else: Antigravity CLI lists a page read among its tools and hands it to no model, so asked for what a page says (a release page on GitHub) the agent searched over and over, or said it had no tool for it. It now reads the page with Tucano's own page read, which its instructions name; the search stays the CLI's. A long page comes in parts, because the CLI keeps a tool's answer over 10 KiB in a file the agent can't open. With Web off there is no page read, as before.
- **A computer paired to a server opens on the server.** When this computer's own Tucano was never set up, leaving the server once with Back to this computer made every later launch open on the welcome screen, with the server loaded behind it. The app now opens the saved server once per run while the local introduction hasn't been done. (#803).
- **An agent's page says why a skill can't be unticked.** Unticking a skill set for everyone, on the only agent of the team, did nothing; the box is now disabled with its tooltip. A save the server refuses shows its reason above the list instead of the box springing back. (#804).
- **A long detail in a list wraps on the right.** In a reply's item list, a long detail no longer squeezes the item's name to one letter per line (#808).

## [0.3.5] - 2026-12-06

> **Em português:**
> - **Corrigido:** no Pro ou num servidor, o Antigravity entrava mas os agentes diziam que o login não estava valendo. Agora as conversas usam o login feito.
> - **Corrigido:** o login de um programa pelo navegador (no Pro ou num servidor) ganhou as teclas ←, → e Tab. O Antigravity mostra os termos com "Previous" e "[Done]" lado a lado antes do login, e só dava pra mexer pra cima e pra baixo. O botão de abrir a página de login também não abre mais a página de termos.
> - **Novo:** de 1º de dezembro a 6 de janeiro o app se veste pro Natal: vermelho no lugar do laranja, gorro no Tuca e nos agentes, luzinhas e neve. Dá pra desligar em Ajustes.
> - **Novo:** o LogBrew entrou na loja de conectores, em Desenvolvimento.
> - **Novo:** no Linux com Omarchy, o app pode seguir as cores do tema do sistema ("Cores do Omarchy", no menu do workspace).
> - **Corrigido:** um servidor abre numa rede lenta e não fica recarregando sem parar.
> - **Corrigido:** um banco de dados marcado com uma versão à frente das migrações recebe as tabelas que faltam.

### Added

- **Christmas decoration.** From December 1 to January 6 the app turns red instead of orange, Tuca and the agents wear a hat, and lights and snow show at the top. It goes back by itself, and Settings can turn it off.
- **Omarchy colours.** On Linux with Omarchy, the workspace menu offers "Omarchy colors": the window follows the desktop theme, light or dark, and changes with it.
- **LogBrew in the connector store.** Errors, logs, traces and product analytics from [LogBrew](https://logbrew.co)'s official MCP server, in Development next to Sentry. It signs in through the browser with dynamic registration, so there is no app to set up first.

### Fixed

- **Antigravity signed in on a server works in the agents' turns.** On Linux with no Secret Service (a server, Tucano Pro) agy keeps the sign-in in a file of the home folder, which each turn's own home didn't have, so every turn said the login was not valid. The turn's home now links to it.
- **Signing a program in from the browser reaches side-by-side choices.** The sign-in window had only ↑ ↓ Enter Esc; it now has ← → and Tab too. Antigravity CLI shows its terms with Previous and [Done] side by side before the sign-in, and [Done] was out of reach. The "Open the sign-in page" button no longer offers a terms or privacy page.
- **A database counted past its migrations gets the tables they make.** A file whose schema number was ahead of the build ran no migration and kept missing tables for good; the tables are now created by name.
- **A server opens on a slow network, and never reloads in a loop.** The first state a window loads carried every finished reply's steps whole, with what each step sent and got back: on a team with months of use that is most of its weight (20 MB on ours). Those steps now come in brief (what each did, how it went, how long it took), which is all the conversation and the board show until someone opens them; opening the steps, on a reply or on a board card, brings the rest. In a browser, the page waited only a minute for that first state before reloading, so on a slow network it reloaded every few seconds and never opened: it now gives it five minutes, and closes the old line before reloading.

## [0.3.4] - 2026-12-05

> **Em português:**
> - **Mudou:** as respostas dos agentes ficaram mais fáceis de ler: letra maior, linhas mais curtas e mais espaço entre os parágrafos. Uma resposta antiga e comprida fica dobrada atrás de **Ler tudo**, e a última sempre aparece inteira. Os agentes também foram orientados a responder primeiro e em parágrafos curtos, sem títulos e sem listas de "**Rótulo:** texto".
> - **Novo:** um texto pra mandar pra alguém (e-mail, WhatsApp) chega como um cartão com o destinatário, o assunto e um botão de copiar. Uma lista de coisas com situação (pronto, falhou, esperando) chega como um cartão que conta cada situação e põe os problemas primeiro.
> - **Mudou:** no modo Completo, uma resposta trabalhando mostra uma linha só com o que o agente está fazendo, o relógio e as últimas ações. Ao terminar, diz o que ele mexeu ("14 comandos gh · 2 consultas no Supabase") em vez de contar passos. Sumiram as linhas de "Pensou" e "Respondeu", e uma aprovação vira uma marca no passo que ela liberou.
> - **Novo:** no Leve, uma versão nova pronta aparece na barra lateral, e Ajustes mostra a versão com o botão pra atualizar. Depois de atualizar, a janela de novidades abre no Leve também, como no Completo.
> - **Novo:** no Windows e no Linux, Alt+← e Alt+→ voltam e avançam. Os botões laterais do mouse fazem o mesmo em qualquer sistema.
> - **Novo:** dá pra importar um arquivo **.skill** (ou um .md solto) na página de Skills.
> - **Novo:** um conector próprio pode ter um tempo limite de 1 a 900 segundos por chamada (o padrão segue 120 s). Serve pra servidores lentos, como o MCP do Xcode num projeto grande.
> - **Novo:** o Tuca pode propor mudar a cor de um agente e ligar ou desligar as skills dele, no mesmo cartão de ajuste.
> - **Mudou:** ao digitar **@**, cada agente que não está na conversa aparece numa linha com o seu próprio **Abrir DM**. Numa DM, o menu avisa que só o agente dali responde.
> - **Corrigido:** no Hermes, desligar a web não tira mais as ferramentas do Tucano, e elas continuam lá depois que o app reinicia.

### Changed

- **Replies that read well.** Agent replies use larger text, shorter lines and more room between paragraphs; older long replies fold behind **Read all**, and the latest stays open. Single line breaks are kept, and a numbered list that doesn't start at 1 renders as a list. The system prompt gains a short writing guide: answer first, in short paragraphs, without headings or lists of "**Label:** text" lines (#795).
- **A quieter run in the full mode.** While it works, a reply shows one line with what the agent is doing, the clock and its last actions; when done, one line says what it touched ("14 gh commands · 2 Supabase queries") instead of a step count. No rows for thinking or for the reply itself, a retried call is one row, an approval is a mark on the step it allowed, and the channel router's line shows only when the pick isn't obvious (#792).
- **Agents outside the conversation in the @ menu.** Each one has its own row with its own **Open DM**, and in a DM the menu says only that DM's agent replies there. Thanks to @stefanosandes (#510).

### Added

- **Two reply blocks.** ```` ```draft ```` is a text for someone to send, drawn as a card with who it goes to, the subject, where it goes and copy buttons. ```` ```items ```` is a list of things with a state each, drawn as a card that counts them by state and puts problems first (#795).
- **A new version in Simple.** A downloaded version shows in the sidebar, Settings shows the version with its update button (or a Download link when the app can't update itself), and after updating the What's new window opens in Simple as it does in Full. Thanks to @stefanosandes (#786).
- **Back and forward with Alt+← / Alt+→** on Windows and Linux, and with the mouse's side buttons everywhere. ⌘[ / Ctrl+[ keep working (#794).
- **Import a .skill file** (or a loose .md) on the Skills page; a loose .md without a name takes the file's. Thanks to @luizcalazans16 (#778).
- **A call timeout per custom connector**, from 1 to 900 seconds (120 by default), set when adding it or later in its details. Thanks to @Gabriel-Cervo (#780).
- **The Tuca's adjust card can change an agent's color and its skills.** A skill is not taken off the only agent that follows it, since a skill with no one listed is everyone's. Thanks to @GianCdM (#784).

### Fixed

- **Hermes keeps Tucano's tools.** With web off, the gateway tools dropped out; and after a restart the gateway moved to a new port, so the daemon's cached address failed until the next reconnect. The port, the kept agents' tokens and their last tool lists now survive a restart. Thanks to @GianCdM (#774).

## [0.3.3] - 2026-12-04

> **Em português:**
> - **Corrigido:** depois que o computador dorme, o Tucano num servidor volta sozinho. Antes ficava em "não respondeu" ou com a tela em branco até clicar em "Tentar de novo". Agora o app diz que está reconectando e tenta de novo sozinho, e na hora em que o computador acorda ou você volta pro app. Vale pra qualquer servidor, Pro ou seu.
> - **Novo:** uma rotina pode rodar quando um serviço chamar: GitHub, Stripe, Zapier, n8n ou um script. Ao criar, você escolhe de onde vem a chamada, e o Tucano mostra o passo que falta lá, com o endereço e o segredo, e avisa quando a primeira chamada chega. Funciona no servidor e no seu computador.
> - **Mudou:** com mais de uma conta no mesmo agente (dois planos do Codex, por exemplo), quando o limite de uma acaba a resposta passa pra próxima sozinha. **Uso e limites** mostra os limites de cada conta, e do plano Go do OpenCode.
> - **Novo:** cada agente pode ter até quatro modelos reserva, tentados em ordem quando o principal está sem limite.

### Added

- **Routines called from outside.** A new routine can run **When a service calls**: GitHub, Stripe, Zapier, n8n or a script, or Standard Webhooks. After it's created, the same window shows the step left in that service (address and secret side by side) and confirms when the first call arrives. Every address needs a secret. On a server, calls go to `/gatilho/<id>`; on a computer, through the relay on tucano.sh (#777).
- **Up to four reserve models per agent**, each with its own model and login, tried in order when the main model is out. **+ Outra reserva** on the agent's page adds one (#781).
- **Every account's limits in Usage and limits.** Each added Codex and Claude Code account has its own section, and OpenCode 2 shows the Go plan's rolling, weekly and monthly meters when it's signed in through the OpenCode Console (#781).

### Changed

- **Account switching is on by default.** When a harness has more than one login, a reply that finds the current one out of quota moves on to the next, before the reserve models. An agent pinned to one account stays on it (#781).

### Fixed

- **A server comes back by itself after the computer sleeps.** Its page reloaded before the network was back and was left on "didn't answer", or blank, until a click on Try again. The app now says it's reconnecting, tries again by itself, and tries at once on wake, unlock or focus. A load with no answer in 15 s and a 5xx from the proxy in front are retried too, and a crashed page is made again in place. This works with a server of any version. An updated server also waits for an answer before reloading (#788).

## [0.3.2] - 2026-12-03

> **Em português:**
> - **Mudou:** no Leve, clicar num colega (na barra lateral, em "O time agora", em Todo o time, num grupo ou em Pessoas) abre a conversa com ele. A página dele, com o que faz, rotinas e regras, fica a um clique: na foto e no nome no topo da conversa, e o "Conversa" leva de volta.
> - **Novo:** o ⌘K acha páginas da wiki e documentos pelo título e pelo texto, e cada resultado fica numa linha só.
> - **Novo:** um servidor aberto no navegador tem o botão **Abrir no app do Tucano**, que conecta o app desktop com um clique, sem copiar código nem link.
> - **Corrigido:** um conector com login no navegador que ficou com erro depois de uma renovação que falhou tem de novo o botão **Autorizar no navegador**. Antes só havia "Conectar de novo", que nunca abria o navegador.
> - **Corrigido:** com o Hermes instalado, cada abertura do Tucano montava um ambiente novo de uns 350 MB por workspace e nunca apagava o anterior. Agora ele é montado só quando um agente usa o Hermes, uma vez por versão, e os antigos são apagados.
> - **Corrigido:** no Windows, o OpenCode funciona sem o Modo de Desenvolvedor, e o Antigravity é achado em `~/.gemini/bin` e conecta ao MCP do Tucano com um clique.

### Changed

- **A click on a colleague in Simple opens the conversation with them.** The sidebar's team, the home's "O time agora", the whole team, a group's colleagues and a person's "Cuida de" open the DM instead of the colleague's page. Their face and name at the top of the conversation open the page, whose way back is that conversation (#773).

### Added

- **⌘K finds wiki pages and documents** by title and text, up to six of each under the usual hits, and each row stays on one line. Thanks to @nicocelli (#761).
- **Open a server in the desktop app from the browser.** A server opened in a browser has **Open in the Tucano app**, which makes a one-time code and hands it to the app through its `tucano://connect` link (#772).

### Fixed

- **Authorize in the browser on an OAuth connector left in error.** A failed token renewal left the connector in error with only Reconnect, which never opens the browser. Thanks to @luizcalazans16 (#765).
- **Hermes no longer piles up ~350 MB per app start.** Its dependency environment is built on the first Hermes turn, once per root and per Hermes version, and the unused ones are removed. Thanks to @nicocelli (#752).
- **OpenCode and Antigravity on Windows.** OpenCode's `auth.json` falls back to a hardlink, then a copy refreshed on a new login, when a symlink isn't allowed; Antigravity is found in `~/.gemini/bin`, and Settings › Harnesses connects it to Tucano's MCP in one click. Thanks to @marioluciofjr (#766, continuing #726).

## [0.3.1] - 2026-12-02

> **Em português:**
> - **Novo:** um documento em Markdown aberto no painel do lado tem o botão **`</>`**, que troca entre o texto formatado e o Markdown puro, do jeito que o agente escreveu.
> - **Corrigido:** numa pergunta de um agente, a resposta escrita em **Outra coisa** era uma linha só: um texto comprido corria pro lado e parecia sumir. Agora o campo cresce com o texto, e Shift+Enter quebra a linha.
> - **Corrigido:** num Tucano com mais pessoas, quem vê um setor mandava mensagem direta pra um agente desse setor e não recebia resposta (só o chefe do setor respondia). Agora todos os agentes do setor respondem, e quem escreve pra um agente que não pode usar vê uma linha dizendo isso, em vez de silêncio.
> - O README ganhou uma versão em turco.

### Added

- **Markdown source in the side panel.** A Markdown document opened in the side panel has a **`</>`** button that switches between the formatted text and the raw Markdown the agent wrote. Thanks to @apoapostolov (#646).
- **The README in Turkish** (`README.tr.md`), linked from the language switcher. Thanks to @Burakceliks (#741).

### Fixed

- **"Something else" grows with the answer.** On an agent's question card, the answer typed under Something else was a single line, so a long one scrolled sideways out of view and looked gone. It is now a box that grows with the text; Enter still sends and Shift+Enter breaks the line (#759).
- **A member who sees a sector now gets answers from every agent in it.** In a direct conversation with any agent of the sector, not only its head, what a member sees is read from the whole team, wherever they write. Where they write to an agent they can't use, a line says so instead of silence. Thanks to @eialanjones (#758).

## [0.3.0] - 2026-11-30

> **Em português:**
>
> A 0.3 traz o **Leve**, um jeito simples de usar o Tucano, e muda como os agentes trabalham num time: com mais de uma pessoa, eles só agem quando alguém marca com @, e respondem numa thread.
>
> - **Novo:** o **Leve**, um jeito simples de ver o Tucano: cada pessoa escolhe Leve ou Completo, com o mesmo time, as mesmas conversas, rotinas e arquivos. Início com o que precisa de você, Pedidos ao Tuca, O que foi feito e Meus arquivos; sem canais nem ferramentas. Troca em Ajustes › Aparência › Jeito de ver. A introdução termina perguntando Leve ou Completo e mostra os planos pra quem não tem nenhuma IA instalada.
> - **Mudou:** num Tucano com mais de uma pessoa, um agente só faz algo num grupo quando alguém marca ele com **@**, inclusive dentro de uma thread e pra responder uma pergunta dele pelo campo (pelo cartão da pergunta continua sem @). A resposta vai numa **thread** daquela mensagem, e o agente lê o que o grupo disse antes. Nenhum agente entra sozinho depois de outro. Numa conversa entre duas pessoas, o agente chamado com @ responde embaixo, como num chat. Sozinho, no computador ou num servidor, tudo segue como antes, mesmo com um convite que ninguém aceitou ou depois que a outra pessoa saiu. As conversas diretas com um agente não mudam. No Leve, uma resposta que chega numa thread aparece na hora embaixo da mensagem ("1 resposta"); antes só aparecia depois de recarregar.
> - **Novo:** o **Leve pra times**. Com mais pessoas no mesmo Tucano: **Conversas** (uma conversa com uma pessoa, que só vocês dois leem, e grupos de pessoas e colegas), **Respostas** a uma mensagem, **Todo o time** por área, **Pessoas** (chamar, o que cada um vê, quem responde por quem, tirar) e, no Início, de quem é cada pedido e o que espera outra pessoa.
> - **Novo:** cada pessoa pode pôr a **sua foto**, que aparece no lugar das iniciais em todo lugar (conversas, grupos, Pessoas, quem leu). Fica mais fácil saber quem é gente (o círculo) e quem é agente (o quadrado com olhos). No Completo, em Configurações › Pessoas › Você; no Leve, em Ajustes › Você › Foto. Num servidor, quem cuida do Tucano também escolhe a **imagem da empresa**, que aparece no topo da barra lateral de todo mundo, no lugar da inicial.
> - **Novo:** no Leve, a ficha de cada colega mostra em **Inteligência** o programa e o modelo que ele usa, e quem cuida do Tucano troca ali, em **Trocar**: os programas prontos no computador e a lista de modelos de cada um, com um toque pra escolher. Antes só dava pra trocar no Completo.
> - **Novo:** num Tucano com mais pessoas, a conta de cada serviço tem um dono: **do time** (uma conta só, que um admin conecta) ou **de cada pessoa** (cada um conecta a sua). O agente usa a conta de quem pediu, e só na conversa privada com essa pessoa. Num canal vale só o que é do time: o que depende da sua conta ele continua na conversa com você, e no canal fica só o aviso de que ficou pronto. Enviar, apagar ou pagar pela sua conta pede o seu ok, e só o seu, sem “sempre permitir”. Quando falta a sua conta, o agente pede com um card. No primeiro convite, e-mail, agenda e documentos viram de cada pessoa, e quem já usava fica com a conta que tinha. No Leve, em **Ajustes › Suas contas**; no Completo, em **Conectores**.
> - **Novo:** num Tucano com mais pessoas, o navegador de cada agente tem um **perfil por pessoa** e um **do time**. O seu é usado só na sua conversa privada com o agente; nos canais e em todo o resto vale o do time. Ninguém mais vê nem assume o seu, nem o dono nem um admin, e só um admin assume o do time. Um clique arriscado no seu perfil pede o seu ok, e só o seu. Pra sair de um site, ou de todos: **Cofre › Sessões** no Completo, **Ajustes › Onde você entrou** no Leve. No primeiro convite, o que você tinha logado fica no seu perfil; num time que já existia, o perfil que todos usavam vira o do time e o de cada pessoa começa vazio. Sozinho, nada muda.
> - **Novo:** um canal pode ser **fechado**: só as pessoas marcadas leem, nem o dono nem os admins se não estiverem nele. No Completo, **Quem lê este canal…** no menu do canal, e **Pessoas** na barra lateral pra conversar com alguém do time.
> - **Novo:** por tipo de ação, um agente pode deixar o ok com **quem pediu**. Pagar continua sempre com o dono do agente.
> - **Mudou:** com o Tucano em inglês, os dois jeitos de ver se chamam **Simple** (o Leve) e **Complete** (o Completo), na introdução, em Ajustes, na busca dos Ajustes e no guia. Em português nada muda.
> - **Mudou:** o Tuca faz o que ninguém do time faz, sem perguntar antes: nasce com a web e um computador só dele, e lê os serviços ligados. Escrever num serviço continua pedindo o seu ok.
> - **Novo:** no Mac, o Tucano ganha um **ícone na barra de menus**: um clique mostra ou esconde a janela, e o botão direito abre o menu, com os servidores, Mostrar no Dock e Encerrar. Em Configurações › Geral › **Só na barra de menus**, ele sai do Dock.
> - **Novo:** cada workspace pode ter **a sua imagem**, escolhida em Gerenciar workspaces.
> - **Novo:** quando uma resposta traz várias imagens, elas aparecem num **álbum**. Com o botão direito numa imagem: salvar, salvar na última pasta usada, copiar ou mandar pro campo da mensagem.
> - **Novo:** dois cliques na **linha ao lado dos passos** de uma resposta recolhem os passos, de onde quer que a resposta esteja rolada, sem voltar lá em cima.
> - **Novo:** um personagem desenhado ganha **acabamento**: **Liso** (como sempre), **Felpudo** (pelo de verdade) ou **Vidro**, escolhido na Aparência do agente, embaixo dos personagens, cada opção mostrada no próprio personagem. O acabamento vai junto ao exportar o time.
> - **Mudou:** no Claude Code e no Codex, uma conversa que cresce não recomeça mais do zero aos 60 mil tokens: ela segue até 150 mil e aí o próprio harness resume a conversa, logo depois da resposta, enquanto você lê, sem esquecer o que o agente viu nas ferramentas. E, quando o app abre de novo, as conversas da última hora seguem de onde estavam, em vez de mandar tudo outra vez.
> - **Mudou:** o personagem desenhado usa os estados do Open Bot Avatar 0.5: **trabalhando** enquanto o agente trabalha e um olhar feliz quando termina.
> - **Mudou:** no Leve, o topo da barra lateral virou **um cartão só**: a empresa com o seu rosto no canto, o nome dela e você embaixo. Clicar abre o mesmo menu do Completo (trocar de workspace e de servidor, pausar o time, tema), começando pela sua linha. Antes não dava pra trocar de servidor sem sair do Leve.
> - **Mudou:** no Leve, **Pedidos ao Tuca**, **Conversas**, **O que foi feito** e **Arquivos** têm a mesma largura do **Início**, com menos espaço sobrando dos lados: o título e o conteúdo ficam no mesmo lugar ao trocar de página, em vez de pular pra esquerda e pra direita.
> - **Mudou:** no Leve, os blocos das barras de **A semana** (e das semanas em O que foi feito) ficaram **retos**, sem cantos arredondados: empilhados, os cantos redondos cansavam a vista.
> - **Mudou:** no Leve, com muitos colegas, **só a lista do time rola** na barra lateral. O cartão da empresa, as páginas de cima e os botões de baixo (Pessoas, Ajustes) ficam sempre no lugar.
> - **Corrigido:** no Leve, ao abrir um arquivo de texto em **Arquivos**, aparecia uma caixa escura de cantos retos dentro do cartão arredondado. Agora o cartão é a própria folha: o texto fica direto nele, sem a moldura quadrada.
> - **Corrigido:** no Leve, em **Hoje**, a linha do **agora** saía do cartão conforme o dia passava (à noite ficava inteira do lado de fora). Agora ela anda em cima da linha do dia, junto com as horas.
> - **Corrigido:** no Leve, com um time grande e meses de uso, o Início ficava enorme: **Precisa de você** mostrava tudo o que esperava (dezenas de cartões, com o **Feito hoje** lá no fim) e as barras de **A semana** saíam do cartão por cima do título. Agora aparecem as 5 primeiras coisas e um **Ver as outras**; os gráficos mostram os 6 colegas que mais fizeram e juntam o resto num **Outros** cinza; e **O que foi feito** mostra uma semana por vez, com as primeiras 15 coisas de cada dia (e tudo o que falhou), o resto num clique.
> - **Corrigido:** num canal com várias pessoas, depois de um ok o agente continua o trabalho pra **quem pediu**, e não pra quem escreveu por último no canal. Ele também passa a dizer de quem é o ok (de quem cuida dele, quando quem pediu não pode dar) e a contar o resultado a quem pediu.
> - **Mudou:** num canal fechado e numa conversa entre duas pessoas, o agente sabe quem lê o que se escreve ali.
> - **Corrigido:** num servidor, entrar num provedor pelo OpenCode (e pelo Pi, Cline e Hermes) não fecha mais o terminal sozinho: em Configurações › Modelos tem **Adicionar provedor**, e um modelo de um provedor sem login diz isso e oferece o login.
>
> Obrigado ao Alan (@eialanjones), ao Apostol (@apoapostolov), ao Helbert (@HelbertMoura) e ao Rodrigo (@rodrigotrombeta)!

### Added

- **A picture for each person, and for a server.** Each person can set their own picture, which shows in place of their initials wherever they do (messages, groups, People, who read a thread), so a circle is a person and a square with eyes an agent at a glance. Complete mode: Settings › People › You; Simple mode: Settings › You › Picture. Only one's own; it is shrunk to a 128 px square and kept as an inline image (PNG, JPEG or WebP, never an address to fetch). On a server, whoever looks after the Tucano picks the workspace's picture (Settings › General, or the company's settings in Simple mode): it shows at the top of everyone's sidebar in place of the initial; a desktop's workspaces keep theirs in Manage workspaces.
- **Simple mode, an easy way to see Tucano.** Each person picks Simple or Complete; the agents, conversations, routines, files and memory are the same in both, only what shows changes. Simple mode has a short sidebar (Home, Requests to Tuca, What was done, My files, the team, Settings) and no channels or tools. **Home** has a field to ask Tuca, what needs you as one card each with the buttons that settle it (an approval, an agent's question, work that stopped halfway, something the team learned about you, a way of doing something an agent wants to keep), what the team finished today, what each one is doing now, and the team's numbers as three views to flip through (the week in bars, the month in squares, the day on a line), counting only what Tucano knows: who finished what, and when. An approval opens on a page of its own, with the agent's browser when the step is a click there; a step that can't be undone says so. **What was done** is the history and the routines' week as an agenda; **My files** is the documents plus what the team knows (memory and wiki together). A team member's card says how much it does alone, what is always allowed, what it knows how to do and its routines. Light and dark. Switch in Settings › Appearance › How it looks (Complete) or Settings › How it looks (Simple). A new page in the guide says all this.
- **Simple mode, past the first screens.** Requests to Tuca also hold direct conversations with a team member (**Ask … something** on its card), and what a team member waits on shows in the Tuca's conversation too. When work ends in something concrete (an appointment booked, a purchase), the agent hands it over as a **result card**: a title, where it stands, the lines that matter and up to three next steps, which a click sends as your message; Complete mode shows the same card. An approval shows what the agent checked first and **Where I got it** (the e-mail, the file, the page), from two new optional fields every approvable tool takes (`_conferi`, `_fontes`), kept apart from the call. After the ok on a step with no way back, a page says it's done and, for a purchase, offers **Ask for a return**. A routine has a page of its own. A folder, a file and a search are Simple mode pages, and a question in the search gets its answer with the file it came from. **Saved logins** is a Simple mode page: site, username, password and who may use it. **Someone new** comes with a rehearsal when you gave a real case: what they would send, with nothing sent. Linking Google asks for Gmail, Calendar and Drive in one place.
- **Simple mode: a team member's harness and model, on its card.** An Intelligence row shows the model and the harness it runs on; an admin's **Change** shows the harnesses ready on this computer as chips and that harness's models as a list (name and its one line, a check on the current one, a search past eight, **Other model…** for an exact name), and a tap saves it through `setAgentModels`, the same call and admin rule as Complete mode's agent models panel. Copy that said Simple mode has no models (the introduction, the appearance row, the "Show everything?" sheet, the guide, Tuca's instructions for Simple mode) now says no channels or tools.
- **The introduction shows the plans to whoever has nothing installed.** With no AI program on the computer at all, before connecting one: Free and Pro side by side with the same lines (where it stays on, where the AI comes from, the computer off, the phone). Pro comes by invite for now, so its card opens the waitlist on the site and says the invite brings the link to subscribe, then takes the cloud link; free goes on exactly as before. Anyone with something installed sees today's screens, with one discreet line about Tucano Pro. The introduction now ends asking Simple or Complete.
- **A drawn avatar's finish.** Open Bot Avatar 0.5 brings materials, and an agent's drawn character can now wear one: **Flat** (as before), **Fluffy** (a coat of fur with the eyes set into it) or **Glass**, picked on the agent's page under the characters, each option drawn on the character itself. The finish is kept with the agent (`avatar_finish`, only beside a drawn avatar that passes its check) and travels in a team export. Fur and glass load only the first time one is drawn, so the app doesn't carry them until someone picks them; each draws on one WebGL canvas shared by every avatar that wears it, and falls back to flat without WebGL2. Thanks to @HelbertMoura. (#712)

- **Closed channels, and a conversation between two people.** A channel can carry a list of people, and then only they read it: the owner and the admins don't, unless they are in it. Whoever made it looks after it (people, name, topic, agents) and it is never left with no one: its keeper names who does next before leaving, and when the keeper is removed it goes to whoever has been in it the longest, who is told. Its only person sets it aside instead of deleting it, and brings it back alone. A closed channel that had other people in it never opens to everyone again. A conversation between two people is read by the two of them alone; no agent lives there, and either of them calls one in with @ among the agents both see. What another person writes now counts as unread for the others who read it there. What is learned in a closed channel stays private to the person it is about, and it never feeds the team's wiki or a team file. Complete mode: **Who reads this channel…** on a channel's menu, a lock on closed channels, and **People** in the sidebar.
- **Simple mode for teams.** With more people in the same Tucano, its sidebar gains **Conversations** (people and groups in one list), **The whole team** and **People**. A group opens with who is here, its routines and the replies to one message on the side; its keeper changes its name, what it is about, who is in it and where replies show. **Home** says whose request each card is, what waits on someone else, who called you in a group, and what was done for the company or for you; an approval someone else asked for shows their words and why it is yours to decide, and a request of yours waiting on someone has a page of its own, as a colleague's question does. **The whole team** lists the colleagues by area; a colleague's card says who looks after them and whose ok each kind of action waits for. **People**: inviting, what each one sees, who answers for whom, removing someone; the invite page takes the same look. **What was done** gains who asked, each person's and the groups' routines, and the team's log; **Files** says who gets into each folder and lets whoever looks after the Tucano change it; **Settings** splits into what is yours and what is the company's.
- **Whose ok an action waits for.** By kind of action, an agent can leave the ok to whoever asked (`Agent.askRequester`); the rest waits for whoever looks after the agent, the admins and whoever covers for them, as before. Paying is never left to whoever asked, and only whoever looks after the agent allows something for good. Who looks after an agent can now be changed (`setAgentOwner`).
- **A connector's account is the team's or each person's.** With more people in the same Tucano, an admin picks whose each connector's account is: the team's (one account, which an admin connects, used for anyone and in channels) or each person's (everyone connects their own). An agent uses the account of whoever asked, and only in that person's own conversation with it. In a channel only the team's count: what depends on your account the agent carries on in its conversation with you, and the channel gets only the word that it is done. Sending, deleting or paying through your account asks for your ok and yours alone, with no “always allow”, and when your account is missing the agent asks for it with a card. At the first invite, mail, calendar and documents become each person's and whoever was alone keeps the account they had; a person who is removed takes their accounts with them. In Simple mode it is **Settings › Your accounts** (and **Connected services**, in two groups, for whoever looks after Tucano); in Complete mode, **Connectors**.
- **An agent's browser has a profile per person and one for the team.** With more people in the same Tucano, a reply uses the profile of whoever it is for only in that person's own conversation with the agent; channels and everything else use the team's. Nobody else sees or takes over your profile, the owner and the admins included, and only an admin takes over the team's. A risky click in your own profile asks for your ok and yours alone, at any level of autonomy. Where each profile is signed in is listed, to sign out of one site or of everything: **Vault › Sessions** in Complete mode, **Settings › Where you signed in** in Simple mode (the list starts with this version). The first invite leaves what you had signed in to with you; a team from before keeps the profile it shared as the team's, and each person's starts empty. Removing a person or deleting an agent clears their profiles at once. A Tucano of one person is unchanged.
- **A menu bar icon on macOS.** The toucan now sits in the Mac's menu bar too: a click shows the window and the next hides it, and a right-click opens the same menu as on Windows and Linux (the servers, Quit) plus **Show in Dock**. **Settings › General › Menu bar only** takes Tucano out of the Dock. Thanks to @rodrigotrombeta. (#507)
- **A picture for each workspace.** Manage workspaces shows a tile on every row; pick a picture for it, or leave the neutral tile. Thanks to @apoapostolov. (#689)
- **A reply's pictures as an album, and a menu on a picture.** Several pictures in a reply show as one album: the first large, the rest beside it, `+N` past four. Right-click a picture in a reply, the album or the lightbox for **Save as…**, **Save to** the last folder used, **Copy**, and **Send to prompt**. Thanks to @apoapostolov. (#642)
- **Fold a run's steps from the line beside them.** A double-click on the line down the side of a reply's steps folds them, from wherever the run has scrolled to; a single click does nothing, so selecting text past it can't fold a run by accident, and Enter or Space on the focused line folds too. Thanks to @apoapostolov. (#327)

### Changed

- **The two view modes have English names in English: Simple and Complete.** The introduction, Settings › Appearance, Settings' search, Simple mode's own settings and the guide's index said "Leve" beside "Complete", or "Completo mode". Portuguese keeps Leve and Completo, and the saved values (`leve`, `completo`) stay as they were, so settings and links keep working. The English copy check now fails on either Portuguese name. Thanks to @apoapostolov. (#734)
- **In Simple mode's sidebar, only the team scrolls.** With many colleagues the whole sidebar used to scroll, so the workspace's card and the pages left at the top, or People and Settings at the foot. Now the team's list is the part that scrolls: the card, the pages, the button to add or see everyone, People and Settings stay where they are. In a window too short for even two rows of the team, the sidebar scrolls as before. Thanks to @eialanjones. (#738)
- **With more than one person, an agent acts in a group only when someone @s it.** No router: a message that names no agent wakes none, says nothing, and costs no model call, inside a thread too; an answer typed to an agent's question names it as well (its card or the question's page still answer it without one). The agent answers in a thread of the message that called it, reading the group's conversation before it (up to 30 messages, not only the last few on screen); an answer to a question asked outside a thread (a routine's) stays where it was asked. No agent comes in on its own after another finishes. Channel settings no longer offer "like a chat" with more than one person, and the field says an agent acts only when @'d. A conversation between two people stays a chat (its agent, called with @, answers below). Alone, on a computer or on a server, nothing changes, even with an invite no one took or after the other person left; a DM is always its agent's. In Simple mode, a reply that comes into a thread now shows under its message right away ("1 reply"): it only did after reloading.
- **Simple mode's sidebar starts with one card for where you are and who you are.** The workspace's mark carries your face on its corner, with the workspace's name and you under it, and the card opens Complete mode's own menu: the other workspaces and the servers, pausing the team, the theme, starting with a line of your own that opens Settings. Before, Simple mode showed the workspace's name with a short list of this computer's workspaces only, and who you are at the foot, so on a server's page there was no way to go to another server or back to the computer without leaving Simple mode. "In the sidebar" is left out of the menu in Simple mode: it picks the rows of Complete mode's sidebar and would do nothing there. Thanks to @eialanjones. (#732)
- **Simple mode's five pages share one column.** Requests to Tuca (720px), Conversations (924px), What was done and Files (944px) each had a width of their own beside Home (1104px), so on a wide window the title and the content jumped sideways from one page of the sidebar to the next. All five now use the page's own width, Home's 1104px, and so does a folder opened from Files. The routines tab, a document being read and a wiki page keep theirs. The page also keeps room for its scrollbar (`scrollbar-gutter: stable`), so a page long enough to scroll no longer sits 5px to the left of one that isn't. Thanks to @eialanjones. (#729)
- **Simple mode's stacked bars have straight corners.** Each agent's block in the week's bars (Home › The week) and in the weeks of What was done had rounded corners; stacked many high, they read as a pile of pills and were tiring to look at. The blocks are now plain rectangles, with the same colors and the same gap between them. Thanks to @eialanjones. (#728)
- **An agent knows who reads a closed channel.** Its prompt names the people of a closed channel, and says a conversation between two people is one (not a channel called `pair-…`): before, it could tell someone who was there that they "aren't in this conversation".
- **Tuca does what no one on the team does, without asking first.** He is born with the web and a computer of his own (an isolated container, with nothing of yours; without Docker he works without it and doesn't bring it up), and reads every service an admin connected. Tucas made before get the web and the computer too. Writing to a service (sending, creating, changing, deleting) is still asked on a card, as is doing the part of a colleague who didn't finish. Your Mac, files and logins stay out of his reach. He still suggests a colleague the third time the same kind of thing comes to him.
- **A long conversation is summed up instead of started over (Claude Code, Codex).** A kept session that grew past 60k tokens used to be dropped, and the next reply started from the app's own summary and window, with nothing cached and nothing of what the agent had seen through its tools. Now it goes on up to 150k (`SESSION_COMPACT_AT`), and past that the harness compacts it in place (`/compact` in Claude Code, `thread/compact/start` in Codex) right after the reply that took it there, while the cache is warm and before anyone waits on it; the next reply here waits for that if it comes first. When that couldn't happen, the next reply compacts it at its start and shows **Summed up the conversation to make room**, with the sizes. Engines that can't compact start over at 60k as before.
- **Kept sessions survive a restart.** They are written to the database (`kept_sessions`), and the next start goes on with the ones still within the hour of the prompt cache, as long as the harness still has them on disk (Claude Code's transcript file, Codex's thread); the clean at startup leaves those alone. Before, every conversation went whole again after an update or a reopen. A workspace copy doesn't take its original's sessions.
- **Open Bot Avatar 0.1.1 → 0.5.2.** A drawn avatar moves through its states: `working` while its agent works (0.5's `thinking` swaps the body for three dots, so it isn't used) and a happy look as the work ends; the rest is as it was (still pictures for small ones, the pointer followed by the big ones).

### Fixed

- **Simple mode: a file being read is one rounded card.** A text, Markdown or table file opened from Files showed the viewer's own box, darker and with square corners, inside the rounded card: a frame in a frame, the only square one on the page. The card is now the sheet, and the text sits right on it. Thanks to @eialanjones. (#730)
- **Simple mode after months, with a big team.** Home listed everything that needed the person (dozens of cards, with Done today pushed to the very bottom), and with forty colleagues the week's bars stacked past the card, over its title. Home now shows the first five and **See the other N**; the week's bars, the month's legend, the day's lanes and the history's weeks keep the six who did the most (five lanes for the day) with the others together in gray; and the history shows a week at a time, each day's first 15 rows plus whatever failed, the rest on a click.
- **Simple mode's day line: "now" stays on the track.** The marker was placed as a share of the whole row (face and gap included) and then pushed 31px further, so it ran ahead of the hours as the day went and, from 8pm on, sat outside the card. It is now placed along the track itself, the same way the hours under it are. Thanks to @eialanjones. (#727)
- **An approval decided in a channel with several people goes on for whoever asked.** Once the ok was given, the agent's next reply took whoever had written last in the channel as the person it worked for: a question it asked went to them, what it asked an ok for next carried their name, and it read with their access. It now goes on for the person who asked. A routine's approval is unchanged.
- **An agent says whose ok it waits for.** With several people, an agent that asked for an approval was told the person it works for would decide, and ended its reply with "after your ok" to someone who could not give it. It is now told when the ok belongs to whoever looks after it, says so, and, once someone else decides, tells the result to the person who asked. The same for a request for access to a connector.
- **Signing OpenCode in to a provider on a server.** OpenCode 2 lists its free models with no sign-in at all, so Tucano took it as signed in: Settings › Models showed no **Sign in**, and a sign-in started anyway ended its terminal within seconds, before the provider could be picked or its key pasted. OpenCode (and Pi, Cline, Hermes, which sign in to providers too) now has **Add a provider**, and that sign-in ends when a new model shows up or the CLI finishes on its own. A model of a provider OpenCode has no sign-in for ("Model unavailable: opencode-go/…") now says so and offers the sign-in.

## [0.2.54] - 2026-11-28

> **Em português:**
> - **Novo:** a **Maritaca** entra nos atalhos do **Endpoint próprio** (Configurações › Modelos), do lado de OpenRouter, Ollama e LM Studio. Um clique preenche o endereço e diz onde pegar a chave (plataforma.maritaca.ai › Chaves de API) e qual modelo usar: **S5** pros agentes, **S5-br-sp** pra tudo rodar no Brasil.

### Added

- **Maritaca among the endpoint shortcuts.** Settings › Models › Your own endpoint now offers **Maritaca**, the Brazilian provider of the Sabiá and S5 models, beside OpenRouter, Ollama and LM Studio. It fills in `https://chat.maritaca.ai/api` and says where the key comes from (plataforma.maritaca.ai › API keys) and which model to pick: S5 for agents, S5-br-sp to keep everything in Brazil. Maritaca speaks OpenAI's format with tool calls, so agents ran on it before; this saves looking up the address. In a test with 60-odd tools, S5 carried a five-step task through on its own; S5-nano lost its way among that many.

## [0.2.53] - 2026-11-27

> **Em português:**
> - **Mudou:** a **imagem Docker** vem com o **OpenCode 2**. Com o 1.x, um modelo que o OpenCode não alcança (um modelo da OpenCode Go sem o login do Go, por exemplo) só mostrava "Unexpected server error"; agora o motivo aparece em Configurações › Modelos. Os logins feitos no 1.x continuam valendo.
> - **Corrigido:** em **Configurações**, as abas (Você, Agentes, Modelos…) não respondiam ao clique depois de rolar a página no Mac, só de volta ao topo. Agora funcionam em qualquer ponto da página.

### Changed

- **The Docker image runs OpenCode 2.** npm's `opencode-ai` is still the 1.x line, so the image installed OpenCode 1.19, which answers a model it can't reach (an OpenCode Go model without the Go login, say) with "Unexpected server error. Check server logs for details." The image now takes OpenCode 2.3.2 from its GitHub release, checked against its SHA-256, and Tucano already runs 2.x its own way. The reason now reaches Settings › Models, as in "This OpenCode Go model is hosted outside Europe and the United States". Logins made with 1.x carry over: 2.x reads the old `auth.json` in the volume on its first start.

### Fixed

- **Settings tabs answer clicks wherever the page is scrolled.** Once the page scrolled, the tabs and subject jumps parked at the very top, under the strip that drags the window, and on a Mac a click there moved the window instead: the tabs only worked back at the top of the page. They now park just below that strip, which takes the page's background on Settings, and a subject jump lands under them as before.

## [0.2.52] - 2026-11-27

> **Em português:**
> - **Novo:** um agente **pede o acesso que falta** (computador, navegador, uma pasta) num card na conversa, e você aprova ali, em vez de ele mandar você procurar nas configurações. Isso nunca entra sozinho, nem quando o Tuca aplica o resto na hora. Um computador direto na máquina vem com um aviso, e no Tucano Pro o agente pede o do servidor, já que lá não tem Linux isolado.
> - **Novo:** um **documento aberto ganha espaço**: o PDF ocupa a largura toda, sem a faixa de miniaturas, e tem **Tela cheia**. A coluna de detalhes continua aberta, e fecha num botão que o app lembra.
> - **Novo:** um botão de **copiar** no painel de um documento de texto (markdown, texto ou csv), que mostra "Copiado" quando copia.
> - **Mudou:** uma **rotina com vários horários** aparece na semana em cada um dos seus horários, com quem roda e a hora, no lugar da faixa "o dia todo".
> - **Mudou:** um grupo **recolhido** na barra lateral ainda mostra a conversa em que você está e as que têm uma pergunta ou aprovação esperando você.
> - **Mudou:** "Pode seguir com a recomendação" fica no rodapé do card de decisão, na mesma linha de Pular e Cancelar.
> - **Mudou:** cada aviso de Configurações › Modelos › Usos dos classificadores fica embaixo do próprio menu.
> - **Mudou:** o cabeçalho do raciocínio diz primeiro o que é, e a seta que abre o bloco vem depois da palavra, não antes: em inglês é **Thinking** enquanto ele pensa e depois também.
> - **Mudou:** as colunas do Quadro usam a mesma barra de rolagem discreta da barra lateral.
> - **Corrigido:** num **computador emprestado**, "Aprovar e sempre permitir" num comando sem tipo de ação, como `ls`, liberava todo comando daquele agente ali para sempre. Agora isso nunca libera o terminal, uma regra antiga assim é ignorada e o botão nem aparece nesses comandos.

### Added

- **An agent asks for the access it lacks on a card.** An agent missing a computer, a browser or a folder could only tell the person to go find it in its settings. `propor_ajuste` now takes `computador` (`linux`, `mac` or `nenhum`), `navegador` and `pastas` (a path, read-only unless `escrita`), and agents are told to ask for themselves this way. These count as access, with connectors and the month's limit: they always wait for a click, even with the Tuca's apply-right-away. Folders follow the same rules as **Lend folder** (inside the home folder, no hidden folders, Library or Tucano's data), are checked again when applied and set apart from `saveAgent`; **Undo** puts them back. The card says what each lets the agent do and names the computer right on the machine as the agent page does (this Mac, this computer, the server), with a warning where the agent runs as the person. Where there is no isolated Linux (a server without Docker, as on Tucano Pro), the agent is told so and asks for the server's computer, and no folders. Thanks to Juliano Nicocelli.
- **An open document gets the room it needs.** A PDF in Documents fills the width of the page, without the viewer's thumbnail strip, and the chat's file panel opens PDFs the same way. The summary sits under the title, and **Details**, **Full screen** and **Download** are in the top bar. Details shows or hides the column with where the file came from, its versions and who sees it: open by default, and closing it is remembered. **Full screen** puts the file over the whole window, and Escape leaves it. Markdown and text keep their reading column. Thanks to Alan Jones Rios.
- **Copy a text document from the side panel.** A Markdown, text or CSV file open in the side panel has a copy glyph in its header that puts the whole file on the clipboard. It turns into a check with **Copied** for a moment, and a file that can no longer be read says so. Thanks to Apostol Apostolov.

### Changed

- **A routine with several times a day sits at each of its hours.** The week view showed such a routine once a day in an "all day" strip above the hours, with a tick per run, so its times were one click away. Each run is now a block at its own hour, with the agent and the time, like a routine that runs once. Thanks to Apostol Apostolov.
- **A folded sidebar group keeps what needs you.** Folding a channel group, a section or an agent sector hid every row in it. The row you are in stays, and so does one with a question or an approval waiting on you; rows that are only working or unread fold away. Thanks to Apostol Apostolov.
- **The recommendation button joins the decision card's footer.** **Go with the recommendation** sat alone on a line under Skip and Cancel; it is now on their row, on the left. Thanks to Apostol Apostolov.
- **Each classifier notice sits under its own dropdown.** In Settings › Models › Classifier Uses, the card drew both dropdowns first and stacked both notices at the bottom; what is sent, and a missing key, now come right under the job they describe. Thanks to Apostol Apostolov.
- **The reasoning header names itself before it offers the control.** The line above the reasoning reads **Thinking**, and the chevron that opens and folds the block now comes after the word instead of before it, so the line starts with what the block is rather than with a control. In English one word covers it both while the model thinks and once it is over; the Portuguese keeps its two. Thanks to Apostol Apostolov. (#638)
- **The Board's columns use the app's scrollbar.** A column with more tasks than fit showed the system's grey bar on a white track; it now has the same dim one as the sidebar. Thanks to Apostol Apostolov.

### Fixed

- **"Always allow" on a lent computer never allows its terminal for good.** On a computer lent to the server, **Approve and always allow** on a command with no kind of action (`ls`, `cat`) saved a rule that let every later command of that agent there run without asking, even with the terminal set to sensitive and after the turn read something from outside. Like on this computer, "always" now only turns a command's kind of action (push, commit, delete…) to "does it alone", a rule saved that way by 0.2.36 or later is ignored, and the card no longer offers "always" on a command with no kind.

## [0.2.51] - 2026-11-26

> **Em português:**
> - **Novo:** **ditar a resposta de uma decisão.** O microfone fica no cantinho do campo de resposta, numa pergunta de texto ou em "Outra coisa…" depois de aberta, e funciona como no campo de mensagem (⌥Espaço no Mac, Ctrl+Espaço no Windows e no Linux). Nada é enviado até você confirmar.
> - **Novo:** o **Fable** aparece na lista de modelos do Claude Code.
> - **Novo:** um **modelo reserva padrão** em Configurações › Modelos, pra todos os agentes que não têm um próprio (o da página do agente vence). E o **Tuca** agora configura o reserva de um agente pelo card de ajuste: antes ele não conseguia.
> - **Novo:** **copiar a resposta como Markdown**, num botão no rodapé de uma resposta pronta: o texto como o agente escreveu, pra colar numa nota, num documento ou em outra janela.
> - **Corrigido:** o ditado não escreve mais os sons que o whisper anota, como "*Loud noise*" ou "[BLANK_AUDIO]", no meio da frase.
> - **Corrigido:** um agente que **errava o nome de um parâmetro** de uma ferramenta (comum no Grok) recebia só "Faltou o que buscar" e tentava de novo até parar com "8 ferramentas falharam seguidas". Agora a resposta diz o que faltou e lista os parâmetros da ferramenta, e ele acerta na próxima.
> - **Corrigido:** com o modelo do **roteador** sem limite (o Haiku, quando o Claude acaba), um **canal** ficava sem resposta, enquanto a DM com o mesmo agente seguia no modelo reserva. Agora o reserva dos agentes do canal escolhe quem responde, e a mensagem diz isso.
> - **Corrigido:** o **modelo de voz** do ditado é baixado uma vez só pra todos os workspaces. Antes, cada workspace novo baixava de novo os 574 MB.
> - **Corrigido:** um **harness desinstalado** deixava a escolha salva marcada em Configurações › Harnesses, sem jeito de desmarcar. Agora ela sai sozinha, depois que o app termina de conferir o que está instalado.

### Added

- **A reserve model for the whole team.** Setting a reserve meant opening each agent's page, one by one, and asking the Tuca to do it for all of them failed: `propor_ajuste` had no field for it, so he tried until he stopped. **Settings › Models** now has a **Reserve model** card: a default for every agent without one of its own (the one on the agent's page still wins). `propor_ajuste` takes `modelo_reserva` (or "nenhum" to remove it), the card shows it as a before and after row, and the state the Tuca reads shows each agent's reserve and the default. Thanks to Juliano Nicocelli.
- **Dictate the answer to a decision.** The decisions card had no microphone, so an agent's question in words could only be answered by typing, or by dictating in the message field, which answered the whole card at once. The microphone now sits in the corner of the field the answer is written in: a text decision's, or **Something else** once open. It works as in the message field (click, or ⌥Space on a Mac and Ctrl+Space elsewhere; Esc cancels), puts the words at the cursor, and sends nothing until you confirm; while it records, the time and how to finish show in the card's footer, in place of the keys. Thanks to Juliano Nicocelli.
- **Fable in the Claude Code model list.** Claude Code's most capable model can be picked for an agent like Opus, Sonnet and Haiku, and an OpenBot export that names it comes in on it. Thanks to Alan Jones Rios.
- **Copy a reply as its own Markdown.** A finished reply's footer starts with a copy glyph that puts the reply on the clipboard as the agent wrote it, not as the screen drew it, for a note, a doc or another window. A reply that was stopped shows it only when its words came after work came back. Thanks to Apostol Apostolov.

### Fixed

- **A call missing a parameter says which, with the tool's parameters.** Grok reaches Tucano's tools through `use_tool`, often by a name it read without the schema, and guessed parameter names (`query` for `busca`). The tool's own "missing what to search for" didn't say which, so it guessed again until "8 tools failed in a row" stopped the reply, and some agents sent real "schema" test messages to their teammates to work the format out. A call without what its tool requires now gets back what is missing, what was sent and the tool's parameters; nothing runs, and it still counts toward that stop. Grok is also told to look a tool's parameters up before its first call and never to call one just to test it. Thanks to Juliano Nicocelli.
- **A channel answers when the router's model is out.** The router picked who answers with its own model only, Haiku by default: with Claude out of quota it gave up with "mention an agent", while a DM to the same agent moved to its reserve and answered. It now picks with the channel agents' reserve models (then their main ones) on another harness that is signed in, and its note says so ("Claude Code couldn't, Grok 4.7 decided"). Thanks to Juliano Nicocelli.
- **The voice model is downloaded once for every workspace.** Each workspace kept the model in its own data folder, so the microphone of a new workspace downloaded the 574 MB again. A download now goes to the desktop's folder, which every workspace reads first; a model a workspace downloaded before is still found in its own folder, so nothing is downloaded again or moved. On a server, with one workspace, nothing changes. Thanks to Juliano Nicocelli.
- **Dictation drops the sounds whisper names.** A noise could come out as "*Loud noise*" or "[BLANK_AUDIO]" in the middle of a sentence, and went into the text. Sounds between asterisks or brackets are left out now; a multiplication like "2 * 3" or words in parentheses are kept. Thanks to Juliano Nicocelli.
- **A harness that's no longer installed loses its pick.** A harness picked in Settings › Harnesses and later uninstalled stayed picked behind a disabled checkbox nobody could turn off. The pick is dropped once the app has finished checking what's installed, never before. Thanks to Apostol Apostolov.

## [0.2.50] - 2026-11-25

> **Em português:**
> - **Novo:** **Outlook, OneDrive e Teams** na loja de conectores, numa categoria **Microsoft**: **Outlook.com** pra uma conta pessoal (e-mail, agenda, OneDrive, To Do e contatos) e **Microsoft 365** pra uma do trabalho ou escola (o mesmo, mais Teams e SharePoint). Já vem dentro do Tucano, sem instalar nada. Na primeira vez, o agente te passa um link e um código pra entrar na conta.
> - **Corrigido:** uma **pergunta deixada numa thread** agora aparece também no canal, na faixa em cima do campo de mensagem, com "numa thread" (ou quantas há em outras threads). **Responder** abre a thread certa e leva até a pergunta. Antes, do canal, ela era só uma marca no link da thread, lá em cima, atrás de prints e logs.
> - **Corrigido:** um **vídeo ou arquivo aberto de dentro de uma thread** fecha de volta pra thread, em vez de fechar o painel lateral inteiro.
> - **Corrigido:** em **Uso**, um limite que zera daqui a uma semana ou mais mostra a data ("zera 30/11, 21:00"), não só o dia da semana. O limite de IA do mês dizia "zera seg, 21:00" numa segunda e parecia zerar naquela noite.
> - **Mais seguro:** o computador novo de um agente não deixa um programa ganhar privilégios, limita quantos processos podem rodar e perde permissões de rede e de sistema que ele não usa. O `apt` e as pastas emprestadas continuam funcionando.

### Added

- **Outlook, OneDrive and Teams in the connector store**, under a new **Microsoft** category: **Outlook.com** for a personal account (email, calendar, OneDrive, Excel, To Do and contacts) and **Microsoft 365** for a work or school one (the same, plus Teams chats and channels, SharePoint and meeting times). Microsoft's own MCP servers take only apps registered ahead of time, so both use Softeria's open-source server ([ms-365-mcp-server](https://github.com/softeria/ms-365-mcp-server)), which now comes inside Tucano at a fixed version and runs on Tucano's own runtime: nothing to install, no Node.js. It talks to Microsoft Graph directly from this computer. The first time, the agent hands you a Microsoft link and a code; an agent allowed only to read can do that sign-in too. The sign-in is kept encrypted in the connector's own folder, with the key in Tucano's vault rather than beside it; each connector has its own, so a personal and a work account never mix, and removing the connector removes it. Of the server's 200-odd tools, about a million characters of schemas, the connector brings a short list (43 for a personal account, 53 for work): sending email goes through a draft, and sending it asks for approval; reading Teams channel messages is left out, since it needs a permission only a tenant admin grants. A company that allows only approved apps needs an admin to approve Softeria's once. A new **microsoft** page in the guide says all this.

### Fixed

- **A question left in a thread shows from the channel too.** The strip above the message field only showed a question asked where you were typing, so from a channel a question an agent asked inside one of its threads was only a mark on that thread's link, pages up behind the work. Now the channel's strip shows the oldest such question with "in a thread" (or how many more wait in other threads), and **Answer** opens that thread at the question. It steps aside while that thread is open beside the channel, which shows its own. What you type in the channel still goes to the channel. Thanks to Leo Miranda for the report.
- **A file opened from a thread closes back to the thread.** A video, file, service or browser opened from a thread took the thread's place on the side, and its close button closed the whole panel. It now says "Back to the thread" and goes back there.
- **Usage gives the date of a reset a week or more away.** The reset line named only the weekday, which fits Claude's and Codex's windows of up to a week but not a monthly limit: on a Monday, a limit renewing the Monday after read "resets Mon, 21:00" and passed for that same night. It now names the weekday within the six days ahead and the date beyond that.

### Security

- **An agent's new computer is harder to break out of.** Every computer made from now on runs with `no-new-privileges`, a limit of 2048 processes against fork bombs, and without the `NET_RAW`, `MKNOD` and `AUDIT_WRITE` capabilities. Root inside keeps what `apt` needs and what handing a lent folder's files back needs (`CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETUID`, `SETGID`). Computers made before keep running as they were until they are made again. Thanks to Raphaell Dyego.

## [0.2.49] - 2026-11-25

> **Em português:**
> - **Novo:** **Documentos**, uma aba nova em Conhecimento: pastas de arquivos que as pessoas e os agentes guardam, cada uma dizendo quem vê e quem pode guardar. O que um agente entrega deixa de ser um cartão perdido numa conversa: ele guarda numa pasta, o arquivo ganha versões, e numa pasta que pede aprovação fica esperando o seu sim. A **Chegada** recebe qualquer arquivo e o Tuca guarda na pasta certa. O que vai pra lixeira pode voltar; **Apagar de vez** é do dono ou de um admin (numa pasta pessoal, da própria pessoa) e fica registrado em Configurações › Atividade. A busca também responde perguntas a partir dos seus documentos, dizendo de qual arquivo tirou.
> - **Novo:** **voltar e avançar** entre as telas, pelas setas no topo da barra lateral ou com ⌘[ e ⌘] (Ctrl no Windows e no Linux).
> - **Novo:** em Documentos, um arquivo que **mais alguém vê não vai pra pasta pessoal** de ninguém: antes, o dono ou um admin deixa a pasta dele só pra aquela pessoa. Levar um arquivo pra pasta pessoal e mudar quem vê uma pasta ficam em Configurações › Atividade.
> - **Novo:** na página **Time**, a caixa de pedir aceita **imagens e arquivos**: o clipe, colar, ou arrastar o arquivo pra cima da página.
> - **Novo:** um conector pode ter **a sua própria imagem**, escolhida ou colada na janela dele. Um servidor adicionado à mão deixa de aparecer como um terminal preto.
> - **Novo:** um arquivo guardado em Documentos pode ir **pra Wiki sem enviar de novo**: **Mandar para a Wiki** aparece no aviso logo depois do envio e no menu de cada arquivo, e o curador escreve nas páginas. Só vale pra arquivo numa pasta que o time todo vê.
> - **Corrigido:** a barra lateral volta a **mover uma linha quando você arrasta com o mouse**. Desde a 0.2.45 era preciso segurar a linha parada antes de arrastar, e arrastar direto não fazia nada. **Mover para cima** e **Mover para baixo**, no menu do canal, voltam a ter suas setas.
> - **Corrigido:** com **dois apps em versões diferentes** no mesmo Tucano (o desktop atualizado e uma aba aberta num servidor ainda na versão anterior, por exemplo), cada um regravava a própria versão sem parar, e o servidor ficava ocupado sem ninguém usando.
> - **Corrigido:** no **OpenCode V2** anterior à versão 2.2.0, o agente ficava sem as ferramentas do Tucano, só com a busca e a leitura da web.
> - **Corrigido:** uma **janela de diálogo mais alta que a tela** agora rola, e os botões dela ficam ao alcance. As duas buscas também cabem numa janela baixa.
> - **Corrigido:** no **Quadro**, um card que mudava de coluna deslizava duas ou três vezes.
> - **Corrigido:** em Configurações › Modelos, um **nome de modelo longo** não cobre mais o botão Salvar ao lado.
> - **Corrigido:** no Windows, uma skill que veio com o Hermes não é mais tomada por uma skill editada ao importar.

### Added

- **Documents: folders of files the team and its agents keep.** A fourth tab in **Knowledge**. Each folder says who sees it and who may save in it: people view or edit; agents read or write, by sector, one by one, or all of them; and everyone has a personal folder that is theirs alone, not an admin's. The files are real files on the computer, under the data folder, with their versions and a trash. An agent saves what it delivers straight into a folder (`docs_guardar`, with `docs_listar`, `docs_buscar`, `docs_ler` and `docs_mover`), reading the folder's rule first, and working for someone it reaches only what both may see. A folder can ask for approval: what an agent saves there waits for a person's yes, and until then agents read the last approved version. **Arrivals** takes any file and files it by each folder's rule, into a folder its person may edit; a date found in a document becomes a suggested reminder; and the search box answers a question from the documents the person may see, with the file each answer came from. The file panel in a conversation has **Keep in Documents**. What goes to a folder's trash can come back; **Delete for good**, there, removes the file and its older versions with no way back: it is the owner's or an admin's (in a personal folder, its person's), and Settings › Activity keeps who deleted what and from where. Documents are in the backup. Thanks to @eialanjones. (#574)
- **Back and forward between screens.** Two arrows at the top of the sidebar, and ⌘[ / ⌘] (Ctrl+[ / Ctrl+] on Windows and Linux), walk the screens you were on. Opening the same screen again adds no step, a removed conversation or agent leaves the history, and on the Tuca's screen back closes it. Thanks to @jonatas-caram-ifood. (#359)
- **In Documents, what someone else sees is not taken into a personal folder.** A personal folder is its person's alone, not the owner's and not an admin's, so a document moved there by whoever edits it would be gone for everyone else, with no one left to bring it back, and gone for good if that person left. Moving it there is now refused while any other person sees it, for a person and for an agent working for one: first the owner or an admin makes its folder that person's alone. Taking back what Arrivals filed for you is as before. Settings › Activity keeps a document that left the team's folders for a personal one, and every change of who sees a folder.
- **Attach images and files when asking from the Team page.** The box at the bottom of **Time** took text only. It now takes what a conversation takes: the clip button, paste, and dragging a file over the page, with the same limits. The request goes to the agent's DM with the attachments, and you stay on the board watching it travel down the lines. Thanks to @eialanjones. (#406)
- **A connector can wear its own picture.** In a connector's window, **Choose image** or **Paste image** takes a PNG, JPEG, WebP, GIF or SVG and shows it on the connector's tile everywhere it appears; **Use the default** takes it away. A server added by hand used to be a black terminal or a globe whatever it was. The picture is shrunk to 96 px and kept in the database, so a backup carries it. Thanks to @apoapostolov. (#353)
- **Send a document to the wiki from where it is kept.** After a file is sent to a folder, the notice offers **Send to the Wiki**, and the same command is in each file's menu: the curator reads it and writes it into the wiki's pages, as with a file dropped there, with no second upload. The wiki is the whole team's, so a document goes there only from a folder every person of the workspace sees, never from a personal folder, and not while it waits for approval. The document's history keeps who sent it.

### Fixed

- **The sidebar moves rows by hand again with a mouse, and its Move up and Move down commands show their arrows again.** Since 0.2.45 a press that started moving cancelled the hold, so dragging a row did nothing and the sidebar only sorted if the row was first held perfectly still for a third of a second. A mouse press now keeps its hold while it drags; a row still lifts only after that hold, so a quick flick moves nothing and a plain click still opens. The channel menu's two reorder commands also lost their glyphs in that release, which left two bare labels in a menu where every other command carries an icon. Alt+Up/Down and the saved orders are unchanged. Thanks to @apoapostolov. (#663)
- **Two apps on different versions no longer write their version back and forth.** The "What's new" check recorded the app's own version as seen whenever it differed from the one on record, older versions included. That record is shared by every app of a workspace, so a desktop app on one version and a browser tab on a server still on another each wrote theirs back as soon as the other did, about 200 times a second each, with the server's processor and disk busy while nobody used it. A version is now recorded only when it is newer than the one on record. Thanks to @rodrigotrombeta. (#520)
- **OpenCode V2 before 2.2.0 gets Tucano's tools again.** Those versions put every connected server in Code Mode, behind a built-in tool the app turns off, so the agent was left with web fetch and web search only. The app now turns Code Mode off for its own server; newer versions were not affected and don't change. Thanks to @stefanosandes. (#561)
- **A dialog taller than the window scrolls.** In a short window a dialog's fields spilled out of its card and its last buttons were out of reach. Dialogs, forms and the two search palettes now fit the height there is and scroll inside it. Thanks to @b7s. (#611)
- **Board: a card slides once when it changes column.** A card that reached Done slid in again from the right, then once more from the left, because its place was measured while the first slide was still running. Thanks to @eialanjones. (#533)
- **A long model name stays inside its card.** In Settings › Models a long label made the picker as wide as its text, and it covered the Save button next to it. The label is now cut with an ellipsis. Thanks to @stefanosandes. (#529)
- **On Windows, a skill that came with Hermes is no longer taken for one you edited.** Importing from Hermes tells a stock skill by the hash Hermes recorded for its files, and on Windows Hermes orders those files without regard to case. A skill with mixed-case file names got a different hash and was imported as if it had been changed. Thanks to @apoapostolov. (#512)

## [0.2.48] - 2026-11-25

> **Em português:**
> - **Segurança: cinco correções** ([GHSA-gprv-8xfq-w6xf](https://github.com/eduwxyz/tucano/security/advisories/GHSA-gprv-8xfq-w6xf)). Um arquivo que um agente citou não pode mais ser trocado por um atalho pra outro arquivo depois de conferido. No nível **Normal**, um comando que apaga, publica, faz merge, envia ou paga **pede a sua aprovação**, como o nível promete. Num servidor, o acesso às páginas que os agentes servem passa a ser de cada pessoa, vale 12 horas e acaba quando ela perde o acesso. Um arquivo que o agente mostra sai com os valores do Cofre mascarados. E o limite de notificações por telefone conta o telefone, não o texto do identificador. Atualize.
> - **Mudou:** no nível Normal, `rm -rf` numa pasta que não se refaz, `git reset --hard`, `git branch -D`, `git merge`, `npm publish` e parecidos agora pedem aprovação antes de rodar. **Aprovar e sempre permitir** no card libera aquele tipo de ação de vez.
> - **Mudou:** num servidor, uma página de agente que já estava aberta no navegador pede, uma vez, pra ser aberta de novo pelo Tucano.

### Security

- **A file an agent cited can't be swapped for a link to another file after it was checked.** The address the app signs for a cited file now names the file itself, not only its path, and the file is read from the one descriptor that was checked. Before, an agent with a computer could put a link in the file's place, and a person on a server who opened the address again got whatever the link led to, the server's key and database included ([GHSA-gprv-8xfq-w6xf](https://github.com/eduwxyz/tucano/security/advisories/GHSA-gprv-8xfq-w6xf)). Thanks to @leoreinaux.
- **At the Normal level, a command that deletes, publishes, merges, sends or pays asks for your approval,** as the level says it does. `rm -rf src`, `npm publish`, `gh repo delete` or `terraform destroy` ran right away before, even after the agent had read something from outside. Committing, pushing and opening a pull request still run on their own; a rule set to "does it alone" and the No guardrails level are unchanged. On a lent computer, a terminal allowed for good no longer covers these commands.
- **On a server, the sign-in to the pages agents serve is each person's own.** It was the same value for everyone, never expired on the server and wasn't checked again, so it outlived the 12 hours and the person's removal. It now names the person, expires on the server, and each request asks again whether that person may see that page.
- **A file an agent shows carries none of the Cofre's values.** A text file comes out with `[cofre:NAME]` in their place, as a command's output already did; a binary file that holds one is refused, naming the key.
- **The push relay's limit per phone counts the phone.** A handle written another way (spaces, `+` and `/`) used to get a count of its own.
- **Hardening.** The desktop window gives a permission only to the app's own page, in its main frame; before, every request that wasn't for the camera or the microphone was granted, whoever in the window asked. Folders lent to an agent's computer are checked again each time it turns on. A page an agent serves can't send Tucano's own cookies, or one for a wider address.

### Changed

- **Folders lent through a link are kept as where they lead.** Once, on the first start with this version: a folder lent as `~/work/app`, where `~/work` leads to another disk, is kept as that place, so the new check doesn't ask for it to be lent again.

## [0.2.47] - 2026-11-24

> **Em português:**
> - **Novo:** o **Tuca recebe os seus pedidos** e passa cada um a quem do time faz. Embaixo da resposta dele você vê a quem ele pediu e como está, e quando o trabalho volta ele entrega o resultado na própria resposta. Das conversas, ele lê só o que volta dos pedidos que ele mesmo fez.
> - **Novo:** quando ninguém do time faz o que você pediu, o Tuca **pergunta se pode fazer ele mesmo**, dizendo o que vai usar (a web, um conector): **Pode fazer**, **Pode, e não precisa perguntar de novo pra esse tipo de coisa** ou **Prefiro um colega pra isso**. O que você deixou fica em **Liberado**, na tela dele, com **Retirar**. Na terceira vez do mesmo tipo de coisa, ele sugere um colega pra cuidar disso.
> - **Novo:** quando um colega **não termina** a parte dele (deu erro, está sem login, bateu o limite), o Tuca diz por quê e já **pergunta se pode fazer ele mesmo desta vez**: **Pode fazer** ou **Prefiro esperar**. Ele não faz a parte do colega por conta própria.
> - **Novo:** **várias conversas com o Tuca**, uma por pedido, cada uma com um título. **Nova conversa** não apaga mais a anterior.
> - **Mudou:** a **tela do Tuca** mostra o **seu time** ao lado da conversa: quem recebeu uma parte do pedido aparece com o que foi pedido e como está. A proposta de agente e os passos só aparecem quando ele está montando um (**Novo agente**).
> - **Mudou:** o Tuca **não tem mais limite do mês**, guarda memórias como qualquer agente e lê a wiki.
> - **Corrigido:** um pedido que o agente completava na mesma resposta aparecia **duas vezes** embaixo da mensagem dele. E um agente não deixa mais um cartão de pergunta sem pergunta ("Ok") só pra encerrar a resposta.

### Added

- **The Tuca takes your requests and passes each to whoever does it.** He was the one who built agents and explained the app. Now a request for work goes to him: he is told the whole team (what each one does and reaches, the sectors, the entry point you chose), hands each part over, and the answer comes back to his conversation, where he delivers the result in his own reply. A request of his reaches a colleague as yours, arriving through him, and each colleague keeps its own access and asks you for its own approvals. When a colleague does not finish, he says why and where to fix it, and does not take the part on his own. Of the conversations, he reads only what comes back from the requests he made himself.
- **When no one on the team does it, the Tuca asks leave to do it himself.** He doesn't say it can't be done and doesn't make an agent nobody asked for. A card says what he will do and what he will use (the web, a connector), with three answers: **Go ahead** (in that conversation), **Go ahead, and no need to ask again for this kind of thing**, or **I'd rather have a colleague for this**, in which case he proposes one. What you allow is yours, never saved on him: each person's Tuca works with what that person allowed, only an admin can let him use a connector, and **Allowed**, on his screen, lists each one with a way to take it back. The third time the same kind of thing comes to him, he suggests a colleague for it, once.
- **When a colleague does not finish, the Tuca asks right away whether to do that part himself.** A part that did not get done (an error, a missing sign-in, the month's limit) is not his to take on his own: he says why in one line and where you fix it, and in that same reply a card asks **Go ahead** (this once) or **I'd rather wait** (the part stays with the colleague). There is no "from now on" on that card, which would have him do that colleague's kind of work for good, and what you allow there is no kind of thing he does himself afterwards. He asks only for a colleague whose last part in that conversation did not get done, and not when the part depends on what only the colleague has.
- **Several conversations with the Tuca, one per request.** **New conversation** no longer deletes the one before. Each is named after what you first asked there, every way to him opens the one you last talked in, and his screen lists the others to go back to.

### Changed

- **The Tuca has no monthly limit of his own.** With requests going through him, a Tuca out of tokens was a Tucano nobody could ask anything of, and he has no page to raise it on. The per-reply brake still holds. He also remembers like any agent and reads the wiki.
- **The Tuca's screen shows your team beside the conversation.** It was the screen of building an agent: named steps on top and an empty proposal beside whatever was being talked about. Now the team sits there, and whoever has a part of the request in hand comes first, with what was asked and how it stands, one click from its work. The proposal and its steps show while he is building an agent (**New agent** on the card, the **+** by Agents, or with no one on the team yet), the ideas to start with are requests, and in the introduction he says who he is before the first agent is built.
- **An agent that hands work on ends its reply on a short sentence.** It was told to end with no text, and with nothing to say some models looked for one more thing to call: a second message to the same colleague, a memory, a question. A request now takes one follow-up per reply, and whoever gets a part of a request is told the rest of it may be someone else's.

### Fixed

- **A request an agent went on with shows once.** A follow-up in the same reply listed the same request twice under the agent's message. And a question that is not one ("Ok") is refused instead of becoming a card that waits on you.

## [0.2.46] - 2026-11-24

> **Em português:**
> - **Novo:** em **Uso e limites**, **Execuções** lista as respostas dos agentes com tempo, ferramentas, tokens e status, além de p50, p95 e taxa de erro, com filtros de período, status e agente. Abra uma linha pra ver onde foi o tempo. No **Boletim**, **Ferramentas** mostra as mais lentas, com usos e erros. Só admins veem, e só as respostas que podem ler.
> - **Novo:** **traces com OpenTelemetry**. Com as variáveis padrão `OTEL_*`, o Tucano envia o trabalho dos agentes para qualquer backend OTLP: uma sessão por tarefa e um trace por resposta, com ferramentas, tempo, tokens e custo. Vem desligado e envia só metadados: o texto das conversas não sai.
> - **Novo:** em **Configurações › Conexões › Traces**, um admin manda os traces para qualquer backend OpenTelemetry sem mexer em variáveis: endereço, cabeçalhos com a chave (guardados criptografados), exemplos para Langfuse, Grafana Cloud e um Collector local, e **Testar conexão**. Opcional e desligado por padrão: **Enviar o texto das conversas** leva o pedido e a resposta final de cada agente, com as chaves do Cofre mascaradas, só das conversas que esse admin pode ler. Cada resposta agora traz a chamada ao modelo com tokens, custo e o modelo que respondeu, que backends como o Langfuse somam.
> - **Novo:** **login principal por harness**, em Configurações › Modelos › Contas. Quando um login chega ao limite, o roteador e os agentes sem conta própria passam para o próximo, em vez de ficar em silêncio.
> - **Novo:** uma resposta que você parou ganha **Tentar com instruções**, ao lado de **Tentar de novo**: escreva o que deve mudar, e a resposta é refeita no mesmo lugar seguindo essa direção.
> - **Novo:** um agente pode deixar os **próximos passos** num cartão de caixas de marcar, todas vazias. O que você marcar volta como a sua mensagem, e **Cancelar** fecha o cartão sem acordar o agente.
> - **Novo:** uma **gaveta acima do campo** mostra as respostas em curso e as que terminaram nesta conversa. Clique pra ir até uma, ou duas vezes no **x** pra parar só aquela.
> - **Novo:** uma **pergunta aberta aparece acima do campo**, com quem perguntou e um botão **Responder** que leva ao cartão.
> - **Novo:** **Classificadores**, em Configurações › Modelos: use TypeSafe, OpenRouter, OpenAI ou Google, cada um com a sua chave, e escolha qual decide quem responde num canal e qual acha o que o agente clica numa página.
> - **Novo:** quando o navegador de um agente cai numa **barreira** (verificação de robô, login, aviso de cookies, página vazia), o agente recebe uma linha dizendo o que é e o que fazer, em vez de clicar de novo. Fora do Mac, um site que só deixa passar um navegador de verdade é reaberto **uma vez** numa janela real do Chrome.
> - **Mudou:** o **cartão de aprovação** abre com a ação e o alvo, e diz o que aconteceu depois: **Concluído**, **Falhou** ou **não rodou**, em vez de só "Aprovado".
> - **Mudou:** **Continuar**, **Tentar de novo** e **Tentar com instruções** viraram botões discretos na linha de baixo da resposta. O ícone de computador do agente aparece ao passar o mouse, e um Markdown expandido fica numa coluna de até 960 px.
> - **Corrigido:** o Codex não dá mais **"seu login expirou"** depois de você entrar de novo numa conta. Antes era preciso reiniciar o app.
> - **Corrigido:** o **mapa da wiki** de um cofre grande (milhares de páginas) não trava mais o app: ele abre sem congelar a tela, cabe inteiro na tela, mostra só os nomes que não se sobrepõem e anda liso ao arrastar. As notas ainda não escritas saem do mapa a partir de mil páginas.
> - **Corrigido:** no **Boletim**, os problemas de cada agente só mostram respostas que você pode ler. Antes, um admin via o texto de erro de DMs de outras pessoas.
> - **Corrigido:** nas Configurações, as abas e os atalhos de seção ficam fixos no topo, e os itens do pé da barra lateral têm a mesma altura.

### Added

- **Executions: find what was slow or failed, and why.** **Usage and limits** now lists the agents' finished replies with time, tools, tokens and status, over the last 24 hours, 7 days or 30 days, with p50, p95 and error rate for what's selected. Filter by status or agent, and open a row to see each tool call with its time and error. It replaces the recent receipts. The **Report** gains **Tools**, slowest first, with uses, p95 and error rate, and each agent links to its executions. Admins only, and only replies they can read: someone else's DM stays out of the list and the numbers. Tool names are recorded from this version on, so older replies don't count in **Tools**. (#652)
- **Traces with OpenTelemetry.** Set the standard `OTEL_*` variables and Tucano sends its agents' work to any OTLP backend: one session per task, one trace per reply, with tool calls, time, tokens and cost, and a link between agents that asked each other. It's off by default and sends metadata only: nothing of what was said leaves. See [docs/server.md](docs/server.md#traces-with-opentelemetry). (#650)
- **Traces from Settings, with the text if you want it.** Turning traces on took `OTEL_*` variables, and `TUCANO_OTEL=1` on the desktop. Now an admin sets them in **Settings › Connections › Traces**: the backend's address, its headers (stored encrypted, never shown again), examples that fill the address for Langfuse, Grafana Cloud or a local Collector, and **Test connection**. A remote address needs HTTPS. Changes apply at once, each workspace has its own, and every change goes to the activity log without the headers. When the server's environment sets an endpoint, it wins and the screen says so. **Send the conversation text**, off by default, adds each agent's request and final reply to its trace as `gen_ai.input.messages` and `gen_ai.output.messages`, on the reply's span, with every Vault key and known token shape masked. Text goes only from conversations the admin who turned it on can read, stops if they're no longer an admin, and turns off when the address or its headers change. It's never sent when the server's environment configures traces. Tools, attachments, memory, wiki, work handed over from another conversation and Tucano's own model calls never carry text. Each reply's trace also gets a `chat` span with its tokens, cost and the model id the harness reports, so backends that count usage on model calls, like Langfuse, show it. (#659, #660)
- **A primary login per harness, with fallback.** Settings › Models › Accounts has **Set as primary** on each signed-in account. Replies use the agent's own account first, then the harness's primary, then the usual login. When a login reaches its limit, the router and agents without their own account move on to the next signed-in login, in the order they were added, and a login that ran out sits out for 30 minutes. If none can answer, the error says which logins are out and until when. Without a primary, agents work as before. Thanks to FernandoBolzan. (#625)
- **Try a stopped reply again in a direction you write.** A stopped reply had one way back, **Try again**, which repeats the ask. Now **Try with instructions** sits next to it: it opens a field under the buttons, and what you write goes into the new attempt's prompt after what was asked, as a direction the agent follows even where it changes course. The reply is tried again in the same row, with no second reply and no message of its own in the conversation. Thanks to Apostol Apostolov. (#321)
- **The browser names the wall it landed on.** A Cloudflare check answers 200 with a title and a few words, so an agent read it as a page that had changed and clicked again. After each browser action, the agent now gets one line when the page is a bot check, a refusal, a sign-in, a cookie wall, a failed load or an empty page, with the move that helps. A page that only mentions these things stays silent, and the line never quotes the page's own text. Thanks to Apostol Apostolov. (#620)
- **A real window, for a site that only lets a real browser through.** When a page comes back as a bot check or a refusal, that lane reopens in a real Chrome window on the same page and profile, once per site, and the page is read again. The window is sent off the screen. On a Mac this stays off for now, because Chrome comes to the front and takes the focus from what you're doing, and macOS won't keep the window off the screen: there the agent gets the note about the wall instead. If the window doesn't get past the wall, the note says so instead of advising another try. Taking the lane over brings that same window into view without reloading it, so a half-solved challenge stays as it was. Thanks to Apostol Apostolov. (#623)
- **Classifiers: choose who answers the app's quick questions.** Jev, from TypeSafe, was the only classifier Tucano could use. Settings › Models › **Classifiers** now holds a list of them, from TypeSafe, OpenRouter, OpenAI or Google, each with its own key, checked with that provider and kept encrypted. You pick which one decides who replies in a channel and which one finds what an agent clicks in a page, or leave either off. Each job says what it sends and to which provider, and a failure falls back as before. An install that already uses Jev keeps it, with its key and its choices. Thanks to Apostol Apostolov. (#379)
- **An agent can leave its next steps in a card of checkboxes.** When a piece of work reaches a point with concrete ways to go on, the agent can propose 1 to 6 of them with the new `next_steps` tool instead of burying them in its text. The card opens with nothing ticked: **Do these** sends what you tick as your next message, **Another step…** takes one written by hand, and **Cancel** closes it without waking the agent. It holds nothing up: the reply is finished, it stays out of For you, it takes no slot in **Replies at once**, and a message written instead is a new request, not an answer to the card. When the same agent proposes a new card in the same conversation and thread, its previous open card closes quietly and reads as replaced. In a team, only the person it was proposed to, whoever covers for them or an admin can answer it. Thanks to Apostol Apostolov. (#298)
- **An open question stays next to the message field.** A strip above the field says who asked and what, and **Answer** takes you to the card, in the conversation or its thread, however far up it is. In a team it only appears for a question you may answer, and it goes away once it's answered. Thanks to Apostol Apostolov. (#248)
- **A work drawer above the message field.** Each conversation now lists the replies running in it, threads included, and the ones that already ended, marked done, failed or stopped. Press a row to go to that reply, press its **x** twice to stop only that one, and press the trash twice to take a finished row off. Thanks to Apostol Apostolov. (#558, #647)

### Changed

- **The approval card leads with what is being approved, and says what became of it.** The card opens with the action and its target, the status is a quiet row above them, and the decisions sit on one line. Its receipt now tells approved apart from completed: **Approved · waiting for result**, **Completed**, **Failed** with the reason, or **Approved · didn't run**. A row above the message field counts the approvals waiting on you, and **Review** goes back to the oldest one. Thanks to Apostol Apostolov. (#334)
- **Clearer English for concurrent replies and computer settings.** Nine strings now say what the limit, the queue, the per-agent override and the server's settings do, and the settings search finds the new label. The Portuguese is unchanged. Thanks to Apostol Apostolov. (#628)
- **The computer icon on an agent's row comes in on hover.** The laptop or globe that says where an agent runs now appears with the settings gear, so the sidebar is quieter at rest. On a touch screen, where nothing hovers, it stays in sight. Thanks to Apostol Apostolov. (#640)
- **An expanded Markdown file uses the room.** Its text reads in a centered column up to 960 px, and wide tables and code blocks can take the full width of the panel. Thanks to Apostol Apostolov. (#645)
- **A reply's way back sits on its footer line.** **Continue**, **Try again** and **Try with instructions** are now small pills on the line with the reply's numbers. They come in when the pointer or the keyboard focus is on the message, and stay in sight on a touch screen. Thanks to Apostol Apostolov. (#641)

### Fixed

- **A big wiki's map no longer freezes the app.** An imported vault of a few thousand pages compared every page with every other on each step of the map's layout, which froze the screen for many seconds, and drew a name over every busy dot. Far pages now push as one group (a Barnes-Hut quadtree) from 400 pages on, so the map opens without freezing. It fits whole when zoomed out, names go where they cover no other, and past 1,000 pages the notes nobody wrote yet stay off the map. Moving the map slides one layer instead of redrawing every page, and lighting a page draws it and its links over a veil. Thanks to Juliano Nicocelli. (#653, #654)
- **Codex works again right after a new sign-in.** A Codex app-server that was already running kept the old token, so replies failed with "your login expired" until the app restarted. A process now moves to a new one when `auth.json` changed since it started, including threads still open on the old one. Thanks to FernandoBolzan. (#625)
- **The Report's problems stay within what you can read.** Each agent's problems listed failed and cut replies from every conversation, so an admin saw the error text of someone else's DM. They now hold only replies the viewer can read, by the same rule as the conversations.
- **Settings tabs and subject jumps stay in sight while scrolling.** The group tabs stayed at the top, but the subject links scrolled away. Both rows now stay pinned, so moving between sections works from deep in the page. Thanks to Apostol Apostolov. (#643)
- **The sidebar's foot rows are one height.** **Send feedback** and **Connectors** sat at 20 px next to **Vault** at 30 px. All three now line up. Thanks to Apostol Apostolov. (#639)

## [0.2.45] - 2026-11-22

> **Em português:**
> - **Novo:** um prompt novo numa conversa que já está respondendo ganha **uma resposta própria, ao lado** das que estão em curso, até o limite de Configurações › Agentes › Respostas. Passando do limite, espera na fila. Na página do agente, **Uma resposta por vez** faz ele ir uma de cada vez.
> - **Novo:** **oriente uma resposta em curso**: o botão **Orientar**, ao lado de **Parar**, manda o que você escreve pra aquela resposta no próximo passo dela, sem virar mensagem no canal.
> - **Novo:** veja **o que o modelo pensa** enquanto responde, em letra pequena embaixo dos passos. Ligue em Configurações › Você › Conversas. Por enquanto, só nos agentes que rodam no Pi.
> - **Novo:** **ordene a barra lateral toda à mão**: segure uma linha e solte onde quiser, ou use Alt+↑ e Alt+↓.
> - **Novo:** **cancele uma pergunta** de um agente que você não quer responder, pelo botão **Cancelar** no cartão e no Quadro.
> - **Novo:** o **Tuca escreve feedback** pra quem faz o Tucano quando você conta um problema ou uma ideia. Você revisa e envia.
> - **Novo:** num servidor, quando um computador emprestado que um agente usa está **desligado**, a DM dele avisa.
> - **Mudou:** um **servidor aberto no app** ocupa a janela toda, sem a barra por cima. O menu do workspace troca entre **Neste computador** e **Servidores**, e as Configurações do servidor dizem que valem lá.
> - **Mudou:** na aba Ferramentas do agente, **Onde trabalha** junta o servidor e todos os computadores emprestados, com uma frase dizendo onde ele roda comandos.
> - **Mudou:** as **Configurações** ficam em cinco grupos (Você, Agentes, Modelos, Conexões, Workspace), com uma busca.
> - **Mudou:** o **chat fica mais largo** em telas grandes, uma thread, um arquivo ou uma página da Wiki **expande** por cima da página, e os Conectores ganham **filtros por categoria**.
> - **Mudou:** uma **rotina desligada** continua na semana, apagada, em vez de sumir; e a engrenagem de uma DM abre a página do agente.
> - **Mudou:** a interface em **inglês** ficou completa e mais clara.

### Added

- **A new prompt runs beside the replies already working, up to a limit.** A second message to an agent that was still answering used to wait for that reply to end, folded into one answer with the others. Now it starts its own reply beside the ones running in that conversation, up to the limit in **Settings › Agents › Replies** (one at a time, up to 2, 3, 4, or 6, the default). Past the limit it waits in the queue, says so on the message, and survives a restart. On an agent's page, **One reply at a time** makes the next prompt for that agent wait for the running reply, in any conversation, while other agents still go in parallel. Enter only sends: a reply is steered from its own pill and stopped with Stop. A routine, a retry and a reply going on after its budget pause also start beside the reply running there. Two replies of one agent in one place share its session, so the second one reads the whole conversation instead. Thanks to Apostol Apostolov. (#261)
- **Steering a reply that is still working.** A reply at work could be stopped, but not directed: what to do next had to be a message of its own, answered after it finished. Now a compact **Orientar** (steer) sub-button sits beside Stop in the steps row of a working reply; it opens a field under the box, and what the person writes reaches that reply at its next tool call, sent with Ctrl+Enter or the button, and Esc closes it without sending. A steer is not a prompt: nothing of it is posted in the channel or the DM, and it becomes a row of that reply's chain in their words, marked as taken when the reply reads it at the following call. A reply that ends before reading one leaves its row in the chain, marked as not read, instead of turning into a message. With nothing running in that place, the same text is an ordinary prompt. The steer carries the reply's id, so a second reply of the same agent in a DM isn't steered by what was written for the first. Agents read it with the tool result that follows, said in so many words as what the person wrote while they worked.
- **See what the model is thinking.** Turn on Settings › You › Conversations › **What the model is thinking**, and a reply's reasoning streams in small, dim text under its steps while it works; once the reply ends it folds into a **Thought** line that opens on a click. A long thought keeps the place you're reading while the rest streams in. It's off by default and each person's own. The reasoning stays in the window's memory, not in the database, so it's gone after a restart. For now only agents running on Pi send it. Thanks to Apostol Apostolov.
- **Sort the whole sidebar by hand: hold a row, see where it lands, or move it with the keyboard.** Press and hold a row for a moment to pick it up: it dims, and an orange line shows where it will land as you move. Let go there and the order is saved; let go where it was and it just opens, like a click. It works for the items at the top (Aprovações, Quadro, Conhecimento, Operação; the Tuca stays first), the channels (let go on a group's name to put a channel in that group), the agents, and the sectors. An agent moves only within its sector. With the keyboard, **Alt+↑** and **Alt+↓** move the row you're on. Before, only channels could be moved, by dragging. An item you took out of the sidebar stays out, and keeps its place for when it comes back. In a team, the order is yours alone, like the channel groups. Thanks to Apostol Apostolov.
- **Cancel a question instead of answering it.** An agent's question could only be answered. Now its card, and the Quadro, have a **Cancelar** button that closes it without running the agent. When the question waits under work one agent handed another, cancelling means "I won't answer": whoever does the work is woken once to go on, assuming what it must and saying what it assumed. A plain question wakes no one. Thanks to Gian Moraes. (#584)
- **Tuca writes feedback for the people who make Tucano.** When you report a bug in Tucano or have an idea for it, Tuca writes it up as a card under his reply. **Review and send** opens the Send feedback window filled in (kind, text and the screen-picture option), and you send it from there; he never sends anything himself. It's only offered where sending feedback is on. (#616)
- **An agent's DM says when a computer it uses is off.** On a server, an agent can use a computer someone lent it, and that computer can be off because the Tucano app is closed there. Now a quiet line above the DM's field says so while it's off ("MacBook do Edu is off. Nina answers, but only uses it once it's back on"), with **See computers** when the computer is yours. The agent's card lists each lent computer it uses as connected or off. The sidebar and avatars stay as they were. (#617)

### Changed

- **The Skills screens finish their English.** A skill's steps are its **Instructions** (they were the "Recipe"), its agents are **Assigned agents**, and **Performance** and **Restore version** replace "How it's going" and "Restore this one". Portuguese is unchanged. Thanks to Apostol Apostolov. (#608)
- **Clearer English interface copy.** Settings, Memory, routines, Vault and related dialogs use explicit actions and consequences, with shorter hints and clearer recovery messages. Portuguese wording and application behavior are unchanged. Thanks to Apostol Apostolov. (#622)
- **Settings are organized in five groups, with a search.** The eight tabs became five groups at the top of the page: **You** (General, Appearance, Notifications, Dictation, Conversations), **Agents** (Autonomy, Limits, Routines, Tuca, Browser), **Models** (Agent models, Harnesses, Accounts, Router, Memory), **Connections** (Phone and Telegram, Servers, MCP access) and **Workspace** (People, Activity, Move the team, Backups, Updates, Data and deletion). Each subject has its own coloured tile and name, its controls sit in rounded groups of rows, and a row of links under the groups goes straight to a subject. The search at the top right finds a control by what you'd call it ("quiet hours", "limit", "sounds") and opens its group right at it. Appearance, with the theme, is there for everyone now, not only for members. A member sees only the groups they have something in. No setting, value, default or permission changes, and a link to an old tab (Settings › Servers, Settings › People) still lands on its subject. `npm run check:settings` holds the declaration, the subjects and the groups to each other. Thanks to Apostol Apostolov.
- **A routine that's off keeps its place in the week.** Turning a routine off made it leave the timetable, so the week stopped showing when it would run and there was nothing there to turn back on. It now stays at its times, dimmed and in monochrome, and its own panel still turns it back on; only a routine that was deleted leaves the timetable.
- **In a DM, the gear at the top right opens the agent's settings.** It opened a "Conversation with …" window that had nothing in it. It now takes you to the agent's page, where its model, instructions and tools are. Thanks to Apostol Apostolov for pointing it out.
- **Clearer English labels and shorter hints.** Settings, Wiki, Memory, Skills, and related screens use more explicit actions and consistent terms. Hints repeat less information and fit more comfortably beside their controls; privacy and deletion warnings keep their consequences. (#409) Thanks to Apostol Apostolov.
- **A server opened in the desktop app is one app with it, not a window laid over it.** The app's bar on top of a server's page ("Tucano em X · Voltar pra este computador") is gone. The server's own workspace menu lists **On this computer** (the local workspaces) and **Servers** (the one on screen checked), and switches between them like switching workspaces; under the workspace's name it says "on the server". An older server, one that doesn't answer, or a page still loading keeps the bar until its menu can take you back. The server's Settings open with a fixed line saying they belong to that server, with **Open on my computer** for what is only your computer's, like lending it. (#621)
- **An agent's Tools tab says where it works.** The "Computer" card became **Where it works**. A line on top names where its commands run, and that its conversations and memory stay on the server. On a server, the server is a row of its own (**No / Isolated Linux / Right on the server**), and every computer lent to the server has a row with who lent it and whether it's connected: yours turns on and off for that agent, and someone else's shows read-only ("only Ana can change"), since only whoever lent a computer picks its agents. In the desktop app the same card has a **This computer** row. (#627)
- **A wider chat on big screens, expanding side panels, and connector filters.** The conversation grows to 940 px from a 1600 px window and 1020 px from 2000 px (it was 860 px everywhere). A thread, a file, a service or an agent's browser in the side panel, and a Wiki page opened beside the map, have an **Expand** button that puts them over the whole page; Esc brings the conversation back. Connectors have chips on top (All, and each category with its count) instead of one long scroll. On a server, an agent that runs on the host says "on the server" instead of "on your computer". (#614)

### Fixed

- **The steer field is as wide as the chain.** The pill opened a 520 px field inside a 583 px chain, and its box ran to the edge of the message body instead of stopping with the chain. The field now runs from where the steps' text starts to where the chain ends, with the pill on the steps' rail, in a wide or a narrow window, without sideways scrolling.
- **A DM's settings show where the agent answers again.** Since teams came in, the "Conversation with …" window (from a DM's menu in the sidebar, or the gear on the agent's card) showed only Cancel and Save. It shows the choice between answers in the conversation and answers in threads again.
- **In English, the Vault is the Vault.** With the app in English, the sidebar, the search, the Vault page, an agent's page, the step that used a key, the activity log and the card that asks for a key all said "Cofre". They say "Vault" now, and so do the errors and the outcome a person reads when a key is missing or saved. The few other spots that stayed in Portuguese in English are English too: the dictation shortcut ("⌥ Space"), the placeholder for a Whisper model's path, "Invalid URL" on a screenshot and "Error" on a connector's sign-in page. A test now reads the screen's code and fails on Portuguese in an English string, or on Portuguese shown with no English beside it.

## [0.2.44] - 2026-11-21

> **Em português:**
> - **Novo:** o **Cofre**, no pé da barra lateral. Guarda chaves de API e logins de sites que os agentes usam sem nunca ver. Uma chave entra só no comando que a pede e aparece como `[cofre:NOME]` no que ele imprime. Um login é digitado pelo app só no site exato. Cada chave pode pedir aprovação a cada uso. Num time, há as do time e as suas. Tem importação de `.env`, e cada uso fica no registro.
> - **Novo:** quando falta uma chave ou um login, o agente pede no chat. Qualquer pessoa da conversa cola no card, e vai direto pro Cofre, sem passar pela conversa. Os logins salvos na página do agente passam pro Cofre.
> - **Novo:** o seu **harness** (Claude Code, Codex, Cursor…) monta o Tucano e conversa com os agentes **por MCP**. Fica em Configurações › Harnesses.
> - **Novo:** um agente arquivado pode ser **excluído de vez**. O que ele escreveu fica na conversa com o nome riscado, como no Slack.
> - **Mudou:** os agentes **levam um pedido até o fim** sozinhos, chamam uns aos outros e chamam um colega que pode ajudar. Param quando não andam mais, com um aviso e **Continuar**. O `/objetivo` saiu: agora todo pedido funciona assim.
> - **Mudou:** uma resposta que falha **tenta de novo sozinha**, e o trabalho cortado ao fechar o app sempre continua.
> - **Corrigido:** em Uso e limites, uma janela da assinatura que já virou aparece vazia, não cheia.

### Added

- **The Cofre: keys the agents use by name, without ever seeing them.** A new item under **Connectors** at the foot of the sidebar keeps API keys and tokens (`STRIPE_KEY`, `OPENAI_API_KEY`), encrypted in the system keychain or as a 1Password reference, and never shows a value again, only its last characters. An agent with a computer asks for a key by name in a command (`bash` or `start_service` with `keys`): Tucano checks it was given to that agent, puts the value in that command's environment only, and turns it into `[cofre:NAME]` in what the command prints before the agent reads it. The step shows which key the command used. A new key is given to no agent until you pick them, on the key or on the agent's page (**Tools › Cofre keys**). A key can ask for approval on every use, which holds the command like a commit would. In a team, the team's keys are the admins' to make and give out, and each person has their own, which no one else sees and an agent uses only in work that person asked for. **Import .env** reads a pasted file and shows each line before saving. A connector's variable can point to a team key with `cofre:NAME`. The **Log** tab lists every use (key, agent, for whom, where), never a value.
- **Site logins live in the Cofre, and an agent asks for a missing key or login in the chat.** The **Logins** tab keeps a site, a username and a password (or a 1Password reference), in the same two drawers as the keys, given to agents one by one: the app types it into the agent's browser only on that exact site, and each sign-in goes in the log. The logins saved on an agent's page move into the Cofre as the team's, given to the same agents, and the agent's page now lists the Cofre's logins under its browser, with **Save a login…**. When the work needs a key or a login the agent doesn't have, it asks with `pedir_chave`: a card shows in the conversation with the key's name (or the site) and why. Anyone in the conversation pastes it there, straight into the Cofre (their own, or the team's when an admin ticks **Keep it for the team**), and the agent picks up where it stopped. A key already in the Cofre is offered as **Give it to …** instead (the team's, by an admin). The value never goes through the conversation or the agent.

- **Your own harness can now set Tucano up and talk to its agents, over MCP.** Tucano is now an MCP server too: connect Claude Code, Codex, Cursor, OpenCode or any MCP client, and from there it sees the team, sends a message to an agent and waits for the answer, and creates or changes agents, channels, routines, skills, connectors and memories, as you would on the screens. A common first use: "create in Tucano the equivalent of the agents and skills you have". On the desktop, **Settings › Harnesses › Connect in one click** writes the connection into the harness's own configuration; anywhere, **Make a key** gives a key, shown once, with what to paste into each harness. Each key acts as the person who made it and goes only as far as its level (read, talk or configure). Nothing over MCP deletes anything, decides an approval, touches people, logins or secrets, or loosens a tool's approval. A memory a harness sends waits for you to accept it, and what a harness created or changed shows in **Approvals**. On the desktop it answers only programs on the same computer; on a server, at `/mcp` on its address.
- **An archived agent can be deleted for good.** Until now an agent could only be archived, so one you'd never use again stayed in the "Archived" list forever. An archived agent now has **Delete for good** on its page and a trash button in "Archived", confirmed by typing its name. Like a deactivated person in Slack, what it wrote stays in the conversations under its name, greyed and struck out, its receipts stay in Usage and limits, and a DM with it stays to read (with no message box). Its instructions, permissions, own memories, routines, services, channels, computer, browser logins and folder go, agents that answered to it answer to no one, and its @handle is free for a new agent. A deleted agent can't be reactivated or edited.

### Changed

- **Agents carry a request through to the end on their own.** A message now sets off work that goes on until a reply hands nothing to anyone and waits on nothing. There's no longer a cap of a few replies in a row. It stops by itself when the work stops moving, with a note in the conversation saying why, what got done and where it stopped, and **Continuar** to go on. That happens after 3 replies in a row that changed nothing, the same reply or the same request to the same agent 3 times, 2 hours with nothing new, or 100 replies. `/objetivo` is gone, since every request now works this way, and so is the setting for replies in a row.
- **Agents call each other in.** An agent can ask any other agent for help, not only the ones near it in the org chart. A request carries the original ask, how the work was split and what's been delivered. After a reply that hands nothing on, the router may call in one other agent of the channel that has something concrete to add, shown as "**X** came in: why", at most 3 times per request. This can be turned off per agent (on its page) or per channel (in its menu). A message that asks nothing of anyone is now left unanswered.
- **A reply that fails tries again by itself, and work the app's closing cut off always resumes.** A failure that passes (a limit, a dropped connection) waits and retries on its own after 5, 10, 20 and then 30 minutes. Interrupted work resumes however long ago it stopped, told to read what changed and to check any outward action it isn't sure went through. A reply that stops at its per-reply limit while making progress goes on by itself up to 10 times instead of 2.

### Fixed

- **Usage and limits no longer shows a subscription window that already reset as full.** Claude Code and Codex report their windows only when a reply runs, so a report of 100% taken just before the five hours ended stayed on the page as "100% used, resets now" until the next reply, while claude.ai already showed 0%. A window whose reset time has passed now shows 0% and when it reset, and a page left open redraws when the window resets.

## [0.2.43] - 2026-11-19

> **Em português:**
> - **Corrigido:** numa resposta, os passos mostram uma linha **Pensando**, não duas, quando o agente roda ferramentas ao mesmo tempo.
> - **Corrigido:** um **card** que um agente propõe (time, agente, canal, rotina) é aplicado uma vez só: não volta pra **Criar** enquanto a resposta continua, e um segundo clique não cria os agentes de novo.
> - **Corrigido:** na barra lateral, os agentes **arquivados** ficam num grupo que começa fechado, e o notebook na linha de um agente não pula mais.
> - **Corrigido:** numa **wiki** em inglês, uma página nova não abre mais com uma linha em negrito "tipo: … criada: … atualizada: …". As propriedades da página ficam no idioma do Tucano (`type`, `created`, `updated` em inglês), e um bloco de propriedades que o curador escreva no texto vira propriedade, não texto.
> - **Corrigido:** os **arquivos** que os agentes mandam podem ser baixados, também num servidor (Tucano Pro), e salvos com **Salvar…** no desktop.

### Fixed

- **A reply's steps show one "Thinking" row, not two.** Engines run tool calls side by side (Pi, Codex and Claude Code all do). The second call to start closed the first one's row as "Thought", hiding the command it was running, and each call added its own "Thinking" row when it ended, so two rows spun and stopped together. A tool starting now closes only the "Thinking" row, and the row comes back once the last call running beside it ends.
- **A card an agent proposes is applied once.** A team, agent, channel or routine card applied while the agent's reply was still working went back to **Create team** (or **Create**, **Apply**) as the reply went on, because the reply saved its own copy of the message over the card; a second click made the same agents again. The reply now keeps what was done with its cards, an agent proposing the same team again in that reply is told it already exists, and the core refuses to apply a card twice even if its message lost that it was applied (and puts the card back as it was). A reply tried again keeps the cards that were already applied.
- **Archived agents fold away under "Archived" in the sidebar.** An archived agent with a DM was drawn above the "Archived" entry, mixed with the last sector's agents, and couldn't be hidden. "Archived" is now a group like a sector: closed until you open it, remembered when you do, with its agents below it (each opens its DM, or its page when there's none) and "Reactivate…" at the end.
- **The laptop on an agent's row stays in one place.** It sat before the working dots, the unread count and the gear, so it jumped left whenever the agent started working or you hovered the row. It's now the row's last item, with the gear's room kept, and what comes and goes shows before it.
- **A wiki page in an English workspace no longer opens with "tipo: … criada: … atualizada: …" in bold.** Tucano wrote a page's frontmatter keys in Portuguese whatever the language, and the curator, having seen them, wrote that block into a new page's text, where it rendered as a rule and a heading. The keys now follow the workspace's language (`type`, `created`, `updated` in English; a page that has them in the other language keeps its own), a frontmatter block at the top of a page's text is taken out of the text and into the page's properties, and the curator is told its text is the body only.
- **Files the agents send can be saved, on a server too.** A card for a file in a reply only had Open, and in a browser a .docx (or anything a browser can't show) opened an empty panel, so on Tucano Pro there was no way to get it. Every file and image an agent sends now has **Download** in the browser (on the card, in the panel and in the image viewer), served by the server under the file's real name to whoever can see the conversation; a file a browser can't show downloads on a click. On the desktop, Open stays and **Save…** sits beside it.

## [0.2.42] - 2026-11-19

> **Em português:**
> - **Corrigido:** no **Quadro**, o aviso de agente parado não desenha mais o nome do agente por cima de "parou em …".
> - **Corrigido:** num **servidor** (Tucano Pro), o **ditado** diz onde o áudio vira texto: no servidor, não "neste computador, sem internet". E avisa que lá o modelo **Leve** é bem mais rápido.

### Fixed

- **The Quadro's "stopped on" row no longer draws the agent's name over the text.** The row borrowed the chat message's class, a grid with a 34px first column, so a name like "UI Architect" spilled over "parou em …".
- **Dictation on a server says where the audio becomes text.** Settings and the microphone's balloon said "on this computer, offline" on Tucano Pro too, where it's the server, on shared processors: the Recommended model took 47 s for 8 s of speech there and the Light one 9 s, so a person waiting gave up. On a server they now say it runs on the server, and that the Light model is much faster there.

## [0.2.41] - 2026-11-19

> **Em português:**
> - **Novo:** **modo objetivo**. Escreva `/objetivo …` num canal e os agentes trabalham nele sozinhos, passando a vez entre si (faz, revisa, corrige, revisa de novo), até um deles marcar como cumprido. Para sozinho, com um aviso no canal, em 12 respostas, se o time andar em círculos, se ninguém passar a vez ou se uma resposta falhar.
> - **Novo:** **Continuar sozinho**. Uma resposta que pausa no limite por resposta e estava avançando segue sozinha, até 2 vezes seguidas, se o mês ainda comporta. Quando o app reabre, as respostas cortadas pelo fechamento continuam sozinhas. A chave fica em Configurações › Agentes › Limites.
> - **Novo:** o navegador do agente **baixa arquivos** e **manda no chat**, e entra em sites com **logins salvos** (na página do agente, só admin), sem o modelo ver a senha. Códigos de verificação ele lê no e-mail conectado ou pergunta pra você.
> - **Mudou:** o que o **Tuca** propõe e só mexe dentro do app (agentes, times, canais, rotinas) **entra na hora, com Desfazer** por 24 horas. Acesso a conectores e limite do mês continuam esperando você confirmar.
> - **Mudou:** agentes fora de qualquer time e sem chefe **trabalham juntos** sem organograma, e vários chamados na mesma mensagem **respondem um depois do outro**, cada um lendo o que os anteriores disseram. Eles também perguntam menos: fazem o que dá pra decidir e, quando perguntam, é uma pergunta só, com a recomendação deles.
> - **Mudou:** o navegador do agente só aparece grande no chat enquanto tem algo pra ver.
> - **Corrigido:** uma pergunta de um pedido que chegou até você fecha onde quer que você responda, e dá pra acrescentar algo a um pedido ainda em andamento.

### Added

- **Goals: `/objetivo …` (or `/goal …`) in a channel.** The agents there work on it by themselves, passing the turn to each other with @ (build, review, fix, review again), past the usual replies in a row, until one of them calls `concluir_objetivo` with the result. Each reply is told the goal and how many replies are left. It stops by itself, with a line in the channel saying why, at 12 replies, when an agent says the same as before, when a reply neither passes the turn nor ends it, or when a reply fails, is stopped or hits its limit. A goal lives in memory: if the app closes, it ends there. (#556)
- **Keep going on its own.** A reply that pauses at its per-reply limit while getting somewhere (a tool call went through) goes on by itself, up to 2 times in a row, when the month still has room for another reply that size; after that it waits for **Continue**. When the app opens again, replies cut off by it closing go on by themselves, unless the workspace is paused (they wait for it to resume) or it was more than 12 hours ago. Settings › Agents › Limits › **Keep going on its own**, on by default. (#556, part of #389)
- **An agent's browser downloads files, posts them in the chat and signs in.** Downloads go to a folder of the agent's own, up to 20 MB each; `navegador_anexar` posts one in the conversation. An admin saves **Saved logins** on the agent's page, kept in the system keychain (or as a 1Password reference): `navegador_login` fills them in without the model ever seeing the password, only on the exact address saved and only over HTTPS (http just on localhost), and the password is masked in snapshots and screenshots. For a verification code, the agent reads the connected email or asks you. (#556)

### Changed

- **Tuca's changes inside the app go in at once, with Undo.** What Tuca proposes for agents, teams, channels and routines, or an agent's name, role, instructions, model, effort and web access, applies as soon as Tuca finishes replying, with the same checks as before, and its card gets **Undo** for 24 hours. Undo says why when it's no longer safe (the agent already worked, it was edited since, the channel has messages). Connector access, the monthly limit and anything the person couldn't apply themselves still wait for **Apply**. Settings › Agents › Tuca turns it off. (#556)
- **Agents work together without an org chart.** Agents in no team and with no lead know each other as colleagues and can ask each other with `pedir`, with no setup. Several agents called in one message, or routed to one, answer one after another, each reading what the ones before said. Agents are told to do what they can decide instead of asking, and to ask one question, with their recommendation, when they must. (#554)
- **An agent's browser is big in the chat only while there's something to watch:** while the reply using it is working or waiting on an approval, or while a person has taken over. Otherwise it's the small card, which opens the browser on the side. (#552)
- **More for a request still under way.** `pedir` with `continuar` adds to a request that's still being worked, in its thread, instead of opening a second one. (#551)

### Fixed

- **A question taken up from a request closes wherever it's answered.** Answering it in the request's thread now also closes the one the agent took to the person, so it no longer stays open for good with a second badge in the sidebar. (#551)

## [0.2.40] - 2026-11-18

> **Em português:**
> - **Mudou:** emprestar o seu computador a um **Tucano num servidor** (como o do Tucano Pro) ficou em dois cliques. Ao ligar **Deixar este servidor usar este computador**, o app já pede a primeira pasta, e logo abaixo da chave aparece **Escolher os agentes**, que abre o servidor em **Conectores**. Lá, **Seu computador** vem primeiro: cada agente com a sua chave, e **Dar acesso a todos**.
> - **Mudou:** quem emprestou o computador escolhe os agentes que o usam mesmo sem ser admin do servidor, já que um agente só alcança esse computador quando trabalha pra essa pessoa.
> - **Mudou:** no servidor, o cartão **Computador** de um agente chama de **O servidor** o que antes dizia "Este computador", mostra o seu computador emprestado com **Dar acesso** e **Tirar o acesso**, e um **Linux isolado** sem Docker oferece **Trocar pra Nenhum** em vez de "verificar de novo".

### Changed

- **Lending your computer to a server takes two clicks.** Turning on Settings › Servers › Let this server use this computer asks for the first folder when none is lent, and the row under the switch shows the folders lent and **Pick the agents**, which brings the server on screen at Connectors. There, **Your computer** comes first: each computer you lent, whether it's connected, every agent on its own switch and **Give all of them access**. The computer's window in Connectors has the same switches. In a browser with nothing lent, it says what to open on the computer. (#549)
- **Whoever lent a computer picks its agents, admin or not.** An agent reaches a lent computer only when it works for that person, so they may give it to the agents they see, or take it away, without being an admin of the server. An admin still may too. Other connectors stay an admin's. (#549)
- **An agent's Computer card, on a server, says what is the server's and what is yours.** "This computer" reads "The server", and its confirmation says the commands run on the server. **Your computer** shows the computer you lent, whether it's connected and whether this agent uses it, with **Give access** and **Take access away**. An isolated Linux on a server without Docker says it can't run there and offers **Switch to None**, instead of asking to check again. (#549)

## [0.2.39] - 2026-11-18

> **Em português:**
> - **Corrigido:** o uso do mês de um agente no **Antigravity** não fica mais negativo (como "−2003590 de 2 mi"), e o limite mensal dele volta a valer. Algumas respostas do Antigravity contam o cache à parte da entrada, e a conta subtraía o cache como se estivesse dentro. Os recibos antigos também passam a contar certo.

### Fixed

- **An Antigravity agent's month no longer goes negative.** Tokens count as input − 90% of cache reads + output, which assumes the input counts the cache reads in. Some Antigravity runs report more cache reads than input, so the month showed as "−2003590 of 2M" and the agent's monthly limit never fired. More cache reads than input now means they came apart: the input counts whole and the cache a tenth, in every total, so receipts already saved read right too; new ones from Antigravity add the cache reads to the input. Agents that were past their limit without it showing now stop at it, and say it can be raised on their page. (#547)

## [0.2.38] - 2026-11-18

> **Em português:**
> - **Corrigido:** no **Tucano num servidor** (como o do Tucano Pro), o **Canva** conecta. Ele só aceita voltar pra um endereço local, então o Tucano percebe e passa pro jeito de colar o endereço em que a página terminou.
> - **Mudou:** no servidor, escolher uma pasta diz que essas são as pastas do servidor, e um **Linux isolado** sem Docker diz que o Docker precisa estar no servidor. Os dois apontam pra **Configurações › Servidores › Deixar este servidor usar este computador**, no app do computador, pra usar as pastas e o terminal dele.

### Fixed

- **Canva connects on a server.** Canva's MCP registers any return address, but its authorization page takes only a loopback one and answered a server's https address with "Invalid redirect URI.", so it never connected on a server such as Tucano Pro's. When a provider turns the server's own address away, the sign-in starts again with the loopback one and the step where you paste the address the page ended on; it then renews by itself after a restart. (#544)

### Changed

- **On a server, folders and the isolated Linux say where they live.** The folder picker says these are the server's folders, and a missing Docker says the isolated Linux needs Docker on the server, instead of asking to install it on "this computer". Both point to Settings › Servers › Let this server use this computer, in the app on your computer, to use its folders and terminal. (#544)

## [0.2.37] - 2026-11-17

> **Em português:**
> - **Novo:** um **Tucano mais leve, com a mesma cara**. Agentes numa lista só, agrupada por setor; **Conhecimento** (Memória · Wiki · Skills) e **Operação** (Rotinas · Boletim · Uso) com abas; **Enviar feedback**, **Conectores** e a engrenagem no pé da barra. A página de rotinas abre na semana, as aprovações se agrupam por dia, a página do agente salva sozinha e o Tuca começa direto na conversa, com a proposta preenchendo ao lado.
> - **Novo:** **tire da barra** o que você não usa (Tuca, Aprovações, Quadro, Conhecimento, Operação): clique com o botão direito ou no **•••** e escolha **Tirar da barra**. O que saiu fica numa linha **N escondidos** logo abaixo, de onde volta num clique, e o aviso tem **Desfazer**. Aprovações e Conhecimento voltam sozinhos enquanto algo espera por você.
> - **Novo:** o **Quadro**, com o trabalho de todos os agentes em cartões, um por tarefa: A fazer, Fazendo, Precisa de você e Feito.
> - **Novo:** **Enviar feedback** de dentro do app, com um print da janela se você quiser, e pesquisas rápidas numa linha discreta no pé da barra (dá pra desligar em Configurações).
> - **Novo:** **outra conta do Antigravity**, no Mac, como já dava com o Claude Code e o Codex: em **Configurações › Modelos › Contas**, e cada agente escolhe a sua.
> - **Mudou:** na conversa, uma rotina não repete mais o pedido inteiro a cada vez: ele vira um chip com o nome dela, e as execuções seguidas sem novidade se dobram numa linha só.
> - **Corrigido:** o **Time** com muitos setores não vira mais uma faixa ilegível: **Organizar** quebra os setores em linhas, e arrastar e dar zoom ficou leve.
> - **Corrigido:** quando o Tuca propunha dois agentes novos na mesma resposta, o segundo tomava o lugar do primeiro, e as rotinas do primeiro não aplicavam. Agora ele propõe os dois num time, e uma resposta antiga assim destrava quando o agente já existe.

### Added

- **A lighter desktop app, same identity.** Fewer things side by side, nothing said twice, what needs you in sight, and what you set up now and then one click away; no feature goes away. "Direct messages" and "Agents" are one list, grouped by sector when there are sectors, each sector folding and still showing what waits in it. **Knowledge** (Memory · Wiki · Skills) and **Operations** (Routines · Report · Usage) are hubs with tabs, each opening on its last tab. The foot of the sidebar is **Send feedback**, then **Connectors** and the settings gear; pausing the team and the theme moved to the menu on the workspace's name. The routines page opens on the week, with routines that run several times a day in an "all day" strip; Approvals puts pending ones first and groups the history by day, folding repeated actions; the agent page saves by itself, with its facts in a header; Tuca starts in the conversation with four suggestions and fills the proposal beside it. Every page has its title in the same place, with its actions on the same line. (#525)
- **Take items out of the top of the sidebar.** Tuca, Approvals, Board, Knowledge and Operations each leave it from a right click or their "•••" ("Take out of the sidebar"), with Undo on the toast. What was taken out shows as one quiet line under them, "2 hidden", which opens to those items, dimmed, each going back to its place on a click; the workspace's menu also lists them under "In the sidebar". Approvals and Knowledge come back by themselves while something waits on you in them (an approval; a suggested memory or a proposed skill). It's each person's own setting. (#525)
- **The Board.** Every agent's work as cards in To do, Doing, Needs you and Done (today's). A request split among agents is one card in every view, saying who has it now; anything in it waiting on you brings the whole card to Needs you. Long requests get a short title from the memory's model. The card's panel puts the decision first, then the task's story by agent. (#524)
- **Send feedback from the app, and small surveys.** "Send feedback" (at the foot of the sidebar and in Settings › General) sends a kind, your text and, if you keep it ticked, a picture of the Tucano window, with a line saying what goes along. Now and then the owner sees a survey as one quiet line above the foot; it can be turned off in Settings, and "Não quero responder" hides it for good. (#534)
- **Another Antigravity account, on a Mac.** Antigravity kept its Google login in one keychain entry, so a second account replaced the first. Settings › Models › Accounts now takes Antigravity too: its login lives in a file in the account's own folder, and an agent on that account runs with that login and no keychain. On Linux and Windows its login lives in the system store, so it isn't offered there yet. (#538)

### Changed

- **A routine's run in the conversation is lighter.** Its prompt no longer sits above every reply: the reply gets a chip with the routine's name, which opens what it asked. Consecutive runs with nothing new fold into one line ("Vigia do GitHub · 3 execuções sem novidade"), and an approval already decided is one line. "On your computer" shows once, in the conversation's header. (#525)

### Fixed

- **The Team board with many sectors.** Tidy up put every sector in one row, so a team of 17 in 5 sectors was a strip over 4,000 px wide that only fit at the 30% zoom floor. Sectors now wrap into rows to about a screen's shape, with each line to a lower row going down a gap between sectors; panning and zooming no longer redraw every card on each step. (#535)
- **Tuca proposing two new agents in one reply.** The second new agent's card replaced the first one's, and the first one's routines couldn't be applied ("Create Sustinho first: it's in a card of this same reply", with no such card). Tuca now proposes several new agents as one team, and a card whose agent is in no card of its reply applies to an agent of that name already on the team. (#537)

## [0.2.36] - 2026-11-16

> **Em português:**
> - **Novo:** **empreste o seu computador a um Tucano num servidor** (o seu ou o Tucano Pro). Em **Configurações › Servidores**, ligue **Deixar este servidor usar este computador** e empreste as pastas dos seus projetos: os agentes de lá passam a usar o terminal, os arquivos, o navegador, os apps e os conectores deste computador, com as aprovações do servidor. Não precisa abrir porta nem configurar rede: o app liga para o servidor. Num servidor com várias pessoas, um agente só alcança o seu computador quando trabalha pra você. Ideia e primeira versão do @pedrojaques99.
> - **Novo:** uma rotina roda em **vários horários no mesmo dia**. Em **Às**, cada horário é uma pílula: **+ horário** põe outro (ex.: 9h, 13h e 17h), em vez de duplicar a rotina pra cada um, e o × tira. Os dias valem pra todos, o resumo embaixo diz quantas vezes por semana, o calendário mostra cada vez, e editar ou apagar mexe em todos. Os agentes também marcam assim quando você pede "todo dia às 9h e às 15h".
> - **Novo:** uma **imagem Docker oficial** do Tucano para servidor, a mesma que roda no Tucano Pro: `ghcr.io/eduwxyz/tucano`, para x64 e ARM64, já com os harnesses e o Chromium. Um `docker run` e um `docker exec … link` e ele está no ar. O passo a passo está em `docs/server.md`.
> - **Corrigido:** agentes com modelos do **Antigravity** (Gemini Argon, Hydrogen, Flash) agora veem as imagens que você anexa. Antes eles respondiam que não conseguiam ver o print.
> - **Corrigido:** uma rotina "quando aparece algo novo" cujo conector devolve mais de 500 itens não roda mais sem parar, achando que os antigos eram novos.
> - **Corrigido:** uma rotina que perdeu horários com o Mac dormindo roda o mais recente (até 12 h), e uma "uma vez" em vários dias espera o próximo dia em vez de desligar sem rodar.
> - **Corrigido:** ligar uma rotina com data vencida diz por que não ligou, e um horário apagado no formulário avisa em vez de sumir.
> - **Corrigido:** o cartão de uma rotina no calendário abria deslocado, cortado no canto da tela, sem os botões de editar. Agora abre ao lado da rotina.

### Added

- **Lend your computer to a Tucano on a server** (yours, or Tucano Pro). Agents on a server lose what only exists on your computer: the terminal, your projects, the browser with your sign-ins, your apps and local connectors. Now **Settings › Servers › Let this server use this computer** lends them: the desktop app calls the server with the key it was paired with (a live stream at `/node/link`, answered by POST), and the computer becomes a connector there, reached under the server's approvals. Nothing listens on the computer and nothing needs a private network, so it works from behind any router and with Tucano Pro. It holds the same locks as an agent on this computer: a command is judged as a command and never below a write; the file tools reach only the folders you lend, never a credentials folder or Tucano's data, and never write what runs later (`.git`, a shell profile); a risky click goes by the browser's or apps' rule and is never allowed for good; a class or high-risk mark set on the computer can't be loosened on the server. On a server with several people, a computer is its person's: an agent reaches it only working for someone named as that person (a team routine reaches no one's), only they approve what waits on it, it can't be a routine's trigger, and removing the person, or the device's key, cuts it off at once. The app never follows a redirect, and pairing the same server again turns lending off. A person lends up to 5 computers. The computer keeps a log of what the server ran there. Designed and first built by @pedrojaques99 (#494); see `docs/local-node.md`.
- **One routine at several times a day.** A routine had one time, so "weekdays at 9, 1 and 5" took three copies of the same routine, each edited on its own. Now the times are pills in one row: **+ time** adds another (an hour after the last), **×** takes one off, and the days go for every time; repeats, days and times sit in one block whose last line says them all and how often ("Seg a sex às 9h, 13h e 17h · 15 vezes por semana"), the week shows each run, and editing or deleting changes them all. It goes with a week's days and a day of the month (up to 12 times); once and a date keep one. Agents ask for it with `horarios` in `agendar_rotina` and Tuca with `horas`, a team file carries the times, and a phone app that knows of one time keeps the others as long as it keeps the first.
- **An official Docker image for the server.** Running Tucano on a VPS meant cloning, building with Node and installing each harness over SSH, and nothing said a container was a supported way. Now each release publishes `ghcr.io/eduwxyz/tucano` (the version and `latest`, x64 and ARM64), the image the Tucano Pro servers run: Tucano, Chromium for the agents' browsers and the harnesses, with everything a person makes in one volume. `docs/server.md` has the `docker run`, a Compose file with the Pro servers' restrictions (no privileges, a read-only system), updating, and why the container gets no Docker socket. The server is no longer called experimental there.

### Fixed

- **Agents on Antigravity models see attached images.** Antigravity CLI takes text only in the prompt, so Tucano left images out and told the agent to say it couldn't see them, and it did ("Não consegui ver o print que você anexou"). The CLI does pass on an image a tool returns, though: the agent is now told to open an attached image with `ver_imagem`, which the gateway already offered. Checked with gemini-4-argon-high on agy 1.5.9: it calls the tool on its own and reads the picture. With no tools (no gateway) it still says it can't see it.
- **A "when something new shows up" routine no longer runs forever on a long list.** It remembered the last 500 ids it had seen, so a read tool that returned more than that (or a filter whose old items outlived 500 new ones) made forgotten items look new again, and each one became a full agent reply. Now every id still in the answer stays remembered, and the room left goes to the latest ones that left it.
- **After a long sleep, a routine runs the latest time it missed.** It only looked at the first missed time, so with 9:00 and 21:30, a Mac asleep until 22:00 skipped both (9:00 was past the 12 h) and a run at 10:05 said it was due at 9:00. A "once" routine on several days that missed one by more than 12 h now waits for the next of its days instead of turning off without running.
- **An agent that changes a routine with `substitui` can take times off.** Sending one time kept the others, because the server kept them for older clients; the tool now always sends the whole list.
- **Tuca sees every time of a routine**, not only the first, in `ver_estado`.
- **The week view puts each routine on its day when the clock changes** (US and Europe): a day there is 23 or 25 hours, and a 23:30 run vanished or a 0:30 one showed twice.
- **Turning on a date routine that has passed says why** (in the off list and the card), instead of doing nothing.
- **A late run tells the agent it is late, not that the app was closed**: quiet hours, a pause or the Mac asleep make it late too.
- **A time cleared in the form says so and holds the save**, instead of being dropped.
- **A routine's card opens beside it again.** Pages rise in when they open, and the animation kept its (empty) transform after ending, which made the page the box that fixed things inside it are placed in. The card was placed by the window's measures inside the page's box, so it opened off to the side, was cut by the page, and its Edit and Delete were out of reach. The animation now ends with nothing left on the page.

## [0.2.35] - 2026-11-16

> **Em português:**
> - **Novo:** quem vem do **Hermes Agent** (Nous Research) traz o que construiu lá. Em **Configurações › Geral › Time › Importar do Hermes…**, o Tucano lê a pasta do Hermes neste computador, mostra o que entra antes de adicionar qualquer coisa e, com vários perfis, deixa escolher quais. Cada perfil vira um agente: o SOUL.md vira as instruções (o texto padrão que o Hermes escreve sozinho não conta), as memórias chegam esperando o seu sim, e entram as skills que você criou ou instalou (e as do Hermes que você editou) e as tarefas agendadas, como rotinas desligadas. Servidores MCP, os canais onde o Hermes conversava (Telegram, Discord…) e o modelo vêm só pelo nome. O `.env`, o `auth.json`, as conversas e os logs nunca são abertos.
> - **Correção:** num servidor, o botão **Instalar** que um app de celular anterior ao endpoint mostrava para ele não roda mais um instalador vazio: o Tucano explica que o endpoint é só um endereço e uma chave, em Configurações › Modelos.

### Added

- **Bring your Hermes Agent over.** Someone who has used Hermes (Nous Research) for a long time had no way to bring what they built there. **Settings › General › Team › Import from Hermes…** reads the Hermes folder where it is, on this computer (`$HERMES_HOME`, `~/.hermes`, or one you pick), and shows what comes in before adding anything; with profiles, you choose which. Each profile becomes an agent: its `SOUL.md` as instructions, its memories, what it knew about you (as your memories), the skills you made or installed (and the ones that came with Hermes that you edited), and the scheduled jobs that fit a routine here. As with OpenBot and Grok Bot, the agents come with no connector, web search off and no computer, the routines off and every memory waiting for your yes; MCP servers, messaging gateways (Telegram, Discord…), jobs whose schedule has no match here and the model are only named in the summary. Only a list of files is opened, by name: never `.env`, `auth.json`, the sessions or the logs, and no link inside the folder is followed. The `SOUL.md` Hermes writes by itself on first run ("You are Hermes Agent…", and the templates before it) counts as no instructions, and the preview says so; one you edited comes in. A gateway is named only where Hermes would turn it on (its `config.yaml`, with `enabled`, or the platform names in `gateway_state.json`, never its error text), so one set up only in `.env` shows once its gateway has run; MCP servers turned off in Hermes get a note instead of vanishing. (#493, #502, #503)

### Fixed

- **A phone app can't start an empty install for the endpoint.** A phone app from before the endpoint listed it among the harnesses, with an **Install** button; on a server, that ran the installer with an empty command. Installing or signing in to the endpoint is now refused with what to do instead: it's an address and a key, in **Settings › Models**, on the computer or in the browser. (#492)

## [0.2.34] - 2026-11-15

> **Em português:**
> - **Novo:** um **endpoint próprio**, sem instalar nada. Em **Configurações › Modelos**, cole o endereço de um endpoint no padrão da OpenAI (OpenRouter, OmniRoute, Ollama, LM Studio, vLLM) e a chave, busque os modelos e marque os que os agentes podem usar. O Tucano conversa direto com ele, sem Claude Code nem Codex, com todas as ferramentas dos agentes. Com **Web** ligada, eles também buscam na web e leem páginas.
> - **Mudou:** pedir algo a um agente que passa adiante agora parece uma thread de trabalho. O pedido acontece numa thread no canal de quem faz, embaixo da sua mensagem aparece uma linha com quem está fazendo e como está (com a aprovação ali mesmo, quando houver), e você recebe uma resposta só, na thread da sua mensagem, quando tudo voltar. Responder nessa thread continua o mesmo assunto, na mesma thread de quem fez.
> - **Correção:** "Aprovar e sempre permitir" vale sempre, mesmo depois de o agente ler algo de fora (um e-mail, uma issue). O botão de responder em thread não some numa resposta longa, a seta das listas fica dentro do campo e as abas da Memória não fogem da tela com muitos agentes.

### Added

- **Your own endpoint, with nothing to install.** Agents could only run on a program installed on the computer (Claude Code, Codex, OpenCode…), so a fresh PC or a bare VPS had to install and set one up first. Now **Settings › Models › Your own endpoint** takes an address in OpenAI's format and its key: OpenRouter, OmniRoute, Ollama, LM Studio, vLLM or a company's proxy, with shortcuts for the first ones. **Fetch the models** lists what it offers, you tick the ones the agents may use, and each agent picks one like any other model. There's no harness in between: the app calls `/chat/completions` itself, with the app's own tools (asking another agent, asking you, connectors, memory, the wiki, the computer), runs the ones the model asks for, and calls again until it answers. The key is kept encrypted in the app and never reaches the window. The model must handle tool calls. Billed per token, on the endpoint.
- **Web search and page reading for agents on an endpoint.** A harness brings its own web search; an endpoint doesn't. An agent on one, with Web on, gets the app's own: **buscar_na_web** searches through Exa's public search (the one OpenCode uses by default, no key needed), and **ler_pagina** reads a page or a PDF the way the wiki reads a link, its main text only, through the guard that keeps the inside of the network out of reach.
- **The Memory page's bot tabs stay in the bar, however many bots there are.** The strip of tabs (All, You, one per bot with notes, Forgotten) was a plain row that ran past the 720 px column as soon as a few bots had notes, so the tabs after the first few, and the search control with them, could not be reached at all. The strip now scrolls inside the bar, the tab you pick slides to the middle of it, and two borderless arrows page it a screenful at a time, each offered only while there is strip in that direction. Thanks, apoapostolov! (#397)

### Changed

- **A request to the team reads like a thread at work.** Asking the agent on top for something it passes on used to fill your conversation with it: a line from it right away saying whom it asked, the answer in the name of whoever did the work, a question from them, and then the agent's summary. Now each piece of work happens in a thread in the channel of whoever does it, and nothing reaches you until it's done.
  - **While it works,** there's no new message. The agent's reply that passed it on goes into the thread of your message, and under your message a line per request says whom it asked, where, and how it stands: working, has a question, waiting for your approval, done. An approval shows right there, and you approve it from there.
  - **When it's done,** the agent answers once, in the thread of your message, and the line offers **See the answer**. What came back from the team goes to the agent, not to your conversation, and the whole answer stays in the request's thread.
  - **A question** from whoever is doing it goes to the agent that asked, which answers it without writing to you; if it's yours to decide, it asks you in your message's thread.
  - **A follow-up** written in that thread goes on in the same thread where the work was done, so whoever did it sees what it already did, instead of a new thread starting from nothing.
  - **What you write in a request's thread** goes to whoever is doing it, and the request ends with their answer to it.
  - **Work passed on inside the same channel stays in the same thread.** When whoever does a request asks someone else in that channel, the request is a message in its thread, not a new thread loose in the channel, and the answer comes back there.
  - **A request isn't done while its parts are out.** Whoever does it may ask others and end its turn; the request stays open until what it asked comes back and it answers again, and only that answer goes back.
  - **What an agent writes after only handing work on** is folded behind **See what it wrote**, and it no longer tells you it's done.
  - **A request asked in a DM stays in a DM** when other people use the workspace, unless you write the channel's name yourself: it never ends up more visible than where you asked.

### Fixed

- **A dropdown's arrow sits inside the field.** Every native dropdown (a member's role, the invite's role, who covers for you, the activity filters) drew the system's arrow flush against its right border, whatever the padding. It now draws the same caret as the app's other dropdowns, 10 px in from the edge, in the theme's color, light or dark. Thanks, eialanjones! (#477)
- **"Approve and always allow" holds after the agent reads something from outside.** Allowing a tool for good already saved it for that agent, with no expiry and for any arguments. But at the **No guardrails** level, or under a "does it alone" rule, the guard against outside content was checked before that: once the agent had read an issue, an email or a connector's result, a tool you had allowed for good asked again on every call. It now runs, as it already did at the Normal level. Thanks, FernandoBolzan, for pinning it down! (#489)
- **The way into a thread stays on screen in a long run.** In a reply with a run taller than the window, **Reply in thread** sat at the top corner of the message and scrolled away with the first steps. It now rides the top of the run as you scroll through it. Thanks, apoapostolov! (#275)

## [0.2.33] - 2026-11-15

> **Em português:**
> - **Novo:** em **Configurações › Pessoas**, você escolhe o que cada membro vê: tudo, ou só os setores, agentes e canais que marcar. Quem entra por um convite já chega com essa escolha. O agente que trabalha para essa pessoa só enxerga o que ela enxerga, e a wiki dela deixa de fora o que veio de conversas que ela não vê.
> - **Novo:** uma resposta cortada no meio (o app fechou, travou ou foi parado) que já tinha feito trabalho oferece **Continuar**: segue de onde parou, sem refazer o que já estava pronto. **Tentar de novo** continua começando do zero.
> - **Novo:** um arquivo que o Tucano não sabe mostrar pode ser aberto no Finder (no Explorer, no Windows).
> - **Correção:** a resposta de um pedido passado a outro agente volta mesmo quando ele para numa pergunta ou numa aprovação. Um pedido que ninguém pegou termina como falha, e quem pediu fica sabendo.
> - **Correção:** o cartão de um agente não fecha mais sozinho enquanto o chat rola; os avisos ficam alinhados com as mensagens em janelas largas; a revisão da wiki parou de achar que uma data é uma página; comparar versões grandes de uma skill não trava mais; e tentar de novo uma resposta antiga usa a conversa como ela estava naquele momento.

### Added

- **Choose what each member sees.** In **Settings › People**, the owner or an admin sets each member to **sees everything** (the default, and what everyone had until now) or **only what I pick**: whole sectors, single agents and channels. A sector is kept by its head, so whoever joins it later is in. The server enforces it: a restricted member gets only those agents, their DMs and those channels, with their messages, threads, approvals, routines and artifacts, and can't open, retry or run anything outside them. An agent working for that member uses only the agents the member sees, and work it hands on runs for that member at every level. An invite can carry the same choice. Owners and admins always see everything, and Tuca is visible to all. Thanks, eialanjones! (#461)
- **Show in Finder for a file with no preview.** An artifact the panel can't show used to say "No preview for this kind of file" and stop there. It now has **Show in Finder** (Show in Explorer on Windows, Show in folder on Linux), which reveals the file without opening it. It is only for the owner at the computer's own window. Thanks, stefanosandes! (#388)
- **A reply the app cut offers Continue, before Try again.** A reply killed by a restart, a crash or a stop, having already read files, written, edited or run commands, offered one way back: **Try again**, which starts the whole thing over. **Continue** now comes first: it opens a new reply in the same thread carrying a proceed message with what it was asked, how it was cut, every step it took (what it read, what it wrote, what it ran, what failed) and the instruction to go on from where it stopped without redoing what is already done. **Try again** stays a full start from the beginning. A reply killed before any tool call came back has nothing to go on with and keeps **Try again** alone. Once it is continued, the killed reply stops offering either button: the session carries on in the new reply under it. What counts as work and what counts as cut is one reading in `src/shared/run-progress.ts`, which both the core and the window use, so the button the person sees is the one the core will take. Thanks, apoapostolov! (#412)
- **For contributors: two checks that run the real app out of sight.** `node scripts/qa-background.mjs` starts Tucano with `--qa-background` on a fresh scratch workspace, fake engines and ports of its own, keeps every window hidden and unfocusable, walks the main screens and saves what it saw, so it runs beside the app you use. `node scripts/e2e-kill-restart.mjs` kills the app in the middle of a reply, opens it again and checks that the work done survived and that Continue and Try again are offered when they should be. `docs/background-qa.md` explains both. Thanks, apoapostolov! (#372, #402)

### Changed

- **The Skills screen is split into components.** Its page, people picker, terminal import, history, proposals, form and comparison each live in their own file under `components/skills/`, with the same behavior and copy. Thanks, apoapostolov! (#472)

### Fixed

- **An agent's card stays open while the chat scrolls itself.** A card opened from the name in a DM's header closed after a moment while the agent worked, because the list scrolling to each new step counted as a scroll under it. It now closes only when what scrolled holds the card's anchor. Thanks, stefanosandes! (#400)
- **Notices line up with the messages on a wide window.** A notice such as a limit warning started at the pane's left edge while the messages sat in the centred column. It now sits in the same column, and so do the router's note and the returned-work line. Thanks, stefanosandes! (#429)
- **Retrying an older reply uses its original conversation context.** History is bounded by the reply timestamp before applying the SQL limit, and a summary written after that reply is excluded. Thanks, apoapostolov! (#471)
- **Large skill comparisons keep both complete versions available.** Detailed comparisons use a bounded matrix; larger changes show the complete Before and After text in scrolling panels instead of allocating an unbounded comparison. Thanks, apoapostolov! (#468)
- **The wiki review stops reading a date as a page.** It took any two capitalised words in a row as a proper name, so a sentence that opens with a date offered "On Nov" as a page the wiki should have (26 hits across 24 pages) and "The Foundry" the same way; both had to be dismissed by hand, and the dismissal was carried forever to keep them quiet. A candidate is now dropped when its first word is a function word or when any word of it is a month, in either language, and dismissals reset after resolution only for missing pages and broken links. Other dismissed alert types remain hidden permanently. Thanks, apoapostolov! (#392)
- **An answer to a hand-off comes back however the other agent's reply ends.** It used to come back only when that reply ended well: a reply that stopped at a question brought the question alone, one stopped at an approval brought nothing until the person decided, and a request whose turn never started stayed open for good. Now what the other agent wrote so far comes back before its question, and once when it stops at an approval. A request nobody picked up gets one more try after a few minutes and, if that also comes to nothing, ends as failed and whoever asked hears it. A request already more than an hour old when the app checks it is not run again out of the blue: it ends as failed and whoever asked hears it. A question that comes back arrives open. Thanks, apoapostolov! (#377)
- **An answer back runs for whoever asked, within what they see.** When work handed on came back, the reply that brought it ran for whoever wrote last where it was asked, not for the person who asked: in a channel, a member who sees only part of the team (#461) could get an answer that named agents outside their access, if someone who sees more had written there since. Now it runs for the person who asked. When answers asked by several people come back together, it runs within what all of them see. (#479)
- **A member who sees only part of the team no longer reads the wiki pages from the rest.** With a member's access limited to some sectors, agents and channels (#461), the wiki stayed whole: they read what the curator summed up from channels and DMs they don't see, and so did an agent answering them. Now a page that took anything from a conversation outside their access is out of their wiki, its search, its index, its map and its log, and out of the wiki of an agent replying to them. A part whose source is gone, or that the curator wrote before sources said where they came from, counts as outside. Owners, admins and members who see everything read the wiki as before. (#478)

## [0.2.32] - 2026-11-14

> **Em português:**
> - **Novo:** uma **porta de entrada** no quadro do **Time**, se você quiser. Clique num agente que não responde a ninguém e marque **Porta de entrada**: ele fica acima dos setores, você fala com ele, e ele passa cada parte ao chefe do setor certo. Os times abaixo dele viram os setores, e o pedido dele a um setor aparece na linha como "Pedido para" o setor. Você continua podendo falar direto com qualquer chefe, e nada disso é obrigatório: dá pra ter só setores lado a lado, ou só agentes soltos.

### Added

- **An entry point on Team, if you want one.** With every sector's head answering only to you, nothing on the board said which agent you talk to: the box at the bottom asked whichever head was made first. Now an agent that answers to no one can be marked **Porta de entrada** (click its card on the board). It sits over the sectors and in none: its card says so, the teams below it become the sectors, each with its head, and the box at the bottom asks it. It is told which sectors there are and what each solves, and to ask a sector's head instead of someone below the head. Its request to a sector lights the line between them and reads "Pedido para" the sector. You can still talk to any head directly. Nothing asks for an entry point: a board of sectors side by side, or of agents on their own, works as before. The choice travels in a team file.

## [0.2.31] - 2026-11-14

> **Em português:**
> - **Correção:** um arquivo anexado pelo clipe no **navegador** (Tucano num servidor) agora vai junto da mensagem, como no app do computador: aparece embaixo dela e os agentes leem o que está escrito. Antes só ia o texto "Arquivo enviado:" com o caminho. Um arquivo acima de 20 MB ainda sobe pro servidor, com o caminho na mensagem.
> - **Correção:** no quadro do **Time**, as zonas de dois setores lado a lado não se sobrepõem mais. Num quadro arrumado à mão, clique em **Organizar** uma vez.

### Fixed

- **A file attached in the browser goes with the message, and the agents read it.** On a Tucano on a server, a file that wasn't an image (a PDF, a spreadsheet) went up to `~/Enviados` and the message only said "Arquivo enviado:" and its path: nothing showed as an attachment, and an agent with no computer couldn't read it. It now goes with the message, as in the desktop app: it shows under the message and what it says reaches the agents as text. Only a file over 20 MB, or one that no longer fits beside those already attached (40 MB a message from a browser), still goes up to the server with its path in the message.

- **Sector zones stay apart on a tidy Team board.** Two sectors side by side were laid out so close that their zones overlapped, tints and borders running into each other, and the person's card sat on top of the zones. A tidy board now leaves room between sectors and above them. A board placed by hand keeps its places: **Organizar** lays it out again.

## [0.2.30] - 2026-11-14

> **Em português:**
> - **Novo:** cada time do quadro **Time** agora é um **setor**, com um chefe no topo. Dê um nome ao setor e diga o que ele resolve (clique no nome dele no quadro). Quando o assunto é de outra área, o agente passa ao chefe do setor, o chefe pede ao chefe do outro setor, e esse decide quem faz: a resposta volta pelo mesmo caminho, e o pedido aparece no quadro como uma linha tracejada entre os dois chefes. Um agente também pode passar ao próprio chefe o que não consegue fazer. O guia tem a página "Setores".
> - **Mudou:** uma linha do Time não tem mais limite de três agentes: pode ter quantos níveis você quiser.
> - **Novo:** com duas contas ligadas no mesmo app do **Composio**, o agente diz por qual conta cada ação roda, e "Aprovar e sempre permitir" vale por conta.
> - **Correção:** um limite mensal digitado como um número enorme não impede mais o workspace de abrir. Um agente sem limite mensal ganha um teto de verdade por resposta. O app avisa que há versão nova mesmo mostrando um Tucano num servidor. O quadro do Time parado não gasta mais processador animando os avatares.

### Added

- **Sectors on Team: heads ask other heads.** Each tree on the board is now a sector, headed by the agent at its top. A team with two areas couldn't pass a technical problem from finance to the technical people: the branches didn't reach each other, and an `@mention` isn't tracked and doesn't bring the answer back. Now an agent passes what isn't its sector's job to its sector's head, that head asks the other sector's head, and that one decides who in its sector does it. The answer comes back the same way. Only heads ask another sector, and only its head; an agent reaches its own sector's head directly from any depth, so crossing sectors is always three requests. An agent may also pass to its own boss what it can't do. A click on a sector's name on the board opens a panel where an admin names it and writes what it solves, which is what the other heads read to know when to send something there. The board tints each sector behind its branch, marks the head, draws a request between sectors as a dashed line between the two heads, and counts both in the header. The chip in a conversation reads "Passou ao chefe" or "Pediu para" the sector. A sector's name and what it solves travel in a team file. The guide has a "Setores" page.

- **A Composio item can name its account, and "always allow" goes per account.** With two accounts connected on one Composio app, each action has to say which account it runs as. Tucano didn't know that field, so every such call asked for approval, reads included, with no "Approve and always allow". An item with an account is now classed like the same item without one: a read runs, a send asks. Allowing a send from one account doesn't allow it from another, the card shows the account on each action, and rules saved before keep working.

### Changed

- **A line on Team can be as long as you draw it.** A line held at most three agents from top to bottom. That limit is gone: an agent may answer to any other that isn't below it. A piece of work still stacks at most three requests in a row.

### Fixed

- **Composio's remote code tools never get "always allow".** `COMPOSIO_REMOTE_BASH_TOOL` and `COMPOSIO_REMOTE_WORKBENCH` called on their own showed the button, and a saved rule let them run without asking. They now always ask, as they already did inside a batch, and an old rule is ignored.

- **An idle Team board no longer animates every avatar.** The drawn avatars on the cards were one pixel past the size that stays still, so every card animated forever: about 550 style writes a second on an idle board, enough to slow an iPad down. A card's avatar now moves only while its agent works or has just finished.

- **A monthly limit typed as a huge number no longer stops the workspace from opening.** An agent's limit was written as given, with no top. A number too large to read back (someone typing a very large one to mean "no limit") made every read of the agents fail: the app showed "Tucano stopped working" and reopening did nothing, until the row was fixed by hand in the database. A limit that large is now kept as what was meant, 0 (no limit), wherever it is written: the agent's page, Settings, the Tuca's proposal and an import. A workspace that already has one is put right when it opens.

- **An agent with no monthly limit gets a real ceiling per reply, and the pause says where it is set.** The ceiling per reply is a share of the monthly limit (10% by default). With no monthly limit there is no month to take it from, and the base used in its place gave 100 thousand tokens a reply: less than an agent with the default limit gets, so setting "no limit" made replies pause sooner. The base is now 10 million tokens (a million a reply at 10%). The note on a paused reply also says that this ceiling is set in **Settings › Agents › Limits** and isn't the agent's monthly limit.

- **The desktop app says a new version is ready with a server on screen too.** With the app showing a Tucano on a server, what's on screen is the server's page, and its Settings showed the server's update state: always off, with the button to look for one disabled. The app still downloaded new versions behind it, but the note that one was ready lived only in the local screen, hidden under the server's, so a person who leaves the app on a server never saw it; the version went in only when they quit the app. The server's page now shows the app's own updates when it is in the desktop app: the version it is on, the look for a new one, the download and the note with **Restart**. Restarting from there is always confirmed in a dialog of the app's own, so a server can't restart the app by itself. Both sides need this version: the app, and the server it shows.

- **A second message while an agent is working starts a reply of its own.** A prompt with no mode was parked behind the reply already running for that agent in the same place and folded into it, so a second message in a direct message looked unanswered until the first one ended. Every message now gets its own reply and its own session, side by side, and the only thing that holds one back is the limit of sessions running at once, which serves them in the order they came. A send marked as queued still waits, and a steer can name the reply it is for (`steerTo`), so two replies of one agent in the same direct message are not both steered by what was written for one of them.

- **A prompt written after a steer opens its own reply again.** With Enter handing a new prompt to the reply that was running (Settings, or once with Alt+Enter), that choice stayed on, invisibly, and every later prompt in the conversation was handed into whatever was running there: written in a channel while a reply ran inside a thread, it went into that thread's reply, never got one of its own, and the only way to get a reply was to open a thread and mention the agent. A steer now goes only to a reply running in the same place (the same thread of that conversation, never another one's); a message with an image or a file and no words is never handed over; and a reply that ends without taking a steer (it made no tool call after it) leaves that message a reply of its own, where it was written, instead of swallowing it.

## [0.2.29] - 2026-11-13

> **Em português:**
> - **Novo:** o **Supabase** entra na loja de conectores. Na aba de skills de um agente, dá pra **buscar**, filtrar por grupo e marcar ou desmarcar todas as mostradas de uma vez. Em Configurações, **Mostrar os passos enquanto o agente trabalha** pode ser desligado, só pra você. O Tucano no navegador mostra a versão do servidor em Configurações.
> - **Correção:** um agente no **Codex** não falha mais uma resposta sim, outra não, com "o Codex não tem mais essa conversa". Um conector como o da **Vercel** para de pedir autorização de novo todo dia (autorize mais uma vez pra valer). Um agente que perdeu o acesso à wiki, ou uma página que virou privada, deixa de ser lido na hora, mesmo no meio de uma resposta longa. O mapa da wiki aparece ao abrir e se ajusta quando a janela muda de tamanho. O aviso (toast) fica legível no tema escuro. Num workspace em inglês, o Tuca não aprende mais palavras em português pros links de telas e pro guia.

### Added

- **Supabase in the connector store.** Your Supabase projects from [Supabase](https://supabase.com/docs/guides/getting-started/mcp)'s official server, in Development next to Neon: tables, SQL, migrations, logs and Edge Functions. One click opens Supabase's sign-in in the browser, where you choose the organization the agents may reach. Its tools that write (running SQL, applying a migration, deploying a function) come in under the same classes and approvals as any connector's.

- **Find, group and bulk-tick skills in an agent's tab.** The skills tab of an agent was one flat list of every active skill in the library, with no search. It now has a search box (name, description and group), group chips with counts (a skill's group is the folder it lives in), "Only this agent's", and **Tick / Untick the shown ones**, which applies to what the filter shows. The line above the list says how many tokens the agent's skills add to each message.

- **Keep a reply's steps closed while the agent works.** A reply opens the list of its steps while the agent works, which fills the screen when several agents answer at once. **Settings › General › Show the steps while the agent works** turns that off: the line with what the agent is doing now stays, and a click on it opens the steps. It changes only for you.

- **The server's version in a browser's Settings.** Tucano on a server showed no version in Settings when opened in a browser. It now shows the version of the build the server runs.

### Fixed

- **A connector whose sign-in server offers to stay signed in is asked for it, so it stops asking to authorize again every day.** Vercel's MCP server lists only its own scope (`openid`), while its authorization server also offers `offline_access`, the one that comes with a refresh token. The sign-in asked for the first list alone, got no refresh token, and lasted as long as the access token: the connector showed "needs authorization" again the next day. The app now reads what the authorization server offers and asks for `offline_access` when it is there, in the registration and in the authorization page. A connector signed in before this has to be authorized once more to get a sign-in that renews itself.

- **A Codex agent no longer fails every other reply with "Codex no longer has this conversation".** Codex keeps a conversation between replies only while its app-server can take every turn; when it can't (the app-server didn't start once, or the Codex home the app uses got a config of its own), replies go through `codex exec`, which keeps nothing. Whether the engine keeps sessions was read once, when the app opened, and stayed true: the app went on asking Codex to resume conversations it had answered through exec, and the reply failed at once, in about 50 ms, each time a conversation was picked up again. It is now asked before every reply.

- **A long reply no longer keeps wiki access that changed after it started.** A reply read the wiki with the access it had when its prompt was built: an agent whose wiki access was removed, or a page that became one person's while the reply was still working, could still be read until the reply ended. Each wiki call now checks the agent's access and the held pages again.

- **The wiki map is there in its first frame, and fits again when the window changes size.** The map was laid out at no size and resized a frame later, which on some machines left an empty map on screen until something else redrew it; and a window that took its real size after the screen mounted (a restart restoring its bounds) left the whole map small in a corner. The first frame is now drawn with the camera the fit would give, the map fits again while you haven't moved it yourself, and a big map arrives in one fade instead of one animation per page.

- **The toast reads in the dark theme.** The toast used the primary color, which inverts with the theme and left a white pill in the dark app. It is now the app's orange as text on a surface that lifts off the page, in both themes.

- **An English workspace no longer teaches a model Portuguese words for the app.** The screen links the Tuca is taught (`#abrir/conectores`), the areas of `ver_estado` and the guide's index it carries on every message were in Portuguese whatever the workspace's language, and the model wrote those words back into replies, skills and wiki pages. The ids are now language-free (`#abrir/connectors`, `#abrir/settings/models`), the guide's index has an English version, and the old ids in messages and memories keep working. The body of a guide page is still Portuguese.

- **A Hermes skill says it came from Hermes.** In the skills list and in an agent's tab, a skill linked from Hermes was tagged "from your Claude Code".

## [0.2.28] - 2026-11-12

> **Em português:**
> - **Novo:** a tela **Time**, com o organograma dos seus agentes. Um agente pode **responder a** outro: você fala com um só, ele divide o pedido entre quem está abaixo dele e fecha o assunto com você. Cada pedido vira uma thread no canal de quem faz (ou na DM dele, quando o assunto não é de canal nenhum); onde você pediu aparece um aviso de que ele respondeu, com a resposta a um clique. Quem responde ao mesmo agente também pode pedir um ao outro. A tela é um quadro: puxe uma linha de um cartão a outro pra ligar, arraste pra arrumar, e veja a linha acender enquanto um pedido anda. Uma linha tem no máximo três agentes, e toda mudança tem **Desfazer**. O guia tem a página "Time".
> - **Novo:** o **Hermes** entra como motor, ao lado de Claude Code, Codex e os outros.
> - **Novo:** os limites da sua assinatura do Codex aparecem em **Uso e limites**; uma rotina ganha o botão **Duplicar**; o **Keenable** (busca na web) entra na loja de conectores.
> - **Correção:** um agente responde uma mensagem por vez numa conversa ou thread, venha ela de onde vier. Instruções longas de um agente não são mais cortadas. Limite mensal 0 aparece como "sem limite" em todas as telas. O mapa da wiki não desmonta quando a wiki cresce. Um agente que só lê pelo Composio consegue ligar uma conta. O Tucano no navegador reabre onde você estava, e no celular o teclado não sobe sozinho ao abrir uma conversa. No Linux, o agente lê e usa o Chrome dado em Apps.
> - **Mudou:** num canal que responde em threads, a mensagem que você manda já abre a thread dela. Na página Memória, as suas memórias se chamam "Você".

### Added

- **An org chart: agents that answer to other agents.** Agents only talked to each other inside a channel they shared, so a person with several agents had to carry each piece of a job to the right one and bring the answers together. Now an agent can **answer to** another. The one above hands work to anyone below it: each request becomes a thread in the channel of whoever does it, in the asker's name, and when that thread ends the conversation where it was asked gets a line saying who answered, with the whole answer one click away; the asker then replies once, when everything has come back, saying what came of it. Agents that answer to the same agent can ask each other too; nobody asks upward, across branches, or back to whoever is waiting on the same work. A request goes to the channel whose topic covers the subject, or to the agent's DM with you when it belongs to no channel (or the agent is in none). Questions from whoever does the work go to the asker, not to you; approvals stay each agent's own, and a request held on one of yours does not hold the others back. Requests can be cancelled, have deadlines, and report failures to whoever asked. Limits: a line holds three agents, a reply makes five requests, an agent keeps twelve open, and one piece of work stacks three.
- **The Time screen** (Team, in English), in the sidebar with two or more agents: a board that pans and zooms, one card per agent. Pull a line from one card to another to say who answers to whom, click a line to remove it, drag cards where you want them (**Organizar** tidies them again), and ask an agent from the box at the bottom. Open requests are listed under **Agora** and light the line they travel. Every change shows **Desfazer** (⌘Z). The same setting is on each agent's page, under **Responde a**, and travels in a team file.

- **Hermes as a harness.** [Hermes](https://hermes-agent.nousresearch.com) (0.22.0 or later) joins Claude Code, Codex and the others: install it, run `hermes setup`, and pick one of its models for an agent.

- **Your Codex subscription's limits on Usage and limits.** The page showed the Claude subscription's 5-hour and weekly windows, and said Codex doesn't report its own. Codex's app-server does (`account/rateLimits/read`): when Codex is signed in with a ChatGPT plan, the page now asks it, at most once a minute, while it's open and after each reply, and shows each window the plan has (Plus has only the week) with how much is used and when it resets, plus the plan's name.

- **Duplicate a routine.** A routine's card has a copy button next to Edit: it opens the form with the same agent, place, schedule and instructions, named "(copy)", to change what differs and save as a new routine of your own. The copy starts off, so it doesn't run next to the original until you turn it on, and a webhook routine's copy gets its own address. Thanks, jonatas-caram-ifood! (#362)

- **Keenable in the connector store.** Web search and pages read as Markdown, from [Keenable](https://docs.keenable.ai/mcp-server)'s official server, in Research next to Exa. It needs no account or key, so one click connects it; the searches and the pages an agent asks for go to Keenable. Thanks, ilya-bogin-keenable! (#291)

### Fixed

- **An agent's page opens in the first seconds after the app starts.** The list of harnesses the app starts from, before its first check ends, was written out by hand and left Hermes out: a screen that read each harness's status found none for it, and the agent's page (or the harness list) came up blank until the check finished. The list is now every harness the app knows, also over a check kept by an older version.

- **The wiki map holds together as the wiki grows.** The map settles its pages by a little physics: pages push each other away, links pull. The pull of a link grows with how far its pages are, with no ceiling, and two pages that come too close keep swinging through each other — so past a hundred pages or so the forces fed on themselves, positions ran past any number and turned into NaN, and the SVG drew every page on the same spot: the map came up empty with one page stuck in the corner, no matter how many pages and links it said it had. A step of the physics now caps how fast a page may move, and a wiki of any size settles spread out. (A wiki of 358 pages was the one that showed it; the same change tested from 10 to 358 pages.) Thanks, brunolellis! (#357)

- **A monthly limit of 0 reads as no limit on every screen.** The runner already treated 0 as no ceiling, but the screens didn't: every agent without a limit had a red *Hit the monthly limit* dot in the sidebar, a reply stopped at the limit offered to raise a limit that doesn't exist instead of *Try again*, the agent page said "of 0 tokens", and the Tuca's change card and workspace summary printed 0 and 0%. They now say there is no monthly limit, and the dots and *Raise the limit* only come for an agent with a real one. Thanks, apoapostolov! (#351)

- **Long agent instructions are kept whole.** An agent's instructions were cut without a word when the Tuca proposed a new agent (at 4,000 characters), proposed a change to one (at 8,000, so proposing any change could shorten a long prompt that was already there), or when a team was imported (at 32,000). They now come through whole, and a prompt over 32,000 characters gets a warning instead. Thanks, GianCdM! (#364)

- **An agent answers one message at a time in a conversation or thread, whatever started it.** Only routed messages and hand-offs waited for the agent's reply in progress in the same place; an @mention, a DM, a routine, a retry or an approval's outcome started a second reply next to it, so the same agent could answer twice at once and the two replies stepped on each other. Every reply now waits its turn in that place. Thanks, eialanjones! (#358)

- **An agent that only reads through Composio can link an account.** The first time an agent needs an app on Composio (Google Calendar, Gmail…), it calls `COMPOSIO_MANAGE_CONNECTIONS` for the sign-in link. That tool is sensitive, so an agent with read access never saw it: it found the app's actions, then failed because no account was linked, though reading was all it wanted. A read grant now sees that tool too, and every call to it asks for approval, at every level and whatever the rules; read-and-write is unchanged.

- **Tucano in a browser opens where you left it.** On a phone, putting the tab away and coming back reloads the page, and it always opened on the first channel. Now the screen you're on rides in the page's address (`#/c/<conversation>`, `#/settings`, `#/wiki/page/<title>`…), so a reload, a bookmark or a pasted link opens that screen; a conversation or agent that's gone falls back to the first channel. The desktop app is unchanged.

- **On Linux, an agent given Chrome in Apps can read and use it.** Chrome only joins the accessibility bus when started with `ACCESSIBILITY_ENABLED=1` (GNOME keeps `org.a11y.Status IsEnabled` off without a screen reader), so its window was invisible; Chromium apps are now started with it. A launcher script under another name (Arch's `google-chrome-stable` starts `chrome`) is followed to the program it runs, so the app is found and an open one is brought forward instead of opened again. The agents' own headless Chrome, which sits on the bus under the same name, is left out, so reads, keys and focus go to the person's window.

- **Big web pages in Apps read whole on Linux.** A snapshot gets 15 seconds instead of agent-desktop's 3, so a page with a thousand elements is read before its elements are judged unique; a list longer than one screen has pages (`pagina`) with the same numbers; an area is numbered after the list it came from, which stays good; and an area that repeats in the window (a table row) is read from the last whole read instead of failing.

- **Keys on Wayland say what to do.** No program can bring a window forward there: a key now goes only when the app's window is in front, and otherwise the agent is told to ask the person to click it.

- **The keyboard stays down when you open a conversation on a phone.** Opening a conversation or a thread, attaching a file or dictating put the focus in the message field, and on a touch screen that raised the keyboard over the messages you came to read. On a phone or tablet the field now takes the focus only when you tap it. On a computer it still does, as before.

### Changed

- **A message in a channel that answers in threads opens its thread.** There, each message you write in the channel starts a thread of its own, where the answers go, and you had to find its link under the message to follow them. Now the thread opens on the side as soon as your message is sent (full screen on a phone). A reply written in a thread, a channel that answers in the conversation, or a message from another of your devices leaves the panel as it was. Thanks, b7s! (#347)

- **Your own memories are named "You" on the Memory page.** The tab read "About you" ("Sobre você"), which wrapped to two lines once a few agents had notes of their own and the tab strip got crowded. It now reads "You" ("Você"), and so does the heading inside it. Only the name changed: the memories and where they're kept are the same. Thanks, apoapostolov! (#296)

## [0.2.27] - 2026-11-10

> **Em português:**
> - **Novo:** a barra lateral e o painel da direita têm largura ajustável. Arraste a borda entre a barra lateral e a página, ou a borda esquerda do painel (thread, imagem, documento, página, navegador do agente), pra alargar ou estreitar; dois cliques na borda voltam ao padrão. A largura fica guardada no computador.
> - **Correção:** o navegador de um agente tem 90 segundos pra abrir na primeira vez, não 30: numa máquina lenta ou ocupada ele abria, mas o Tucano já tinha desistido.

### Added

- **Drag the sidebar and the right-hand panel to the width you want.** The sidebar was 248 px wide and a panel on the right took a fixed share of the window, so long channel and agent names were cut and a document or an agent's browser couldn't be given more room. The edge between the sidebar and the page, and the left edge of a panel (a thread, an image, a document, a page, an agent's browser), can now be dragged; a double click goes back to the default, and with the edge focused the arrow keys change it and Home resets it. The sidebar goes from 200 to 480 px and never past half the window; a panel keeps at least 360 px and leaves at least 320 px for the conversation. Each width is remembered on that computer (one for the sidebar, one for every kind of panel). A drag goes on while a reply streams into the thread and over a page inside a panel. On a phone nothing changes: the sidebar is a drawer and a panel takes the screen.

### Fixed

- **An agent's Chrome gets 90 seconds to open the first time.** A cold Chrome with a new profile took more than 30 seconds on a slow or busy machine (a small server, CI), and the app called it failed while it was still starting; the next open on the same machine took a few seconds. Thanks, apoapostolov! (#316)

## [0.2.26] - 2026-11-10

> **Em português:**
> - **Novo:** o Tucano do computador vai inteiro pra um servidor. **Configurações › Geral › Exportar tudo** gera um .zip com agentes, conversas, memórias, wiki e arquivos; no Tucano do servidor (como o Tucano Pro), **Restaurar um backup**, já na primeira tela, põe tudo no lugar, e você continua conectado.
> - **Correção:** responder no canal a uma pergunta que um agente deixou no fim da mensagem dele ("posso disparar agora?") chama esse agente, não outro. Quem escolhe quem responde agora vê como terminam as mensagens longas e as outras threads, e o agente que responde numa thread que você abriu escrevendo no canal lê as últimas mensagens do canal antes dela, o que estava na sua tela. Obrigado, braxT!
> - **Correção:** os modelos grátis do OpenCode (os `opencode/…-free`) funcionam no Tucano. O OpenCode recusava esses modelos e a resposta ficava "Pensando" pra sempre. Agora eles respondem, e aparecem marcados como **grátis** na lista de modelos. O agente no OpenCode ganha a ferramenta de leitura do próprio OpenCode, só dentro da pasta de trabalho dele: os seus arquivos continuam fora do alcance. Se o OpenCode recusar mesmo assim (o limite do uso grátis), ou se outro erro do modelo só aparecer no log, a resposta para com o motivo e o que fazer, em vez de ficar pensando.

### Added

- **Take a computer's Tucano to a server, whole.** Starting on the desktop and moving to a Tucano on a server (Tucano Pro, or your own) meant starting over: Export team carries agents, skills, channels and routines, but no conversations, memories or wiki. Now **Settings › General › Export everything** writes one .zip to Downloads with the database, the wiki's folder and index, and the agents' files (as many as fit in one upload, about 950 MB; what's left out is said). On the server, the owner sends it from **Settings › General › Full backup**, or from the first screen of a new server (**I already use Tucano on my computer**); a daily backup's `.db` works too, with the database alone. The server checks the file (a backup, readable, not from a newer Tucano than itself), shows what's in it, and after a confirmation restarts with it: what was there is kept in `restore/before-…`, and the person stays signed in. What only worked on the other computer goes (its sealed secrets, its devices and invites, its extra logins, agents' use of that computer's desktop, apps and folders), the server's own logins, secrets, harnesses and Telegram stay, and routines come in off, so they don't run twice; the card then says what's left to do.

### Fixed

- **An answer written in the channel goes to the agent that asked.** In a channel that answers in threads, a person's message in the channel opens a thread of its own. The router read the other threads and messages only by their first 200 characters, so a question at the end of an agent's long reply (a routine's report ending "can I run it now?") never reached it, and "go ahead" was routed by role to someone else; the agent that answered read only the new thread, so it couldn't find what to run either. Now the router reads a long message as its opening and its end, sees how an agent last ended each other thread, and has a rule: a short answer to an agent's question goes to that agent. And a reply in a thread a person opened by writing in the conversation also reads the last 3 messages outside threads before it (from the 12 hours before), what that person had on screen.
- **OpenCode's free models work.** OpenCode's free tier (`opencode/…-free`) refuses a call that doesn't offer OpenCode's built-in `read` tool ("Free usage limit reached. Free models work in OpenCode"), and the app turned every built-in tool off; `opencode run` only logs that error and waits without exiting, so the reply showed "Thinking" with no end. OpenCode 1.x turns now keep `read`, allowed only inside the agent's work folder (`external_directory: deny`; the folder comes from `PWD`, which OpenCode reads instead of the process's cwd, so the app now sets it to the turn's folder), and the person's files stay out of reach as before. Tested against OpenCode 1.19.5 with five free models, a read inside the folder, reads outside it and in the home folder (refused, the agent says so), and an attached image. The free models show as **free** in the model list.
- **A model call that fails in OpenCode stops the reply.** The app runs `opencode run` with `--print-logs --log-level ERROR` and reads its stderr: a free model refused (past the free usage limit) stops the turn at once with the reason and what to do (a paid model, OpenCode Go or Zen, or a provider with your key); any other failed model call stops it after 30 seconds without output (a retry that works goes on).

## [0.2.25] - 2026-11-10

> **Em português:**
> - **Correção:** na wiki, trocar **Mudar uma página que já existe** pra **Automático** agora aprova também o que já estava em **Esperando você**, e a lista ganhou **Aprovar todas**.
> - **Correção:** o botão **Segure pra aprovar** das ações de alto risco não perde mais o clique com o mouse antes de encher.
> - **Correção:** uma resposta não fica mais presa em "esperando você" depois que a aprovação foi decidida; as que já estavam presas se fecham ao abrir o app.
> - **Correção:** um limite mensal de 0 tokens num agente quer dizer sem limite, não limite já gasto.
> - **Correção:** o Codex instalado pelo asdf consegue entrar e rodar no Tucano.
> - **Correção:** no Linux, senhas ficam no chaveiro também no Hyprland, niri, sway e outros desktops que o Electron não conhece.
> - **Correção:** o português do guia do app não vaza mais no que os agentes escrevem num workspace em inglês.
> - **Melhoria:** o modo servidor tem ícone na aba do navegador, e o aviso de soltar arquivo diz "conteúdo", não só imagem.

### Fixed

- **Passwords can be saved on Hyprland, niri, sway and other desktops Electron doesn't know.** Electron only tries the keyring on the desktops it knows; elsewhere it fell back to a fixed key even with a keyring open, so Tucano said "This Linux has no keyring open". The workaround, `--password-store=gnome-libsecret` in the menu entry, was lost whenever an update restarted the app. Tucano now asks for the Secret Service itself on every Linux desktop except KDE, which stays on KWallet. A `--password-store` of your own still wins. (#218, thanks @SchonsWeb)
- **The wiki's waiting list empties.** Switching **Changing a page that exists** to **Automatic** only applied to the curator's next changes: what was already in **Waiting for you** stayed there, one card at a time to approve. Now switching to Automatic puts in what was waiting too, and the list has **Approve all** when there's more than one. Oldest first; a change that ran into a newer page (often the one approved just before it) is made again on that page and goes in; one whose passage is gone stays, to redo by hand. The weekly review's fixes stay in Care.
- **The high-risk hold button keeps the press.** Swapping its label to "Hold…" shrank the button under the cursor, so the browser ended the hold 15 ms in and the approval never went. It keeps one label, takes pointer capture and approves on its own 1.5 s timer instead of a transitionend. (#232, thanks @apoapostolov)
- **A reply no longer stays stuck waiting for an approval that was decided.** The reply is closed at the decision, before the approved call runs, and replies an earlier quit left behind are closed at start. (#246, thanks @apoapostolov)
- **An agent's monthly limit of 0 means no ceiling,** not already spent; a reply still has its own cap. (#243, thanks @apoapostolov)
- **Codex installed through asdf signs in and runs** with Tucano's own home: the shim's data folder and tool version go with it. (#265, thanks @andrelramos)
- **The guide's Portuguese doesn't leak into what agents write** in an English workspace, and the wiki's prompts date things in the workspace's language. (#251, thanks @apoapostolov)
- **Smaller things:** a favicon for server mode in the browser (#233, thanks @b7s), the drop overlay says content instead of image (#254, thanks @GianCdM), and the site's labels and phone layout (#213, thanks @pedrosatin).

## [0.2.24] - 2026-11-09

> **Em português:**
> - **Correção:** dá pra anexar qualquer arquivo numa mensagem no app (antes só imagem: um PDF era recusado). Pelo clipe, arrastando ou colando, até 5 por mensagem. O que um PDF, um Word, uma planilha ou um texto diz vai pro agente junto com a mensagem, em qualquer motor e mesmo sem computador; depois ele relê quando precisar.
> - **Correção:** um conector que não conecta numa rede de empresa diz por quê, em vez de "Sem conexão com a internet" pra tudo: o certificado não foi aceito (um proxy ou antivírus que inspeciona HTTPS), o proxy recusou ou pede login, o DNS não achou o endereço, a conexão foi recusada ou caiu no meio. **Ver detalhes** mostra o que o sistema respondeu. E o Tucano agora confia nos certificados do sistema (Chaves no Mac, o repositório do Windows) e usa o proxy das configurações de rede do sistema ou de `HTTPS_PROXY`, então o certificado raiz que a empresa ou o antivírus instalou passa a valer pros conectores.

### Fixed

- **Any file attached to a message, and its text to the agents.** In the app the composer took only images: a PDF was refused as "not an image". Now the paperclip, a drop or a paste takes any file (up to 5 per message, 20 MB each), kept with the message like an attached image. What a PDF, Word doc, spreadsheet, CSV or plain text file says goes to the agent as text with that message, in every engine and with or without a computer (the wiki's reader). As with images, only in the reply to that message: later turns name it, and the new `ler_anexo` tool reads it again or goes on where a long text was cut. A file that can't be read (a scanned PDF) reaches the agent with the reason, so it can say so.
- **Connectors on company networks: the real reason, and the system's certificates and proxy.** A connector that couldn't connect said "No internet connection, or the service didn't answer" whatever the cause, because Node throws `fetch failed` for every network failure and keeps the reason in `cause`. Now Tucano reads the causes (an `AggregateError` of each address included) and says which it was: a certificate that wasn't accepted (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `SELF_SIGNED_CERT_IN_CHAIN`: a proxy or antivirus that inspects HTTPS, with what to do), an expired one (check the clock), a proxy that refused or wants a login (407), a name the DNS didn't find, a refused or cut connection (a firewall), real offline, or a timeout; the connector's page shows what the system said under **See details**, and an agent's failed call carries it too. And the core now trusts the system's root certificates (the macOS Keychain, the Windows certificate store, `/etc/ssl`) as well as Node's bundled ones, so a company's or an antivirus's root that the system trusts works for connectors; certificates are still always checked (`TUCANO_SYSTEM_CA=0` turns it off). Its requests also go through the proxy in `HTTPS_PROXY`/`HTTP_PROXY`/`ALL_PROXY`, or else the one in the system's network settings (or PAC), which the app resolves at launch; `localhost` never goes through it, and the wiki's link reader still goes straight to the address it checked.

## [0.2.23] - 2026-11-09

> **Em português:**
> - **Novidade:** os agentes rodam também no **Cline CLI** (`npm install -g cline`), na sua conta da Cline ou nos provedores que você adicionar com a sua chave. O Tucano entra num login só dele (**Entrar** abre o `cline auth`), sem mexer no seu `~/.cline`, e cada resposta roda isolada: sem as suas rules, skills, hooks, plugins e servidores MCP do Cline, sem o terminal e os arquivos do próprio Cline, só com as ferramentas do Tucano.
> - **Novidade:** o Tuca manda várias propostas numa resposta só. Pediu pra mudar vários agentes (uma migração, um agente com rotina e canal)? Elas chegam juntas, num grupo pra passar uma a uma ("1 de 5"), cada uma com Aplicar e Descartar, mais **Aplicar todos** (mostra o que vai fazer, na ordem) e **Descartar todos**. Se uma não der certo, as outras seguem e você vê o porquê. Um agente novo vem antes da rotina e do canal que dependem dele.
> - **Novidade:** as mensagens diretas na barra lateral mostram a função de cada agente em cinza ao lado do nome, como já mostravam em Agentes. Uma função longa é cortada com reticências e aparece inteira ao passar o mouse.
> - **Correção:** sair da tela do Tuca não apaga mais a conversa. Voltando por qualquer caminho (a barra lateral, o + de Agentes, uma missão), ela está onde parou, com as propostas e o que você estava digitando, e ele lembra do que vocês planejaram. Pra começar do zero, **Nova conversa** (pergunta antes se ficou proposta sem aplicar).
> - **Correção:** o cartão do curador que troca um trecho de uma página mostra tudo o que sai e tudo o que entra, com as linhas quebrando em vez de cortadas à direita, e marcado "Sai" e "Entra". Uma troca longa abre curta, com **Ver tudo**. E a troca que chegava com o texto novo vazio (a barra verde em branco) agora traz o texto que o curador escreveu.
> - **Correção:** o app do Tucano no computador agora avisa pelos servidores conectados a ele (**Configurações › Servidores**), como avisa pelo próprio computador, e clicar abre a conversa naquele servidor. Antes nenhuma notificação de um servidor chegava no app. **Configurações › Geral › Notificações** ganhou **Mandar uma**, pra testar (e, no Mac, fazer o Tucano aparecer em Ajustes do Sistema › Notificações), e o navegador diz quando não pode avisar: por `http://` no Tailscale ou na rede de casa, nenhum navegador mostra notificações.
> - **Novidade:** lembretes e rotinas numa data. "Me lembra dia 17 às 9h" agora vira uma rotina naquele dia, mesmo daqui a semanas: em **Rotinas › Num horário**, **Numa data** (roda uma vez e desliga) ou **Todo mês** (todo dia 5, por exemplo). Os agentes agendam isso sozinhos e não dizem mais que só dá pra marcar dia da semana. Uma data que já passou é recusada.
> - **Correção:** um canal não fica mais pra sempre em "Escolhendo quem responde…". No AppImage, com zsh e mise, o shell que o Tucano abre pra ler o PATH abria um segundo Tucano que nunca terminava, e o app esperava por ele. Agora o limite de tempo sempre responde e encerra o que o comando abriu. Obrigado, @SchonsWeb!
> - **Correção:** no Linux, uma atualização não apaga mais o AppImage. Se o download da versão nova sumiu antes de instalar, sair do app deixa tudo como está e **Reiniciar** baixa a atualização de novo, em vez de ficar sem app pra abrir. Obrigado, @SchonsWeb!
> - **Novidade:** **Configurações › Modelos › Modelos dos agentes** mostra o modelo de cada agente e troca um por um ou vários de uma vez: marque os agentes (ou todos os que aparecem na busca), escolha o modelo e aplique. Útil quando a cota de uma assinatura acaba. Obrigado, @hendrixfreire!

### Added

- **Cline CLI as a harness.** Agents can run on Cline's CLI (`cline`, `npm install -g cline`, macOS, Linux and Windows), on a Cline account or on the providers added to it with a key. It signs in once inside Tucano, to a login of its own (`cline auth` with `CLINE_DIR` in the app's data, like Codex's), so the person's `~/.cline` is never read or written: a Cline run saves the provider and model it used back into its login, and the person's Cline would otherwise switch to an agent's model. Detection reads that login's `providers.json` for the providers signed in (a key, an account's token, AWS or Google settings, a server's address) and lists the model each one last ran, as `<provider>/<model>` (for example `cline/anthropic/claude-sonnet-4.5`); any other goes in by name. Each reply runs headless (`--json`) in a folder of its own as `HOME` and `CLINE_DIR`, so the person's rules, skills, workflows, hooks, plugins and MCP servers (in `~/.cline`, `~/Documents/Cline` and `~/.agents`) don't load; its global settings turn off every built-in tool (files, shell, editor, skills, subagents, teams, questions; the web ones unless the agent has the web), Cline's telemetry and its auto-update, and the gateway is the only MCP server, its tools auto-approved since the gateway decides. `CLINE_SESSION_BACKEND_MODE=local` keeps the run off the hub daemon the person's Cline may have running. The conversation goes on stdin as a file (the CLI reads a pipe only when it's a FIFO), with no length limit; the agent's instructions are the whole system prompt, and the effort is `--thinking`. Text streams per model call, running totals and the turn's usage (cache reads counted, the cost when Cline knows it) go to receipts and limits, and its errors read as a provider's sign-in or a limit. Images can't go along, and the agent is told. The Cline mark is Simple Icons' (CC0). Checked with cline 3.0.74 against a stand-in model and gateway; a real Cline account wasn't used.
- **Routines on a date, and on a day of every month.** An agent asked for a reminder "on the 17th" said it couldn't: routines only took days of the week, and a one-off ran on the next matching weekday, so the 17th (a Tuesday) would have fired on the coming Tuesday. Now **Routines › At a time** has **On a date**, with a date picker (it runs once, on that day at that time, then turns itself off), and **Monthly**, on a day of the month (the last day in a shorter month). `agendar_rotina` and `propor_rotina` take `data` (an ISO date, `"2026-11-17"` with the time apart or `"2026-11-17T09:00"`, in this computer's time; one with a zone is turned into it) and `dia_do_mes`, and the agents' instructions and the tools' descriptions say they can schedule a specific date, weeks or months ahead. A date that has passed is refused with a clear message, by the tools and the editor. A dated run missed while the app was closed follows the usual rules (up to 12 h late, marked late), and quiet hours, pausing and team mode apply as to any routine. The calendar shows a dated or monthly routine in its own week, and **Scheduled:** in the chat says the date. Importing from OpenBot now keeps a one-off weeks ahead and a monthly schedule, which it used to drop.
- **Several proposals in one reply, applied one by one or all at once.** The Tuca (and any agent with proposal tools) used to put one card per reply, each replacing the last, so a migration meant applying a card, asking for the next and waiting. Now every `propor_ajuste`, `propor_rotina` and `propor_canal` call in a reply adds a card (up to 20; a second one about the same agent, routine or channel replaces the first in place), and the tool tells the model to send the rest in the same reply. A reply with more than one card shows them as one group: `1 de 5` with ← → and a dot per card colored by its state, each card with its own Apply and Discard, plus **Apply all**, which first lists what it will do, in order, and **Discard all**. Apply all goes in an order that makes agents first (the reply's new-agent card, teams, then changes to agents, channels, routines); one that fails keeps its error on the card and the others go on, and the group says how many were applied, which failed and why. A routine or channel can name an agent proposed earlier in the same reply: the card says it depends on it, and applying it alone before that agent exists says to create it first. A member's Apply all sends the agent and team cards to the admins with one notification, and each lands in their inbox by itself; nothing changes until a card is applied. The Tuca's instructions now say to send all related proposals at once, never one per message, and a Tuca still on the previous instructions (word for word) gets the new ones on start. New core calls `applyProposals` and `dismissProposals`; `applyProposal` and `dismissProposal` take the card's `index`. Replies from before, with one `proposal`, show and apply as they did.
- **Direct messages show the agent's role in the sidebar.** Each row under "Direct messages" now shows the agent's role in grey after its name, the same as its row under "Agents": a long role is cut with an ellipsis and shows in full on hover, and with a team, the hover says whose agent it is when it isn't yours. The working dot, the waiting mark and the unread count stay next to it.
- **Every agent's model in one place, changed one by one or all at once.** Moving the team off a subscription whose quota ran out meant opening each agent's page. **Settings › Models › Agent models** (admins only) lists the agents with the model each one runs, a model picker per row with its own Save, and a bulk picker: tick agents, or **Select all displayed**, and **Apply to selected**. Search by name or handle; archived agents come in only when asked for, and the Tuca is in the list, marked as the app's assistant. A ticked agent left out by the search still goes in the batch, and the panel says so. The new core call `setAgentModels` (admin) checks every agent and the model before writing anything, saves the batch in one transaction and records each change. An agent moved to another harness drops its login there for the new harness's default; within the same harness the login stays, and the reserve model, effort, permissions and channels never change. Replies already running finish on the model they started with. Thanks [@hendrixfreire](https://github.com/hendrixfreire)! ([#214](https://github.com/eduwxyz/tucano/pull/214))

### Fixed

- **The desktop app shows notifications from the servers connected to it.** A server's page in the app's window (Settings › Servers) was told no to notifications: Electron hands the permission check the origin with a slash at the end (`https://ana.example.com/`), which never equalled the server's origin, so `Notification.permission` was `denied` and nothing showed (the clipboard and the microphone had the same check). And a page's own web notification couldn't bring its server back on screen. Now the server's page hands each notification to the app through a preload of its own (`src/preload/server.ts`, only `notify` and where a click goes; the main process takes it only from a server view's main frame on its own address, checks its shape and sizes, and shows at most 20 a minute per server). The app shows it as its own, with the chirp, and a click puts that server on screen at the conversation and thread. Who gets it is still the server's: only the pages of the people in its `to`, so in team mode a routine's reply reaches its person. Saved servers load off screen at launch, so their notifications come without opening them first. The page leaves out only the conversation being read there, as the desktop does (a browser used to skip every notification while focused). **Settings › General › Notifications** has **Send one**: a notification now, which on a Mac also makes Tucano appear in System Settings › Notifications. In a browser it asks for permission, or says why none can come: over plain `http://` on a Tailscale or home address browsers show no notifications (only HTTPS), or the site was blocked; and it points to the desktop app, the iPhone app or Telegram. The guide (`servidor`, `problemas`) and `docs/server.md` no longer say a server notifies only through Telegram.
- **The curator's change card shows the whole change.** A swap in "Esperando você" / "Decisões do curador" could be cut off on the right: a long link or a line of code inside it made the card wider than the panel (the grid items kept their content's width), so the struck-through old text ran out of view and the new text showed as an empty green bar. And when the model wrote a swap's new passage under `text` (as for the other changes) instead of `new`, it was read as empty: the card showed nothing in its place and approving it would delete the passage. Now each side wraps in full (long words, links, code blocks; a wide table scrolls inside the card), is labelled **Sai** / **Entra** (Out / In) instead of relying on color, and keeps its Markdown (lists, headings, quotes). A change over a few hundred pixels opens folded with **Ver tudo** / **Ver menos**. The parser takes a swap's new passage from `new`, `novo`, `text` or `texto`, and a swap that truly puts nothing in place says so ("Nada no lugar: o trecho só sai da página.") instead of an empty bar. The review's findings use the same card.
- **Leaving the Tuca's screen no longer loses the conversation.** Every time the builder screen opened, it deleted the person's DM with the Tuca and started a new one with only his hello (`ensureTuca` with `fresh`), so closing it by accident lost the whole plan, its cards and the model's session. Now every way in (the sidebar's Tuca, the + by Agentes, a mission, the command menu, "Falar com o Tuca", and the introduction's "Ajustar com o Tuca") opens the person's conversation where it was: messages, proposal cards with their state, the text being typed, and his kept session, which goes on from there. Changing his model keeps the conversation too. **Nova conversa**, above the chat, starts another on purpose, and asks first when there are cards not applied yet. With a team, each person keeps their own.
- **A channel no longer stays on "Picking who answers…" forever.** Tucano reads the PATH from a login shell at startup and waits for that before anything runs. In the AppImage, with zsh and mise, the shell opened a second Tucano that never ended, and the command's time limit couldn't stop it: it asked politely, an interactive zsh ignores that, and the limit only answered once the output closed. In a workspace other than the default one, that second Tucano also ran on the same data as the first. The time limit now always answers and ends what the command started, and the AppImage's `ARGV0` no longer reaches what the app starts. Thanks [@SchonsWeb](https://github.com/SchonsWeb)! ([#219](https://github.com/eduwxyz/tucano/pull/219))
- **An update can no longer delete the AppImage.** `electron-updater` deletes the AppImage in use before it moves the download into place, so installing a download that was already gone left no app to open, and the menu entry failed in silence. Tucano now checks that the download is still there: without it, quitting leaves the app as it is, and **Restart** downloads the update again. Thanks [@SchonsWeb](https://github.com/SchonsWeb)! ([#217](https://github.com/eduwxyz/tucano/pull/217))

## [0.2.22] - 2026-11-08

> **Em português:**
> - **Mudou:** o harness do Gemini CLI virou o do **Antigravity CLI** (`agy`), o CLI de agente do Google, com os modelos Gemini 4 e 3.8 e também Claude e GPT-OSS pela mesma conta Google. Quem usava o Gemini passa pro Antigravity sem refazer nada: os agentes, os modelos e os recibos vêm junto. Cada resposta roda isolada, sem acesso ao terminal, aos seus arquivos nem às suas configurações do `agy`, e só com as ferramentas do Tucano. Obrigado, @Vialc!
> - **Correções:** um print anexado não vai mais pro modelo a cada resposta: ele vai só na mensagem em que você mandou (depois o agente sabe o nome e, se precisar, olha de novo), o que acaba com o agente comentando um "print novo" e gastando tokens à toa; e um conector do Google sem login válido mostra **Autorizar** em vez de "conectado", e uma chamada recusada diz o motivo (falta login, e-mail fora dos usuários de teste, permissão faltando, API não ativada ou Developer Preview).

### Changed

- **The Gemini CLI harness is now the Antigravity CLI (`agy`).** Google's agent CLI runs Gemini 4 and 3.8, and Claude and GPT-OSS too, on the same Google account; it's detected by `agy models`, which also says whether it's signed in (the login is in the keychain, not a file). What ran on the "gemini" harness moves over by itself: the harness switched on, agents' models and fallbacks, and receipts; an old Gemini CLI model name runs as the Antigravity one it became. Each turn runs in a folder of its own with a home of its own, so none of the person's `agy` settings, MCP servers, rules, skills, plugins or hooks come in: its settings deny the CLI's own shell, file reads and writes, page reads (unless the agent has the web) and browser, and allow only the gateway's tools. A denied tool comes back to the model as an error and the reply goes on. The agent's instructions are the workspace's rules file, or the top of the prompt when they're over its 24 KB limit. On macOS the turn's home links in only the keychain. `search_web` has no permission of its own and stays on; it shows as a web search, so what it brings in counts as content from outside. Images can't go along (the CLI takes text only), and the agent is told. Thanks, @Vialc ([#158](https://github.com/eduwxyz/tucano/pull/158)).

### Fixed

- **An attached image goes to the model only in its own turn.** Every turn that sent the whole conversation (every turn on engines without kept sessions, and on Claude Code whenever its session starts over) also sent the newest six images in it, after they were already answered, so the model kept "seeing" a screenshot the person hadn't just sent, commented on it again and spent about 1.5k input tokens per image per turn. Now an image goes as an image only until this agent has answered it; later turns keep `[imagem anexada: name]`, and a new `ver_imagem` tool lets the agent look at an earlier attachment again when it needs to. An agent on this computer is also told not to open or list the person's Desktop, Downloads, screenshots or photos unless asked. Pasting text that comes with a picture of itself (a spreadsheet cell, a page) pastes the text instead of attaching the picture.
- **A Google connector without a working sign-in asks to authorize.** Google's MCP servers answer `initialize` and `tools/list` without a token and refuse only `tools/call`, so a connector with no usable sign-in showed as connected, its first tool call failed with a bare "Unauthorized", and reconnecting didn't help. A connector that signs in with the person's own app (Google, Slack) and has no usable sign-in now shows **Authorize**, which opens the provider's sign-in. A call turned away says why: missing sign-in, refused even after renewing (check Test users and the AI-agent client), a missing permission, an API not enabled (with the link to enable it) or the Developer Preview. A token Google refused is not renewed again on the next Authorize; it signs in from scratch. The guide's Google troubleshooting covers each message.

## [0.2.21] - 2026-11-08

> **Em português:**
> - **Abrir o Tucano de um servidor no app do computador com um link de uso único.** Em Configurações › Servidores › Conectar a um servidor, cole o link de entrada que o servidor deu (o do Tucano Pro, o de `server.js pair` ou o de Conectar um celular): o app troca por uma chave só deste computador, depois do clique em Conectar.

### Added

- **The desktop app opens a Tucano on a server with a one-time link.** Settings › Servers › Connect to a server, and a `tucano://connect` link opened from outside, now take the one-time link a server makes (`server.js pair`, or Settings › People › Connect a phone in the browser), in its app form (`tucano://connect?…&code=`) or its browser form (`https://…/?code=`), not only the server's own token link. The code is spent only after the click on Connect, never by reading the link: the app trades it at the server's `/pair`, as the iPhone does, for a key of this computer's own, named after it in the person's devices ("MacBook-de-Ana · macos"), and keeps that key in the system's keychain like a token. So someone on Tucano Pro, or invited to someone's server, can open it in the desktop app as themselves. A spent or expired link says how to make another; a server that doesn't answer leaves the link unspent.

## [0.2.20] - 2026-11-08

> **Em português:**
> - **A wiki sincronizada com um repositório git.** Em Ajustes da wiki › A pasta › Sincronizar com git, cole o endereço do repositório (o seu cofre do Obsidian no GitHub, por exemplo), adicione a chave que o Tucano gera como chave de deploy, e teste. A wiki vira um clone dele: traz o que mudou a cada 2 minutos e envia cada página salva uns segundos depois. Num conflito, fica a versão do repositório e a do Tucano vira "(versão do Tucano)", com um aviso em Cuidados. Uma chave sem escrita deixa a wiki só leitura. Páginas guardadas pra uma pessoa e fontes de DM nunca vão pro repositório.

### Added

- **Git sync for the wiki's folder.** A Tucano on a server (or in the cloud) can now use the person's Obsidian vault kept in a git repository as the wiki's source of truth. In Wiki settings › The folder › **Sync with git**, the owner or an admin pastes the repository's SSH address (an https one is turned into it), and Tucano makes an ed25519 key for this wiki, kept sealed in the app's secrets and never written to a log. The public key comes with **Copy**, a link to the host's add-deploy-key page (GitHub, GitLab, Bitbucket, Gitea and Codeberg), and the steps: paste it, tick "Allow write access" to read and write. **Test the connection** runs `git ls-remote` with the key and clones the repository apart, counting its pages, PDFs and docx. Connecting makes the clone the wiki's folder (in the app's data); the folder the wiki had stays as it was, as a backup. A wiki that already has pages either **uses the repository** as is or **merges** them in, where a page with the same name and other text comes in as "<name> (versão do Tucano)" and held pages stay held. From then on Tucano pulls on start, every 2 minutes and before the curator writes, and commits and pushes a few seconds after a page is saved, as "Tucano: <page> (<who>)". A conflict is rebased: the repository's version stays in place, Tucano's is committed next to it as "(versão do Tucano)", and a notice shows in **Care**. The pages held for someone after the first invite, sources from a DM, Tucano's own `índice.md` and `registro.md`, and files over 50 MB are never committed (kept out by the commit's path filter and `.git/info/exclude`). Network and key errors show in Wiki settings with the last sync, **Sync now** and retries with backoff; a revoked key says so. A key that can't push is found on the first push: the wiki turns **read-only** (a badge, and no writes by anyone, the curator included), what didn't go stays in the folder, and **Try writing again** checks once write access is on. SSH runs with the key in a temporary 0600 file, `IdentitiesOnly`, `StrictHostKeyChecking=accept-new` and a `known_hosts` of the app's own. Needs git on the computer; Tucano says so plainly when it's missing. New core calls, for the owner and admins: `wikiGitStatus`, `wikiGitSetup`, `wikiGitTest`, `wikiGitConnect`, `wikiGitSync`, `wikiGitDisconnect`. The Tuca guide has a new **wiki-git** page, Obsidian Git on the Mac included.

## [0.2.19] - 2026-11-08

> **Em português:**
> - **A loja de conectores no iPhone.** Gmail, Agenda, Notion, Linear e os outros 44, com busca e login de um toque, como no computador (na próxima versão do app).
> - **Avisos no iPhone com o app fechado.** Aprovações, perguntas e respostas prontas chegam como notificação mesmo com o app fechado, e tocar abre a conversa (na próxima versão do app).
> - **Entrar na IA pelo navegador ou pelo iPhone, num Tucano em servidor.** O botão Entrar roda o login da própria IA no servidor e mostra a tela dele numa janela: a página pra abrir, o código pra digitar e um campo pra colar o código de volta. Sem SSH.
>
> **Correções:** um agente com o GitHub em **Ler e escrever** volta a subir a branch e abrir a PR em vez de dizer que "a sessão é só leitura" (e, se algo pede aprovação ou está desligado, diz exatamente o quê); o cartão **Computador** mostra o que vale pra cada escolha, sem misturar a confirmação de **Este computador** com o painel do Linux; e um conector com login OAuth não pede pra autorizar de novo depois de uma atualização ou de horas aberto: duas renovações ao mesmo tempo não apagam mais o login, um servidor de login fora do ar só adia a reconexão, e **Autorizar no navegador** renova o login salvo antes de abrir o navegador.

### Added

- **Sign a harness in on a server from the browser or the phone, with no SSH.** On Tucano as a server, **Sign in** (Settings › Models and the accounts) used to show a command to run in the server's terminal. Now the server runs the harness's own login in a terminal of its own (through `script`, on Linux) and the browser shows it in a window: the screen as text, **Open the sign-in page**, the code to type there with a copy button, a field to paste a code back, and arrows, Enter and Esc for a menu. Each harness signs in the way that works with no browser on the server: Codex and Grok with a device code, Claude Code by pasting the code its page shows, Cursor by approving its page, OpenCode and Gemini in their own menus, Pi with `/login`. The window closes the login once the harness checks as signed in, and a login left open ends after 15 minutes. Tucano passes keys and shows the screen; the harness saves the login where it always does. The iPhone app shows the same window (in its next version). On a desktop, **Sign in** opens a terminal as before.
- **Notifications on the iPhone with the app closed.** Approvals, questions and finished replies used to reach the Tucano app only while it was open. Now a phone that allows notifications gives its Tucano (a server, or the computer at home) a handle, and the Tucano asks a relay at tucano.sh to deliver through Apple. The handle is the phone's Apple token sealed by the relay, which alone holds the app's push key: a Tucano can reach only the phones that connected to it, and a disconnected device stops getting them. The relay passes on the title and the line, as the desktop's notification shows them, and stores nothing. `TUCANO_PUSH_URL` points at another relay, or `off`. Tapping a notification opens its conversation, on the right Tucano (in the next version of the app).
- **The connector store on the iPhone.** The phone app could only add a connector by its MCP address. Now it gets the same store as the computer (48 services, by category, found by name or by what they do) from the Tucano itself, so the list is always the one that Tucano can connect: a tap connects, and a service that signs in with its account opens its page right there; one that asks something first (a token, your own instance's address) or warns that the data goes through a third party shows a short form; Google's and Slack's connectors walk through making your own app, with a link per step. New core calls: `connectorCatalog`, `addCatalogConnector` (the core fills the entry in, as the desktop's form does) and `ownAppGuide`. The computer's own-app window now reads the same steps (in the iPhone app's next version).

### Fixed

- **The iPhone connects to the computer's Tucano on a real home network.** The QR code in Settings › Phone › Your iPhone named the Mac by its Bonjour name (`name.local`), which the iPhone app couldn't reach on a real Wi-Fi: it waited and gave up with "Couldn't reach your Tucano", while the same QR code with the address connected. It now carries the computer's address on the home network, read each time a QR code is made, as on Windows and Linux.
- **An agent with GitHub on "Ler e escrever" pushes and opens the PR instead of saying the session is read-only.** On Codex, the CLI's own text about its sandbox ("`sandbox_mode` is `read-only`... Network access is restricted", "Approval policy is never") reached the model, and it answered "Estou bloqueado porque esta sessão permite apenas leitura" for a push or a PR it had every grant for. That text is left out now (in `codex exec` and the app-server), and the note an agent with the app's tools gets says Codex's sandbox doesn't limit them, that git and other commands on its computer run with `bash`, and to say exactly what was refused or waits for approval, never "read-only". On every harness, an agent with a GitHub connector gets a **GitHub** section in its instructions, made from what it really has: the tools it publishes with (`create_branch`, `push_files`, `create_or_update_file`, `create_pull_request`, by the names it sees); on **Este computador**, that `git push` also runs with your own git credentials; on **Linux isolado**, that there are none there; what your autonomy level or rules make ask first or turn off; and, with read-only access, to ask for read and write with `pedir_acesso`. Before, an agent on this computer was told only "git push only when asked", with no word about the connector.
- **The agent page's Computador card shows what each choice means, from the first look.** Clicking **Este computador** after **Linux isolado** showed the confirmation on top of the Linux panel (the Docker state, **Pastas do seu computador**, **Apagar computador**), with Linux still picked and already saved, and that mix read as this computer's full card, while the real one looked cut short. Now the confirmation shows alone, with **Este computador** picked, and **Cancelar** (or clicking the saved choice) goes back to it; once allowed, the card says the commands run on your computer as you, starting in its folder, and that it reaches your folders without lending them and needs no Docker.
- **OAuth connectors stay signed in across updates and long sessions.** A server that rotates refresh tokens takes each one once. When two requests found the access token expired together (two tool calls, or a call and the event stream), both renewed with the same refresh token: one got the new sign-in and saved it, the other got `invalid_grant`, and the MCP SDK deleted the saved sign-in, the new one included. The connector then asked for authorization at the next launch, which for an app left open is usually the update's. Now a renewal goes to the server once per refresh token and every request waiting on it gets the same answer, and a refusal deletes only the sign-in that was refused. A token endpoint that doesn't answer (a network error, a 5xx, a proxy's page) no longer reads as "Precisa autorizar": the connector says the renewal failed and tries again by itself. **Autorizar no navegador** first renews the saved sign-in, without the browser; before, it always registered the app again and threw the saved sign-in away. And a saved value the system's key won't open (the Keychain said no) is never deleted: the connector says so, with what to do, and doesn't retry; **Autorizar no navegador** then signs in again in its place.

## [0.2.18] - 2026-11-07

> **Em português:**
> - **Uma introdução que qualquer pessoa segue, e que leva 3 cliques quando tudo já está pronto.** O Tucano acha o Claude Code, o Codex e os outros que você já usa e testa cada um. Se não tiver nenhum, ele baixa o Codex ou o Claude Code oficial e abre o login no navegador, sem terminal. O Tuca pergunta o que você quer tirar das costas, monta o agente e explica o que ele faz em português de gente. Depois, balões mostram o app de verdade, e os Primeiros passos viram **Missões**.
> - **Quanto cada agente faz por conta própria.** Em Configurações › Agentes › Autonomia, e na página de cada agente: **Cuidadoso** pede antes de qualquer mudança, **Normal** é como sempre foi, **Sem travas** envia, apaga e paga sem perguntar (com confirmação). Dá pra ajustar ação por ação, e a introdução já pergunta isso.
> - **Proteção contra texto que manda no agente.** Depois de ler algo de fora (um email, uma página, uma issue), enviar, publicar, pagar e apagar pedem antes, mesmo onde rodariam sozinhos.
> - **Seu iPhone no Tucano do computador,** pelo Wi-Fi de casa: Configurações › Celular › Seu iPhone mostra um QR code.
> - **As decisões de um agente, uma por vez, com opções pra escolher,** num cartão embaixo da resposta.
> - **O cartão de perfil do agente,** ao clicar no rosto ou no nome.
>
> **Correções:** um programa que falha diz o motivo numa linha, sem erro técnico na tela; o link de conexão de um servidor só conta quando você clica em Entrar (a prévia de link do Discord ou do WhatsApp gastava o código); e os aparelhos conectados aparecem numa lista, com Desconectar.

### Added

- **A first run anyone can follow, and that takes three clicks when everything's ready.** The introduction was nine steps (where agents run, the models, you, tools, skills, the agent, its powers, the first task) and told people to sign in "in the terminal that opened". Now it's one guided path in the look of the phone app: your name; the AI; the Tuca asking **"Qual é a primeira coisa que você queria tirar das suas costas?"**; the agent. If Claude Code, Codex or another one is already signed in, it shows up tested with a real reply (and how long it took), with switches to bring the tools and skills it found along (**ver quais** names them), and the two small models behind the scenes picked on their own (**Trocar** shows them as two cards, who replies and the memory, each opening one menu with every ready harness's models). If nothing is, **ChatGPT** or **Claude** sets it up with no terminal (below), and **Não assino nenhuma** explains which plan to get, with the official links; **Uso chave de API, gateway da empresa ou outro programa** opens the harnesses as before. The Tuca offers six goals (organize my week, research and summarize, write emails and posts, reply to customers, handle spreadsheets, code) or takes your own words, dictation included, and the agent is born from a built-in template at once, no wait on a model: its face, a name you can change, a color, what it does in plain words, and **"Quanto {nome} faz por conta própria?"**: **Me pergunta antes de mudar qualquer coisa** (Careful), **Faz o dia a dia por conta própria e pergunta antes do que importa** (Normal, recommended and picked) or **Faz tudo por conta própria, até enviar e pagar** (No guardrails, after the same confirmation as Settings), with a line under it saying what still asks. The answer is the agent's own autonomy level (Normal stays on Default, following Settings); the rules by kind and the outside-content guard stay on the agent's page. The detailed form asks the same, and **Ajustar com o Tuca** keeps the answer. It starts safe: no computer, connectors read-only, the web only where the goal needs it; a connector that fits the goal and signs in with one click in the browser is offered as optional (Todoist for the week, Notion for writing, Linear for code; none for the others, and nothing that needs an app, a token or an address of your own). **Ajustar com o Tuca** talks it over with him and brings his card back; **Prefiro configurar do zero** opens the detailed form. **Chamar … pro time** lands in #geral with the first message written and not sent, and a balloon over the field says to press send.
- **Codex and Claude Code set up from the app, with no terminal.** Picking ChatGPT or Claude in the introduction downloads the official CLI from where its own installer gets it (Codex's release package on GitHub, Claude Code's from downloads.claude.ai), checks it against the published sha256 and keeps it in the app's data folder (on the PATH after any the person installed), then starts the CLI's own sign-in (`codex login`, `claude auth login`), which opens the browser and finishes on its own callback on this computer. Tucano never sees the password or the tokens, and never relays a code; the binary isn't changed. The screen shows the steps (setting up, signing in, a real test reply), with **Abrir de novo** for the sign-in page and, if something fails, **Tentar de novo** or **Fazer pelo terminal**. macOS, Windows (x64 and arm64) and Linux (x64 and arm64, glibc or musl); on a server the sign-in stays in its terminal.
- **The tour, done instead of read.** Balloons over the real screens, once each: the first message; the first time an agent really asks you something (an approval, its questions, a proposal; nothing is staged, so it waits for one), **"Quando {nome} precisar de você, pede aqui"**, with what asks at the agent's level and never a promise that everything does; then the Tuca, for help; then the missions. The screen stays usable under them, Esc or **Entendi** closes one and **Pular tour** ends them.
- **A short welcome for someone invited to a team**, in the browser or the app: who invited them, the team's agents, their name and an optional "what you do", and the deal (direct messages with an agent are theirs alone, not even the owner's; channels are seen by everyone; agents ask whoever decides before what the team agreed on). Then the short tour. Only people who join from now on see it.
- **An agent's profile card, from its face or name.** A click on an agent's face or name (on its message, in a thread, an `@mention`, the faces at the top of a channel, the top of its DM) opens a small card next to it, as Slack does; resting the mouse there for half a second opens it too, and it goes when the mouse leaves. The card shows its picture, name, `@handle` and role; what it's doing now (working, and on which step, with a link to the conversation; waiting for an answer or an approval, and whose, when there's a team; at its monthly limit; archived; or when it last spoke); its model and harness; its computer; the channels it's in; and buttons to message it or open its full page. The faces at the top of a channel and the name at the top of a DM open the card instead of the agent's page, and the DM's **See profile** button is now a gear for the conversation's settings. People's faces stay as they were. Esc gives the focus back to what opened it. Thanks [@rjgdias](https://github.com/rjgdias)! ([#134](https://github.com/eduwxyz/tucano/pull/134))
- **An agent's decisions, answered one at a time with options to pick.** `ask_user` took a single string, so agents packed their findings, a proposal and several questions into one unformatted card. Now an agent asks for 1 to 4 decisions, each a single choice, a multiple choice or a short text, and writes its analysis in the reply, which renders as usual; a question over 200 characters goes back to the agent asking for the context in the reply. The decisions come as a card under the agent's reply, one at a time (with arrows and "1 of 2"): the agent suggests 1 to 3 options and the card always adds "Something else", which opens a field for your own answer. Pick with a click or the option's number, Enter confirms, "Skip" moves on, and with more than one decision there's a review before sending, where any answer can still change. The answer goes as your message, one line per decision. The message box below stays as it was: writing there answers too, and what you already picked on the card goes along. Once answered, the card keeps each decision with what was chosen, and the sidebar marks a channel or DM where an agent waits on you, with who in its tooltip. With a team, a question to someone carries its decisions too: the asked person (or whoever covers for them) answers them on the card, in the conversation or in **For you**; an admin can answer for them; everyone else sees what was asked and, afterwards, who answered. A question from a DM still waits for the DM's person's yes first, and the sidebar marks only what waits on you. Older pending questions still work, and Telegram gets the decisions as numbered text, answered by replying. Thanks [@cleitoncsalvagni](https://github.com/cleitoncsalvagni)! ([#145](https://github.com/eduwxyz/tucano/pull/145))
- **How far each agent goes on its own.** **Settings › Agents › Autonomy** sets a level for every agent, and each agent's page (Tools) can set its own: **Careful** asks before anything that changes something (a write in a connector, a commit, a push, a risky click); **Normal** is how Tucano always worked, reading and writing on its own and asking before what's sensitive; **No guardrails** sends, deletes, publishes, pays and clicks without asking, after a confirmation. Under **Fine-tune action by action**, each kind (commit, push, pull request, merge, delete, send, publish, pay, a risky click in the agent's browser, a risky action in an app) can ask first, run alone or never happen, over the level; an agent's own rule wins over its level, which wins over Settings. A tool you marked high risk always asks, and a step that ran without asking says so ("Ran (no ask: autonomy)"). Commands on the agent's computer are read before they run, every command on the line (from #110, by @rjgdias): a commit, a push or an `rm -r` that a rule holds becomes an approval with the exact command, and approved, exactly that runs.
- **A guard against text that tells the agent what to do.** An email, a page or an issue can carry instructions someone else wrote. After an agent reads something from outside in a reply (a connector's answer, a page, an app, the web, a trigger's event), sending, publishing, paying, deleting and risky clicks ask first, even where a rule or the level lets them run, and the card says why. It's on by default, in Settings and on each agent's page; an agent's next replies in the same conversation keep it, since its session still holds what it read.
- **Your iPhone, on your computer's Tucano.** **Settings › Phone › Your iPhone › Connect my iPhone** shows a QR code: the Tucano app for iPhone reads it and gets in as you, with your conversations, approvals and the agents' questions, over the home Wi-Fi while the computer is on. No team or server needed. The computer answers only devices on its own network, over HTTPS with a certificate of its own whose fingerprint rides in the QR code, so another device on the Wi-Fi can't pose as it; each phone gets a key of its own from a one-time code. It stays on across restarts until **Turn off**. On a Mac the phone finds the computer by its Bonjour name; on Windows and Linux, by its address on the home network. Away from home the phone can't reach the computer: that's what a server or Tucano Pro is for.

### Fixed

- **A harness that fails says why in one line, not a stack trace.** When Claude Code, Codex, Pi or another one fails its test (in the introduction or in **Settings › Modelos › Testar**), the row says what happened and what to do: an expired or invalid login names the harness and, for Pi and OpenCode, the provider ("O login da Anthropic no Pi expirou. Entre de novo no Pi pra usar."), with **Entrar de novo** and **Tentar de novo**; a limit or a timeout gets its own line; anything else a short line, with the raw text under **Ver detalhes** in a small scrolling box. In the introduction a harness that failed is muted and doesn't hold up the others: the button reads **Continuar com Claude Code**. The harnesses show their own marks instead of a letter (Grok keeps its initial).
- **A server's one-time link signs in the browser that opens it, not whatever opened it first.** Opening the link from **Settings › People › Connect a phone** (or `server.js pair`) spent the code at once. A chat's link preview (Discord, WhatsApp, iMessage, Slack), a browser's prefetch or prerender of a pasted address, or a mail scanner got there first: each became a device no one holds, the person's own visit read "this link was already used or has expired", and "You're signed in on N devices" went up by one every time. Now the link opens a page that says whose Tucano it is and as whom, with a **Sign in on this browser** button; only that button (a POST from the same page) spends the code, once. A prefetch gets nothing, and a wrong or used code still counts as a guess, as before. The phone's QR code and link, the desktop app's pairing and invites (`/?invite=`, which never spent anything on opening) work as they did.
- **Your devices can be seen and disconnected.** Under "You're signed in on N devices", **Settings › People** lists each browser and phone signed in as you, when it was added, when it was last seen (or "never used", like the ones a link preview made), and a **Disconnect** button. Disconnecting signs that device out at once and closes its open pages; the others stay. The one you're using is marked, and asks before going. On the desktop app, **Settings › Phone › Your iPhone** lists the iPhones paired over the home Wi-Fi the same way, and **Disconnect** cuts that phone off right away, open connection included.

### Changed

- **"Primeiros passos" is now Missões**, a card at the bottom of the sidebar and a page of its own, still checking itself off as things happen: talk to your agent, approve something, connect an account, build a second agent, put something on autopilot, keep something that matters. On a new install the sidebar starts short (the Tuca, what waits for you, the channel, the agent, the missions and the settings) and each mission brings a part of it, tagged **NOVO** until opened: Connectors, Channels, Routines, Memory and Wiki; a part with something in it shows anyway, and **Mostrar tudo de uma vez** shows the whole sidebar. An existing install keeps its sidebar as it was and never goes through the new introduction; **Configurações › Geral › Rever a introdução** still shows it.

## [0.2.17] - 2026-11-07

> **Em português:**
> - **Composio na loja de conectores.** Centenas de apps (Google, Notion, HubSpot…) sem configurar nada: entra pelo navegador. Os dados passam pelos servidores da Composio, e o cartão diz isso com clareza. Cada ação conta pelo que faz: ler roda na hora, escrever pede acesso de escrita, e enviar pede aprovação.
> - **Enviar algo pra outras pessoas pede antes, por padrão.** Postar, responder, encaminhar, compartilhar, convidar, comentar ou mandar email agora é sensível, como enviar e apagar já eram. Pra deixar um agente postar sem perguntar, use "Aprovar e sempre permitir". Uma classe que você mudou à mão fica.
> - **Respostas encadeadas entre agentes viram configuração.** Em Configurações › Agentes › Limites, de 1 a 10 (continua 3 se você não mexer).
> - **Listas de escolha com a cara do app,** com filtro na lista de modelos e modelos agrupados por provedor.
> - **Receitas de skill longas ficam inteiras:** 10 mil caracteres vira uma recomendação, não um limite.
>
> **Correções:** a wiki não perde mais uma resposta longa que terminou depois de outra; os conectores do Google explicam o passo do Developer Preview que faltava.

### Added

- **How many replies agents give in a row is a setting.** Agents mentioning each other stopped after 3 replies from one message, which cut flows like planner → developer → reviewer → developer halfway. **Settings › Agents › Limits** now has **Agent replies in a row**, from 1 to 10; left alone, it stays 3.
- **Composio in the connector store, with a warning.** [Composio Connect](https://docs.composio.dev/docs/composio-connect) reaches hundreds of apps (Google, Notion, HubSpot…) with nothing to set up: no Google Cloud app, no token; it signs in through the browser. Unlike every other connector, the data goes through Composio's servers and the access to each account is kept by Composio, which logs each call; the card, the window before connecting and the connector's page say so plainly, and point to the direct connectors. Composio offers a few tools that find and run the apps' actions instead of one tool per action, so each call to one of its runners counts as what it runs: a batch in `COMPOSIO_MULTI_EXECUTE_TOOL` takes the strictest of its actions, judged by their names (`GMAIL_FETCH_EMAILS` reads, `GMAIL_CREATE_EMAIL_DRAFT` writes, `GMAIL_SEND_EMAIL` is sensitive), and a raw `COMPOSIO_PROXY_EXECUTE` request by its method. Reads alone run right away, even with read-only access; writes need read-and-write access; sensitive actions ask for approval, and the card lists each action. A call outside Composio's documented shape, an action it can't place, or its remote code tools always ask. "Approve and always allow" on a batch allows each inner action that asked (say, `GMAIL_REPLY_TO_THREAD`) for that agent, never the runner itself: a later batch runs without asking only when every action that would ask is allowed. Raw requests, code and calls outside the shape are never allowed for good, and the rules show and can be removed on the agent's page like any other. Google's setup window mentions it as the way around making a Google Cloud app.

### Changed

- **Long skill recipes are kept whole.** A recipe over 20,000 characters was refused when written or proposed, cut when linked from Claude Code or Codex, and left out of an imported team. Now 10,000 characters is a recommendation: past it, Tucano says by how much and keeps the whole recipe, up to a million characters.
- **The pick lists look like the rest of the app.** Effort, model, a tool's class, the routine's agent and where it posts, and the other settings pick lists open a menu of the app's own instead of the system's, with the keyboard working as before. The model list has a filter, and on a harness with models from several providers (OpenCode, Pi), they come grouped by provider.
- **Sending something to other people asks first, by default.** A connector tool whose verb puts something in front of others (post, reply, forward, share, invite, comment, email, message), or that creates a comment, a reply or a post, is now sensitive, like send and delete already were: Slack's post-message, Linear's `save_comment`, GitHub's `add_issue_comment`, Notion's comment tool. The words count only as the verb, so `list_messages`, `get_message` and `search_emails` still read, and a draft (`create_email_draft`) is still a write. To have an agent post without asking, use "Approve and always allow" on its request, or set the tool's class to "write" on the connector's page. A class you chose by hand now stays when the tools are refreshed and when the rules change: on the first connection after updating, a tool whose class was still the automatic one takes the new default, and one you changed keeps yours.

### Fixed

- **The wiki no longer misses a long reply.** A reply that started before another and ended well after it never reached the wiki, because the wiki's curator had already read past where it started. It now goes by when each reply ended, the same order the conversation shows.
- **Google's connectors say what their preview needs.** Google's MCP servers are in Developer Preview and only serve Cloud projects enrolled in the [Google Workspace Developer Preview Program](https://developers.google.com/workspace/preview), which the setup didn't say: the connectors failed with "Access to this tool requires that your Google Cloud project (…) is enrolled in the Google Workspace Developer Preview Program". The Google setup window and the guide now have that step (the form asks for the project number; approval usually takes a couple of days), and when a Google tool still answers with that error, the agent is told it's a step only the person can do in their own Cloud project, not something to retry or ask the Tuca for, and that Composio connects Google meanwhile, through its servers.

## [0.2.16] - 2026-11-07

> **Em português:**
> - **O celular entra como você.** Num Tucano em servidor, Configurações › Pessoas › Conectar um celular mostra um QR code que vale uma vez, por 10 minutos: o app do Tucano pro iPhone (chegando na App Store) lê o código e entra como você, com suas DMs, aprovações e perguntas. No servidor, `npm run server -- pair` gera um pro dono. Um link de convite também funciona no app: ele pede o nome e a pessoa entra.
> - **Sair de um Tucano por conta própria.** Quem foi convidado pode sair pelo app: o acesso acaba na hora, em todos os aparelhos, e as DMs, memórias e rotinas da pessoa são apagadas. O que ela disse nos canais fica com o time.

### Added

- **Phones sign in to a Tucano on a server, as their person.** **Settings › People › Connect a phone** shows a QR code that's good once, for 10 minutes: the Tucano app for iPhone (coming to the App Store) reads it and gets a key of its own, signed in as whoever made the code, with their DMs, approvals and questions. On the server, `npm run server -- pair [minutes]` makes one for the owner (the same link opens a browser too, with `/?code=`). An invite link also works in the app: it asks the name and the person is in.
- **Leaving a Tucano on your own.** Someone invited (not the owner) can leave from the iPhone app: their access ends at once on every device, and their direct messages, memories and own routines are deleted right away instead of after 30 days. What they said in channels stays the channel's, and the agents they made go to the owner.

## [0.2.15] - 2026-11-07

> **Em português:**
> - **Respostas mais rápidas no Claude Code.** As ferramentas dos conectores ficam atrás da busca de ferramentas, em vez de irem todas em cada chamada: um agente com 198 ferramentas mandava 239 mil tokens por chamada e agora manda 11 mil, cerca de 7% do que ia antes. As que o agente usou nos últimos 14 dias já vêm carregadas. Uma memória nova, uma página na wiki ou uma rotina não reiniciam mais a conversa do agente. Suas mensagens passam na frente de rotinas e repasses.
> - **O Codex escreve na hora.** O texto aparece enquanto é escrito, e uma conversa continua do ponto em que estava, sem reenviar tudo.
> - **O app abre em menos de 1 segundo** (eram 4 a 9) e não trava mais enquanto a resposta chega, nem com conversas longas.
> - **Times: várias pessoas no mesmo Tucano.** Num Tucano em servidor, Configurações › Pessoas convida alguém por link. Cada pessoa tem suas DMs com os agentes (privadas, nem o dono lê), sua memória e o que espera por ela em **Pra você**.
> - **Mofi na loja de conectores:** contas, cartões, faturas e gastos dos seus bancos, pelo Open Finance, sem movimentar dinheiro.
> - **O GitHub passa pelo conector.** Os agentes publicam no GitHub (branch, arquivos, PR) com as ferramentas do conector do GitHub; o push pelo computador do agente saiu.
>
> **Correções:** um pedido a alguém no fim de uma resposta longa chega a essa pessoa; as respostas aparecem na ordem em que terminaram; o Chrome de um agente tem 30 s pra abrir; o botão da nota de atualização fica embaixo do texto.

### Added

- **Mofi in the connector store.** Your bank accounts, cards, invoices and spending from Brazilian banks (through Open Finance), from [Mofi](https://omofi.com.br/docs/mcp)'s official server. It signs in through the browser, and its tools only read: none moves money; the most they do is set a transaction's category or ask the banks for an update.
- **Teams: several people on the same Tucano.** On a Tucano on a server, **Settings › People** invites someone with a one-time link (good for 7 days), as owner, admin or member. Each person has their own name, their own direct messages with the agents (private, even from the owner), their own memory, display preferences and unread counts; every message and approval carries who wrote, asked and decided it. An agent's approvals go to its owner (or admins), and **For you** gathers what waits on each person. A `@name` calls a person; an agent can ask a specific person and wait for that one task, with a deadline and someone covering for whoever is away. Routines are "just for me" or the channel's. **Activity** shows the owner and admins who joined, left, approved and changed what, never what was said in a DM. Removing someone ends their access at once and keeps their private things 30 days before they're deleted. On the first invite, channel summaries are rebuilt without anything from the owner's DMs, older channel messages and wiki history stay the owner's, and wiki pages that came from the owner's DMs wait for the owner to release them. A Tucano used by one person, on the desktop, works exactly as before.

### Changed

- **Faster replies on Claude Code.** Connector tools now wait behind the CLI's tool search instead of going into every model call: for one agent with 198 tools, a call went from 239k input tokens to 11k, and on 30 scenarios a reply sends 6–7% of what it did, with the same answers. The app's own tools stay loaded, and so do the connector tools the agent used in the last 14 days (up to 12), so a familiar tool doesn't cost a search. Memories, the wiki, skills, routines and disconnected connectors moved out of the system prompt, so a change to them no longer starts every agent's session over: a kept session gets them again only when they changed. Multi-step tasks and conversations got about 20–25% faster; turns after the first in a 6-turn conversation took 3.8 s instead of 5.9 s.
- **Your replies go first.** A message, an approval, a retry or a browser handed back goes ahead of routines, hand-offs and follow-ups, and may run past the usual 4 at once, up to 6. Up to 4 Claude Code processes stay ready 10 minutes after a reply (was 2 for 5), typing in a channel readies whoever answered last there, and opening a conversation readies its session.
- **Codex streams as it writes.** Agents on Codex run on one long-lived `codex app-server` per login: threads are kept and resumed, so only what's new is sent, and the text shows as it's written (the second turn's first text came in 1.0 s, was 2.4 s). Every isolation setting stays as it was; an older Codex, a Codex home with its own `config.toml` or rules, or `TUCANO_CODEX_EXEC=1` still use `codex exec`.
- **The app opens sooner and stays light.** The core is ready in under a second (was 4.5–9.4 s); finding the CLIs happens after, and what was found is kept for the next launch. Installed apps are rescanned at most once a day, a big Obsidian vault is indexed without blocking, and the workspace on screen starts first. While a reply streams, only its own message redraws. A conversation opens with its last 100 messages, and older ones load as you scroll back.
- **GitHub goes through its connector.** Agents publish to GitHub (a branch, files, a pull request) with the GitHub connector's tools, with the permissions and approvals of any connector. Pushing from the agent's computer and the `abrir_pr` tool are gone, and Settings' "Phone and GitHub" tab is just **Phone**. A computer that pushed through Tucano's proxy before gets its git settings put back when it starts.

### Fixed

- **An agent's Chrome gets more time to open.** The first open on a slow computer could pass the 15 s it had, and the agent got an error instead of the page. It now gets 30 s.
- **Replies show in the order they ended.** With several agents answering at once, a reply that took longer stayed above one that was already done. Now it takes its place when it ends, with that time on it, and whoever is still working stays at the end of the conversation. Agents still read each other in the order they started, so what each one saw doesn't change.
- **An ask at the end of a long reply reaches its person.** The hand-off check read only the first 3,000 characters of a reply, so a `@name` asked at the end of a long plan was missed. It now reads the start and the lines around each mention.
- **The update note's button goes under its text.** With an agent working, a long "Restart anyway" squeezed the note's text into a narrow column.

## [0.2.14] - 2026-11-06

> **Em português:**
> - **Google e Slack nos conectores.** Gmail, Calendar, Drive, Docs e Sheets, pelos servidores oficiais do Google, e o Slack, pelo dele. Os dois só aceitam apps cadastrados neles, então o primeiro Conectar mostra como criar o seu, uma vez: 5 passos no Google, 2 no Slack (o link já traz tudo preenchido). Depois, é um clique.
> - **Mais seis conectores, e segredos no 1Password.** GitHub, Dynatrace, Snowflake, Metabase, Azure DevOps e AWS CloudWatch: a loja pede o endereço ou o token numa janela. No lugar de um token, dá pra pôr uma referência do 1Password (op://…), lida a cada conexão.
> - **O Tucano num servidor, pronto pra outras pessoas.** Entrar por link, as páginas que os agentes servem abrindo pelo servidor, arquivos que sobem e descem, o login dos conectores terminando sozinho e as notificações no navegador.
> - **O app abre os seus Tucanos em servidores.** Um link tucano://connect pareia o app com um Tucano num servidor, que aparece na mesma janela, com uma barra pra voltar; ficam em Configurações › Servidores.
>
> **Correção:** um agente no Codex volta a salvar arquivos no computador dele, em vez de dizer que a sessão é só leitura. Acontecia quando um agente caía no modelo reserva do Codex.

### Added

- **Tucano as a server, ready for other people to use.** Sign in by a link (`server.js link` prints it; `TUCANO_URL` behind a proxy), and twenty wrong tokens from one address lock it out for ten minutes. Pages agents serve open at `https://<port>-<address>`, through the server, with a sign-in of their own, WebSockets included. A file sent with a message goes up to the server, a cited one comes down, an Obsidian vault comes in as a .zip, and folders are picked on the server. OAuth connectors finish on the server's own address, with nothing to paste; notifications reach the browser, and a connection that goes quiet comes back with the drafts kept. An idle agent's Chrome closes after ten minutes and reopens on the same page.
- **The desktop app opens your Tucanos on servers.** A `tucano://connect` link (`server.js link` prints it, next to the browser's) pairs the app with a Tucano on a server: its page shows over the app in the same window, in a view with no bridge to this computer, under a bar to go back, signed in with a token the system's keychain keeps. **Settings › Servers** lists them, pairs a pasted link and forgets one; the workspace list, the Window menu and the tray open them, and the server on screen when the app quit comes back at launch.
- **Six more connectors in the store, for services that ask a few things first:** GitHub (a personal access token), Dynatrace and Snowflake (your instance and a token), Metabase (your address, then the browser sign-in), and Azure DevOps and AWS CloudWatch, which run the service's official server on this computer (with npx and uv). The store asks for what each needs in a window and adds the connector as the custom form would.
- **A connector's secrets can stay in 1Password.** In place of a token or a variable of a local connector's command, an `op://Vault/Item/field` reference: Tucano keeps only the reference and reads the value with the 1Password CLI on each connection, and says what to do when the CLI is missing, signed out or locked, or the item isn't there.
- **Gmail, Google Calendar, Google Drive, Google Docs and Google Sheets in the connector store**, through Google's own MCP servers. Google signs in only apps registered with it, so the first one walks you through making yours in Google Cloud, once, in five steps with a link for each; the other four then sign in with one click. Each asks only for what its tools need: Gmail searches, reads, drafts and labels but never sends nor deletes for good, and Drive writes only the files it made or opened. The Tuca's guide explains the steps and what to check when Google turns a sign-in away.
- **Slack in the connector store**, through Slack's own MCP server. Slack takes only directory apps or a workspace's internal apps, so the first Connect makes yours from a link that fills it all in (permissions, MCP on, the address to come back to): pick the workspace, create, paste its Client ID and Secret. Agents act as you, with a user token, through the same classes and approvals. The sign-in comes back through the workspace's fixed webhook port, since Slack takes only the address registered in the app. Google's or Slack's app can be changed from the connector's page.

### Fixed

- **An agent on Codex writes files on its computer again, instead of saying the session is read-only.** Codex runs in a read-only, empty sandbox on purpose, and tells the model so; newer models (GPT-6-Astra) took that for the agent's computer and answered "this session has read-only filesystem access" without trying `write_file`, or tried Codex's own `apply_patch` and gave up. It showed when an agent fell back to a Codex reserve model. An agent with a computer is now told that sandbox isn't its computer. Agents also no longer send you to the Tuca to get access back: he can't change it.


## [0.2.13] - 2026-11-06

> **Em português:**
> - **Segurança: duas correções.** Um link na resposta de um agente não abre mais um arquivo local como se fosse o app ([GHSA-6pvc-g4mm-34rq](https://github.com/eduwxyz/tucano/security/advisories/GHSA-6pvc-g4mm-34rq)), e Enter, Espaço ou um clique num botão sem nome no navegador de um agente não passam mais sem a sua aprovação quando publicam, enviam ou apagam ([GHSA-4q39-94jc-xhq8](https://github.com/eduwxyz/tucano/security/advisories/GHSA-4q39-94jc-xhq8)). Atualize.
> - **Qualquer agente cria por você.** Peça a um agente um agente novo, um time de agentes com um canal, uma rotina, um canal ou uma mudança num agente, e ele propõe num card com Aplicar e Descartar: nada muda até você aplicar.
> - **O Tuca te ajuda com o Tucano.** Ele faz o que dá em vez de ensinar o passo a passo, explica o resto lendo um guia do app, e descobre por que algo não está dando certo olhando o workspace: motores, conectores, limites, rotinas e os erros das respostas, nunca o que foi dito nas conversas. Quando cita uma tela, manda um botão que leva até ela.

### Security

- **A link in an agent's reply can't open a local file as the app anymore.** The window only ever shows the app, only the app's own page talks to its main process, and message links keep only http, https and mailto ([GHSA-6pvc-g4mm-34rq](https://github.com/eduwxyz/tucano/security/advisories/GHSA-6pvc-g4mm-34rq)). Thanks to @rayanneblima.
- **Enter, Space or a click on a nameless button in an agent's browser ask for your approval** when they publish, send or delete, as a click on a risky button did; clicks are judged by the page's own words, not the agent's ([GHSA-4q39-94jc-xhq8](https://github.com/eduwxyz/tucano/security/advisories/GHSA-4q39-94jc-xhq8)). Thanks to @marcossimo.

### Added

- **Any agent makes things for you, as cards you apply.** Ask an agent for a new agent, a team, a routine, a channel or a change to an agent, and it proposes it: a new agent as before; a team of 2 to 8 agents with a channel for them, created at once with **Create team**; a scheduled routine for any agent (an agent's own still go through scheduling it itself); a channel with its agents; or a change to an agent that exists, shown as before and after. Each is a card with **Apply** and **Discard**, applied the way the screens do it, and nothing changes until you apply it. Agents are told to propose when you ask or when it clearly solves what you asked, not in the middle of other work.
- **The Tuca helps you with Tucano.** He does what he can instead of explaining how, asking only for what's missing, even when you ask "how do I…?". The rest he explains from a guide of the app (17 pages, from agents and connectors to workspaces and troubleshooting) he reads before answering, so he doesn't make up screens; other agents send those questions to him. Asked why something isn't working, he looks at the workspace first: harnesses and sign-ins, connectors and their errors, each agent's model, access and limit, routines and how their last run ended, and the replies that failed in the last week with their error, never what was said in conversations. When he mentions a screen, the message shows a button that opens it. A Tuca made before is brought up to date when the app starts, unless his instructions were rewritten by hand.

## [0.2.12] - 2026-11-05

> **Em português:**
> - **Workspaces.** Empresa e emprego, por exemplo, separados: cada workspace tem seus agentes, conversas, conectores, memórias e rotinas, e um não vê o outro. Você troca pelo nome no topo da barra lateral, e as rotinas de todos continuam rodando. Ao criar um, você escolhe o que levar do atual.
> - **Agentes no Grok.** Um agente pode rodar no Grok CLI, com a assinatura do grok.com, como roda no Cursor CLI. Cada resposta usa uma pasta própria: os seus plugins, skills e hooks não carregam, e só as ferramentas do Tucano ficam à mão.
> - **Os agentes do Claude respondem mais rápido e gastam menos do plano em conversas longas.** Cada agente continua a mesma sessão do Claude Code na conversa e manda só o que é novo; entre uma resposta e outra o processo fica aberto por 5 minutos. O primeiro trecho da resposta chega quase 1 segundo antes, e uma conversa longa não é mandada inteira de novo a cada resposta.
> - **A resposta começa enquanto você digita.** O Tucano já abre o Claude Code de quem vai responder: o router escolhe quem responde num canal em 1,5 s em vez de 2,8 s, e numa DM parada há mais de 5 minutos a resposta começa meio segundo antes.
> - **Os passos mostram o que o agente fez.** Cada consulta mostra o SQL ou o que foi pedido, e o que voltou ("120 linhas"); um comando mostra o comando inteiro, e o SQL quando roda um; uma skill diz qual foi lida. Tudo aparece enquanto o agente trabalha, sem nenhum segredo na tela.
> - **Um agente só acorda outro quando precisa.** Quando um agente menciona outro na resposta, o router lê e chama só quem tem algo a fazer: um agradecimento ou um “combinado” não acordam ninguém. Na dúvida, chama.
> - **Uma triagem de alarmes leva minutos, não meia hora.** Uma consulta de conector que volta ainda rodando (um SQL demorado) o app espera sozinho, com a ferramenta de status do conector, em vez de o agente dormir e perguntar de novo; um agente com conectores lê só a janela que precisa, e é avisado quando pagina um histórico inteiro.
> - **Um agente responde uma vez de cada vez na mesma conversa.** Quando outro agente passa a vez pra quem já está respondendo ali, não abre uma segunda resposta ao lado: fica anotado, e quando a resposta acaba vem uma só, que lê tudo o que chegou no meio. Em outras conversas e threads ele segue em paralelo.
> - **Um conector que falha diz por quê.** O passo da resposta mostra o motivo em vermelho, e o agente recebe o mesmo motivo pra explicar, em vez de um ✗ sem nada.
> - **As novidades vêm em páginas,** como esta: quatro tópicos por vez, com setas pra passar.
> - **Correções.** Uma rotina que roda ao abrir o app espera os conectores, um conector com login OAuth não pede pra entrar de novo a cada abertura, conversas longas não pesam enquanto um agente responde, o navegador dos agentes abre páginas num servidor Linux, a página do servidor abre por HTTP num endereço privado, o app abre fora do instalador, e o tucano aparece na dock do Linux.
>
> Obrigado ao Bruno, ao Dias, ao Alan, ao Matheus, ao Gian, ao João Vitor, ao Daniel, ao Cleiton e ao Luan!

### Added

- **Workspaces.** Keep a company and a day job, say, apart: each workspace has its own agents, conversations, connectors and credentials, memories, routines, engine folders and browser sessions, and none sees another's. Switch from the name at the top of the sidebar, which shows the others' unread and pending approvals (and nothing else of them); every workspace's routines and triggers keep running while another is on screen, each on its own webhook and git proxy ports. Creating one asks what to bring from the workspace you're in, each ticked on its own: the general settings (your name, language, router and memory models, limits, quiet hours), the context, the wiki (the same one, not a copy: what one keeps the other reads), agents, channels, skills, connectors with their credentials, routines. What depends on something left behind comes without it (agents without connectors have no grants), and with nothing ticked it starts empty with the introduction. Duplicating ticks everything; never messages, memories or usage. Settings › General names the workspace apart from what the agents call you, and its Danger area deletes a workspace with all its data, Claude Code's transcripts of its agents included. The folder you had is the default workspace, unchanged, and keeps Telegram and opening at login. It's a separation of data, not an OS sandbox: an agent on your computer still reaches the same disk. Thanks [@b7s](https://github.com/b7s)! ([#63](https://github.com/eduwxyz/tucano/pull/63))
- **Agents on Grok.** An agent can run on the [Grok CLI](https://x.ai/cli) with a grok.com subscription, the way it runs on Cursor CLI: sign in with `grok login` and pick a Grok model. Each reply runs in a folder and a home of its own, so your MCP servers, skills, hooks and plugins (Grok's and the ones installed for Claude Code or Cursor) don't load, Grok's own shell and files stay off, and Tucano's tools are the only ones it has. An `XAI_API_KEY` in the environment is set aside when grok.com is signed in, so the subscription isn't billed per token. The official installer is macOS and Linux. Thanks [@matheus-apolonio](https://github.com/matheus-apolonio)! ([#87](https://github.com/eduwxyz/tucano/pull/87))

### Changed

- **What's new after an update comes in pages.** A big release was one long list to scroll; it now shows four topics at a time, with arrows (and ← →) to turn them, and the same window height on every page.
- **An alarm triage takes minutes, not half an hour.** A connector query that comes back still running (a slow Databricks SQL statement) is now awaited by the app with the connector's own status tool, backing off from 2 to 15 s for up to five minutes, and the agent gets the finished result in the one call it made, instead of sleeping a minute and asking again. A status tool the agent calls itself, or a write that starts a job, still answers right away. An agent with connectors sees each message's time with the year, the UTC offset and the Unix seconds, and is told to read only the window a task needs (the last hour, for something happening now) and to narrow a cut result before paging the rest, which now says how much was left out. Two guards catch what's left: a connector read called 15 times in a reply gets a note to narrow it, and past 60 it's refused for that reply; and for an agent with connectors, a bare `sleep` of 20 s or more with nothing checked after it runs once per reply. Writes, and a sleep before checking something on the computer, are never counted. A reproduced triage (30 days of alarms in Slack, a 3-minute query) went from 439 agent calls and 40 minutes to 2 calls and 3.4 minutes. Thanks [@rjgdias](https://github.com/rjgdias)! ([#137](https://github.com/eduwxyz/tucano/pull/137))
- **Claude agents reply faster, and long conversations spend less of the plan.** An agent now keeps its Claude Code session for each conversation and thread: its first reply sends the conversation, and the next ones only what's new since (other people's and agents' messages, and the task). The process stays open for five minutes after a reply (two at most at a time), so the next reply skips starting Claude Code. Measured with Haiku in a DM of about 16k tokens, the first words of a reply come about 0.9 s sooner (1.45 s instead of 2.33 s). Past the conversation's window, where each reply used to write the whole history to the prompt cache again (about 16,600 tokens), it now writes about 200. The session starts over when the agent's instructions, memories or tools change, a message it saw is edited, its last reply was stopped or failed, or after an hour idle. Thanks [@rjgdias](https://github.com/rjgdias)! ([#147](https://github.com/eduwxyz/tucano/pull/147))
- **Replies get going while you type.** As you write, Tucano starts Claude Code for whoever will answer, so the reply doesn't wait the second it takes to start: in a channel of several agents, a process for the router, which then picks who answers in about 1.5 s instead of 2.8 s; in a DM whose agent's process closed after its five idle minutes, that process again, and the first words come about 0.6 s sooner. A process started for the router that goes unused (you mentioned someone, or didn't send) closes after two minutes. Thanks [@rjgdias](https://github.com/rjgdias)! ([#148](https://github.com/eduwxyz/tucano/pull/148))
- **A reply's steps say what each call did, as it runs.** A connector call shows what it asked (the SQL, a path, a search) from the moment it starts, and what came back once it ends, in a few words: the rows of a table or a SQL answer, the items of a list, the lines of a long text. A command shows whole, or as **Ran SQL** with the SQL taken out of it, and ends with what it printed or its exit code and the last lines of stderr; reading a skill says which skill and file. Tokens, passwords, keys and auth headers are masked on the screen and in the log (the agent still gets the real output). The steps list stays open while the agent works, unless closed, and folds when the reply is done. Thanks [@rjgdias](https://github.com/rjgdias)! ([#135](https://github.com/eduwxyz/tucano/pull/135))
- **An agent wakes another only when it needs to.** When an agent's reply mentions other agents, the router reads it first and hands the turn only to those asked to do something: a request, a question, a task, a decision. A thank-you, an "okay" or a credit wakes no one, and the decision shows as a step on the reply. In doubt, or if the router fails, everyone mentioned is called, as before; a mention in your own message still goes straight to the agent. Thanks [@eialanjones](https://github.com/eialanjones)! ([#139](https://github.com/eduwxyz/tucano/pull/139))

### Fixed

- **An OAuth connector stays signed in across launches.** The app listens for the sign-in callback on a new port each launch, and a saved registration was used only for the exact address it was made with, so every launch registered the app again and the refresh token, which belongs to the client that got it, was refused: the connector asked to sign in again. A loopback address now matches whatever its port (RFC 8252), so the connector refreshes on its own. A new sign-in still registers with the exact address, for servers that want it. Thanks [@GianCdM](https://github.com/GianCdM)! ([#100](https://github.com/eduwxyz/tucano/pull/100))
- **A routine that runs as the app opens finds its connectors.** Routines missed while the app was closed, and any due right as it opens, ran on the first check, before the connectors had finished connecting: the agent was told its tools were offline and ran without them. A routine now waits for the connectors still connecting, up to a minute, then runs anyway (with a line in the log); with none connecting it starts at once, as before. Thanks [@jvitorcarvalho](https://github.com/jvitorcarvalho)! ([#152](https://github.com/eduwxyz/tucano/pull/152))
- **An agent replies once at a time in the same conversation or thread.** When another agent handed the turn to one already replying there, a second reply of it started next to the first, each working from the conversation as it was when it began. The hand-off is now noted instead, and the caller's step says so ("already replying here, will see this next"); when the current reply ends well, one follow-up reply reads everything that came in meanwhile, in the same Claude Code session. A reply that stopped, failed, hit a limit or waits on you gets no follow-up, since you act there anyway. The same agent elsewhere still runs in parallel, and the hand-off router is told who is already replying, and that waiting for someone's update isn't a request. Thanks [@eialanjones](https://github.com/eialanjones)! ([#151](https://github.com/eduwxyz/tucano/pull/151))
- **A connector tool that fails says why.** The reply's step showed a bare ✗ next to the tool's name, and for some failures the agent got an empty result too. The step now shows the reason under its label (a few lines, all of it on a click), and the agent gets it: a reason only in the structured content or an embedded resource, an MCP error's code and data, a timeout in seconds, a result that doesn't match the tool's schema, or a session that couldn't reconnect. An approved call and a routine's poll say it the same way. Thanks [@rjgdias](https://github.com/rjgdias)! ([#133](https://github.com/eduwxyz/tucano/pull/133))
- **Long conversations stay light while an agent replies.** Each streamed word redrew and re-parsed every message in the list, keeping the window busy on long conversations. Now only the message that changed is drawn again. Thanks [@Luan1Schons](https://github.com/Luan1Schons)! ([#132](https://github.com/eduwxyz/tucano/pull/132))
- **An agent's browser loads pages on a Linux server that is a desktop PC.** Chrome waited for the desktop's locked keyring before its first page and never got it, so every page hung. On a server it now uses its own cookie store; a desktop keeps the keyring. Thanks [@daniellcar](https://github.com/daniellcar)! ([#143](https://github.com/eduwxyz/tucano/pull/143))
- **The server's page opens over plain HTTP on a private address,** such as Tailscale or a home network. It stayed blank: a browser outside a secure context has no `crypto.randomUUID`, which the app calls as it starts. The page now brings a small replacement for it, and one for the copy buttons. Thanks [@daniellcar](https://github.com/daniellcar)! ([#142](https://github.com/eduwxyz/tucano/pull/142))
- **The toucan shows in the Linux dock and app menu.** The .deb showed a generic gear: the icon was a single 1024 px image, under a size the icon theme doesn't list, so the dock found nothing. It now installs the toucan at every size from 16 to 1024 px. Thanks [@cleitoncsalvagni](https://github.com/cleitoncsalvagni)! ([#140](https://github.com/eduwxyz/tucano/pull/140))
- **The app opens unpacked even when its version isn't one the updater accepts.** The updater was made as the app started, and making it checks the version, so an unpacked build reporting one like `0.0` stopped before its window opened. It's now made only when updates are on. Thanks [@b7s](https://github.com/b7s)! ([#123](https://github.com/eduwxyz/tucano/pull/123))

## [0.2.11] - 2026-11-05

> **Em português:**
> - **As respostas voltam pra conversa.** Os agentes respondem logo abaixo da mensagem, como num chat. Quem prefere threads liga nas configurações do canal, que abrem clicando no nome dele no topo.
> - **Conectores prontos.** 34 serviços, como Notion, Sentry, Vercel, Jira, Stripe e Canva, conectam com um clique e o login no navegador. Os outros continuam em Adicionar personalizado.
> - **Novidades na tela.** Depois de uma atualização, o Tucano mostra uma vez o que entrou na versão, no idioma do app.
> - **Menções com cara de agente.** Um @nome vira uma etiqueta com a cor e a foto do agente, na mensagem e enquanto você digita.
> - **Cada thread fica na dela.** Um agente numa thread não mistura o que acontece nas outras, e procura nelas quando você fala de outra conversa.
> - **Respostas do Claude mais rápidas.** Terminam uns 2 segundos antes, às vezes 10.
> - **Conectores ficam conectados.** Uma conexão que cai volta sozinha, e um resultado longo chega inteiro ao agente.
> - **Docker desligado é avisado na hora.** O agente para na primeira tentativa e diz o que fazer, em vez de tentar ferramenta por ferramenta.
> - **Correções.** Uma thread abre na mensagem mais recente e cabe na tela, uma aprovação decidida durante a resposta não se perde, uma hora cheia do calendário cresce em vez de empurrar rotinas, o cargo longo de um agente quebra a linha, e o ditado ficou mais arrumado.
>
> Obrigado ao Dias, ao Alan, ao Cleiton e ao Bruno!

### Added

- **Connectors ready to add.** **Connectors** lists 34 services by category (development, projects and tasks, business and data, design and websites, research, finance), each through its official MCP server: Notion, Sentry, Vercel, Cloudflare, Jira and Confluence, Stripe, PostHog, Canva and more. **Connect** opens the sign-in in the browser right away, the access stays on this computer, and what's already added says so. A search finds a service by name or by what it does. Anything else goes in with **Add custom**, as before. ([#128](https://github.com/eduwxyz/tucano/pull/128))
- **What's new, after an update.** The first time Tucano opens on a new version, a window in the middle of the screen shows what came in, in the app's language, once. Skipping versions shows the ones skipped too, up to three, and **See the full notes** opens the release page. A new install doesn't show it. ([#127](https://github.com/eduwxyz/tucano/pull/127))
- **@mentions are chips** with the agent's color and picture, in the messages and in the field as you type. Thanks [@rjgdias](https://github.com/rjgdias)! ([#109](https://github.com/eduwxyz/tucano/pull/109))

### Changed

- **Answers come in the conversation again, and threads are a choice of each conversation.** Since 0.2.10 every message opened a thread with its answers. Now a channel or a DM answers in the conversation, like a chat, unless its settings say **In threads, one per message**: then each message opens a thread with its answers, as before. The settings open from the conversation's name at its top or from its menu in the sidebar, and hold a channel's name and topic too; a new channel asks where its agents answer. A thread you open by hand, with a message's reply button, works either way, and the threads you already have stay as they are. An answer in the conversation reads the conversation and the message that opened each thread; what was said inside a thread it looks up when it needs it, as it does from another thread. ([#126](https://github.com/eduwxyz/tucano/pull/126))
- **Each thread keeps to itself.** An agent replying in a thread reads that thread only, not the conversation's other threads, so two subjects in parallel no longer mix. When you mention another conversation, it looks the others up with `buscar_threads` and `ler_thread`. A long thread gets a summary of its own, and the memories in it are kept once it grows or goes quiet; the book button in its header shows and edits that summary. ([#120](https://github.com/eduwxyz/tucano/pull/120))

### Fixed

- **A thread opens at its latest message,** like in Slack, instead of at the message that started it: a long thread no longer has to be scrolled all the way down to see where it is. Scrolling up still stays put when a reply comes in. Thanks [@rjgdias](https://github.com/rjgdias)! ([#119](https://github.com/eduwxyz/tucano/pull/119))
- **The thread panel stays inside its bounds,** and a button takes you back to the end of a conversation you scrolled up in. Thanks [@cleitoncsalvagni](https://github.com/cleitoncsalvagni)! ([#107](https://github.com/eduwxyz/tucano/pull/107))
- **An approval decided while the agent is still replying stays decided;** the reply's last save used to put it back to waiting. Thanks [@eialanjones](https://github.com/eialanjones)! ([#122](https://github.com/eduwxyz/tucano/pull/122))
- **Claude replies finish about 2 seconds sooner, at times 10.** After each reply Claude Code made one more model call, a summary of the turn that Tucano never reads, and only then said it was done and exited. That call is now off for the Claude Code that Tucano runs, so a reply ends when its text does, and what waits on it (the next agent in line, a team's report) starts right away. Your own Claude Code in the terminal isn't touched. Thanks [@rjgdias](https://github.com/rjgdias)! ([#108](https://github.com/eduwxyz/tucano/pull/108))
- **Agents see what a connector returns, even when it's long.** A result over Claude Code's own cut (about 50 KB, like the comments of a big merge request) was saved to a file the agent can't read, so it called again and again and answered without the data. Tucano now cuts a result at 40 KB, counted in bytes so accents don't push it over, and tells the agent to ask again with pagination or a filter if it needs the rest. Thanks [@rjgdias](https://github.com/rjgdias)! ([#108](https://github.com/eduwxyz/tucano/pull/108))
- **Connectors stay connected.** A local connector whose process ended (a crash, or one that quits when idle) stayed **Disconnected** for good, and its tools went away from the agents, so nothing ever brought it back; and a remote one whose server forgot an idle session failed every call while still showing **Connected**. Now a connection that drops on its own comes back by itself, after a wait that grows from 2 seconds to 5 minutes, and a call on a forgotten session opens a new one and goes through. A connector that's only reconnecting keeps its tools; one that needs you (a refused token, a sign-in to finish) doesn't, and isn't retried. Thanks [@rjgdias](https://github.com/rjgdias)! ([#114](https://github.com/eduwxyz/tucano/pull/114))
- **An agent stops at once when its computer can't run.** With Docker off, out of reach or not installed, every command and file read failed, and the agent tried tool after tool, spending tokens to find out the same thing. Now the first call that finds Docker down ends the reply, which says what to do (start Docker, join the docker group, install it) and can be tried again. While Docker stays off, the next replies don't get the computer's tools at all: the agent is told it's down and says so in a sentence, answering what it can without it. A Docker that doesn't answer at all counts as down too, like one that's off. Thanks [@rjgdias](https://github.com/rjgdias)! ([#112](https://github.com/eduwxyz/tucano/pull/112))
- **A crowded hour on the routines calendar grows** to fit what's in it, instead of pushing routines into the hours after. Thanks [@eialanjones](https://github.com/eialanjones)! ([#105](https://github.com/eduwxyz/tucano/pull/105))
- **A long agent role wraps** in its card instead of spilling out of it. Thanks [@cleitoncsalvagni](https://github.com/cleitoncsalvagni)! ([#103](https://github.com/eduwxyz/tucano/pull/103))
- **The dictation settings are spaced out,** the advanced part folds, and switches turn on in the app's accent color. Thanks [@b7s](https://github.com/b7s)! ([#124](https://github.com/eduwxyz/tucano/pull/124))

## [0.2.10] - 2026-11-04

> **Em português:**
> - **Threads.** Cada resposta a uma mensagem, e o que ela dispara, fica na thread dela, que abre na lateral. Na conversa aparecem só as mensagens que abriram uma thread, com quem participou, quantas respostas e o que espera por você.
> - **Um "bom dia" chama todo mundo.** Uma mensagem pro grupo chama todos os agentes do canal.
> - **Ditado.** Clique no microfone, fale e clique de novo, e o texto cai no campo pra você revisar. Tudo roda no seu computador, sem internet, e o modelo baixa com um clique.
> - **Canais em grupos.** Os canais podem ser arrastados e organizados em grupos que recolhem.
> - **Caminhos de arquivo viram link** na mensagem de um agente.
> - **Token de conector.** Dá pra trocar o token sem remover o conector.
> - **Erros mais claros.** Dizem o que aconteceu e o que fazer.
> - **Correções.** Os agentes no Gemini passam a ler as configurações do Tucano, o modelo reserva entra no limite de 5 horas do Claude Code, as rotinas mandam a resposta inteira pro Telegram e, no Windows, o Tucano não trava mais a atualização de outros apps.
>
> Obrigado à Rayanne, ao Gabriel, ao Alan, ao Cleiton e ao Kayo!

### Added

- **Threads.** Every answer to a message, and what it sets off (routing notes, questions, approvals, replies between agents), goes in the thread of that message, and you can reply there too. The conversation shows the messages that started a thread, each with a pill: who took part, how many replies, when, what's new and what waits on you. The thread opens on the side, and Esc closes it. An agent reads the conversation's recent messages plus the whole thread it replies in. A question waits in its thread and is answered from inside it, while what you write in the channel stays in the channel. Notifications open the thread, and an answer from Telegram goes back to it. Your existing messages stay in the conversation as they were. ([#101](https://github.com/eduwxyz/tucano/pull/101))
- **A greeting reaches everyone.** A message meant for the whole group, like a "good morning", can call every agent in the channel, past the usual two. ([#101](https://github.com/eduwxyz/tucano/pull/101))
- **Dictation.** Click the microphone in the message field, or press ⌥ Space on a Mac and Ctrl+Space elsewhere, speak, and click again; holding it and letting go works too, and Esc cancels. The audio becomes text on this computer, offline, with [whisper.cpp](https://github.com/ggml-org/whisper.cpp), and the text stays in the field for you to review; it's never sent on its own. `whisper-cli` comes inside the app, and the first click offers a model to download (Recommended, 574 MB, or Light, 190 MB), checked before it's kept. **Settings › General › Dictation** switches or removes the model and hides the microphone, and a whisper you installed yourself still works. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#60](https://github.com/eduwxyz/tucano/pull/60))
- **Reorder and group channels.** Drag a channel, or use **Move up** and **Move down** in its menu, and put channels in groups that fold, like the sidebar's sections. Removing a group never deletes a channel. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#77](https://github.com/eduwxyz/tucano/pull/77))
- **File paths in agents' messages are links,** when the file exists and that agent can reach it: an image or video opens in the app, a folder or PDF in the system, anything else is shown in the file manager, and nothing is run. The app's data, other agents' folders and places like `.ssh` never become links. Off on a server, and on Windows for now. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#61](https://github.com/eduwxyz/tucano/pull/61))
- **Change a connector's token without removing it.** A connector that signs in with a token has a field to save a new one, which reconnects, and a refused token no longer offers a browser sign-in that can't work for it. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#80](https://github.com/eduwxyz/tucano/pull/80), [#99](https://github.com/eduwxyz/tucano/pull/99))

### Changed

- **Errors in plain words.** A failure says what happened and what to do (signed out, plan limit and when it frees up, offline, a missing command, a full disk, a service down), with the raw text folded underneath. Actions that fail show a toast, the app warns when its core stops, confirmations use the app's own dialog, and approvals show tool names as words with a short summary of the arguments. ([#96](https://github.com/eduwxyz/tucano/pull/96))
- **Gemini models come from your Gemini CLI,** read from the installed package, so newer ones show up; the fixed list stays as a fallback. Thanks [@simionatoambrosio](https://github.com/simionatoambrosio)! ([#90](https://github.com/eduwxyz/tucano/pull/90))
- **The wiki keeps knowledge, not a record of the task.** The curator leaves out what an agent did and keeps what changed (a new phone number replaces the old one on its page), and the review flags pages that read like a log and offers to condense them. ([#95](https://github.com/eduwxyz/tucano/pull/95))

### Fixed

- **Agents on Gemini pick up Tucano's settings,** so they reach Tucano's tools and follow the access you gave them. Thanks [@simionatoambrosio](https://github.com/simionatoambrosio)! ([#89](https://github.com/eduwxyz/tucano/pull/89))
- On Windows, Tucano no longer **keeps other Electron apps' `app.asar` open** while listing apps, which made their updates fail (T3 Code, Obsidian, Bruno…). Thanks [@kayotimoteo](https://github.com/kayotimoteo) for the diagnosis! ([#97](https://github.com/eduwxyz/tucano/issues/97), [#98](https://github.com/eduwxyz/tucano/pull/98))
- The **reserve model takes over on Claude Code's 5-hour and weekly limits**; it only knew the general limit message. Thanks [@eialanjones](https://github.com/eialanjones)! ([#88](https://github.com/eduwxyz/tucano/pull/88))
- A **routine's whole reply goes to Telegram**, split between lines into several messages, instead of the 140-character summary; the desktop notification stays short. Thanks [@cleitoncsalvagni](https://github.com/cleitoncsalvagni)! ([#84](https://github.com/eduwxyz/tucano/pull/84))

## [0.2.9] - 2026-11-03

> **Em português:**
> - **Wiki.** O que você e o seu time sabem, em páginas ligadas, que os agentes consultam antes de responder e citam.
> - **Curador.** Lê as conversas e os documentos que você traz (PDF, Word, planilha, link ou anotação) e escreve nas páginas, citando de onde veio. Mudar uma página que já existe espera a sua aprovação, se você quiser.
> - **Mapa e revisão.** A wiki aparece como um mapa que você arrasta, e uma revisão aponta o que não bate, o que ficou velho e o que está repetido.
> - **Obsidian.** A wiki é uma pasta de Markdown que o Obsidian abre, e um cofre que você já tem entra como está, com pastas, links e anexos.
> - **Agentes do OpenBot e do Grok Bot** podem ser trazidos pro Tucano.

### Added

- **A wiki.** What you and the team know, as linked pages, one wiki per workspace and separate from Memory. The pages are a folder of plain Markdown that Obsidian opens as is; Tucano indexes it for search, links and history, and picks up edits made in other apps. Agents read it before answering and cite pages as `[[Title]]`; each agent's page can turn its access off. ([#94](https://github.com/eduwxyz/tucano/pull/94))
  - **A curator** (the memory's model) reads a conversation once it settles, and the files, links and notes you bring in: PDF, Word, spreadsheets, CSV, text and web pages, with the original kept. It writes what lasts into the pages and cites the source. New pages go in right away; a change to a page that exists waits for you, or goes in on its own, as you set. Every change has history and Undo, and one made on a page that changed since can be redone on the newer version. Capture can be turned off for a channel or a DM, and **Keep in the wiki** on a message keeps it on purpose.
  - **A map** of the pages: drag it, zoom it, pull a page and the ones it links to follow. A page opens in a panel over it; links show a preview on hover; ⌘K (Ctrl K) searches.
  - **A review**, by hand or once a week: broken links, names that several pages mention with no page of their own, pages nothing links to, and, read by the model, pages that disagree, facts that got old and duplicates. All of it waits for you as suggestions.
  - **Import an Obsidian vault** as it is: folders, frontmatter (tags, aliases and the rest are kept on edit), links with paths, aliases and headings, and attachments. The vault itself isn't changed. The wiki can also point at a vault in place.
  - The wiki isn't part of a team export.
- **Import agents from OpenBot and Grok Bot.** **Settings › Team & backup › Import from another app…** reads OpenBot's transfer export, and a zip that a Grok Bot agent makes with a skill Tucano gives you (experimental). Agents keep their name, role, instructions, photo, color and skills; they arrive with no connectors, web search off, routines off and memories waiting for your confirmation, and are never added to a channel that already exists. A summary lists what came in, what was left out and why. ([#91](https://github.com/eduwxyz/tucano/pull/91))

## [0.2.8] - 2026-11-03

> **Em português:** os agentes agora também rodam no Cursor CLI, na sua conta do Cursor, com a mesma governança dos outros: só as ferramentas do Tucano, limite de gasto e nada dos seus hooks, plugins ou skills pessoais. Uma imagem do chat abre do tamanho da janela, com zoom, e as setas passam pelas outras imagens da conversa. Cada agente pode ter uma cor própria, uma foto ou um personagem desenhado do Open Bot Avatar, que se mexe e pisca. E cada agente tem o seu limite de rotinas ligadas, em vez de 10 pra todos. Obrigado à Rayanne e ao b7s!

### Added

- **Cursor CLI.** Agents can run on [Cursor CLI](https://cursor.com/cli), on your Cursor account, with the same governance as the other harnesses: Cursor's own file reads, writes and shell stay off, only Tucano's tools load, and spend comes from the usage Cursor reports. Each reply runs with a home folder of its own, so your hooks, plugins, skills and `~/.cursor/mcp.json` servers don't load. Images attached in the chat go along with the message. Each reply adds about 10k tokens of Cursor's own prompt, and the per-reply budget can't pause a Cursor reply midway, since Cursor reports usage only at the end. ([#79](https://github.com/eduwxyz/tucano/pull/79))
- **Images open the size of the window.** Clicking an image in the chat opens it over the whole window: the wheel zooms where the pointer is, dragging moves it, a double click switches between fit and actual size, and the arrow keys go through the conversation's other images. Esc or a click outside closes it. HTML, documents and videos still open in the side panel. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#58](https://github.com/eduwxyz/tucano/pull/58))
- **An agent's own color or picture.** An agent's page has a color picker next to the eight colors, and takes a PNG, JPEG or WebP that replaces the face wherever the agent shows. A picture stays on its computer and isn't part of a team export. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#59](https://github.com/eduwxyz/tucano/pull/59))
- **Drawn avatars.** An agent can also be one of 22 characters from [Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar), in the agent's color, on its page and in onboarding. Large ones move and blink, follow the pointer with their eyes, and look like they're thinking while the agent works. A team export carries the character and the color. ([#76](https://github.com/eduwxyz/tucano/pull/76))
- **A routine limit for each agent.** **Harness and model › Max. enabled routines** sets how many routines an agent can have on at once, 10 by default; it was 10 for every agent. Thanks [@b7s](https://github.com/b7s)! ([#66](https://github.com/eduwxyz/tucano/pull/66))

## [0.2.7] - 2026-11-02

> **Em português:** cada agente pode ter um modelo reserva: quando a assinatura do modelo principal chega no limite, a resposta continua no reserva em vez de parar com erro, e a seguinte já volta pro principal. Dá pra entrar com mais de uma conta do Claude Code e do Codex (a do trabalho e a pessoal, por exemplo), escolher a conta de cada agente e usar uma outra conta como reserva. O Tucano agora também sai pra Mac com Intel. E um botão em Configurações desliga o som das notificações.

### Added

- **A reserve model for each agent.** On an agent's page, **Harness and model › Reserve model**, off by default. When the main model's subscription is out (Claude Code's 5-hour or weekly limit, Codex's usage limit, Gemini's quota or a provider's 429), the reply goes on with the reserve instead of stopping with an error. It moves only when the main model failed before doing anything, so no action runs twice, and only once per reply: the next reply starts on the main model again. The reply's steps show the move. ([#70](https://github.com/eduwxyz/tucano/pull/70))
- **More than one Claude Code or Codex account.** **Settings › Models › Accounts** adds more logins, like a work account beside a personal one, and each agent picks its account on its page. You sign in through the CLI itself, in a terminal; Tucano never sees the credentials. An agent on an account that's signed out says so, instead of falling back to your usual login. The subscription windows shown in the app are still the usual login's. Accounts stay on this computer and aren't part of a team export. ([#71](https://github.com/eduwxyz/tucano/pull/71))
- **The reserve can be another account** of the same harness: when one Claude Code account is out, the agent goes on with the same model on another. Turning the reserve on picks another account of the main harness, when there is one. ([#72](https://github.com/eduwxyz/tucano/pull/72))
- **Intel Macs.** Tucano is released for Intel Macs too (`tucano-mac-x64.dmg`), and the Terminal install picks your chip's build, even in a Terminal running under Rosetta. ([#69](https://github.com/eduwxyz/tucano/pull/69))
- A **Sounds** switch in **Settings › General › Notifications** turns the chirp off; notifications still show. Muting Tucano in the system didn't stop it. ([#67](https://github.com/eduwxyz/tucano/pull/67))

## [0.2.6] - 2026-11-01

> **Em português:** agora dá pra recolher as seções da barra lateral (canais, mensagens diretas e agentes), e uma seção recolhida continua mostrando as não lidas. E uma leva de correções, quase toda da comunidade: o Chrome do agente não perde mais um login recente ao fechar, agentes num modelo do Gemini rodam mesmo no Gemini (antes caíam no Claude), "Tentar de novo" numa rotina lembra o evento que a disparou, links longos não saem mais da conversa, e, nos apps do computador, os rótulos seguem o seu idioma e um texto com "ã" não chega mais pela metade. Obrigado à Rayanne e à Brisa!

### Added

- **Fold the sidebar's sections.** Channels, direct messages and agents each fold from their header. A folded section stays folded after a restart, keeps its **+** button and shows its unread count, and the conversation you're in stays visible in it. Thanks [@BrisaTielly](https://github.com/BrisaTielly)! ([#62](https://github.com/eduwxyz/tucano/pull/62))

### Fixed

- An agent's **Chrome keeps a recent login** when it closes, including one you made by hand after taking the browser over. Tucano now asks Chrome to close and waits for it, instead of killing it before it saved its cookies. A login made right before quitting Tucano can still be lost. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#53](https://github.com/eduwxyz/tucano/pull/53))
- Agents on a **Gemini** model run on Gemini; they fell back to Claude. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#47](https://github.com/eduwxyz/tucano/pull/47))
- Tuca proposes agents on **Gemini** models too, from what your signed-in Gemini CLI lists. ([#50](https://github.com/eduwxyz/tucano/pull/50))
- **Try again** on a routine's reply runs it with what it was asked, the event that triggered it or its scheduled instructions; the agent started without them. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#54](https://github.com/eduwxyz/tucano/pull/54))
- **Long links and words** break inside a message instead of pushing it out of the conversation, and a wide table scrolls by itself. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#48](https://github.com/eduwxyz/tucano/pull/48))
- Typing key by key in an app, a character with no key (such as "ã") no longer **vanishes from the text**: nothing is typed, and the agent is told which characters, so it can write them another way. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#57](https://github.com/eduwxyz/tucano/pull/57))
- The labels of **app actions** follow the language you chose, not the one Tucano started in. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#56](https://github.com/eduwxyz/tucano/pull/56))
- The model Codex ranks first (priority 0) stays at the **top of the list** instead of going to the end. Thanks [@rayanneblima](https://github.com/rayanneblima)! ([#55](https://github.com/eduwxyz/tucano/pull/55))

## [0.2.5] - 2026-11-01

> **Em português:** os agentes agora usam os apps do seu computador, como Notas, Calendário e Spotify, no Mac, no Windows e no Linux. Você escolhe quais apps cada agente usa e se ele só lê ou também mexe. Ele lê a janela pela acessibilidade do sistema e clica e escreve sem mexer no seu mouse, e o que envia, paga, publica, agenda ou apaga espera a sua aprovação. Feito sobre o agent-desktop, open source da Vercel Labs. Obrigado!

### Added

- **Your own apps.** On an agent's **Tools** tab, **Computer apps** gives it apps on your computer, each **read only** or **read and use**, picked from your system's own list, with their icons, open ones first. The agent opens an app, reads its window as a numbered list, and clicks, writes and presses keys in it, without moving your mouse. A click or key that sends, pays, publishes, schedules or deletes, and Return right after writing, asks for your approval, showing what it would confirm; an approval lets that one action through. On macOS (it needs the Accessibility permission), Windows (Start menu and Store apps) and Linux (the application menu, through AT-SPI). It runs on [agent-desktop](https://github.com/vercel-labs/agent-desktop) by Vercel Labs, which Tucano can install for you. ([#31](https://github.com/eduwxyz/tucano/pull/31))

### Fixed

- An approved step no longer shows as **failed** in a reply's steps. ([#31](https://github.com/eduwxyz/tucano/pull/31))

## [0.2.4] - 2026-11-01

> **Em português:** o Codex mostra os modelos que a sua conta tem, os mais novos primeiro (como o GPT-6-Astra), em vez de três fixos. E no Windows o login dos harnesses ficou mais confiável: funciona com acento no nome do usuário (como `C:\Users\Glaúcia`), e um login ou instalação feito no terminal aparece sozinho no Tucano, sem clicar em "Verificar de novo".

### Changed

- **Codex lists your account's models**, newest first and by their names (GPT-6-Astra, GPT-5.6-Sol…), from Codex's own catalog, instead of a fixed three; Tuca proposes agents from the same list. Agents already on a GPT-5.6 model keep it. ([#33](https://github.com/eduwxyz/tucano/pull/33))

### Fixed

- On Windows, **signing in to a harness works from a user folder with accents** (`C:\Users\Glaúcia`); the sign-in console broke on them. ([#34](https://github.com/eduwxyz/tucano/pull/34))
- A sign-in or an install finished in the terminal **shows up by itself**, on any screen; before, outside onboarding, it waited for **Check again**. ([#34](https://github.com/eduwxyz/tucano/pull/34))
- On Windows, the install command to paste uses `npm.cmd`, which PowerShell runs even where scripts are disabled. ([#34](https://github.com/eduwxyz/tucano/pull/34))

## [0.2.3] - 2026-10-31

> **Em português:** o Tucano agora dá pra usar no celular, abrindo o app de um servidor seu pelo navegador. Uma rotina que falha tenta de novo sozinha, duas vezes, antes de desistir. Os canais mostram quando um agente está trabalhando, e uma resposta que chega enquanto você está fora marca o canal como não lido. Você escolhe o modelo do Tuca, e um papel longo não esconde mais o nome do agente na barra lateral. Obrigado ao Gian, ao Andrey e ao Marcelo!

### Added

- **Use Tucano on a phone.** Opened from a phone (Tucano on a server), the sidebar becomes a drawer behind a ☰ button, the view takes the full width and side panels cover the screen; the conversation, agent page, report, routines and onboarding fit a narrow screen, and inputs don't make iOS zoom. The desktop is unchanged. ([#28](https://github.com/eduwxyz/tucano/pull/28))
- **A failed routine tries again**, twice, after 1 and then 5 minutes, before giving up; the reply says when the next try is, and you're notified once, with the final outcome. Only failures are retried (not a reached limit, an approval or a question), and retrying by hand or turning the routine off stops the tries. ([#30](https://github.com/eduwxyz/tucano/pull/30))
- **Choose Tuca's model** on the screen where you talk to Tuca, in onboarding and when building a new agent. Changing it starts a fresh conversation, and the choice is kept for the next ones. Thanks [@anota-ai-andrey](https://github.com/anota-ai-andrey)! ([#23](https://github.com/eduwxyz/tucano/pull/23))
- **Channels show when an agent is working** in them, with the same pulse as DMs. Thanks [@GianCdM](https://github.com/GianCdM)! ([#21](https://github.com/eduwxyz/tucano/pull/21))

### Fixed

- A reply that finishes **while you're away** from a conversation now marks it unread, even if you were watching when it started. Thanks [@GianCdM](https://github.com/GianCdM)! ([#21](https://github.com/eduwxyz/tucano/pull/21))
- A **long agent role** no longer pushes the agent's name out of the sidebar: it's cut with an ellipsis and shows in full on hover. Thanks [@marcelogrcia](https://github.com/marcelogrcia)! ([#29](https://github.com/eduwxyz/tucano/pull/29))

## [0.2.2] - 2026-10-31

> **Em português:** o Tucano agora roda num servidor seu, como uma VPS, e você usa pelo navegador, do computador ou do celular. As rotinas continuam rodando com o seu computador desligado. Os agentes também passam a rodar no Gemini CLI. E instalar um harness ficou mais fácil: um botão **Instalar** abre o terminal já com o comando, e no Windows o Tucano acha o Claude Code mesmo quando o instalador não o pôs no PATH.

### Added

- **Tucano on a server.** `npm run server` runs Tucano without a window on a machine you own, such as a VPS, and serves the app's own screens to a browser on any computer or phone. Routines keep running while your computer sleeps. Every request needs the server's token, and it listens only on the server itself unless you choose otherwise. Secrets are sealed with a key only the server's user can read. Connectors that sign in with OAuth work there: you paste back the address the sign-in page ended on. To take over an agent's browser, you use its live picture in the panel. Agents' screenshots come from the server's Chrome. On a private network such as Tailscale, the pages agents serve open in the preview panel. Setup, how to reach it (an SSH tunnel, Tailscale or a reverse proxy) and a systemd unit are in [docs/server.md](https://github.com/eduwxyz/tucano/blob/main/docs/server.md). Experimental. ([#27](https://github.com/eduwxyz/tucano/pull/27))
- **Gemini CLI** as a harness: agents run on Google's Gemini models through the Gemini CLI you're signed in to. ([#25](https://github.com/eduwxyz/tucano/pull/25))
- An **Install** button on every harness that isn't installed. It opens a terminal running the harness's own installer: PowerShell on Windows, Terminal on a Mac, your desktop's terminal on Linux. Tucano picks the harness up once it lands. A harness that needs Node.js points you to it first. ([#26](https://github.com/eduwxyz/tucano/pull/26))

### Fixed

- On Windows, **Claude Code shows as installed** even when its installer couldn't add `~/.local/bin` to PATH. Tucano also looks for CLIs where their installers put them (`~/.local/bin`, and npm's global folder on Windows), including a CLI installed while the app is open. ([#24](https://github.com/eduwxyz/tucano/pull/24))

## [0.2.1] - 2026-10-31

> **Em português:** uma versão de correções e acabamentos, quase toda da comunidade. Campos de número que você pode apagar e digitar por cima (antes um `30` virava `530`), rascunho de mensagem que não se perde ao trocar de canal, botão de copiar nos blocos de código, `@menção` dentro de código que não chama mais o agente, suporte ao terminal Ghostty no Linux, e links de mensagem que abrem no seu navegador em vez de cobrir o app. Obrigado ao Gian e ao Fernando!

### Added

- A **copy button** on code blocks in a message, and mentions are no longer bolded inside code (the box shows and copies the real text). Thanks [@GianCdM](https://github.com/GianCdM)! ([#15](https://github.com/eduwxyz/tucano/pull/15))
- A message you were typing is **kept as a draft** when you leave a conversation and comes back when you return. Thanks [@GianCdM](https://github.com/GianCdM)! ([#11](https://github.com/eduwxyz/tucano/pull/11))
- **Ghostty** joins the Linux terminals Sign in can open, with a validation guide for Arch Linux and CachyOS on Niri. Thanks [@nandomoreirame](https://github.com/nandomoreirame)! ([#17](https://github.com/eduwxyz/tucano/pull/17))
- Handing an agent's browser back (**Hand back**, or closing the window) resumes a question it was waiting on, instead of leaving it idle. Thanks [@GianCdM](https://github.com/GianCdM)! ([#18](https://github.com/eduwxyz/tucano/pull/18))

### Fixed

- A link in a message now opens in your **real browser**; clicking one no longer navigates the whole app to the site with no way back. Thanks [@GianCdM](https://github.com/GianCdM)! ([#19](https://github.com/eduwxyz/tucano/pull/19))
- The **number fields** (an agent's monthly limit, the default limit, the ceiling per reply, the stalled-after minutes) can be cleared and typed over; emptying one no longer put `0` back and saved the wrong value. Thanks [@GianCdM](https://github.com/GianCdM)! ([#10](https://github.com/eduwxyz/tucano/pull/10))
- An `@handle` written **inside code** in a reply no longer calls that agent (a prompt an agent quotes could make another answer). Thanks [@GianCdM](https://github.com/GianCdM)! ([#16](https://github.com/eduwxyz/tucano/pull/16))
- An **archived agent** no longer shows up in a channel's agents, count or `@` list, matching what the core already does; it still comes back where it was when you unarchive it. Thanks [@GianCdM](https://github.com/GianCdM)! ([#13](https://github.com/eduwxyz/tucano/pull/13))
- The **harness** an agent runs on shows on its page even when only one harness is in use. Thanks [@GianCdM](https://github.com/GianCdM)! ([#12](https://github.com/eduwxyz/tucano/pull/12))
- Skills installed by the skills CLI (`npx skills`), whose folder is a symlink, now show up on the Skills page. Thanks [@GianCdM](https://github.com/GianCdM)! ([#14](https://github.com/eduwxyz/tucano/pull/14))

## [0.2.0] - 2026-10-30

> **Em português:** o Tucano agora roda no Linux e no Windows. No Linux, em x64 e ARM64: `.deb` pro Ubuntu e o Debian, AppImage pras outras distribuições. No Windows 10 e 11, um comando no PowerShell instala sem pedir administrador e sem aviso do SmartScreen. Nos dois, ele se atualiza sozinho como no Mac, e ao fechar a janela fica na bandeja do sistema, com as rotinas rodando. O app passa a dizer "seu computador" em vez de "Mac". Obrigado ao Eduardo Souza pelo suporte ao Windows!

### Added

- **Linux.** A `.deb` (Ubuntu, Debian and their family) and an AppImage (other distributions), for x64 and ARM64, that update themselves like the Mac app. `install.sh` installs on Linux too. On Linux, Sign in opens your desktop's terminal, closing the window keeps Tucano in the tray so routines go on, Open at login works, passwords go to the system keyring (GNOME Keyring or KWallet, never stored without one), Docker computers give the files they write back to you, and the agents' browser uses Google Chrome or Chromium. ([#5](https://github.com/eduwxyz/tucano/pull/5), [#6](https://github.com/eduwxyz/tucano/pull/6))
- **Windows 10 and 11** (x64). In PowerShell, `irm https://github.com/eduwxyz/tucano/releases/latest/download/install.ps1 | iex` installs Tucano for your user, with no admin rights and no SmartScreen warning, and opens it; the installer is also in each release (it isn't code-signed). It updates itself like the Mac app. Harnesses installed with npm work, agents' commands on your PC run in Git Bash, Sign in opens a console, and closing the window keeps Tucano in the tray, by the clock. Thanks [@edusouza](https://github.com/edusouza)! ([#7](https://github.com/eduwxyz/tucano/pull/7), [#9](https://github.com/eduwxyz/tucano/pull/9))
- Tests run on macOS, Linux and Windows for every pull request. ([#4](https://github.com/eduwxyz/tucano/pull/4), [#9](https://github.com/eduwxyz/tucano/pull/9))

### Changed

- The app says "this computer" and "your computer" instead of the Mac, on every system. Agents are told their real system (macOS, Linux or Windows) and how things install there.
- A new install no longer touches the system's vault when it first opens: the GitHub proxy key is made when you connect GitHub.

## [0.1.2] - 2026-10-28

> **Em português:** o Tucano agora se atualiza sozinho. Esta é a última vez que você baixa uma versão nova à mão: daqui pra frente, ela chega em segundo plano e aparece **Reiniciar** na barra lateral. Também passa a rodar agentes no OpenCode 2 e a achar as skills que plugins do Claude Code declaram fora da pasta `skills/`. Obrigado ao Gian e ao Paulo pelas primeiras contribuições!

### Added

- **Updates itself.** Tucano looks for a new version on GitHub, downloads it in the background and shows **Restart** at the foot of the sidebar when it's ready. If you don't restart, it goes in the next time you quit. Restarting while an agent is working asks first. **Settings › General › Updates** shows your version and has **Check for updates**. This is the last update you install by hand. ([#3](https://github.com/eduwxyz/tucano/pull/3))
- **OpenCode 2.** The OpenCode harness now runs OpenCode 1 and 2, picked by the installed version, so upgrading OpenCode keeps your agents running. On OpenCode 2, agents use your own logins and your company gateway (in either config shape), see Tucano's tools, and count their tokens against their limits. Their sessions don't show up in your OpenCode history. Thanks [@paulo-oliveira-ifood](https://github.com/paulo-oliveira-ifood)! ([#2](https://github.com/eduwxyz/tucano/pull/2))
- **Plugin skills declared in the manifest.** Skills that a Claude Code plugin declares in `.claude-plugin/plugin.json` (`"skills": ["./"]`, as `blader/humanizer` does) now show up on the Skills page, alongside the plugin's `skills/` folder. Thanks [@GianCdM](https://github.com/GianCdM)! ([#1](https://github.com/eduwxyz/tucano/pull/1))

### Changed

- In the setup, harnesses that can't run yet (not installed, or not signed in) start unchecked. ([#2](https://github.com/eduwxyz/tucano/pull/2))

## [0.1.1] - 2026-10-28

> **Em português:** agora assinado e notarizado pela Apple. Baixe o .dmg e abra, sem aviso do macOS.

### Changed

- **Signed and notarized by Apple.** The .dmg opens with no macOS warning, and there's nothing to allow in System Settings.
- Updating from 0.1.0, macOS asks once more for the Keychain, since the signature changed. Click **Always Allow**.

## [0.1.0] - 2026-10-28

> **Em português:** a primeira versão pública. Um time de agentes de IA no seu Mac, que conversa em canais, usa as ferramentas da empresa e pede a sua aprovação antes de mexer no mundo real.

### Added

- First public release: a team of AI agents on your Mac that works in channels, like a work chat.
- Agents run on the Claude Code, Codex, OpenCode or Pi you already have, on your own subscription or your company's gateway.
- Each agent sees only the tools it was given (GitLab, Jira, Slack, Datadog, any MCP server), and anything sensitive waits for your approval of the exact call.
- Receipts and a monthly token limit per agent, reviewed memory, skills, routines on a calendar, and a computer and browser of its own for each agent.
- The app in Portuguese and English.

[0.2.29]: https://github.com/eduwxyz/tucano/compare/v0.2.28...v0.2.29
[0.2.28]: https://github.com/eduwxyz/tucano/compare/v0.2.27...v0.2.28
[0.2.27]: https://github.com/eduwxyz/tucano/compare/v0.2.26...v0.2.27
[0.2.26]: https://github.com/eduwxyz/tucano/compare/v0.2.25...v0.2.26
[0.2.25]: https://github.com/eduwxyz/tucano/compare/v0.2.24...v0.2.25
[0.2.24]: https://github.com/eduwxyz/tucano/compare/v0.2.23...v0.2.24
[0.2.23]: https://github.com/eduwxyz/tucano/compare/v0.2.22...v0.2.23
[0.2.22]: https://github.com/eduwxyz/tucano/compare/v0.2.21...v0.2.22
[0.2.21]: https://github.com/eduwxyz/tucano/compare/v0.2.20...v0.2.21
[0.2.20]: https://github.com/eduwxyz/tucano/compare/v0.2.19...v0.2.20
[0.2.19]: https://github.com/eduwxyz/tucano/compare/v0.2.18...v0.2.19
[0.2.18]: https://github.com/eduwxyz/tucano/compare/v0.2.17...v0.2.18
[0.2.17]: https://github.com/eduwxyz/tucano/compare/v0.2.16...v0.2.17
[0.2.16]: https://github.com/eduwxyz/tucano/compare/v0.2.15...v0.2.16
[0.2.15]: https://github.com/eduwxyz/tucano/compare/v0.2.14...v0.2.15
[0.2.14]: https://github.com/eduwxyz/tucano/compare/v0.2.13...v0.2.14
[0.2.13]: https://github.com/eduwxyz/tucano/compare/v0.2.12...v0.2.13
[0.2.12]: https://github.com/eduwxyz/tucano/compare/v0.2.11...v0.2.12
[0.2.11]: https://github.com/eduwxyz/tucano/compare/v0.2.10...v0.2.11
[0.2.10]: https://github.com/eduwxyz/tucano/compare/v0.2.9...v0.2.10
[0.2.9]: https://github.com/eduwxyz/tucano/compare/v0.2.8...v0.2.9
[0.2.8]: https://github.com/eduwxyz/tucano/compare/v0.2.7...v0.2.8
[0.2.7]: https://github.com/eduwxyz/tucano/compare/v0.2.6...v0.2.7
[0.2.6]: https://github.com/eduwxyz/tucano/compare/v0.2.5...v0.2.6
[0.2.5]: https://github.com/eduwxyz/tucano/compare/v0.2.4...v0.2.5
[0.2.4]: https://github.com/eduwxyz/tucano/compare/v0.2.3...v0.2.4
[0.2.3]: https://github.com/eduwxyz/tucano/compare/v0.2.2...v0.2.3
[0.2.2]: https://github.com/eduwxyz/tucano/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/eduwxyz/tucano/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/eduwxyz/tucano/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/eduwxyz/tucano/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/eduwxyz/tucano/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/eduwxyz/tucano/releases/tag/v0.1.0
