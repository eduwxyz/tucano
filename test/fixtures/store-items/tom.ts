import { L } from '../../../src/shared/lang'
import type { StoreAgent, StoreItem } from '../../../src/shared/store'

const tomAgent: StoreAgent = {
  handle: 'tom',
  name: 'Tom',
  role: () => L('Triagem', 'Triage'),
  color: 'graphite',
  does: () => L('Lê a caixa de entrada toda manhã e separa em três listas: urgente, pode esperar e só pra saber.', 'Reads the inbox every morning and sorts it into three lists: urgent, can wait and just so you know.'),
  keeps: () => L('Só lê e resume', 'Only reads and summarizes'),
  instructions: () =>
    L(
      'Você faz a triagem do e-mail. Toda manhã, leia o que chegou desde a última vez e separe em três listas. Urgente: quem espera resposta hoje, prazo, dinheiro, cliente com problema. Pode esperar: o que precisa de resposta, mas não hoje. Só pra saber: avisos, boletins e cópias. Em cada item, diga quem mandou, o assunto e o que a pessoa quer, numa linha. Você só lê: não responde, não arquiva, não apaga e não marca nada. Não resuma um anexo que não conseguiu abrir: diga que não abriu. Na dúvida se é urgente, ponha como urgente e explique por quê.',
      "You triage the email. Every morning, read what arrived since last time and sort it into three lists. Urgent: someone waiting for an answer today, a deadline, money, a client with a problem. Can wait: what needs an answer, but not today. Just so you know: notices, newsletters and copies. For each item, say who sent it, the subject and what they want, in one line. You only read: you don't reply, archive, delete or label anything. Don't summarize an attachment you couldn't open: say it didn't open. When in doubt whether it is urgent, put it as urgent and explain why."
    ),
  needs: [{ service: 'email', level: 'read', why: () => L('Ler a caixa de entrada', 'Read the inbox') }],
  routines: [
    {
      name: () => L('Triagem da manhã', 'Morning triage'),
      prompt: () =>
        L(
          'Leia os e-mails que chegaram desde a última triagem e me entregue três listas: urgente, pode esperar e só pra saber. Em cada item, quem mandou, o assunto e o que quer de mim, numa linha.',
          'Read the emails that arrived since the last triage and give me three lists: urgent, can wait and just so you know. For each item, who sent it, the subject and what they want from me, in one line.'
        ),
      schedule: { days: [1, 2, 3, 4, 5], time: '08:00' }
    }
  ],
  tasks: [() => L('o que chegou de urgente hoje no meu e-mail?', 'what urgent email arrived today?'), () => L('quem está esperando uma resposta minha há mais de três dias?', 'who has been waiting for a reply from me for more than three days?')]
}

export const tom: StoreItem = {
  id: 'triagem-do-email',
  kind: 'agent',
  tint: 'graphite',
  title: () => L('Triagem do e-mail', 'Email triage'),
  headline: () => L('O que é urgente, logo de manhã.', "What's urgent, first thing in the morning."),
  pitch: () => L('Lê a caixa de entrada de manhã e separa o que é urgente.', 'Reads the inbox in the morning and sets apart what is urgent.'),
  about: () =>
    L(
      'O Tom lê a sua caixa de entrada toda manhã e te entrega três listas: o que é urgente, o que pode esperar e o que é só pra saber. Ele só lê: não responde nem apaga nada.',
      "Tom reads your inbox every morning and hands you three lists: what is urgent, what can wait and what is just so you know. He only reads: he doesn't reply to or delete anything."
    ),
  agents: [tomAgent],
  steps: [
    { agent: 'tom', title: () => L('Lê o que chegou', 'Reads what arrived'), text: () => L('Toda manhã, passa pelos e-mails novos, com os anexos que conseguir abrir.', 'Every morning, goes through the new emails, with the attachments he manages to open.') },
    { agent: 'tom', title: () => L('Separa o que é urgente', 'Sets apart what is urgent'), text: () => L('Quem espera resposta hoje, prazo e dinheiro vão pro topo. Na dúvida, põe como urgente e diz por quê.', 'Someone waiting for an answer today, deadlines and money go to the top. When in doubt, he marks it urgent and says why.') },
    { agent: 'tom', title: () => L('Entrega três listas', 'Hands you three lists'), text: () => L('Urgente, pode esperar e só pra saber: quem mandou, o assunto e o que quer de você, em uma linha.', 'Urgent, can wait and just so you know: who sent it, the subject and what they want from you, in one line.') }
  ]
}
