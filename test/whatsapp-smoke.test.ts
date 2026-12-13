// The WhatsApp service with the real link program (native/whatsapp, built by
// `node scripts/whatsapp-link.mjs <os> <arch>`), end to end and with no phone: a number is added,
// its QR code must reach the number's state through the whole path, then the number is removed and
// its program must exit and its session files go. Nothing is ever scanned and no pairing code is
// asked for. It talks to WhatsApp's servers, so it only runs when asked:
//
//   TUCANO_WHATSAPP_SMOKE=1 npx vitest run test/whatsapp-smoke.test.ts
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WhatsApp } from '../src/core/whatsapp'
import { resolveLinkBinary } from '../src/core/whatsapp/link'
import { realLink } from '../src/core/whatsapp/qr'

const SMOKE = process.env['TUCANO_WHATSAPP_SMOKE'] === '1'

// Whether a process still runs with this session database on its command line.
const running = (db: string): boolean => {
  try {
    return execFileSync('pgrep', ['-f', db], { encoding: 'utf8' }).trim().length > 0
  } catch {
    return false // pgrep exits 1 when nothing matches
  }
}

describe.runIf(SMOKE)('WhatsApp with the real link program', () => {
  it('shows a QR code for a new number, and removing it ends its program and its session', async () => {
    expect(resolveLinkBinary(), 'build it with: node scripts/whatsapp-link.mjs mac arm64').toBeDefined()
    const dir = mkdtempSync(join(tmpdir(), 'wa-smoke-'))
    const exits: { code: number | null; signal: NodeJS.Signals | null; restartInMs?: number }[] = []
    const wa = new WhatsApp({
      dir,
      agents: () => [],
      changed: () => {},
      wake: () => {},
      artifact: () => undefined,
      link: (opts, hooks) => realLink(opts, { ...hooks, exit: (i) => (exits.push(i), hooks.exit?.(i)) })
    })
    try {
      const n = await wa.add({ name: 'Smoke', description: '' })
      const db = join(dir, 'whatsapp-links', `${n.id}.db`)
      let qr = ''
      await expect
        .poll(
          async () => {
            const v = (await wa.state()).numbers[0]
            if (v?.error) throw new Error(v.error)
            qr = v?.qr ?? ''
            return v?.status
          },
          { timeout: 45_000, interval: 250 }
        )
        .toBe('pairing')
      expect(qr.length).toBeGreaterThan(20)
      expect(existsSync(db)).toBe(true)
      expect(running(db)).toBe(true)

      await wa.remove(n.id)
      expect(exits.length).toBeGreaterThan(0)
      expect(exits.every((e) => e.restartInMs === undefined)).toBe(true)
      expect(running(db)).toBe(false)
      for (const f of [db, `${db}-wal`, `${db}-shm`]) expect(existsSync(f), f).toBe(false)
      expect((await wa.state()).numbers).toEqual([])
      console.log(`[smoke] QR of ${qr.length} characters reached the number; the program exited with ${JSON.stringify(exits.at(-1))}`)
    } finally {
      await wa.stop()
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
