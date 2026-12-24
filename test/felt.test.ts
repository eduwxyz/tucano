// The plush: every character an agent can take has its fur, a new agent is born in it, and the dye keeps the
// agent's color with shade under it and light over it.
import { examples, validateAvatar, type AvatarDefinition } from 'open-bot-avatar'
import { describe, expect, it } from 'vitest'
import { cleanLook } from '../src/core/agent-look'
import { agentFromDraft } from '../src/core/tuca'
import gallery from '../src/renderer/src/assets/bot-avatars.json'
import { dye, eyesOf, hasFelt, MOMENTS } from '../src/renderer/src/felt'
import { hatOf } from '../src/renderer/src/components/AgentHat'
import { FACE, FELT_LOOK } from '../src/shared/felt'

const ALL = [FACE, ...examples, ...(gallery as AvatarDefinition[])]

describe('plush', () => {
  it('is there for every character, and stays on through the look check', () => {
    expect(validateAvatar(FACE)).toMatchObject({ ok: true })
    for (const a of ALL) {
      expect(hasFelt(a.id), a.id).toBe(true)
      expect(cleanLook({ avatar: a, avatarFinish: 'felt' as const })).toMatchObject({ avatar: { id: a.id }, avatarFinish: 'felt' })
    }
    expect(hasFelt('someone-elses')).toBe(false)
  })

  it('has a Christmas hat for every character', () => {
    for (const a of ALL) expect(hatOf(a.id), a.id).toBeTruthy()
    expect(hatOf('someone-elses')).toBeUndefined()
  })

  it('is what a new agent is born with', () => {
    const made = agentFromDraft({ name: 'Rafa', role: 'Suporte', color: 'green', instructions: 'x', modelId: 'sonnet', effort: 'low', web: true, grants: {} }, [], 1000)
    expect(made).toMatchObject(FELT_LOOK)
  })

  it('dyes the middle gray in the color itself, darker below and lighter above, and leaves the outline alone', () => {
    const px = new Uint8ClampedArray([0, 0, 0, 255, 128, 128, 128, 200, 255, 255, 255, 0])
    dye(px, '#3b9eea')
    const [deep, mid, pale] = [0, 4, 8].map((i) => [...px.slice(i, i + 3)])
    for (const [i, c] of [0x3b, 0x9e, 0xea].entries()) {
      expect(Math.abs(mid![i]! - c)).toBeLessThanOrEqual(2)
      expect(deep![i]!).toBeLessThan(c)
      expect(pale![i]!).toBeGreaterThan(c)
    }
    expect([px[3], px[7], px[11]]).toEqual([255, 200, 0])
  })

  it('keeps both eyes apart and inside the picture in every look, small faces too', () => {
    for (const a of ALL)
      for (const size of [18, 24, 40, 96])
        for (const look of ['calm', 'wide', 'noticing', ...MOMENTS.map((m) => m.look)] as const) {
          const [l, r] = eyesOf(a.eyes as Parameters<typeof eyesOf>[0], look, size)
          expect(l!.x - l!.w / 2, `${a.id} ${look} ${size}`).toBeGreaterThan(5)
          expect(r!.x + r!.w / 2, `${a.id} ${look} ${size}`).toBeLessThan(95)
          expect(r!.x, `${a.id} ${look} ${size}`).toBeGreaterThan(l!.x)
        }
  })
})
