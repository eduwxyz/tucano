# Conectores
> Ligar o Tucano às suas ferramentas (Linear, GitHub, Notion…) por MCP: a loja, os personalizados, login, de quem é a conta, classes e erros.

Um conector é um servidor MCP: dá aos agentes ferramentas de um serviço (ler issues, mandar mensagem). Os agentes só usam o que você liberou na página de cada um.

## Adicionar pela loja
1. Abra **Conectores** (Connectors) na barra lateral.
2. Busque o serviço (**Buscar conectores**) ou escolha pela categoria.
3. **Conectar**: o login abre no navegador. O acesso fica neste computador. Alguns pedem antes um endereço ou um token; alguns rodam no seu computador (precisam do Node.js ou do uv).
4. Dê acesso aos agentes: na página de cada um, **Ferramentas** › **Ferramentas e acesso**.

## GitHub, Google, Slack, Microsoft e Composio
O GitHub entra com um código (**Entrar com GitHub**) e vale nos repositórios onde você instalar o app Tucano Agents. Google e Slack pedem um app seu: veja **google** e **slack**. Outlook e Teams entram com um código do agente: veja **microsoft**. A Composio liga centenas de apps sem configurar nada, mas seus dados passam por ela: veja **composio**.

## Do time ou de cada pessoa
Com mais pessoas (veja **time**), um admin escolhe no conector **De quem é a conta**:
- **Do time**: uma conta só, conectada por um admin, usada pra qualquer pessoa e nos canais.
- **De cada pessoa**: cada um conecta a sua (**Conectar a minha**, ou no card em que o agente pede). O agente usa a de quem pediu, só na DM dessa pessoa. Admins veem quem conectou, nunca a conta.

No primeiro convite, e-mail, agenda e documentos viram de cada pessoa, e o dono fica com a conta que tinha. Ação sensível na conta de alguém só ela aprova, sem **sempre permitir**. Num canal valem só os do time: o que depende da conta de quem pediu segue na DM com essa pessoa. Ao remover alguém, as contas dela são apagadas na hora.

## Personalizado
**Adicionar personalizado** (Add custom) pra qualquer servidor MCP:
- **Remoto (URL)**: o **URL do servidor MCP** e a **Autenticação**: **OAuth** (abre o navegador), **Token** (no cabeçalho Authorization: Bearer) ou **Nenhuma**.
- **Local (comando)**: **Comando**, **Argumentos** e **Variáveis de ambiente** (uma por linha, NOME=valor). Roda no seu computador, como você: só comandos em que você confia.

Pra mudar depois, **Configurações** › **Editar** no conector: os agentes mantêm o acesso, e um valor guardado só muda se você digitar por cima.

**Importar MCP** traz os servidores dos seus harnesses, um ou todos.

Credenciais ficam cifradas no cofre do sistema. Um token ou uma variável pode ser uma referência do 1Password (`op://Cofre/Item/campo`), lida a cada conexão. Pra trocar um token, **Token (substitui o atual)**.

## As ferramentas de um conector
Na página do conector, cada ferramenta tem uma **Classe**: **leitura**, **escrita** ou **sensível** (enviar a outras pessoas e apagar, por padrão), e pode ser marcada **Alto risco** ou desligada. Ferramentas novas entram desligadas. Sensíveis pedem aprovação (veja **aprovacoes**).

Nos agentes, o nível por conector é **Sem acesso**, **Ler** (só as de leitura) ou **Ler e escrever**.

## Estados
**conectado**, **conectando…**, **precisa autorizar**, **não conectou** ou **desconectado**. Uma falha mostra o motivo no passo.

## Quando dá errado
- **precisa autorizar**: **Autorizar no navegador** e entre de novo (um OAuth renova sozinho, até o servidor recusar).
- **não conectou**: **Conectar de novo**, ou confira endereço e login. Rede de empresa, proxy ou antivírus: veja **rede**.
- Ferramenta sumida: confira se está ligada no conector e o nível do agente; **Atualizar ferramentas**.
- **Remover** tira o acesso de todos os agentes.
