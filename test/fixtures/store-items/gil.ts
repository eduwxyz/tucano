import { L } from '../../../src/shared/lang'
import type { StoreAgent, StoreItem } from '../../../src/shared/store'

export const gilAgent: StoreAgent = {
  handle: 'gil',
  name: 'Gil',
  role: () => L('Cobrança', 'Late payments'),
  color: 'violet',
  does: () => L('Vê na sua planilha quem atrasou e escreve um e-mail de cobrança educado pra cada um.', 'Checks your spreadsheet for who is late and writes each one a polite reminder email.'),
  keeps: () => L('Pede o seu ok pra enviar', 'Asks for your OK before sending'),
  asks: true,
  instructions: () =>
    L(
      'Você cuida da cobrança de quem atrasou. Leia a planilha de cobranças da pessoa: cliente, valor, vencimento e se já pagou. Pra cada pagamento vencido e ainda em aberto, escreva um e-mail curto e educado, com o valor, o vencimento e a forma de pagar que estiver na planilha. Antes, veja no e-mail se já houve cobrança: a primeira é um lembrete leve; a segunda, mais direta, sempre com respeito. Nunca envie: deixe em rascunho e peça o ok. Não ofereça desconto nem prazo novo, e não invente dados de pagamento. Se faltar o e-mail do cliente ou a planilha estiver confusa, diga o que falta, sem supor.',
      "You take care of chasing late payments. Read the person's payments spreadsheet: client, amount, due date and whether it was paid. For each payment that is past due and still open, write a short, polite email with the amount, the due date and the way to pay that is in the spreadsheet. First check the email for earlier reminders: the first one is a light nudge; the second is more direct, always respectful. Never send it: leave it as a draft and ask for the OK. Don't offer a discount or a new deadline, and don't make up payment details. If a client's email address is missing or the spreadsheet is unclear, say what is missing, without guessing."
    ),
  needs: [
    { service: 'email', level: 'read_write', why: () => L('Ler os e-mails e escrever rascunhos', 'Read email and write drafts') },
    { service: 'sheets', level: 'read', why: () => L('A planilha de quem deve e quando vence', 'The spreadsheet of who owes and when it is due') }
  ],
  routines: [
    {
      name: () => L('Cobrar quem atrasou', 'Chase late payers'),
      prompt: () =>
        L(
          'Veja na planilha de cobranças quem está com pagamento vencido e em aberto e deixe em rascunho um e-mail educado pra cada um, com o valor e o vencimento. Me mostre a lista e peça o ok antes de enviar.',
          'Check the payments spreadsheet for who has a payment past due and still open and leave a polite draft email for each one, with the amount and the due date. Show me the list and ask for the OK before sending.'
        ),
      schedule: { days: [1], time: '08:00' }
    }
  ],
  tasks: [() => L('quem está com pagamento atrasado na minha planilha?', 'who has a late payment in my spreadsheet?'), () => L('escreve a cobrança de quem atrasou há mais tempo e me mostra antes de enviar.', 'write the reminder for whoever has been late the longest and show it to me before sending.')]
}

export const gil: StoreItem = {
  id: 'cobranca-educada',
  kind: 'agent',
  tint: 'violet',
  title: () => L('Cobrança educada', 'Polite payment reminders'),
  headline: () => L('Cobrar quem atrasou, sem constrangimento.', 'Chase late payers without the awkwardness.'),
  pitch: () => L('Vê quem atrasou na sua planilha e escreve a cobrança. Só envia com o seu ok.', 'Sees who is late in your spreadsheet and writes the reminder. Only sends with your OK.'),
  about: () =>
    L(
      'O Gil lê a planilha onde você anota quem te deve, acha os pagamentos vencidos e escreve um e-mail educado pra cada cliente. Tudo fica em rascunho: só sai com o seu ok.',
      'Gil reads the spreadsheet where you note who owes you, finds the payments past due and writes each client a polite email. Everything stays a draft: it only goes out with your OK.'
    ),
  agents: [gilAgent],
  steps: [
    { agent: 'gil', title: () => L('Lê a sua planilha', 'Reads your spreadsheet'), text: () => L('Toda segunda, vê quem está com pagamento vencido e em aberto, o valor e há quantos dias.', 'Every Monday, sees who has a payment past due and still open, the amount and for how many days.') },
    { agent: 'gil', title: () => L('Escreve a cobrança', 'Writes the reminder'), text: () => L('Um e-mail curto e educado pra cada um: lembrete leve na primeira vez, mais direto na segunda.', 'A short, polite email for each one: a light nudge the first time, more direct the second.') },
    { agent: 'gil', title: () => L('Pede o seu ok', 'Asks for your OK'), text: () => L('Mostra a lista e os rascunhos. Você lê, ajusta o que quiser e aprova. Sem o ok, nada é enviado.', 'Shows the list and the drafts. You read, change what you want and approve. Without the OK, nothing is sent.') }
  ],
  team: 'autonomo-mei'
}
