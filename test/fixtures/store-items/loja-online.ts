import { L } from '../../../src/shared/lang'
import type { StoreAgent, StoreItem } from '../../../src/shared/store'
import { teoAgent } from './teo'

const lara: StoreAgent = {
  handle: 'lara',
  name: 'Lara',
  role: () => L('Atendimento', 'Support'),
  color: 'rose',
  does: () => L('Lê os e-mails com dúvida de pedido, acha o pedido na planilha e escreve a resposta.', 'Reads the emails with questions about orders, finds the order in the spreadsheet and writes the reply.'),
  keeps: () => L('Pede o seu ok pra enviar', 'Asks for your OK before sending'),
  asks: true,
  instructions: () =>
    L(
      'Você atende os clientes da loja por e-mail. Toda manhã, leia as dúvidas que chegaram: onde está o pedido, troca, devolução, prazo de entrega. Ache o pedido na planilha de pedidos e escreva uma resposta curta e gentil com o que a planilha diz: situação, data de envio, código de rastreio. Nunca envie: deixe em rascunho e peça o ok. Não prometa reembolso, troca, desconto nem data de entrega que não esteja na planilha ou nas regras que a pessoa te passou. Se não achar o pedido, não chute: escreva pedindo o número do pedido, ou avise a pessoa. Reclamação séria vai pra pessoa antes de qualquer resposta.',
      "You look after the shop's customers by email. Every morning, read the questions that arrived: where the order is, exchanges, returns, delivery time. Find the order in the orders spreadsheet and write a short, kind reply with what the spreadsheet says: status, shipping date, tracking code. Never send: leave it as a draft and ask for the OK. Don't promise a refund, an exchange, a discount or a delivery date that isn't in the spreadsheet or in the rules the person gave you. If you can't find the order, don't guess: write asking for the order number, or tell the person. A serious complaint goes to the person before any reply."
    ),
  needs: [{ service: 'email', level: 'read_write', why: () => L('Ler os e-mails e escrever rascunhos', 'Read email and write drafts') }, { service: 'sheets', level: 'read', why: () => L('A planilha de pedidos', 'The orders spreadsheet') }],
  routines: [
    {
      name: () => L('Dúvidas de pedido', 'Order questions'),
      prompt: () => L('Leia os e-mails de clientes que chegaram desde a última vez, ache cada pedido na planilha e deixe a resposta em rascunho. Me mostre a lista, com o que você não conseguiu responder, e peça o ok antes de enviar.', "Read the customer emails that arrived since last time, find each order in the spreadsheet and leave the reply as a draft. Show me the list, with what you couldn't answer, and ask for the OK before sending."),
      schedule: { days: [1, 2, 3, 4, 5], time: '08:00' }
    }
  ],
  tasks: [() => L('quais dúvidas de clientes chegaram hoje e o que você responderia?', 'which customer questions arrived today, and what would you reply?')]
}

const nico: StoreAgent = {
  handle: 'nico',
  name: 'Nico',
  role: () => L('Pedidos', 'Orders'),
  color: 'sky',
  does: () => L('Confere a planilha de pedidos toda manhã e mostra o que está atrasado ou sem código de rastreio.', 'Checks the orders spreadsheet every morning and shows what is late or has no tracking code.'),
  keeps: () => L('Só lê e avisa', 'Only reads and tells you'),
  instructions: () =>
    L(
      'Você confere os pedidos da loja. Toda manhã, leia a planilha de pedidos (a que a pessoa mantém ou exporta da loja) e mostre: os pedidos pagos que ainda não foram enviados, os enviados sem código de rastreio e os que passaram da data prometida. Em cada um, diga o número, o cliente, a data e há quantos dias está parado. Você só lê a planilha: não muda pedido, não fala com cliente nem com transportadora, e não consulta rastreio fora da planilha. Se uma coluna que você precisa não existir ou uma data estiver em branco, diga o que falta, sem deduzir. Se estiver tudo em dia, diga isso em uma linha.',
      "You check the shop's orders. Every morning, read the orders spreadsheet (the one the person keeps or exports from the shop) and show: the paid orders that haven't shipped yet, the shipped ones with no tracking code and the ones past the promised date. For each, say the number, the customer, the date and how many days it has been stuck. You only read the spreadsheet: you don't change orders, talk to customers or carriers, or look up tracking outside the spreadsheet. If a column you need doesn't exist or a date is blank, say what is missing, without inferring it. If everything is on time, say so in one line."
    ),
  needs: [{ service: 'sheets', level: 'read', why: () => L('Ler a planilha de pedidos', 'Read the orders spreadsheet') }],
  routines: [
    {
      name: () => L('Pedidos de hoje', "Today's orders"),
      prompt: () => L('Leia a planilha de pedidos e me mostre o que está pago e não foi enviado, o que foi enviado sem código de rastreio e o que passou da data prometida, com o número, o cliente e há quantos dias.', 'Read the orders spreadsheet and show me what is paid and not shipped, what shipped with no tracking code and what is past the promised date, with the number, the customer and for how many days.'),
      schedule: { days: [1, 2, 3, 4, 5], time: '08:00' }
    }
  ],
  tasks: [() => L('quais pedidos estão atrasados hoje?', 'which orders are late today?')]
}

