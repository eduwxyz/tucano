# WhatsApp
> Números de WhatsApp do time: ligar por QR code ou pela API oficial da Meta, o que cada agente lê e faz nas conversas com contatos, aprovações, limites e o que acontece quando chega uma mensagem.

## O que é
Você cadastra números do time e escolhe **qual agente usa qual conversa**: **só ler** ou **ler e responder**. Só o dono mexe, em **Configurações › Celular** (Settings › Phone).

Os agentes só enxergam conversas **com contatos**. **Grupos ficam de fora**: não são guardados nem acordam agente.

## Como ligar
- **QR code**: um WhatsApp que já está num celular vira mais um "aparelho conectado" (WhatsApp › Aparelhos conectados › Conectar um aparelho; ou um código de 8 letras). Não é oficial: por isso os limites são baixos.
- **API oficial da Meta**: Phone number ID, WABA ID, token permanente de usuário do sistema e chave secreta do app. O Tucano confere com a Meta, guarda cifrado e avisa a Meta do webhook (via tucano.sh ou `/whatsapp/webhook`); se não der, a tela mostra o que colar na Meta. Assine lá `messages` e, com o app WhatsApp Business no mesmo número, `smb_message_echoes`. É pra empresa falar com cliente: a Meta proíbe assistente de IA de uso geral.

Na API oficial: texto livre só até **24 h** depois da última mensagem do contato; fora disso, ou pra quem nunca escreveu, só um **modelo aprovado** (o agente manda com `template`). Não há lista de contatos: adicione pelo telefone. Sem enquete, correção nem mensagens anteriores.

## Quem pode usar o quê
No card **Quem pode usar**:
- **Só ler** ou **Ler e responder**.
- Pra quem responde: **Pede aprovação** (cada envio espera o seu ok) ou **Envia sozinho**.
- **Todas as conversas** libera todos os contatos do número, inclusive começar conversas novas. Use com cuidado.
Agente arquivado perde o acesso.

## O que os agentes fazem
- Leem **imagem, documento e áudio** (com o ditado ativo e o ffmpeg) e **respondem a uma mensagem** específica.
- **Reagem** com emoji, **enviam arquivos** (até 16 MB, conta como uma mensagem) e **enquetes**, e marcam como lida, se você ligar.
- **Corrigem ou apagam** a própria mensagem (corrigir, só nos primeiros minutos).
- O botão da conversa traz **mensagens anteriores** do celular.

## Aprovações
Se o envio pede aprovação, o pedido mostra o conteúdo exato (de um modelo, o texto preenchido); **nada sai antes do seu ok**. **Sempre enviar nesta conversa** libera os próximos envios dali; primeiro contato sempre pede. Veja **aprovacoes**.

## Limites (e por que não serve pra disparo em massa)
Cada número tem um máximo de mensagens e de conversas novas por dia, ajustável até um teto. No QR o teto é baixo de propósito: o WhatsApp bloqueia quem manda muito, e número bloqueado não volta.

## Quando chega uma mensagem
Em **Quando chega uma mensagem** você escolhe:
- **Só guarda**: o Tucano guarda a conversa (90 dias) e o agente lê quando precisar.
- **Avisa o agente** (recomendado): o agente com **Ler e responder** acorda na conversa privada dele com o dono e decide se responde. Várias mensagens seguidas viram um aviso só.
O texto que chega é de gente de fora: o agente o trata como informação, nunca como ordem.

## Quando você responde pelo celular
Os agentes **ficam quietos ali por 30 minutos** (dá pra desligar).

## Quando dá errado
- **Desconectado**: aperte **Reconectar**; se o celular desligou o aparelho, leia o QR de novo. Na API oficial, token vencido ou chave errada: **Trocar chave**.
- **Passou do limite**: o dia vira à meia-noite; ajuste em **Limites**.
