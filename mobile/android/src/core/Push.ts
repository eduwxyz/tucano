import { obj, str, type JSON } from './Models'

/** The paired Tucano only sees the opaque handle, never the phone's FCM token. */
export async function pushHandle(token: string, signal: AbortSignal, muted: string[] = []): Promise<string> {
  const res = await fetch('https://tucano.sh/api/push/register', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ platform: 'android', token, ...(muted.length ? {muted} : {}) }), signal,
  })
  if (!res.ok) throw new Error('Push registration failed')
  const result: JSON = await res.json()
  if (muted.length && obj(result)?.filtered !== true) throw new Error('Filters unavailable')
  const handle = str(obj(result)?.handle)
  if (!handle) throw new Error('Missing push handle')
  return handle
}
