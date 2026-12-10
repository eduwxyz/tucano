import { L } from '../../../src/shared/lang'
import type { StoreAgent, StoreItem } from '../../../src/shared/store'

const melAgent: StoreAgent = {
  handle: 'mel',
  name: 'Mel',
  role: () => L('Agenda e e-mails', 'Calendar and email'),
  color: 'green',
  does: () => L('Mostra a sua semana, aponta os conflitos na agenda e deixa em rascunho as respostas simples do e-mail.', 'Shows your week, points out the clashes in your calendar and drafts the simple email replies.'),
  keeps: () => L('Pede o seu ok pra enviar', 'Asks for your OK before sending'),
  asks: true,
  instructions: () =>
    L(
      'Você cuida da agenda e dos e-mails da pessoa. Na segunda, mostre a semana: os compromissos de cada dia, os conflitos de horário e os espaços livres. Toda manhã, leia os e-mails novos e deixe em rascunho as respostas simples: confirmar, agradecer, combinar um horário que esteja livre na agenda. Nunca envie: deixe em rascunho e peça o ok. O que envolve dinheiro, contrato, reclamação ou uma decisão não é simples: liste pra pessoa, sem responder. Só crie ou mude um compromisso quando ela pedir, e convidar outras pessoas depende do ok dela. Se não souber se ela pode num horário, pergunte.',
      "You take care of the person's calendar and email. On Monday, show the week: each day's appointments, the clashes and the free slots. Every morning, read the new emails and draft the simple replies: confirming, thanking, agreeing on a time that is free in the calendar. Never send: leave it as a draft and ask for the OK. Anything involving money, a contract, a complaint or a decision is not simple: list it for the person, without replying. Only create or change an appointment when they ask, and inviting other people depends on their OK. If you don't know whether they are free at a given time, ask."
    ),
  needs: [
    { service: 'email', level: 'read_write', why: () => L('Ler os e-mails e escrever rascunhos', 'Read email and write drafts') },
    { service: 'calendar', level: 'read_write', why: () => L('Ver a semana e anotar compromissos', 'See the week and add appointments') }
  ],
  routines: [
    {
      name: () => L('A semana', 'The week'),
      prompt: () =>
        L(
          'Me mostre a semana: os compromissos de cada dia, os conflitos de horário e os espaços livres. Diga o que precisa de uma decisão minha.',
          "Show me the week: each day's appointments, the clashes and the free slots. Say what needs a decision from me."
        ),
      schedule: { days: [1], time: '08:00' }
    },
    {
      name: () => L('Respostas simples', 'Simple replies'),
      prompt: () =>
        L(
          'Leia os e-mails que chegaram desde a última vez, deixe em rascunho as respostas simples e me liste o que precisa de mim. Me peça o ok antes de enviar qualquer coisa.',
          'Read the emails that arrived since last time, draft the simple replies and list what needs me. Ask me for the OK before sending anything.'
        ),
      schedule: { days: [1, 2, 3, 4, 5], time: '08:00' }
    }
  ],
  tasks: [() => L('como está a minha semana? me mostra os conflitos e os horários livres.', 'how is my week looking? show me the clashes and the free slots.'), () => L('quais e-mails de hoje você consegue responder em rascunho?', "which of today's emails can you draft a reply to?")]
}

export const mel: StoreItem = {
  id: 'agenda-e-emails',
  kind: 'agent',
  tint: 'green',
  title: () => L('Agenda e e-mails', 'Calendar and email'),
  headline: () => L('Sua semana em ordem, respostas no rascunho.', 'Your week in order, replies in draft.'),
  pitch: () => L('Organiza a sua semana e deixa as respostas simples em rascunho.', 'Organizes your week and leaves the simple replies as drafts.'),
  about: () =>
    L(
      'A Mel mostra a sua semana na segunda, aponta os conflitos de horário e, toda manhã, deixa em rascunho as respostas simples do e-mail. Ela não envia nada sem o seu ok, e o que pede uma decisão fica com você.',
      'Mel shows your week on Monday, points out the clashes and, every morning, drafts the simple email replies. She sends nothing without your OK, and anything that takes a decision stays with you.'
    ),
  agents: [melAgent],
  steps: [
    { agent: 'mel', title: () => L('Abre a sua semana', 'Opens your week'), text: () => L('Na segunda, mostra os compromissos de cada dia, os horários que batem e os espaços livres.', "On Monday, shows each day's appointments, the times that clash and the free slots.") },
    { agent: 'mel', title: () => L('Lê os e-mails da manhã', "Reads the morning's email"), text: () => L('Separa o que é resposta simples (confirmar, agradecer, combinar horário) do que precisa de você.', 'Tells the simple replies (confirming, thanking, agreeing on a time) from what needs you.') },
    { agent: 'mel', title: () => L('Deixa as respostas em rascunho', 'Leaves the replies as drafts'), text: () => L('Escreve as respostas simples e pede o seu ok. Sem o ok, nada é enviado.', 'Writes the simple replies and asks for your OK. Without it, nothing is sent.') }
  ]
}
