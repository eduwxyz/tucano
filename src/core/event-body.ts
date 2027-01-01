// What an event brings to the agent of the routine it starts (routines.ts, hooks-outside.ts): its text up to
// a limit, and how much was left out, so the agent is told instead of answering without the end of it.

export const MAX_EVENT_CHARS = 16_000

export interface EventBody {
  body: string
  missing?: number // characters past the limit, when it was cut
}

export function eventBody(text: string, github = false): EventBody {
  const all = github ? withoutApiLinks(text) : text
  return all.length > MAX_EVENT_CHARS ? { body: all.slice(0, MAX_EVENT_CHARS), missing: all.length - MAX_EVENT_CHARS } : { body: all }
}

// GitHub's own, or a GitHub Enterprise server's.
const API = /^https?:\/\/(api\.github\.com|[^/]+\/api\/v3)(\/|$)/
const NOISE = new Set(['node_id', '_links', 'avatar_url', 'gravatar_id'])
// What a person put in the call themselves (repository_dispatch, workflow_dispatch, a deployment): left as it is.
const THEIRS = new Set(['client_payload', 'inputs', 'payload'])

// Most of a GitHub call is addresses of its API, dozens for each repository and person in it, which push
// what happened (the comment, the review) past the limit. The links a person opens stay.
function withoutApiLinks(text: string): string {
  try {
    return JSON.stringify(lean(JSON.parse(text)))
  } catch {
    return text
  }
}

function lean(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(lean)
  if (!v || typeof v !== 'object') return v
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k, x]) => !NOISE.has(k) && !((k === 'url' || k.endsWith('_url')) && typeof x === 'string' && API.test(x)))
      .map(([k, x]) => [k, THEIRS.has(k) ? x : lean(x)])
  )
}
