# Conectores
> Ligar o Tucano às suas ferramentas (Linear, GitHub, Notion…) por MCP: a loja, os personalizados, login, classes de ferramenta e erros.

Um conector é um servidor MCP: ele dá aos agentes ferramentas de um serviço (ler issues, mandar mensagem, consultar um banco). Os agentes só usam um conector que você liberou na página de cada um, e só no nível que você escolheu.

## Adicionar pela loja
1. Abra **Conectores** (Connectors) na barra lateral.
2. Busque o serviço (**Buscar conectores**) ou escolha pela categoria.
3. **Conectar**: o login abre no navegador. O acesso fica neste computador. Alguns perguntam antes o endereço da sua instância ou um token (GitHub, Dynatrace, Snowflake, Metabase), e o Azure DevOps e o AWS CloudWatch rodam o servidor oficial no seu computador (precisam do Node.js ou do uv).
4. Dê acesso aos agentes: na página de cada um, **Ferramentas** › **Ferramentas e acesso**.

## ElevenLabs
Dá aos agentes voz (texto em fala), transcrição, música, efeitos e os agentes de voz da sua conta.
- **Só conecta pelo Tucano que roda num servidor** (veja **servidor**). No app do computador ela aparece como **não conectou**.
- Gerar gasta créditos da sua conta da ElevenLabs, como no site dela.
- O áudio volta como um link que expira em umas 2 horas: peça de novo ao agente se o link venceu.
- Mudar um agente de voz publica na hora.
- Conta na Europa, Índia ou Singapura: **Adicionar personalizado** com o endereço da sua região (`https://api.eu.residency.elevenlabs.io/v1/mcp`, `https://api.in.residency.elevenlabs.io/v1/mcp` ou `https://api.sg.residency.elevenlabs.io/v1/mcp`) e autenticação **OAuth**.

## Google, Slack e Microsoft
O Google pede um app seu no Google Cloud, criado uma vez: veja **google**. O Slack também, interno do seu workspace: veja **slack**. Outlook e Teams entram com um código do agente: veja **microsoft**.

## Composio
A Composio liga centenas de apps sem configurar nada, mas seus dados passam por ela, e o acesso às suas contas fica com ela: veja **composio**.

## Personalizado
**Adicionar personalizado** (Add custom) pra qualquer servidor MCP, inclusive os internos da empresa:
- **Remoto (URL)**: o **URL do servidor MCP** e a **Autenticação**: **OAuth** (abre o navegador pra autorizar), **Token** (vai no cabeçalho Authorization: Bearer) ou **Nenhuma**.
- **Local (comando)**: **Comando**, **Argumentos** e **Variáveis de ambiente** (uma por linha, NOME=valor). Roda um processo no seu computador com o seu usuário: só adicione comandos em que você confia.

Os servidores MCP já configurados no Claude Code, no Codex e nos outros aparecem numa lista própria: **Adicionar** traz cada um, com as permissões daqui.

Credenciais ficam cifradas no cofre do sistema e nunca aparecem de novo. No lugar de um token ou de uma variável, dá pra pôr uma referência do 1Password (`op://Cofre/Item/campo`): o Tucano guarda só a referência e lê o valor com o 1Password CLI a cada conexão. Pra trocar um token, **Token (substitui o atual)**.

## As ferramentas de um conector
Na página do conector, cada ferramenta tem uma **Classe**: **leitura**, **escrita** ou **sensível** (mandar algo pra outras pessoas e apagar são sensíveis por padrão; a classe que você escolhe fica), e pode ser marcada como **Alto risco** ou desligada. Ferramentas novas que o servidor publicar depois entram desligadas até você revisar. Sensíveis sempre pedem aprovação (veja **aprovacoes**). **Quem usa:** mostra os agentes com acesso.

Nos agentes, o nível por conector é **Sem acesso**, **Ler** (só as de leitura) ou **Ler e escrever**.

## Estados
**conectado**, **conectando…**, **precisa autorizar**, **não conectou** ou **desconectado**. Uma falha numa resposta mostra o motivo em vermelho no passo, e o agente o recebe também.

## Quando dá errado
- **precisa autorizar**: **Autorizar no navegador** e entre de novo. Um conector OAuth renova sozinho entre aberturas do app; se o servidor recusar a renovação, ele pede login de novo.
- **não conectou**: **Conectar de novo**. Se continuar, confira o endereço e o login. Rede de empresa, proxy ou antivírus: veja **rede**.
- O pedido de autorização expirou: feche e clique em **Conectar** de novo.
- Google, Slack ou Microsoft que não conecta: veja a página de cada um.
- Ferramenta que não aparece: confira se está ligada na página do conector e o nível do agente; **Atualizar ferramentas**.
- **Remover** tira o acesso de todos os agentes; pra voltar, adicione de novo.