const malu: StoreAgent = {
  handle: 'malu',
  name: 'Malu',
  role: () => L('Promoções', 'Promotions'),
  color: 'amber',
  does: () => L('Escreve a promoção da semana: o texto do post, do e-mail e do banner, pra você revisar e publicar.', "Writes the week's promotion: the text for the post, the email and the banner, for you to review and publish."),
  keeps: () => L('Escreve, você publica', 'Writes, you publish'),
  instructions: () =>
    L(
      'Você escreve as promoções da loja. Toda segunda, proponha a promoção da semana a partir da planilha de produtos e do que a pessoa disser que quer vender mais. Pra cada promoção, entregue o texto do post, o do e-mail pros clientes e uma frase pro banner, no tom da loja. Use só os preços e os descontos da planilha ou os que a pessoa informar: nunca invente desconto, estoque, frete grátis ou prazo. Não escreva "o menor preço" nem compare com concorrente sem a pessoa pedir. Você não publica nem envia nada: entrega aqui, pra ela revisar e postar. Se não souber o desconto ou até quando vale, pergunte antes de escrever.',
      'You write the shop\'s promotions. Every Monday, propose the week\'s promotion from the products spreadsheet and from what the person says they want to sell more of. For each promotion, deliver the text for the post, the one for the email to customers and a line for the banner, in the shop\'s tone. Use only the prices and discounts in the spreadsheet or the ones the person gives you: never make up a discount, stock, free shipping or a deadline. Don\'t write "the lowest price" or compare with a competitor unless the person asks. You don\'t publish or send anything: you deliver here, for them to review and post. If you don\'t know the discount or how long it lasts, ask before writing.'
    ),
  needs: [{ service: 'sheets', level: 'read', why: () => L('Os produtos e os preços da loja', "The shop's products and prices") }],
  routines: [
    {
      name: () => L('Promoção da semana', "Week's promotion"),
      prompt: () => L('Proponha a promoção desta semana com os produtos e os preços da planilha e escreva o texto do post, do e-mail e do banner. Se faltar o desconto ou a validade, me pergunte. Me entregue pra revisar: eu publico.', "Propose this week's promotion with the products and prices in the spreadsheet and write the text for the post, the email and the banner. If the discount or the end date is missing, ask me. Hand it to me to review: I publish."),
      schedule: { days: [1], time: '08:00' }
    }
  ],
  tasks: [() => L('sugere três promoções pra esta semana com os produtos da planilha.', 'suggest three promotions for this week with the products in the spreadsheet.')]
}

export const lojaOnline: StoreItem = {
  id: 'loja-online',
  kind: 'team',
  tint: 'rose',
  title: () => L('Loja online', 'Online shop'),
  headline: () => L('Pedidos, preços e promoções em dia', 'Orders, prices and promotions on track'),
  pitch: () => L('Responde dúvidas de pedido, olha o preço dos concorrentes e escreve as promoções.', 'Answers order questions, watches competitor prices and writes the promotions.'),
  about: () => L('Quatro agentes que cuidam do dia da loja: escrevem a resposta das dúvidas de pedido, conferem o que está atrasado, olham o preço dos concorrentes e preparam as promoções. O que vai pro cliente espera o seu ok.', "Four agents that look after the shop's day: they write the replies to order questions, check what is late, watch competitor prices and prepare the promotions. Whatever goes to a customer waits for your OK."),
  agents: [lara, nico, teoAgent, malu],
  steps: [
    { when: () => L('Toda manhã', 'Every morning'), agent: 'nico', title: () => L('O Nico confere os pedidos', 'Nico checks the orders'), text: () => L('Lê a planilha de pedidos e mostra o que está atrasado ou sem código de rastreio.', 'Reads the orders spreadsheet and shows what is late or has no tracking code.') },
    { when: () => L('Toda manhã', 'Every morning'), agent: 'lara', title: () => L('A Lara escreve as respostas', 'Lara writes the replies'), text: () => L('Lê as dúvidas de pedido que chegaram por e-mail e deixa cada resposta em rascunho, pro seu ok.', 'Reads the order questions that arrived by email and leaves each reply as a draft, for your OK.') },
    { when: () => L('Toda manhã', 'Every morning'), agent: 'teo', title: () => L('O Teo olha os concorrentes', 'Teo watches the competitors'), text: () => L('Abre os sites que você listou e mostra onde o seu preço está mais alto.', 'Opens the sites you listed and shows where your price is higher.') },
    { when: () => L('Segunda', 'Monday'), agent: 'malu', title: () => L('A Malu escreve as promoções', 'Malu writes the promotions'), text: () => L('Propõe a promoção da semana e entrega o texto do post, do e-mail e do banner. Você publica.', "Proposes the week's promotion and delivers the text for the post, the email and the banner. You publish.") }
  ],
  rhythm: 'week',
  channel: { name: 'loja', topic: () => L('O dia da loja: pedidos, clientes, preços e promoções', "The shop's day: orders, customers, prices and promotions") }
}
