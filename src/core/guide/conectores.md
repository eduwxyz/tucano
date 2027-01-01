# Conectores
> Ligar o Tucano às suas ferramentas (Linear, GitHub, Notion…) por MCP: a loja, os personalizados, login, de quem é a conta, classes e erros.

Um conector é um servidor MCP: dá aos agentes ferramentas de um serviço (ler issues, mandar mensagem). Cada um só usa o que você liberou pra ele.

## Adicionar pela loja
1. Abra **Conectores** (Connectors) na barra lateral e busque o serviço, ou escolha um tipo.
2. **Conectar**: o login abre no navegador. Alguns pedem antes um endereço ou um token; outros rodam no seu computador (com Node.js ou uv).
3. **Quem vai usar?**: marque os agentes. Os outros não veem nada dessa conta.

Um agente que precisa de um serviço que falta deixa um card na conversa: **Conectar** ali libera só pra ele.

**N conectados**, no alto, mostra o que cada agente usa. Pra mudar: **Quem usa**, na página do serviço.

## GitHub, Google, Slack, Microsoft e Composio
O GitHub entra com um código (**Entrar com GitHub**) e vale nos repositórios onde você instalar o app Tucano Agents. Google e Slack pedem um app seu: veja **google** e **slack**. Outlook e Teams: **microsoft**. Centenas de apps de uma vez: **composio**.

## Do time ou de cada pessoa
Com mais pessoas (veja **time**), um admin escolhe no conector **De quem é a conta**:
- **Do time**: uma conta só, conectada por um admin, usada pra qualquer pessoa e nos canais.
- **De cada pessoa**: cada um conecta a sua (**Conectar a minha**, ou no card em que o agente pede). O agente usa a de quem pediu, só na DM dessa pessoa. Admins veem quem conectou, nunca a conta.

No primeiro convite, e-mail, agenda e documentos viram de cada pessoa, e o dono fica com a conta que tinha. Ação sensível na conta de alguém só ela aprova. Num canal valem só os do time: o que depende da conta de quem pediu segue na DM dela. Remover alguém apaga as contas dela.

## Personalizado
No fim da lista, **Conector personalizado** (Custom connector) › **Criar**, pra qualquer servidor MCP:
- **Remoto (URL)**: o **URL do servidor MCP** e a **Autenticação**: **OAuth** (abre o navegador), **Token** (no cabeçalho Authorization: Bearer) ou **Nenhuma**.
- **Local (comando)**: **Comando**, **Argumentos** e **Variáveis de ambiente** (uma por linha, NOME=valor). Roda no seu computador, como você: só comandos em que você confia.

Pra mudar depois, **Mais ajustes** › **Editar** na página dele: um valor guardado só muda se você digitar por cima.

**Trazer do computador** traz os servidores dos seus harnesses.

Credenciais ficam cifradas no cofre deste computador. Um token ou uma variável pode ser uma referência do 1Password (`op://Cofre/Item/campo`), lida a cada conexão. Pra trocar um token, **Token (substitui o atual)**.

## As ferramentas de um conector
**O que pode fazer**, na página dele, tem três linhas: **Ler**, **Criar e editar** e **Enviar, apagar e afins**. Cada uma vale pra todas as suas: **Faz sozinho** ou **Bloqueado**; as últimas, **Conforme o agente** (a **autonomia** dele) ou **Sempre pede seu OK**. Abrindo a linha, cada ferramenta tem **Classe** (**leitura**, **escrita**, **sensível**) e **Alto risco**. Novas entram desligadas.

Cada agente tem **Sem acesso**, **Ler** ou **Ler e escrever**.

## Estados
**conectado**, **conectando…**, **precisa autorizar**, **não conectou** ou **desconectado**.

## Quando dá errado
- **precisa autorizar**: **Autorizar no navegador** e entre de novo (um OAuth renova sozinho, até o servidor recusar).
- **não conectou**: **Conectar de novo**, ou confira endereço e login. Proxy ou antivírus: veja **rede**.
- Ferramenta sumida: veja se está ligada, e o nível do agente; **Atualizar ferramentas**.
- **Remover** tira o acesso de todos os agentes.
