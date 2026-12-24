# Receiving from outside
> A routine that an internet service (GitHub, Stripe, Zapier) triggers: address, computer off, secrets and limits.

For GitHub, Stripe, Zapier, n8n or another internet service to trigger a routine:
1. In the routine, under **When it runs**, choose **When a service calls** and, under **Where does the call come from?**, the service. In an existing routine, its card has **Receive from the internet** (in Simple mode, on the routine's page).
2. When creating, the same window becomes **One step left in …**: the address (`https://…`) to paste into the service, and the secret.
   - **GitHub**: Tucano generates the secret and shows it once only, with what to fill in on the webhook. Already have one? **Use yours**.
   - **Stripe** and **Other service** (Standard Webhooks: Svix, Clerk, Resend…): register the address there and paste here the `whsec_…` secret it shows.
   - **Zapier, n8n or a script**: Tucano generates a password; put the `Authorization: Bearer …` header in the service.
   - Until the secret is saved, the address accepts no call.
3. The window tells you when the first call arrives, with the right secret or without it. You can close it and finish later from the card.
4. Done: each call with the right secret runs the routine once, and what the service sent reaches the agent as outside content (what it sends, pays or publishes after that asks for approval).

- **On a server** the address is the server's own. **On the computer** it goes through tucano.sh: with the computer off, the call stays there, locked (only this computer opens it), for up to 24 h, and runs when it comes back. The routine shows how many waited.
- **Security**: only whoever sends the right secret runs it. On top of that: a long, impossible-to-guess address, https only, up to 64 KB per call and about 30 per minute. If too many calls arrive at once, the address pauses on its own and you get a notice; **Turn on again** brings it back. The same repeated delivery (GitHub and Stripe resend) runs once only.
- On the routine card: **See the step in …** reopens the instructions (the secret does not show again). **Change the secret** makes another one right away (the old one stops working). **Change address** makes a new one and the old one stops right away (the secret stays). **Stop receiving from the internet** deletes the address and the secret.
- **Latest calls**: when, from where and what happened.
- In a team, whoever can change the routine chooses where it comes from, changes the address and the secret.
