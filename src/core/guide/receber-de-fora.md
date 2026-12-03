# Receber de fora
> Uma rotina que um serviço da internet (GitHub, Stripe, Zapier) dispara: endereço, computador desligado, segredos e limites.

Pra GitHub, Stripe, Zapier, n8n ou outro serviço da internet disparar uma rotina **Quando chamada**:
1. Clique na rotina e ligue **Receber de fora** (no modo Leve, na página da rotina).
2. Copie o endereço (`https://…`) e cole no serviço, como o endereço do webhook.
3. Pronto: cada chamada roda a rotina uma vez, e o que o serviço mandou chega pro agente como conteúdo de fora (o que ele enviar, pagar ou publicar depois disso pede aprovação).

- **Num servidor** o endereço é o do próprio servidor. **No computador** ele passa pelo tucano.sh: com o computador desligado, a chamada fica guardada lá, com cadeado (só este computador abre), até 24 h, e roda quando ele voltar. A rotina mostra quantas esperaram.
- **Segurança, sem fazer nada**: um endereço longo e impossível de adivinhar, só https, até 64 KB por chamada e umas 30 por minuto. Se chegarem chamadas demais de uma vez, o endereço pausa sozinho e você recebe um aviso; **Ligar de novo** volta. A mesma entrega repetida (o GitHub e o Stripe reenviam) roda uma vez só.
- **Só as chamadas de um serviço**: depois da primeira chamada, a rotina diz de onde ela veio ("Essa chamada veio do GitHub"). Cole o segredo do webhook ali e uma chamada sem a assinatura certa é recusada. Vale pro GitHub, o Stripe e os serviços com Standard Webhooks. Pra Zapier, n8n ou um script: **Pedir uma senha no cabeçalho** gera uma senha pra pôr no cabeçalho `Authorization`.
- **Trocar endereço**: faz um novo e o antigo para na hora (o segredo continua). Desligar **Receber de fora** apaga o endereço.
- **Últimas chamadas**: quando, de onde, e o que aconteceu (rodou, repetida, recusada, chamadas demais, esperou o computador).
- Num time, quem pode mudar a rotina liga, troca o endereço e cola o segredo.
