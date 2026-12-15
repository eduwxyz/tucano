// One service account with only cloudmessaging.messages.create. Its JSON is a Worker secret.
// Never include tokens, signed assertions, private keys or notification content in logs.
const OAUTH = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'
const encode = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const part = (value) => encode(new TextEncoder().encode(JSON.stringify(value)))
let cached

async function access(account, fetcher) {
  const now = Math.floor(Date.now() / 1000)
  if (cached?.id === account.private_key_id && cached?.until > now) return cached.token
  const pem = account.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const head = part({ alg: 'RS256', typ: 'JWT', kid: account.private_key_id })
  const claim = part({ iss: account.client_email, scope: SCOPE, aud: OAUTH, iat: now, exp: now + 3600 })
  const signed = head + '.' + claim
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signed))
  const response = await fetcher(OAUTH, {
    method: 'POST', signal: AbortSignal.timeout(5000),
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signed + '.' + encode(signature) })
  })
  if (!response.ok) throw new Error('FCM authorization failed')
  const result = await response.json()
  if (!result.access_token) throw new Error('missing FCM access token')
  cached = { id: account.private_key_id, token: result.access_token, until: now + result.expires_in - 120 }
  return cached.token
}

// One authorization per batch. Keep in-flight promises inside their Worker request.
export function androidSender(secret, fetcher) {
  let authorization
  return async (token, note, tag) => {
    const account = JSON.parse(secret)
    authorization ??= access(account, fetcher)
    const bearer = await authorization
    const data = {
      ...(tag ? { server: tag.slice(0, 100) } : {}),
      ...(typeof note.threadId === 'string' ? { threadId: note.threadId.slice(0, 100) } : {}),
      ...(typeof note.conversationId === 'string' ? { conversation: note.conversationId.slice(0, 100) } : {})
    }
    const message = {
      token, data,
      notification: { title: note.title.slice(0, 120), body: typeof note.body === 'string' ? note.body.slice(0, 700) : '' },
      android: {
        priority: 'HIGH', ttl: '86400s', restrictedPackageName: 'sh.tucano.android',
        notification: { channelId: 'agents', sound: 'default', ...(data.conversation ? { tag: (data.server ?? '') + '|' + data.conversation } : {}) }
      }
    }
    const r = await fetcher('https://fcm.googleapis.com/v1/projects/' + account.project_id + '/messages:send', {
      method: 'POST', headers: { authorization: 'Bearer ' + bearer, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(8000), body: JSON.stringify({ message })
    })
    if (r.ok) return 'sent'
    if (r.status === 401) cached = undefined
    const error = (await r.json().catch(() => null))?.error
    // INVALID_ARGUMENT can also mean an invalid payload. Only discard a confirmed stale token.
    if (error?.details?.some(d => d['@type'] === 'type.googleapis.com/google.firebase.fcm.v1.FcmError' && d.errorCode === 'UNREGISTERED')) return 'gone'
    console.error('fcm', r.status)
    return 'failed'
  }
}
