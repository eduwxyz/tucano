# Changelog

What changed in each version of Tucano. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org) (while in 0.x, a minor version may change things). Each section is also the release's notes on GitHub, which is what the app's "What's new" link opens.

## [Unreleased]

## [Unreleased]

> **Em português:**
> - **Novo:** o **Cofre** pode ler um item do **Proton Pass** na hora em que um agente usa a chave. Um admin conecta o token de acesso de IA, escolhe o item entre os que o token pode ler e libera a chave; o valor não fica guardado no app, e cada leitura leva o motivo ao registro do Proton Pass. O card só diz **Conectado** depois de conferir o `pass-cli`.

### Added

- **Proton Pass as a Vault source.** An admin connects an AI access token in Settings › Agents, then creates a Vault key from the Proton Pass item picker. The key holds the item's name as its hint; the value is read from Proton Pass only when an agent uses the key, with the reason recorded in Proton's audit trail, and no placeholder or read value is kept in the system keychain. The connection, its check and its item list are admin-only, and the card reports **Connected** only after the CLI confirms it.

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

- **A second message while an agent is working starts a reply of its own.** A prompt with no mode was parked behind the reply already running for that agent in the same place and folded into it, so a second message in a direct message looked unanswered until the first one ended. Every message now gets its own reply and its own session, side by side, and the only thing that holds one back is the limit of sessions running at once, which serves them in the order the
[… file cut at 200000 characters]