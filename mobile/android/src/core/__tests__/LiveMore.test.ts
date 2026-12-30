import { describe, expect, test } from 'vitest'
import {
  EngineStatus, HarnessMcp, LocalSkill, Snapshot, UsageReport, WikiChange, WikiIndex, WikiReview, WikiSource, WikiVersion, at, obj, plain,
} from '../Models'
import { env, liveLink } from './live'

/**
 * The rest of what the app reads, against a real server: usage, the wiki's extras, the server's own
 * skills and MCPs, artifacts, computers. Only with TUCANO_TEST_MORE. Reads only, plus one tiny upload.
 */
describe.skipIf(!env('TUCANO_TEST_LINK') || !env('TUCANO_TEST_MORE'))('LiveMoreTests', () => {
  test('usage, wiki extras, local skills and MCPs, artifacts, computers, upload', async () => {
    const [link, events] = await liveLink()
    const snap = await link.call('snapshot', Snapshot)
    const kinds = [...new Set(snap.artifacts.map((a) => a.kind).filter((k): k is string => k !== null))].sort()
    console.log(
      `artifacts: ${snap.artifacts.length} (${kinds.join(',')}), computers: ${JSON.stringify(snap.computers.map((c) => `${c.state ?? '?'}/${c.services?.length ?? 0}`))}, browsers: ${snap.browsers.length}, memories: ${snap.memories.length} pending ${snap.memories.filter((m) => m.state === 'pending').length}`,
    )
    const img = snap.artifacts.find((a) => a.kind === 'image')
    if (img !== undefined) {
      const data = await link.fetch(img.path)
      console.log(`artifact image: ${data.length} bytes`)
      expect(data.length).toBeGreaterThan(100)
    }
    const usage = await link.call('usage', UsageReport)
    console.log(`usage: total ${Math.trunc(usage.total ?? 0)}, who ${usage.who?.length ?? 0}, days ${usage.days?.length ?? 0}`)
    const review = await link.call('wikiReview', WikiReview)
    console.log(`wiki review: findings ${review.findings?.length ?? 0}, running ${review.running ?? false}`)
    const sources = await link.call('wikiSources', WikiSource.list)
    console.log(`wiki sources: ${sources.length}`)
    const schema = plain(await link.call('wikiSchema')) ?? ''
    console.log(`wiki schema: ${schema.length} chars`)
    const index = await link.call('wiki', WikiIndex)
    const p = index.pages[0]
    if (p !== undefined) {
      const h = await link.call('wikiHistory', { title: p.title }, WikiVersion.list)
      console.log(`history of '${p.title}': ${h.length}`)
    }
    const applied = await link.call('wikiChanges', { state: 'applied' }, WikiChange.list)
    console.log(`applied wiki changes: ${applied.length}`)
    const skills = await link.call('localSkills', LocalSkill.list)
    console.log(`server's own skills: ${skills.length}`)
    const mcps = await link.call('harnessMcps', HarnessMcp.list)
    console.log(`server's MCPs: ${mcps.length}`)
    const engines = obj(at(snap.settings.raw, 'engines'))
    if (engines !== undefined) {
      const words: string[] = []
      for (const [k, v] of Object.entries(engines)) {
        try {
          const it = EngineStatus.decode(v)
          words.push(`${k}=${it.installed === true ? (it.loggedIn === true ? 'ok' : 'no login') : 'missing'}`)
        } catch {
          /* not one the app reads */
        }
      }
      console.log('engines: ' + words.sort().join(' '))
    }
    const path = await link.upload(new TextEncoder().encode('teste do app Android\n'), 'teste-app-android.txt', true)
    console.log(`uploaded to ${path}`)
    expect(path.endsWith('.txt')).toBe(true)
    link.stop()
    events.cancel()
  }, 120_000)
})
