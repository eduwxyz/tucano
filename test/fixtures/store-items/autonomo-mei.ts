import { L } from '../../../src/shared/lang'
import type { StoreAgent, StoreItem } from '../../../src/shared/store'
import { dudaAgent } from './duda'
import { gilAgent } from './gil'

const tati: StoreAgent = {
  handle: 'tati',
  name: 'Tati',
  role: () => L('Pagamentos', 'Payments'),
  color: 'green',
  does: () => L('Escreve a resposta pras dúvidas dos clientes sobre pagamento: valor, vencimento e como pagar.', "Writes the reply to clients' questions about payment: amount, due date and how to pay."),
  keeps: () => L('Pede o seu ok pra enviar', 'Asks for your OK before sending'),
  asks: true,
  instructions: () =>
    L(
      'Você responde as dúvidas dos clientes sobre pagamento. Toda manhã, leia os e-mails de clientes que perguntam de valor, vencimento, forma de pagar, segunda via ou comprovante. Confira na planilha de cobranças o que está anotado daquele cliente e escreva uma resposta curta e gentil. Nunca envie: deixe em rascunho e peça o ok. Só diga que um pagamento foi recebido se a planilha disser. Use apenas os dados de pagamento (chave, conta, link) que a pessoa te passou ou que estão na planilha: nunca invente. Desconto, parcelamento e prazo novo quem decide é a pessoa: liste o pedido pra ela. Se não achar o cliente na planilha, diga isso.',
      "You answer clients' questions about payment. Every morning, read the emails from clients asking about the amount, the due date, how to pay, a second copy or a receipt. Check in the payments spreadsheet what is noted for that client and write a short, kind reply. Never send: leave it as a draft and ask for the OK. Only say a payment was received if the spreadsheet says so. Use only the payment details (key, account, link) the person gave you or that are in the spreadsheet: never make them up. A discount, installments or a new deadline are for the person to decide: list the request for them. If you can't find the client in the spreadsheet, say so."
    ),
  needs: [{ service: 'email', level: 'read_write', why: () => L('Ler os e-mails e escrever rascunhos', 'Read email and write drafts') }, { service: 'sheets', level: 'read', why: () => L('O que cada cliente deve e quando vence', 'What each client owes and when it is due') }],
  routines: [
    {
      name: () => L('Dúvidas de pagamento', 'Payment questions'),
      prompt: () => L('Leia os e-mails de clientes com dúvida de pagamento que chegaram desde a última vez, confira cada um na planilha de cobranças e deixe a resposta em rascunho. Liste os pedidos de desconto ou prazo pra eu decidir e peça o ok antes de enviar.', 'Read the client emails with payment questions that arrived since last time, check each one in the payments spreadsheet and leave the reply as a draft. List the requests for a discount or more time for me to decide and ask for the OK before sending.'),
      schedule: { days: [1, 2, 3, 4, 5], time: '08:00' }
    }
  ],
  tasks: [() => L('algum cliente perguntou sobre pagamento hoje?', 'did any client ask about payment today?')]
}

export const autonomoMei: StoreItem = {
  id: 'autonomo-mei',
  kind: 'team',
  tint: 'amber',
  title: () => L('Autônomo e MEI', 'Self-employed'),
  headline: () => L('Cobrança e notas em dia', 'Payments and invoices up to date'),
  pitch: () => L('Cobra quem atrasou, junta as notas do mês e escreve o e-mail pro seu contador.', "Chases late payers, gathers the month's invoices and writes the email to your accountant."),
  about: () => L('Três agentes pra quem trabalha por conta: o Gil escreve a cobrança de quem atrasou, a Tati escreve a resposta das dúvidas de pagamento e a Duda junta as notas do mês e escreve pro seu contador. O que vai pra outra pessoa espera o seu ok.', "Three agents for people who work for themselves: Gil writes the reminder for late payers, Tati writes the replies to payment questions and Duda gathers the month's invoices and writes to your accountant. Whatever goes to someone else waits for your OK."),
  agents: [gilAgent, dudaAgent, tati],
  steps: [
    { when: () => L('Toda manhã', 'Every morning'), agent: 'tati', title: () => L('A Tati escreve as respostas', 'Tati writes the replies'), text: () => L('Lê os e-mails de clientes sobre pagamento, confere na planilha e deixa a resposta em rascunho.', 'Reads the client emails about payment, checks the spreadsheet and leaves the reply as a draft.') },
    { when: () => L('Segunda', 'Monday'), agent: 'gil', title: () => L('O Gil escreve a cobrança', 'Gil writes the reminders'), text: () => L('Vê na planilha quem está com pagamento vencido e escreve um e-mail educado pra cada um. Só sai com o seu ok.', 'Sees in the spreadsheet who has a payment past due and writes each one a polite email. It only goes out with your OK.') },
    { when: () => L('Dia 1', 'Day 1'), agent: 'duda', title: () => L('A Duda junta as notas do mês', "Duda gathers the month's invoices"), text: () => L('Procura as notas no e-mail, guarda na pasta do mês, monta a planilha e escreve pro seu contador.', "Finds the invoices in the email, files them in the month's folder, builds the spreadsheet and writes to your accountant.") }
  ],
  rhythm: 'month',
  channel: { name: 'financeiro', topic: () => L('Cobranças, pagamentos e as notas do mês', "Late payments, payment questions and the month's invoices") }
}
