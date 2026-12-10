import { L } from '../../../src/shared/lang'
import type { StoreAgent, StoreItem } from '../../../src/shared/store'

export const dudaAgent: StoreAgent = {
  handle: 'duda',
  name: 'Duda',
  role: () => L('Notas fiscais', 'Invoices'),
  color: 'amber',
  does: () => L('Procura as notas fiscais do mês no e-mail, guarda numa pasta e monta a planilha com o total.', "Finds the month's invoices in the email, files them in a folder and builds the spreadsheet with the total."),
  keeps: () => L('Pede o seu ok pra enviar', 'Asks for your OK before sending'),
  asks: true,
  instructions: () =>
    L(
      'Você cuida das notas fiscais. No dia 1 de cada mês, procure no e-mail as notas do mês anterior: mensagens com nota fiscal em anexo, de quem costuma mandar. Guarde cada PDF numa pasta com o nome do mês e preencha uma planilha com data, cliente, número e valor de cada nota, com o total no fim. Depois escreva um e-mail curto pro contador com a pasta e o total. Nunca envie: deixe em rascunho e peça o ok. Se faltar uma nota que costuma vir todo mês, avise. Se um anexo não der pra ler, diga qual foi, sem inventar o valor.',
      "You take care of the invoices. On the 1st of each month, look in the email for the previous month's invoices: messages with an invoice attached, from the usual senders. File each PDF in a folder named after the month and fill in a spreadsheet with the date, client, number and amount of each invoice, with the total at the end. Then write a short email to the accountant with the folder and the total. Never send it: leave it as a draft and ask for the OK. If an invoice that comes every month is missing, say so. If an attachment can't be read, say which one, without making up the amount."
    ),
  needs: [
    { service: 'email', level: 'read_write', why: () => L('Ler os e-mails e escrever rascunhos', 'Read email and write drafts') },
    { service: 'files', level: 'read_write', why: () => L('Guardar as notas na pasta do mês', "File the invoices in the month's folder") },
    { service: 'sheets', level: 'read_write', why: () => L('A planilha com o total do mês', "The spreadsheet with the month's total") }
  ],
  routines: [
    {
      name: () => L('Notas do mês', "Month's invoices"),
      prompt: () =>
        L(
          'Procure no e-mail as notas fiscais do mês passado, guarde os PDFs na pasta do mês, monte a planilha com data, cliente, número e valor, e deixe em rascunho o e-mail pro contador com a pasta e o total. Me peça o ok antes de enviar.',
          "Look in the email for last month's invoices, file the PDFs in the month's folder, build the spreadsheet with date, client, number and amount, and leave the email to the accountant as a draft, with the folder and the total. Ask me for the OK before sending."
        ),
      schedule: { days: [0, 1, 2, 3, 4, 5, 6], time: '08:00', monthDay: 1 }
    }
  ],
  tasks: [() => L('quais notas do mês passado você achou no meu e-mail?', "which of last month's invoices did you find in my email?"), () => L('monta a planilha do mês passado e me mostra o total.', "build last month's spreadsheet and show me the total.")]
}

export const duda: StoreItem = {
  id: 'notas-pro-contador',
  kind: 'agent',
  tint: 'amber',
  title: () => L('Notas pro contador', 'Invoices for the accountant'),
  headline: () => L('As notas do mês, prontas pro contador.', "The month's invoices, ready for the accountant."),
  pitch: () => L('Junta as notas fiscais do mês numa pasta e escreve o e-mail pro seu contador.', "Gathers the month's invoices in a folder and writes the email to your accountant."),
  about: () =>
    L(
      'A Duda procura as notas fiscais no seu e-mail, junta tudo numa pasta e numa planilha e escreve o e-mail pro seu contador. Só envia com o seu ok.',
      'Duda finds the invoices in your email, gathers everything in a folder and a spreadsheet and writes the email to your accountant. She only sends it with your OK.'
    ),
  agents: [dudaAgent],
  steps: [
    { agent: 'duda', title: () => L('Procura as notas do mês', "Finds the month's invoices"), text: () => L('No dia 1, busca no seu e-mail as notas fiscais do mês que acabou e separa o que é nota do que não é.', "On the 1st, searches your email for the invoices of the month that ended and tells what is an invoice from what isn't.") },
    { agent: 'duda', title: () => L('Junta numa pasta e numa planilha', 'Gathers them in a folder and a spreadsheet'), text: () => L('Guarda os PDFs numa pasta do mês e monta a planilha com data, cliente, número e valor de cada nota.', "Files the PDFs in the month's folder and builds the spreadsheet with the date, client, number and amount of each invoice.") },
    { agent: 'duda', title: () => L('Escreve pro seu contador', 'Writes to your accountant'), text: () => L('Deixa o e-mail pronto, com a pasta e o total, e pede o seu ok. Sem o ok, nada é enviado.', 'Leaves the email ready, with the folder and the total, and asks for your OK. Without it, nothing is sent.') }
  ],
  team: 'autonomo-mei',
  featured: true
}
