import { randomUUID } from 'node:crypto'
import { L } from '../shared/lang'
import type { Agent } from '../shared/types'
import { FELT_LOOK } from '../shared/felt'
import { NEW_INSTALL_SKIN } from '../shared/skins'
import type { Db } from './db'

export function initializeWorkspace(db: Db, env: NodeJS.ProcessEnv = process.env): void {
  if (!db.created) return
  db.setSettings({ skin: NEW_INSTALL_SKIN, looksSeen: true })
  // Demo seeding belongs to the original test install, never a workspace made
  // from the switcher. Even in fake mode those follow the normal introduction.
  const demo = env['TUCANO_DEFAULT_WORKSPACE'] !== '0' &&
    (env['TUCANO_SEED'] === '1' || (env['TUCANO_FAKE_ENGINES'] === '1' && env['TUCANO_SEED'] !== '0'))
  if (demo) seed(db)
  // A new install starts with the short sidebar; a workspace made from the switcher is someone's who knows the app.
  else db.setSettings({ onboarding: { done: false, ...(env['TUCANO_DEFAULT_WORKSPACE'] !== '0' ? { fresh: true } : {}) } })
}

// First run: a small team and three channels, so there is someone to talk to.
export function seed(db: Db): void {
  const agent = (a: Omit<Agent, 'id' | 'used' | 'grants' | 'memory' | 'computer' | 'archived'>): Agent => ({ ...a, ...FELT_LOOK, id: randomUUID(), used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
  const lia = agent({
    name: 'Lia',
    handle: 'lia',
    role: L('core.seed.engineering'),
    color: 'sky',
    instructions: L('core.seed.helpsWithCodeArchitecture'),
    modelId: 'sonnet',
    effort: 'medium',
    limit: 3_000_000
  })
  const theo = agent({
    name: 'Theo',
    handle: 'theo',
    role: L('core.seed.data'),
    color: 'violet',
    instructions: L('core.seed.answersQuestionsAboutMetrics'),
    modelId: 'gpt-5.6-luna',
    effort: 'medium',
    limit: 2_000_000
  })
  const nina = agent({
    name: 'Nina',
    handle: 'nina',
    role: L('core.seed.content'),
    color: 'rose',
    instructions: L('core.seed.writesPostsAdsAndCopyInMy'),
    modelId: 'sonnet',
    effort: 'low',
    limit: 2_000_000
  })

  db.tx(() => {
    for (const a of [lia, theo, nina]) db.saveAgent(a)
    db.createConversation({ id: randomUUID(), kind: 'channel', name: L('core.seed.engineering2'), members: [lia.id, theo.id] })
    db.createConversation({ id: randomUUID(), kind: 'channel', name: L('core.seed.data2'), members: [theo.id] })
    db.createConversation({ id: randomUUID(), kind: 'channel', name: L('core.seed.content2'), members: [nina.id] })
  })
}
