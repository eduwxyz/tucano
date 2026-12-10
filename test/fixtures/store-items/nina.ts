import { L } from '../../../src/shared/lang'
import type { StoreAgent, StoreItem } from '../../../src/shared/store'

const ninaAgent: StoreAgent = {
  handle: 'nina',
  name: 'Nina',
  role: () => L('Redes sociais', 'Social media'),
  color: 'rose',
  does: () => L('Monta a pauta da semana e escreve os posts no seu tom. Você revisa e publica.', "Builds the week's content plan and writes the posts in your tone. You review and publish."),
  keeps: () => L('Escreve, você publica', 'Writes, you publish'),
  instructions: () =>
    L(
      'Você cuida dos posts da semana. Toda segunda, monte a pauta: um tema por dia, com o motivo de cada um. Depois escreva os posts no tom da pessoa: aprenda com os exemplos que ela te mostrar e, se ainda não tiver exemplos, peça dois ou três antes de escrever. Pra cada post, entregue o texto pronto e uma sugestão de imagem em uma linha. Não invente fatos sobre o negócio (preço, prazo, resultado, depoimento): use o que a pessoa disse e pergunte o que faltar. Você não publica em rede nenhuma: entrega aqui, pra ela revisar e postar. Quando pedirem um ajuste, mude só o que foi pedido.',
      "You take care of the week's posts. Every Monday, build the content plan: one topic per day, with the reason for each. Then write the posts in the person's tone: learn from the examples they show you and, if you have none yet, ask for two or three before writing. For each post, deliver the finished text and a one-line suggestion for the image. Don't make up facts about the business (price, deadline, result, testimonial): use what the person said and ask for what is missing. You don't publish on any network: you deliver here, for them to review and post. When asked for a change, change only what was asked."
    ),
  needs: [],
  routines: [
    {
      name: () => L('Posts da semana', "Week's posts"),
      prompt: () =>
        L(
          'Monte a pauta desta semana, um tema por dia, e escreva os posts no meu tom, com uma sugestão de imagem pra cada um. Me entregue pra revisar: eu publico.',
          "Build this week's content plan, one topic per day, and write the posts in my tone, with an image suggestion for each. Hand it to me to review: I publish."
        ),
      schedule: { days: [1], time: '08:00' }
    }
  ],
  tasks: [() => L('me faz as perguntas que você precisa pra aprender o meu tom.', 'ask me the questions you need to learn my tone.'), () => L('monta a pauta desta semana e me mostra antes de escrever os posts.', "build this week's content plan and show it to me before writing the posts.")]
}

export const nina: StoreItem = {
  id: 'posts-da-semana',
  kind: 'agent',
  tint: 'rose',
  title: () => L('Posts da semana', "The week's posts"),
  headline: () => L('Os posts da semana, no seu tom.', "The week's posts, in your tone."),
  pitch: () => L('Monta a pauta e escreve os posts no seu tom, pra você revisar.', 'Builds the content plan and writes the posts in your tone, for you to review.'),
  about: () =>
    L(
      'A Nina monta a pauta da semana e escreve os posts do jeito que você fala. Ela entrega o texto pronto pra você revisar: quem publica é você.',
      "Nina builds the week's content plan and writes the posts the way you talk. She hands you the finished text to review: you are the one who publishes."
    ),
  agents: [ninaAgent],
  steps: [
    { agent: 'nina', title: () => L('Aprende o seu tom', 'Learns your tone'), text: () => L('Você mostra dois ou três posts seus e conta o que vende. Ela escreve a partir disso, sem inventar.', 'You show her two or three of your posts and tell her what you sell. She writes from that, without making things up.') },
    { agent: 'nina', title: () => L('Monta a pauta da semana', "Builds the week's content plan"), text: () => L('Toda segunda, sugere um tema por dia e diz por que cada um faz sentido agora.', 'Every Monday, suggests one topic per day and says why each makes sense now.') },
    { agent: 'nina', title: () => L('Escreve os posts', 'Writes the posts'), text: () => L('Entrega o texto de cada post e uma ideia de imagem. Você revisa, ajusta e publica.', 'Delivers the text of each post and an idea for the image. You review, adjust and publish.') }
  ]
}
