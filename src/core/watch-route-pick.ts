// Who answers a sentence spoken to the watch when no agent was named and the person left it to the
// router: the same pickers a channel uses (a classifier like Jev, else the router model), over the
// one sentence. One agent or nothing: "everyone", several, an error or a slow answer send it to the Tuca.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { classifierFor } from '../shared/classifiers'
import { loginsInOrder, nextLogin, type Spent } from '../shared/primary-login'
import { ENGINES, modelInfo, usable, type Agent, type Message, type Person } from '../shared/types'
import { outOfQuota } from './engines/cli'
import { accountDir } from './engines/detect'
import { routeJev } from './jev'
import { promptPeople } from './people'
import { route } from './router'
import type { RunnerDeps } from './runs'

const WAIT_MS = 8_000

export async function pickForWatch(deps: RunnerDeps, spent: Spent, text: string, agents: Agent[], person: Person): Promise<{ agentId: string | null; via?: string }> {
  if (agents.length === 0) return { agentId: null }
  let handle: ReturnType<typeof setTimeout> | undefined
  const timer = new Promise<undefined>((resolve) => { handle = setTimeout(resolve, WAIT_MS, undefined); handle.unref() })
  // A slow router is ignored, not stopped: the route() call has no abort, so it finishes in the background and its receipt still counts.
  const picked = await Promise.race([decide(deps, spent, text, agents, person).catch((e: unknown) => void console.warn('[watch] route', e instanceof Error ? e.message : 'failed')), timer])
  clearTimeout(handle)
  return picked && picked.agents.length === 1 ? { agentId: picked.agents[0]!.id, via: picked.via } : { agentId: null }
}

async function decide(deps: RunnerDeps, spent: Spent, text: string, agents: Agent[], person: Person): Promise<{ agents: Agent[]; via: string } | undefined> {
  const { db, engines } = deps
  const settings = await deps.settings()
  const message: Message = { id: randomUUID(), conversationId: randomUUID(), author: { kind: 'person', id: person.id }, text, at: Date.now() }
  const input = { messages: [message], agents, me: settings.workspaceName, people: promptPeople(db, settings, true), connectors: deps.connectors?.list() }

  // A classifier first when one is chosen for routing; if it fails, the router model decides.
  const routing = classifierFor(settings, 'routing')
  if (routing) {
    const key = await deps.jev?.key('routing')
    if (key) {
      const target = deps.jev?.target?.('routing') ?? routing
      const j = await routeJev({ ...input, key, target, fetch: deps.jev?.fetch })
      if (!('error' in j)) return { agents: j.agents, via: routing.name }
      console.warn('[watch] route classifier failed; the router model decides')
    }
  }

  const model = usable(modelInfo(settings.routerModel)) ?? modelInfo('haiku')!
  const logins = loginsInOrder(settings, model.engine)
  if (!settings.engines[model.engine].installed) return undefined
  const cwd = join(deps.workDir, '_router')
  mkdirSync(cwd, { recursive: true })
  const tried = new Set<string>()
  let r: Awaited<ReturnType<typeof route>> | undefined
  for (let login = nextLogin(logins, { engine: model.engine, spent, now: Date.now(), tried }); login; login = nextLogin(logins, { engine: model.engine, spent, now: Date.now(), tried })) {
    tried.add(login.id)
    const account = login.account && deps.dataDir ? accountDir(deps.dataDir, login.account.id) : undefined
    r = await route({ ...input, engine: engines[model.engine], model: model.id, cwd, account })
    // The watch's sentence is not stored as a message: the receipt keeps the synthetic id so the cost still counts.
    if (r.usage) db.addReceipt({ ...r.usage, model: model.id, ms: r.ms, messageId: message.id, agentId: 'router', engine: model.engine, at: Date.now() })
    if (!('error' in r) || !outOfQuota(r.error)) break
    spent.mark(model.engine, login.id, Date.now())
  }
  if (!r || 'error' in r) return void console.warn('[watch] route model failed')
  return { agents: r.agents, via: model.label || ENGINES[model.engine].label }
}
