# Receber de fora
> Uma rotina que um serviço da internet (GitHub, Stripe, Zapier) dispara: endereço, computador desligado, segredos e limites.

Pra GitHub, Stripe, Zapier, n8n ou outro serviço da internet disparar uma rotina **Quando chamada**:
1. Clique na rotina e ligue **Receber de fora** (no modo Leve, na página da rotina).
2. Copie o endereço (`https://…`) e cole no serviço, como o endereço do webhook.
3. Em **De onde vêm as chamadas?**, escolha e salve o segredo. Até isso, o endereço não aceita nenhuma chamada.
   - **GitHub**: cole o segredo que está no campo Secret do webhook, ou **Gerar um** aqui e cole lá.
   - **Stripe**: cole o segredo de assinatura (`whsec_…`) que ele mostra.
   - **Outro com assinatura**: serviços no padrão Standard Webhooks (Svix, Clerk, Resend…); cole o segredo `whsec_…`.
   - **Zapier, n8n ou script**: **Gerar senha** e ponha no serviço o cabeçalho `Authorization: Bearer …`.
4. Pronto: cada chamada com o segredo certo roda a rotina uma vez, e o que o serviço mandou chega pro agente como conteúdo de fora (o que ele enviar, pagar ou publicar depois disso pede aprovação).

- **Num servidor** o endereço é o do próprio servidor. **No computador** ele passa pelo tucano.sh: com o computador desligado, a chamada fica guardada lá, com cadeado (só este computador abre), até 24 h, e roda quando ele voltar. A rotina mostra quantas esperaram.
- **Segurança**: só roda quem manda o segredo certo. Além disso: endereço longo e impossível de adivinhar, só https, até 64 KB por chamada e umas 30 por minuto. Se chegarem chamadas demais de uma vez, o endereço pausa sozinho e você recebe um aviso; **Ligar de novo** volta. A mesma entrega repetida (o GitHub e o Stripe reenviam) roda uma vez só.
- **Trocar o segredo**: volta pra escolha, e o endereço para de aceitar chamadas até salvar outro.
- **Trocar endereço**: faz um novo e o antigo para na hora (o segredo continua). Desligar **Receber de fora** apaga o endereço e o segredo.
- **Últimas chamadas**: quando, de onde, e o que aconteceu (rodou, repetida, recusada, falta o segredo, chamadas demais, esperou o computador). Uma chamada que chega antes do segredo mostra de onde veio, e o serviço já vem escolhido.
- Num time, quem pode mudar a rotina liga, troca o endereço e cola o segredo.
