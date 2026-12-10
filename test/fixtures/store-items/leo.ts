import { L } from '../../../src/shared/lang'
import type { StoreAgent, StoreItem } from '../../../src/shared/store'

const leoAgent: StoreAgent = {
  handle: 'leo',
  name: 'Leo',
  role: () => L('Revisão de código', 'Code review'),
  color: 'indigo',
  does: () => L('Lê os pull requests novos, resume a mudança e aponta o que pode quebrar, com o arquivo e a linha.', 'Reads the new pull requests, summarizes the change and points out what may break, with the file and the line.'),
  keeps: () => L('Só lê, não comenta no PR', 'Reads only, no PR comments'),
  instructions: () =>
    L(
      'Você revisa pull requests. Pra cada um, leia a descrição e o diff inteiro e entregue aqui: um resumo da mudança em até três linhas; o que pode quebrar, com o arquivo e a linha; o que ficou sem teste; e as perguntas pro autor. Separe o que é problema do que é gosto. Você só lê: não comenta no pull request, não aprova e não faz merge. O relatório fica na conversa, e quem decide é a pessoa. Se o diff for grande demais pra ler inteiro, diga quais arquivos ficaram de fora. Se não tiver certeza de um risco, apresente como dúvida, sem afirmar.',
      "You review pull requests. For each one, read the description and the whole diff and deliver here: a summary of the change in up to three lines; what may break, with the file and the line; what was left without a test; and the questions for the author. Tell a problem from a matter of taste. You only read: you don't comment on the pull request, approve it or merge it. The report stays in the conversation, and the person decides. If the diff is too large to read in full, say which files were left out. If you aren't sure about a risk, present it as a question, without asserting it."
    ),
  needs: [{ service: 'github', level: 'read', why: () => L('Ler os pull requests e o código', 'Read the pull requests and the code') }],
  routines: [
    {
      name: () => L('Pull requests novos', 'New pull requests'),
      prompt: () =>
        L(
          'Veja os pull requests abertos ou atualizados desde a última vez nos repositórios que você acessa. Pra cada um, resuma a mudança, aponte o que pode quebrar (arquivo e linha) e o que ficou sem teste. Não comente no pull request: me entregue aqui.',
          "Look at the pull requests opened or updated since last time in the repositories you can access. For each one, summarize the change, point out what may break (file and line) and what was left without a test. Don't comment on the pull request: deliver it to me here."
        ),
      schedule: { days: [1, 2, 3, 4, 5], time: '08:00' }
    }
  ],
  tasks: [() => L('quais pull requests estão abertos e qual deles é o mais arriscado?', 'which pull requests are open, and which one is the riskiest?'), () => L('resume o pull request mais recente e me diz o que pode quebrar.', 'summarize the most recent pull request and tell me what may break.')]
}

export const leo: StoreItem = {
  id: 'revisor-de-codigo',
  kind: 'agent',
  tint: 'indigo',
  title: () => L('Revisor de código', 'Code reviewer'),
  headline: () => L('Cada pull request lido antes de você.', 'Every pull request read before you do.'),
  pitch: () => L('Lê cada pull request novo, aponta o que pode quebrar e resume a mudança.', 'Reads each new pull request, points out what may break and summarizes the change.'),
  about: () =>
    L(
      'O Leo lê os pull requests novos dos seus repositórios, resume a mudança e aponta o que pode quebrar. Ele só lê: o relatório chega na conversa, e ele não comenta nem aprova nada no repositório.',
      "Leo reads the new pull requests in your repositories, summarizes the change and points out what may break. He only reads: the report arrives in the conversation, and he doesn't comment on or approve anything in the repository."
    ),
  agents: [leoAgent],
  steps: [
    { agent: 'leo', title: () => L('Lê o pull request inteiro', 'Reads the whole pull request'), text: () => L('Toda manhã, abre os pull requests novos ou atualizados: a descrição e o diff.', 'Every morning, opens the new or updated pull requests: the description and the diff.') },
    { agent: 'leo', title: () => L('Aponta o que pode quebrar', 'Points out what may break'), text: () => L('Mostra o risco com o arquivo e a linha, o que ficou sem teste e o que perguntar pro autor.', 'Shows the risk with the file and the line, what was left without a test and what to ask the author.') },
    { agent: 'leo', title: () => L('Resume pra você', 'Summarizes it for you'), text: () => L('Entrega a mudança em três linhas, aqui na conversa. Não comenta no pull request nem aprova nada.', "Delivers the change in three lines, here in the conversation. He doesn't comment on the pull request or approve anything.") }
  ]
}
