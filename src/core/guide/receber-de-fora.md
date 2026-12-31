# Receber de fora
> Uma rotina que um serviço da internet (GitHub, Stripe, Linear, Zapier) dispara: endereço, computador desligado, segredos e limites.

Pra GitHub, Stripe, Linear, Zapier, n8n ou outro serviço da internet disparar uma rotina:
1. Na rotina, em **Quando roda**, escolha **Quando um serviço chamar** e, em **De onde vem a chamada?**, o serviço. Numa rotina que já existe, o cartão dela tem **Receber da internet** (no modo Leve, na página da rotina).
2. Ao criar, a mesma janela vira **Falta um passo no …**: o endereço (`https://…`) pra colar no serviço, e o segredo.
   - **GitHub**: o Tucano gera o segredo e mostra uma vez só, com o que preencher no webhook. Já tem um? **Usar o seu**.
   - **Stripe** e **Outro serviço** (Standard Webhooks: Svix, Clerk, Resend…): cadastre o endereço lá e cole aqui o segredo `whsec_…` que ele mostrar.
   - **Linear**: em **Settings › API**, crie um webhook com o endereço, escolha as equipes e o que avisa (Issues, Comments…) e cole aqui o **Signing secret** da página do webhook.
   - **Zapier, n8n ou um script**: o Tucano gera uma senha; ponha no serviço o cabeçalho `Authorization: Bearer …`.
   - Até o segredo estar salvo, o endereço não aceita nenhuma chamada.
3. A janela avisa quando a primeira chamada chega, com o segredo certo ou sem ele. Dá pra fechar e terminar depois pelo cartão.
4. Pronto: cada chamada com o segredo certo roda a rotina uma vez, e o que o serviço mandou chega pro agente como conteúdo de fora (o que ele enviar, pagar ou publicar depois disso pede aprovação).

- **Num servidor** o endereço é o do próprio servidor. **No computador** ele passa pelo tucano.sh: com o computador desligado, a chamada fica guardada lá, com cadeado (só este computador abre), até 24 h, e roda quando ele voltar. A rotina mostra quantas esperaram.
- **Segurança**: só roda quem manda o segredo certo. Além disso: endereço longo e impossível de adivinhar, só https, até 64 KB por chamada e umas 30 por minuto. Se chegarem chamadas demais de uma vez, o endereço pausa sozinho e você recebe um aviso; **Ligar de novo** volta. A mesma entrega repetida (o GitHub, o Stripe e o Linear reenviam) roda uma vez só.
- No cartão da rotina: **Ver o passo no …** reabre as instruções (o segredo não aparece de novo). **Trocar o segredo** faz outro na hora (o antigo para de valer). **Trocar endereço** faz um novo e o antigo para na hora (o segredo continua). **Parar de receber da internet** apaga o endereço e o segredo.
- **Últimas chamadas**: quando, de onde e o que aconteceu.
- Num time, quem pode mudar a rotina escolhe de onde vem, troca o endereço e o segredo.
