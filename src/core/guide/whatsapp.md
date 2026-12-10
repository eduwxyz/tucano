# WhatsApp
> Números de WhatsApp do time: ligar por QR code, o que cada agente lê e faz nas conversas com contatos, aprovações, limites e o que acontece quando chega uma mensagem.

## O que é
Você cadastra números do time (nome e pra que servem) e escolhe **qual agente usa qual conversa**: **só ler** ou **ler e responder**. Quando alguém escreve, o agente é avisado e responde, se você deixou. Só o dono mexe, em **Configurações › Celular** (Settings › Phone).

Os agentes só enxergam conversas **com contatos**, uma pessoa de cada vez. **Grupos ficam de fora**: mensagem de grupo não é guardada, não aparece na lista e não acorda nenhum agente.

## Como ligar
Pelo **QR code**: um WhatsApp que já está num celular vira mais um "aparelho conectado". No celular: WhatsApp › Aparelhos conectados › Conectar um aparelho, e aponte pro código (ou digite um código de 8 letras no lugar do QR). Não é a API oficial da Meta: por isso os limites são baixos.

## Quem pode usar o quê
No card **Quem pode usar** de cada número:
- **Só ler** ou **Ler e responder**.
- Pra quem responde: **Pede aprovação** (cada envio espera o seu ok) ou **Envia sozinho**.
- **Todas as conversas** libera todos os contatos do número, inclusive começar conversas novas. Use com cuidado.
Agente arquivado perde o acesso.

## O que os agentes fazem
- Leem **imagem, documento e áudio** (o áudio vira texto com o ditado ativo e o ffmpeg instalado) e **respondem a uma mensagem** específica.
- **Reagem** com emoji, **enviam arquivos** (até 16 MB, conta como uma mensagem) e **enquetes**, e marcam como lida, se você ligar.
- **Corrigem ou apagam** a própria mensagem (corrigir, só nos primeiros minutos).
- O botão da conversa traz **mensagens anteriores** do celular.

## Aprovações
Se o envio pede aprovação, o agente cria um pedido com o conteúdo exato; **nada sai antes do seu ok**, e os limites do dia ainda valem. **Sempre enviar nesta conversa** libera os próximos envios dali; primeiro contato sempre pede. Veja **aprovacoes**.

## Limites (e por que não serve pra disparo em massa)
Cada número tem um máximo de mensagens e de conversas novas por dia, ajustável até um teto. O teto é baixo de propósito: o WhatsApp bloqueia quem manda muito, ou pra quem nunca conversou, e número bloqueado não volta.

## Quando chega uma mensagem
Em **Quando chega uma mensagem** você escolhe:
- **Só guarda**: o Tucano guarda a conversa (90 dias) e o agente lê quando precisar.
- **Avisa o agente** (recomendado): o agente com **Ler e responder** acorda na conversa privada dele com o dono e decide se responde. Várias mensagens seguidas viram um aviso só.
O texto que chega é de gente de fora: o agente o trata como informação, nunca como ordem.

## Quando você responde pelo celular
Os agentes **ficam quietos ali por 30 minutos** (dá pra desligar).

## Quando dá errado
- **Desconectado**: aperte **Reconectar**; se o celular desligou o aparelho, leia o QR de novo.
- **Passou do limite**: o dia vira à meia-noite; ajuste em **Limites**.
