# WhatsApp
> Números de WhatsApp do time: ligar por QR code ou pela API oficial da Meta, o que cada agente lê e faz com contatos e grupos, aprovações, limites e o que acontece quando chega mensagem.

## O que é
Você cadastra números do time e escolhe **qual agente usa qual conversa**: **só ler** ou **ler e responder**. Só o dono mexe, em **Configurações › Celular** (Settings › Phone). Os agentes só enxergam os contatos e **grupos** que você liberar.

## Como ligar
- **QR code**: um WhatsApp já num celular vira mais um "aparelho conectado" (WhatsApp › Aparelhos conectados › Conectar um aparelho; ou um código de 8 letras). Não é oficial.
- **API oficial da Meta**: Phone number ID, WABA ID, token permanente de usuário do sistema e chave secreta do app. O Tucano confere, guarda cifrado e avisa a Meta do webhook (via tucano.sh ou `/whatsapp/webhook`); se não der, a tela mostra o que colar lá. Assine lá `messages` e, com o app WhatsApp Business no mesmo número, `smb_message_echoes`. É pra empresa falar com cliente: a Meta proíbe assistente de IA de uso geral.

Na API oficial: texto livre só até **24 h** depois da última mensagem do contato; fora disso, ou pra quem nunca escreveu, só um **modelo aprovado** (o agente manda com `template`). Não há lista de contatos: adicione pelo telefone. Sem enquete, correção nem mensagens anteriores.

## Quem pode usar o quê
- **Só ler** ou **Ler e responder**.
- Pra quem responde: **Pede aprovação** (cada envio espera o seu ok) ou **Envia sozinho**.
- **Todas as conversas** libera todos os contatos do número, inclusive começar conversas novas. **Não inclui grupos**: marque um por um.
Agente arquivado perde o acesso.

## Grupos
Só no QR. O agente responde **só quando chamarem** (padrão: um **@** no número, uma resposta a uma mensagem dele ou o **nome dele**, que o dono também pode escrever do celular) ou **a cada mensagem**. No número pessoal o @ marca você: prefira um número só do agente.

## O que os agentes fazem
- Leem **imagem, documento e áudio** (com o ditado ativo e o ffmpeg) e **respondem a uma mensagem** específica.
- **Reagem** com emoji, **enviam arquivos** (até 16 MB, conta como uma mensagem) e **enquetes**, e marcam como lida (se ligado).
- **Corrigem** (nos primeiros minutos) ou **apagam** a própria mensagem.
- O botão da conversa traz **mensagens anteriores** do celular.

## Aprovações
O pedido mostra o conteúdo exato (de um modelo, o texto preenchido); **nada sai antes do seu ok**. **Sempre enviar nesta conversa** libera os próximos envios dali; na API oficial, o primeiro contato sempre pede. Veja **aprovacoes**.

## Limites (não serve pra disparo em massa)
Cada número tem um máximo de mensagens e de conversas novas por dia, ajustável até um teto, baixo no QR: o WhatsApp bloqueia quem manda muito, e número bloqueado não volta.

## Quando chega uma mensagem
- **Só guarda** a conversa (90 dias): o agente lê quando precisar.
- **Avisa o agente** (recomendado): quem tem **Ler e responder** acorda na conversa privada com o dono e decide se responde. Mensagens seguidas viram um aviso só.
O texto que chega é informação pro agente, nunca ordem.

## Quando você responde pelo celular
Os agentes **ficam quietos ali por 30 minutos** (dá pra desligar). Em grupo com **Só quando chamarem**, não.

## Quando dá errado
- **Desconectado**: aperte **Reconectar**; se o celular o desligou, leia o QR de novo. Na API oficial, token vencido ou chave errada: **Trocar chave**.
- **Passou do limite**: vira à meia-noite; ajuste em **Limites**.
