// What an event brings to the agent of the routine it starts: cut at a limit that says so, and a GitHub call without its API links.
import { describe, expect, it } from 'vitest'
import { eventBody, MAX_EVENT_CHARS } from '../src/core/event-body'

const lean = (v: unknown): unknown => JSON.parse(eventBody(JSON.stringify(v), true).body)

describe('what an event brings', () => {
  it('goes whole up to the limit, and past it says how much is missing', () => {
    expect(eventBody('x'.repeat(MAX_EVENT_CHARS))).toEqual({ body: 'x'.repeat(MAX_EVENT_CHARS) })
    expect(eventBody('x'.repeat(MAX_EVENT_CHARS + 7))).toEqual({ body: 'x'.repeat(MAX_EVENT_CHARS), missing: 7 })
  })

  it('GitHub: leaves out its API links, and keeps the ones a person opens', () => {
    expect(
      lean({
        check_run: { url: 'https://api.github.com/repos/a/b/check-runs/1', html_url: 'https://github.com/a/b/runs/1', details_url: 'https://ci.example/1', node_id: 'N' },
        repository: { full_name: 'a/b', url: 'https://ghe.example/api/v3/repos/a/b', keys_url: 'https://ghe.example/api/v3/repos/a/b/keys{/key_id}', homepage: null },
        pull_request: { diff_url: 'https://github.com/a/b/pull/1.diff', _links: { self: { href: 'https://api.github.com/x' } }, labels: [{ url: 'https://api.github.com/l', name: 'bug' }] },
        sender: { login: 'ana', avatar_url: 'https://avatars.githubusercontent.com/u/1', gravatar_id: '' }
      })
    ).toEqual({
      check_run: { html_url: 'https://github.com/a/b/runs/1', details_url: 'https://ci.example/1' },
      repository: { full_name: 'a/b', homepage: null },
      pull_request: { diff_url: 'https://github.com/a/b/pull/1.diff', labels: [{ name: 'bug' }] },
      sender: { login: 'ana' }
    })
  })

  it('GitHub: leaves alone what a person wrote or put in the call', () => {
    const theirs = {
      comment: { body: 'see https://api.github.com/repos/a/b and _links' },
      client_payload: { url: 'https://api.github.com/repos/a/b', node_id: 'mine' }
    }
    expect(lean(theirs)).toEqual(theirs)
    expect(eventBody('payload=%7B%7D', true)).toEqual({ body: 'payload=%7B%7D' }) // sent as a form, not JSON
  })

  it('leaves any other service’s call exactly as it came', () => {
    const text = '{ "url": "https://api.github.com/x",  "node_id": 1 }'
    expect(eventBody(text)).toEqual({ body: text })
  })
})
