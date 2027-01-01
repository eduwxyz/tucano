# Google: Gmail, Calendar, Drive, Docs e Sheets
> Conectar os serviços do Google: o app que a pessoa cria no Google Cloud uma vez, os 6 passos (com a inscrição no Developer Preview), o aviso de app não verificado e o que conferir quando o Google recusa.

O Google só deixa entrar apps cadastrados nele, então a pessoa cria o seu uma vez, no Google Cloud, e os cinco entram com ele. O primeiro **Conectar** num deles abre **Seu app do Google** com os passos:
1. Criar um projeto no Google Cloud.
2. Ativar as APIs (um link ativa as dez: a de cada serviço e a MCP de cada um).
3. Inscrever o projeto no **Google Workspace Developer Preview Program** (developers.google.com/workspace/preview): os servidores MCP do Google só atendem projetos inscritos. O formulário pede o número do projeto. A aprovação costuma levar uns dias; até lá os conectores do Google falham.
4. Configurar a tela de login (Google Auth Platform › Começar): nome do app, e-mail, Público-alvo **Externo** (ou **Interno** numa conta Google Workspace de empresa), e o próprio e-mail em **Usuários de teste**.
5. Criar o cliente, com **Usar este cliente para um agente com IA** marcado (sem isso o Google recusa). Tipo: no computador, **App para computador**; num servidor https (o Pro), **Aplicativo da Web**, com `https://<endereço do Tucano>/oauth/callback` em **URIs de redirecionamento autorizados**.
6. Colar o **ID do cliente** e a **chave secreta do cliente** e clicar em **Salvar e conectar**.

Depois os outros quatro são um clique. Pra trocar de app: **Seu app do Google**, ao lado do título Google na loja; trocar desconecta os do Google, que pedem login de novo.

Com o app **em teste**, o Google pede login de novo a cada 7 dias. Pra parar: em Público-alvo, **Publicar app**; no aviso "O Google não verificou este app", clique em **Avançado** e continue: o app é da própria pessoa.

Prefere não criar o app? A Composio conecta o Google sem isso, mas seus dados passam pelos servidores dela: veja **composio**.

O Gmail busca, lê, rascunha e põe marcadores, mas não envia nem apaga de vez. O Drive lê tudo e só escreve nos arquivos que criou ou abriu.

## Quando dá errado
- "...enrolled in the Google Workspace Developer Preview Program": falta o passo 3. Enquanto a aprovação não vem, a Composio conecta sem ele (veja **composio**).
- **Falta o seu app do Google**: clique em **Conectar** num deles e siga os passos.
- **Precisa autorizar**: o Google só pede login numa chamada. Clique em **Autorizar**; **Conectar de novo** não abre o navegador.
- "Falta autorizar o Gmail": o login acabou (com o app em teste, toda semana, até publicar). Clique em **Autorizar**.
- "Recusou o login, mesmo renovado": clique em **Autorizar** pra entrar de novo. Se continuar, confira **Usuários de teste** e o cliente (passo 5).
- "Falta permissão no login": alguma caixa ficou desmarcada na tela do Google. **Autorize** de novo e marque todas.
- "Uma API não está ativada" (SERVICE_DISABLED): ative a API citada no mesmo projeto do cliente e espere uns minutos. Autorizar não resolve.
- Erro na página de login do Google: "access_denied" é e-mail fora de **Usuários de teste**; "org_internal", app **Interno** com conta de fora; "redirect_uri_mismatch", cliente do tipo errado ou sem o endereço deste Tucano (passo 5), também quando o servidor muda de endereço; "invalid_client", ID ou chave errados (troque em **Seu app do Google**).
- Num servidor, o login termina numa página 127.0.0.1 que não abre: normal com **App para computador**. Copie o endereço e cole no Tucano.
