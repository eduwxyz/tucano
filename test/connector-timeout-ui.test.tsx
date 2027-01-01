// Custom connector timeout UI: shown in Add custom and in ConnectorDetails for custom connectors only.
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Connector, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { AddConnector, ConnectorDetails } = await import('../src/renderer/src/components/Connectors')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const customLocal: Connector = { id: 'c1', name: 'Xcode', kind: 'stdio', command: 'xcrun', args: ['mcpbridge'], envKeys: [], auth: 'none', tools: [], status: 'connected' }
const customRemote: Connector = { id: 'c2', name: 'Internal', kind: 'remote', url: 'https://mcp.example.com/mcp', args: [], envKeys: [], auth: 'token', timeoutSeconds: 300, tools: [], status: 'connected' }
const catalogLinear: Connector = { id: 'c3', name: 'Linear', kind: 'remote', url: 'https://mcp.linear.app/mcp', args: [], envKeys: [], auth: 'oauth', tools: [], status: 'connected' }
const nodeMac: Connector = { id: 'c4', name: 'MacBook', kind: 'remote', url: 'tucano-node://mac-1', args: [], envKeys: [], auth: 'none', tools: [], status: 'connected' }

beforeEach(() => {
  setLang('pt')
  fake = { ...getState(), ready: true, people: [ana], you: 'ana', agents: [], connectors: [customLocal, customRemote, catalogLinear, nodeMac], tabs: {} }
})
afterEach(() => vi.clearAllMocks())

describe('custom connector timeout UI', () => {
  it('shows the optional timeout field in AddConnector with bounds 1..900 and default 120', () => {
    const html = renderToStaticMarkup(<AddConnector onDone={() => {}} />)
    expect(html).toContain('Tempo limite por chamada (segundos)')
    expect(html).toContain('min="1"')
    expect(html).toContain('max="900"')
    expect(html).toContain('placeholder="120"')
  })

  it('shows the timeout editor in ConnectorDetails for custom local and remote connectors', () => {
    const localHtml = renderToStaticMarkup(<ConnectorDetails c={customLocal} onClose={() => {}} />)
    expect(localHtml).toContain('Tempo limite por chamada (s)')
    expect(localHtml).not.toContain('Usar padrão')

    const remoteHtml = renderToStaticMarkup(<ConnectorDetails c={customRemote} onClose={() => {}} />)
    expect(remoteHtml).toContain('Tempo limite por chamada (s)')
    expect(remoteHtml).toContain('value="300"')
    expect(remoteHtml).toContain('Usar padrão')
  })

  it('hides the timeout editor in ConnectorDetails for catalog and node connectors', () => {
    expect(renderToStaticMarkup(<ConnectorDetails c={catalogLinear} onClose={() => {}} />)).not.toContain('Tempo limite por chamada')
    expect(renderToStaticMarkup(<ConnectorDetails c={nodeMac} onClose={() => {}} />)).not.toContain('Tempo limite por chamada')
  })
})
