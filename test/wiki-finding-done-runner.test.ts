// wiki_finding_done in a real run: the tool is offered only to a writer, the assigned agent's call
// closes the finding, and a wrong agent or a change waiting for review is refused without a removal.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Agent, EngineId, Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { callTool, fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { Runner } from '../src/core/runs'
import { Wiki } from '../src/core/wiki'
import { setLang } from '../src/shared/lang'

setLang('en')
let root: string
let db: Db
let wiki: Wiki
let gateway: Gateway
let id: string
let key: string
const textOf = (r: unknown): string => ((r as { content?: { text?: string }[] }).content ?? []).map((c) => c.text ?? '').join('\n')
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, wiki: 'read_write', ...extra })

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'tucano-finding-done-run-'))
  db = new Db(join(root, 'core.db'))
  wiki = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db') })
  wiki.init(false)
  db.saveAgent(agent('lia'))
  db.saveAgent(agent('theo'))
  db.saveAgent(agent('nina', { wiki: 'read' }))
  db.createConversation({ id: 'dm', kind: 'dm', name: 'lia', members: ['lia'] })
  db.createConversation({ id: 'dm-theo', kind: 'dm', name: 'theo', members: ['theo'] })
  db.createConversation({ id: 'dm-nina', kind: 'dm', name: 'nina', members: ['nina'] })
  wiki.save({ title: 'Release discipline', body: 'A dated promise.', by: 'me', byName: 'Ana' })
  wiki.setFindings([{ key: 'stale:release-discipline', kind: 'stale', pages: ['Release discipline'], text: 'The date is out of date.' }])
  id = wiki.findings()[0]!.id
  key = wiki.findingKey(id)!
  wiki.setAsked(key, { agentId: 'lia', handle: 'lia', at: 1, conversationId: 'dm' })
  gateway = new Gateway()
  await gateway.start()
})
afterEach(async () => {
  await gateway.stop()
  wiki.close()
  db.close()
  rmSync(root, { recursive: true, force: true })
})

const runnerWith = (calls: [string, Record<string, unknown>][], seen: Turn[] = []): Runner => {
  const ids: EngineId[] = ['claude', 'codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint']
  const scripted: Engine = {
    id: 'claude',
    async *run(turn: Turn) {
      seen.push(turn)
      if (!turn.mcpUrl) {
        yield { type: 'done', text: 'ok', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
        return
      }
      const out: string[] = []
      for (const [name, args] of calls) out.push(textOf(await callTool(turn.mcpUrl, name, args).catch((e: Error) => `Erro: ${e.message}`)))
      yield { type: 'done', text: out.join('\n---\n'), usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
    }
  }
  const engines = Object.fromEntries(ids.map((e) => [e, e === 'claude' ? scripted : fakeEngine(e)])) as Record<EngineId, Engine>
  const settings = { workspaceName: 'Ana', context: '', routerModel: 'haiku', memoryModel: 'haiku', engines: Object.fromEntries(ids.map((e) => [e, { installed: true, loggedIn: true }])) } as unknown as Settings
  return new Runner({ db, wiki, gateway, engines, settings: async () => settings, emit: () => {}, workDir: join(root, 'work'), dataDir: root })
}
const say = async (runner: Runner, conversation: string, text: string): Promise<void> => {
  await runner.send(conversation, text, [], undefined, db.owner().id)
  await runner.idle()
}
const replies = (conversation: string): string[] => db.messages().filter((m) => m.conversationId === conversation && m.author.kind === 'agent').map((m) => m.text)

describe('wiki_finding_done in a reply', () => {
  it('closes the finding when the assigned writer calls it with the id', async () => {
    const runner = runnerWith([['wiki_finding_done', { id }]])
    await say(runner, 'dm', 'call wiki_finding_done with {"id":"' + id + '"}')
    expect(replies('dm').at(-1)).toContain('no longer on the review list')
    expect(wiki.findingState(id)).toBe('resolved')
    expect(wiki.asked(key)).toBeUndefined()
    expect(wiki.findings()).toHaveLength(0)
  })

  it('refuses a different agent and leaves the finding and its asked state alone', async () => {
    const runner = runnerWith([['wiki_finding_done', { id }]])
    await say(runner, 'dm-theo', 'call wiki_finding_done with {"id":"' + id + '"}')
    expect(replies('dm-theo').at(-1)).toContain('another agent')
    expect(wiki.findingState(id)).toBe('open')
    expect(wiki.asked(key)).toMatchObject({ agentId: 'lia' })
  })

  it('does not offer the tool to an agent with only read access', async () => {
    const runner = runnerWith([['wiki_finding_done', { id }]])
    await say(runner, 'dm-nina', 'call wiki_finding_done with {"id":"' + id + '"}')
    expect(replies('dm-nina').at(-1)).toContain('Tool not allowed: wiki_finding_done')
    expect(wiki.findingState(id)).toBe('open')
  })

  it('refuses a finding with a proposed change waiting for review', async () => {
    wiki.setFindings([{ key: 'stale:release-discipline', kind: 'stale', pages: ['Release discipline'], text: 'The date is out of date.', ops: [{ op: 'replace', page: 'Release discipline', old: 'dated', new: 'current' }] }])
    const withChange = wiki.findings()[0]!
    wiki.setAsked(wiki.findingKey(withChange.id)!, { agentId: 'lia', handle: 'lia', at: 1, conversationId: 'dm' })
    const runner = runnerWith([['wiki_finding_done', { id: withChange.id }]])
    await say(runner, 'dm', 'call wiki_finding_done with {"id":"' + withChange.id + '"}')
    expect(replies('dm').at(-1)).toContain('change is waiting for review')
    expect(wiki.findingState(withChange.id)).toBe('open')
  })
})
