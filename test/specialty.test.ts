// An agent made a specialist: each topic studied as a reply in a thread of its DM, what it learned kept as a
// skill of its own, the business itself always studied last, and nothing lost when it stops or the app closes.
import { beforeEach, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { Skills } from '../src/core/skills'
import { Specializer, WEEK_MS, defaultTopics, subjectOf, topicsFrom, type SpecialtyDeps } from '../src/core/specialty'
import { setLang } from '../src/shared/lang'
import type { Agent, Conversation, Message } from '../src/shared/types'
import { keptAt, longAt } from './helpers/cuts'

const agent = (id: string, handle = 'bia'): Agent => ({ id, name: 'Bia', handle, role: 'Distribuição', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const LEARNED = (topic: string): string => `- No começo, comunidade pequena vale mais que anúncio (https://a.example/${encodeURIComponent(topic)}).\n- Lançamento rende poucos dias (https://b.example/x).\n\nFontes: https://a.example https://b.example`

let db: Db
let skills: Skills
let asked: { note: string; task: string; threadId: string; conv: string }[]
let answer: (task: string) => Promise<string | undefined>
let now: number
let stopped: string[]

function specializer(extra: Partial<SpecialtyDeps> = {}): Specializer {
  return new Specializer({
    db,
    skills,
    emit: () => {},
    workspaceName: () => 'Tucano',
    dm: (agentId) => {
      const id = `dm-${agentId}`
      if (!db.conversation(id)) db.createConversation({ id, kind: 'dm', name: agentId, members: [agentId] })
      return id
    },
    reply: async (a: Agent, conv: Conversation, threadId: string, note: string, task: string): Promise<Message | undefined> => {
      asked.push({ note, task, threadId, conv: conv.id })
      const text = await answer(task)
      if (text === undefined) return undefined
      const m: Message = { id: `r${asked.length}`, conversationId: conv.id, threadId, author: { kind: 'agent', id: a.id }, text, at: now, run: { status: 'done' } as Message['run'] }
      db.saveMessage(m)
      return m
    },
    stop: (id) => void stopped.push(id),
    now: () => now,
    ...extra
  })
}
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 50 && !check(); i++) await settle()
}

beforeEach(() => {
  setLang('pt')
  db = new Db(':memory:')
  skills = new Skills({ db, emit: () => {} })
  db.saveAgent(agent('a1'))
  asked = []
  stopped = []
  now = 1_000_000
  answer = async (task) => LEARNED(task.slice(0, 20))
})

describe('studying to be a specialist', () => {
  it('studies each topic in a thread of the DM, keeps each as a skill of its own, and the business last', async () => {
    const sp = specializer()
    const s = sp.start('a1', { area: 'distribuição pro Tucano', topics: ['O mapa dos canais', 'Lançamentos'], sources: ['https://lennysnewsletter.com/p/x'], by: db.ownerId() })
    expect(s.state).toBe('studying')
    expect(s.topics.map((t) => t.title)).toEqual(['Fonte: lennysnewsletter.com/p/x', 'O mapa dos canais', 'Lançamentos', 'O seu caso: Tucano'])
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    const done = db.agent('a1')!.specialty!
    expect(done.topics.every((t) => t.state === 'done' && t.skillId)).toBe(true)
    expect(done.topics[0]!.sources).toBe(4) // every distinct link in what it wrote
    // One thread, one note per topic, the given link read first as a topic of its own, and the business last.
    expect(new Set(asked.map((a) => a.threadId))).toEqual(new Set([s.threadId]))
    expect(asked.map((a) => a.note)).toEqual(['Estudando: Fonte: lennysnewsletter.com/p/x', 'Estudando: O mapa dos canais', 'Estudando: Lançamentos', 'Estudando: O seu caso: Tucano'])
    expect(asked[0]!.task).toContain('https://lennysnewsletter.com/p/x')
    expect(asked[1]!.task).not.toContain('lennysnewsletter')
    expect(asked[3]!.task).toContain('o contexto do workspace')
    // Skills only this agent follows, with what it wrote.
    const mine = db.skills().filter((k) => k.agents.includes('a1'))
    expect(mine).toHaveLength(4)
    const map = mine.find((k) => k.name === 'bia-o-mapa-dos-canais')!
    expect(map).toMatchObject({ state: 'active', agents: ['a1'] })
    expect(map.description).toContain('distribuição pro Tucano')
    expect(map.body).toContain('comunidade pequena')
  })

  it('a topic that taught nothing is marked failed and the rest goes on', async () => {
    answer = async (task) => (task.includes('Lançamentos') ? 'nada' : LEARNED(task))
    const sp = specializer()
    sp.start('a1', { area: 'distribuição', topics: ['O mapa dos canais', 'Lançamentos'], sources: [], by: db.ownerId() })
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    expect(db.agent('a1')!.specialty!.topics.map((t) => t.state)).toEqual(['done', 'failed', 'done'])
  })

  it('stopping ends the reply studying, the topic goes back to waiting, and what was learned stays', async () => {
    let release!: () => void
    answer = async (task) => (task.includes('Lançamentos') ? new Promise<string>((r) => (release = () => r(LEARNED('x')))) : LEARNED(task))
    const sp = specializer()
    const s = sp.start('a1', { area: 'distribuição', topics: ['O mapa dos canais', 'Lançamentos'], sources: [], by: db.ownerId() })
    await until(() => db.agent('a1')!.specialty!.topics[1]!.state === 'studying')
    db.saveMessage({ id: 'working', conversationId: `dm-a1`, threadId: s.threadId, author: { kind: 'agent', id: 'a1' }, text: '', at: now, run: { status: 'working' } as Message['run'] })
    sp.stop('a1')
    release()
    await settle()
    const after = db.agent('a1')!.specialty!
    expect(after.state).toBe('stopped')
    expect(after.topics.map((t) => t.state)).toEqual(['done', 'pending', 'pending'])
    expect(stopped).toEqual(['working'])
    expect(db.skills().filter((k) => k.agents.includes('a1'))).toHaveLength(1)
  })

  it('studying again adds the new topics to what it knows, and never twice the same', async () => {
    const sp = specializer()
    sp.start('a1', { area: 'distribuição', topics: ['Lançamentos'], sources: [], by: db.ownerId() })
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    expect(() => sp.start('a1', { area: 'distribuição', topics: ['Lançamentos', 'O seu caso: Tucano'], sources: [], by: db.ownerId() })).toThrow(/pelo menos um tema/)
    sp.start('a1', { area: 'distribuição', topics: ['Lançamentos', 'SEO'], sources: [], by: db.ownerId() })
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    expect(db.agent('a1')!.specialty!.topics.map((t) => t.title)).toEqual(['Lançamentos', 'O seu caso: Tucano', 'SEO'])
    expect(db.skills().filter((k) => k.agents.includes('a1'))).toHaveLength(3)
  })

  it('refuses a second study at once, and one with no subject', async () => {
    answer = () => new Promise(() => {})
    const sp = specializer()
    sp.start('a1', { area: 'distribuição', topics: ['Lançamentos'], sources: [], by: db.ownerId() })
    expect(() => sp.start('a1', { area: 'distribuição', topics: ['SEO'], sources: [], by: db.ownerId() })).toThrow(/já está estudando/)
    db.saveAgent(agent('a2', 'bia2'))
    expect(() => sp.start('a2', { area: '  ', topics: ['SEO'], sources: [], by: db.ownerId() })).toThrow(/Diga em que/)
  })

  it('goes on after a restart from the topic it was on', async () => {
    answer = () => new Promise(() => {}) // the app closes while it studies
    specializer().start('a1', { area: 'distribuição', topics: ['O mapa dos canais', 'Lançamentos'], sources: [], by: db.ownerId() })
    await until(() => db.agent('a1')!.specialty!.topics[0]!.state === 'studying')
    answer = async (task) => LEARNED(task)
    asked = []
    specializer().resume()
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    expect(asked.map((a) => a.note)).toEqual(['Estudando: O mapa dos canais', 'Estudando: Lançamentos', 'Estudando: O seu caso: Tucano'])
  })

  it('kept weekly, it looks for what changed a week after, and keeps it as one skill replaced each time', async () => {
    const sp = specializer()
    sp.start('a1', { area: 'distribuição', topics: ['Lançamentos'], sources: [], by: db.ownerId() })
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    sp.setWeekly('a1', true)
    asked = []
    sp.sweepWeekly()
    await settle()
    expect(asked).toHaveLength(0) // not a week yet
    now += WEEK_MS + 1
    sp.sweepWeekly()
    await until(() => asked.length === 1 && db.agent('a1')!.specialty!.lastStudiedAt === now)
    expect(asked[0]!.note).toBe('Procurando o que mudou em distribuição')
    now += WEEK_MS + 1
    sp.sweepWeekly()
    await until(() => asked.length === 2 && db.agent('a1')!.specialty!.lastStudiedAt === now)
    const news = db.skills().filter((k) => k.name.startsWith('bia-o-que-mudou'))
    expect(news).toHaveLength(1)
    expect(db.agent('a1')!.specialty!.topics.filter((t) => t.title === 'O que mudou')).toHaveLength(1)
  })

  it('saving the agent never touches its specialty', async () => {
    specializer().start('a1', { area: 'distribuição', topics: ['Lançamentos'], sources: [], by: db.ownerId() })
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    db.saveAgent({ ...db.agent('a1')!, role: 'Outro papel' })
    expect(db.agent('a1')!.specialty?.area).toBe('distribuição')
  })
})

describe('one more thing to study', () => {
  it('a link given while it studies joins the line and is read as a source of its own', async () => {
    let release!: () => void
    answer = async (task) => (task.includes('Lançamentos') ? new Promise<string>((r) => (release = () => r(LEARNED('x')))) : LEARNED(task))
    const sp = specializer()
    sp.start('a1', { area: 'distribuição', topics: ['Lançamentos'], sources: [], by: db.ownerId() })
    await until(() => db.agent('a1')!.specialty!.topics[0]!.state === 'studying')
    sp.add('a1', 'https://www.lennysnewsletter.com/p/first-users?utm=x', db.ownerId())
    release()
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    const s = db.agent('a1')!.specialty!
    expect(s.topics.map((t) => [t.title, t.state])).toEqual([['Lançamentos', 'done'], ['O seu caso: Tucano', 'done'], ['Fonte: lennysnewsletter.com/p/first-users', 'done']])
    expect(asked.at(-1)!.task).toContain('https://www.lennysnewsletter.com/p/first-users?utm=x')
  })

  it('a topic given after it finished starts the study again, in the same thread', async () => {
    const sp = specializer()
    const first = sp.start('a1', { area: 'distribuição', topics: ['Lançamentos'], sources: [], by: db.ownerId() })
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    asked = []
    expect(sp.add('a1', 'SEO pra apps', db.ownerId()).state).toBe('studying')
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    expect(asked.map((a) => [a.note, a.threadId])).toEqual([['Estudando: SEO pra apps', first.threadId]])
    expect(db.agent('a1')!.specialty!.topics.map((t) => t.title)).toEqual(['Lançamentos', 'O seu caso: Tucano', 'SEO pra apps'])
  })
})

describe('a file to study', () => {
  it('has its text taken out, kept, and read as a topic of its own', async () => {
    const kept = new Map<string, string>()
    const sp = specializer({
      extract: async (name, data) => `Texto de ${name}: ${data.toString('utf8')}`,
      files: { keep: (agentId, text) => (kept.set(`${agentId}/f1.txt`, text), `${agentId}/f1.txt`), read: (key) => kept.get(key) }
    })
    sp.start('a1', { area: 'distribuição', topics: ['Lançamentos'], sources: [], by: db.ownerId() })
    await sp.addFile('a1', 'Traction.pdf', Buffer.from('os 19 canais de tração, um por capítulo'), db.ownerId())
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    const topic = db.agent('a1')!.specialty!.topics.find((t) => t.title === 'Arquivo: Traction.pdf')!
    expect(topic).toMatchObject({ state: 'done', file: 'a1/f1.txt' })
    expect(asked.find((a) => a.note === 'Estudando: Arquivo: Traction.pdf')!.task).toContain('os 19 canais de tração')
  })

  it('is kept with no half of an emoji where its text is cut', async () => {
    const kept: string[] = []
    const sp = specializer({ extract: async (_, data) => data.toString(), files: { keep: (agentId, text) => `${agentId}/f${kept.push(text)}.txt`, read: () => 'texto' } })
    sp.start('a1', { area: 'distribuição', topics: ['Lançamentos'], sources: [], by: db.ownerId() })
    await Promise.all(longAt(80_000).map(async (text, i) => await sp.addFile('a1', `f${i}.txt`, Buffer.from(text), db.ownerId())))
    expect(kept.map((text, i) => text === keptAt(80_000)[i])).toStrictEqual([true, true, true])
    await until(() => db.agent('a1')?.specialty?.state === 'done')
  })

  it('says so when the file has no text, and adds nothing', async () => {
    const sp = specializer({ extract: async () => '  ', files: { keep: () => 'x', read: () => undefined } })
    sp.start('a1', { area: 'distribuição', topics: ['Lançamentos'], sources: [], by: db.ownerId() })
    await expect(sp.addFile('a1', 'foto.pdf', Buffer.from(''), db.ownerId())).rejects.toThrow(/Não achei texto em foto.pdf/)
    expect(db.agent('a1')!.specialty!.topics.some((t) => t.file)).toBe(false)
  })
})

describe('its own instructions, once it studied', () => {
  it('writes them from what it learned and leaves them as a card to approve, after the last topic', async () => {
    const proposed: { conv: string; text: string }[] = []
    const INSTRUCTIONS = '**O que eu faço.** Cuido da distribuição do Tucano. **Como eu trabalho.** Vídeo curto antes de texto. **O que eu evito.** Anúncio pago cedo. **Quando eu pergunto.** Antes de publicar.'
    answer = async (task) => (task.includes('suas próprias instruções') ? INSTRUCTIONS : LEARNED(task))
    db.saveAgent({ ...agent('a1'), instructions: 'Cuidar da distribuição do Tucano.' })
    const sp = specializer({ propose: (_a, conv, text) => void proposed.push({ conv, text }) })
    sp.start('a1', { area: 'distribuição', topics: ['Lançamentos'], sources: [], by: db.ownerId() })
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    expect(asked.map((a) => a.note)).toEqual(['Estudando: Lançamentos', 'Estudando: O seu caso: Tucano', 'Escrevendo as próprias instruções'])
    expect(asked[2]!.task).toContain('Cuidar da distribuição do Tucano.')
    expect(proposed).toEqual([{ conv: 'dm-a1', text: INSTRUCTIONS }])
    // The agent's instructions stay as they were until the person applies the card.
    expect(db.agent('a1')!.instructions).toBe('Cuidar da distribuição do Tucano.')
  })

  it('proposes long ones with no half of an emoji where they are cut', async () => {
    const proposed: string[] = []
    answer = async (task) => (task.includes('suas próprias instruções') ? `${'x'.repeat(7999)}😀 and more` : LEARNED(task))
    db.saveAgent({ ...agent('a1'), instructions: longAt(2000)[1]! })
    const sp = specializer({ propose: (_a, _c, text) => { proposed.push(text) } })
    sp.start('a1', { area: 'distribuição', topics: ['Lançamentos'], sources: [], by: db.ownerId() })
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    expect(proposed).toStrictEqual(['x'.repeat(7999)])
    // The ones it has now, which it reads to write these, are cut the same way.
    expect(asked.at(-1)?.task).toContain(`${keptAt(2000)[1]}\n`)
  })

  it('proposes nothing when no topic taught anything', async () => {
    const proposed: string[] = []
    answer = async () => 'nada'
    const sp = specializer({ propose: (_a, _c, text) => void proposed.push(text) })
    sp.start('a1', { area: 'distribuição', topics: ['Lançamentos'], sources: [], by: db.ownerId() })
    await until(() => db.agent('a1')!.specialty!.state === 'done')
    expect(proposed).toEqual([])
    expect(asked).toHaveLength(2)
  })
})

describe('an agent drafted from what it will do', () => {
  it('takes the name, role, subject and topics the model gives, and never a name already taken', async () => {
    const ask = async (): Promise<string> => 'Aqui: {"name": "Bia", "role": "Distribuição", "area": "distribuição de apps de IA", "topics": ["O mapa dos canais", "Lançamentos", "Como medir"]}'
    expect(await specializer({ ask }).draft('Cuidar da distribuição do Tucano', ['Lia'])).toEqual({ name: 'Bia', role: 'Distribuição', area: 'distribuição de apps de IA', topics: ['O mapa dos canais', 'Lançamentos', 'Como medir'] })
    expect((await specializer({ ask }).draft('Cuidar da distribuição do Tucano', ['bia'])).name).toBe('Leo')
  })

  it('still drafts one with no model, or an answer that is not JSON', async () => {
    const plain = await specializer().draft('Cuidar da distribuição do Tucano: onde divulgar e o que medir', ['Bia'])
    expect(plain).toEqual({ name: 'Leo', role: 'Distribuição do Tucano', area: 'distribuição do Tucano', topics: defaultTopics() })
    expect(await specializer({ ask: async () => 'não sei' }).draft('Cuidar da distribuição do Tucano: onde divulgar e o que medir', ['Bia'])).toEqual(plain)
  })
})

describe('the topics suggested', () => {
  it('reads one topic per line, without bullets, numbers or repeats', () => {
    expect(topicsFrom('1. O mapa dos canais\n- Lançamentos\n• lançamentos\n\n"Como medir"\nok')).toEqual(['O mapa dos canais', 'Lançamentos', 'Como medir'])
  })

  it('falls back to a general list with no model, or an answer that reads as nothing', async () => {
    expect(await specializer().suggest('distribuição')).toEqual(defaultTopics())
    expect(await specializer({ ask: async () => 'hmm' }).suggest('distribuição')).toEqual(defaultTopics())
    expect(await specializer({ ask: async () => 'Canais\nLançamentos\nMétricas' }).suggest('distribuição')).toEqual(['Canais', 'Lançamentos', 'Métricas'])
  })
})

describe('the subject of a job, with no model to draft it', () => {
  const STOPS = /\s(?:a|o|as|os|de|da|do|das|dos|e|em|no|na|para|pra|com|the|of|to|and|in|on|for|with)$/i
  it('is a short noun phrase: no verb first, no "whose", never cut on an article or a preposition', async () => {
    const job = 'Cuidar da divulgação da minha confeitaria no Instagram: o que postar, quando e o que medir'
    expect(subjectOf(job)).toBe('divulgação no Instagram')
    const d = await specializer().draft(job, ['Bia'])
    expect(d).toMatchObject({ role: 'Divulgação no Instagram', area: 'divulgação no Instagram' })
    expect(d.role).not.toMatch(STOPS)
    expect(d.area.split(' ').length).toBeLessThanOrEqual(5)
  })

  it('reads the Leve examples and English the same way', () => {
    expect(subjectOf('Alguém pra cuidar das minhas contas e me avisar antes de vencer')).toBe('contas')
    expect(subjectOf('Alguém pra organizar meu e-mail e a minha agenda')).toBe('e-mail')
    expect(subjectOf('Look after my bills and tell me before they are due')).toBe('bills')
    expect(subjectOf('Responder os clientes do site com o nosso tom de voz')).toBe('clientes do site')
    for (const job of ['Cuidar da parte de vendas para pequenas empresas da região de Salvador', 'Escrever posts sobre o lançamento do app na loja', 'Planejar viagens e compras'])
      expect(subjectOf(job)).not.toMatch(STOPS)
  })

  it('is empty when there is no subject at all, and the draft still has a role', async () => {
    expect(subjectOf('fazer')).toBe('')
    expect((await specializer().draft('ajudar', ['Bia'])).role).toBe('Ajudar')
  })
})
