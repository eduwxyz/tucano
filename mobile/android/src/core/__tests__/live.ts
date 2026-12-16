// What the live tests share (Kotlin's env, assertNotNullOf and liveLink): a real server, only when
// its setting is there (never committed, never printed).
import { expect } from 'vitest'
import { fetchHttp } from '../Http'
import { Channel, Link } from '../Link'
import { Pairing } from '../Pairing'
import type { Incoming } from '../Wire'

/** A live test's setting: unset or empty is off. */
export function env(name: string): string | null {
  const v = process.env[name]
  return v !== undefined && v.length > 0 ? v : null
}

export function assertNotNullOf<T>(value: T | null | undefined, message = 'nil'): T {
  if (value === null || value === undefined) throw new Error(message)
  return value
}

/** The next thing down the line, or null after `ms`. */
export async function receiveWithin<T>(ch: Channel<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms)
  })
  try {
    return await Promise.race([ch.receive(), late])
  } finally {
    clearTimeout(timer)
  }
}

/** A line to the server in TUCANO_TEST_LINK, open, past its hello. */
export async function liveLink(): Promise<[Link, Channel<Incoming>]> {
  const raw = assertNotNullOf(env('TUCANO_TEST_LINK'))
  const pairing = Pairing.parse(raw)
  if (pairing === null) throw new Error("TUCANO_TEST_LINK isn't a pairing link")
  const token = pairing.token
  if (token === null) throw new Error('TUCANO_TEST_LINK: a link with a token or a device key, not a one-time code')
  // A pinned computer at home can't be reached from node: its certificate is checked natively (Pin).
  const link = new Link(pairing.origin, token, pairing.pin, Link.OPENING, fetchHttp)
  const events = link.incoming()
  const first = await receiveWithin(events, 30_000)
  if (first?.kind !== 'hello') {
    link.stop()
    events.cancel()
    expect.fail(`no hello: ${JSON.stringify(first)}`)
  }
  return [link, events]
}
