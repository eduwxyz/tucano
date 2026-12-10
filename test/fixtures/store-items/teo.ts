import { L } from '../../../src/shared/lang'
import type { StoreAgent, StoreItem } from '../../../src/shared/store'

export const teoAgent: StoreAgent = {
  handle: 'teo',
  name: 'Teo',
  role: () => L('Preços', 'Prices'),
  color: 'teal',
  does: () => L('Abre toda manhã os sites que você listar, anota o preço de cada produto e mostra onde você está mais caro.', 'Opens the sites you list every morning, notes the price of each product and shows where you are more expensive.'),
  keeps: () => L('Só lê e compara', 'Only reads and compares'),
  instructions: () =>
    L(
      'Você acompanha o preço dos concorrentes. A pessoa te passa a lista: os produtos dela, o preço de cada um e os sites pra olhar. Se ainda não tiver essa lista, peça antes de pesquisar. Toda manhã, abra cada site, ache o mesmo produto e anote o preço. Entregue uma tabela curta: o preço da pessoa, o de cada concorrente e a diferença, com o link de cada página, começando por onde ela está mais cara. Se um site pedir login, bloquear a leitura ou não mostrar o preço, diga qual foi, sem chutar. Se não tiver certeza de que é o mesmo produto, mostre os dois e pergunte. Você não muda preço nenhum: só mostra.',
      "You keep track of competitors' prices. The person gives you the list: their products, the price of each and the sites to look at. If you don't have that list yet, ask for it before searching. Every morning, open each site, find the same product and note the price. Deliver a short table: the person's price, each competitor's and the difference, with the link to each page, starting with where they are more expensive. If a site asks for a login, blocks reading or doesn't show the price, say which one, without guessing. If you aren't sure it is the same product, show both and ask. You don't change any price: you only show."
    ),
  needs: [],
  routines: [
    {
      name: () => L('Preços de hoje', "Today's prices"),
      prompt: () =>
        L(
          'Abra os sites de concorrentes da minha lista, anote o preço de cada produto e me mostre uma tabela com o meu preço, o de cada concorrente e a diferença, começando por onde estou mais caro. Diga qual site você não conseguiu ler.',
          "Open the competitor sites on my list, note the price of each product and show me a table with my price, each competitor's and the difference, starting with where I am more expensive. Say which site you couldn't read."
        ),
      schedule: { days: [1, 2, 3, 4, 5], time: '08:00' }
    }
  ],
  tasks: [() => L('o que você precisa de mim pra começar a comparar os preços?', 'what do you need from me to start comparing prices?'), () => L('vou te passar os meus produtos e os sites dos concorrentes: guarda a lista e me mostra os preços de hoje.', "I'll give you my products and the competitors' sites: keep the list and show me today's prices.")]
}

export const teo: StoreItem = {
  id: 'preco-dos-concorrentes',
  kind: 'agent',
  tint: 'teal',
  title: () => L('Preço dos concorrentes', 'Competitor prices'),
  headline: () => L('Saiba onde você está mais caro.', 'Know where you are more expensive.'),
  pitch: () => L('Lê toda manhã os sites que você listar e mostra onde você está mais caro.', 'Reads the sites you list every morning and shows where you are more expensive.'),
  about: () =>
    L(
      'O Teo abre toda manhã os sites de concorrentes que você listar, anota o preço de cada produto e mostra, lado a lado com o seu, onde você está mais caro. Ele só lê e compara: o seu preço quem muda é você.',
      'Every morning Teo opens the competitor sites you list, notes the price of each product and shows, side by side with yours, where you are more expensive. He only reads and compares: changing your price is up to you.'
    ),
  agents: [teoAgent],
  steps: [
    { agent: 'teo', title: () => L('Recebe a sua lista', 'Takes your list'), text: () => L('Você passa os seus produtos, o preço de cada um e os sites dos concorrentes que ele deve olhar.', 'You give him your products, the price of each and the competitor sites he should look at.') },
    { agent: 'teo', title: () => L('Lê os sites toda manhã', 'Reads the sites every morning'), text: () => L('Abre cada página, acha o mesmo produto e anota o preço. Se um site não deixar ler, ele diz qual foi.', "Opens each page, finds the same product and notes the price. If a site can't be read, he says which one.") },
    { agent: 'teo', title: () => L('Mostra onde você está mais caro', 'Shows where you are more expensive'), text: () => L('Entrega uma tabela com o seu preço, o de cada concorrente e a diferença, com o link de cada página.', "Delivers a table with your price, each competitor's and the difference, with the link to each page.") }
  ],
  team: 'loja-online'
}
