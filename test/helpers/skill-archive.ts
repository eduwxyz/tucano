import type { CoreEvent, Request, Response } from '../../src/shared/rpc'
import type { Skill } from '../../src/shared/types'
import { getState, holdToasts, start } from '../../src/renderer/src/store'

export const skill = (name: string, state: Skill['state'] = 'active'): Skill => ({
  id: `id-${name}`, state, name, description: 'When needed', body: 'Recipe', agents: [], createdAt: 0, updatedAt: 0
})

// Drive the real renderer port. Replies and saved-state events can arrive independently.
export async function skillPort(skills: Skill[]) {
  const requests: Request[] = []
  const port = {
    onmessage: null as ((message: { data: unknown }) => void) | null,
    postMessage(request: Request) {
      if (request.method === 'snapshot') {
        const state = getState()
        const result = {
          ...state, skills, settings: { ...state.settings, language: 'en' }, messages: [],
          you: 'ana', people: [{ id: 'ana', name: 'Ana', role: 'admin', about: '' }]
        }
        port.onmessage!({ data: { id: request.id, result } })
      } else if (request.method === 'report') {
        port.onmessage!({ data: { id: request.id, result: { skills: [] } } })
      } else requests.push(request)
    }
  }
  Object.assign(window, {
    tucano: {
      viewing() {}, onNavigate() {},
      connect() {
        window.dispatchEvent(Object.assign(new window.Event('message'), { source: window, data: 'core:port', ports: [port] }))
      }
    }
  })
  await start()
  holdToasts(true)
  getState().toasts = []
  const emit = (event: CoreEvent): void => port.onmessage!({ data: { event } })
  const reply = (index: number, response: Omit<Response, 'id'> | { transport: number } = {}): void =>
    port.onmessage!({ data: { id: requests[index]!.id, ...response } })
  return { requests, emit, reply }
}
