import { describe, expect, test } from 'vitest'
import { ConnectorView } from '../ConnectorViews'
import { Connector, Run, type JSON } from '../Models'
import { Navigation } from '../Navigation'

/** A connector's views under a reply. */
describe('ConnectorViewsTests', () => {
  test('a reply and a connector say what they have, and an older server says nothing', () => {
    expect(Run.decode({ status: 'done', views: ['v1', 'v2'] }).views).toEqual(['v1', 'v2'])
    expect(Run.decode({ status: 'done' }).views).toEqual([])
    expect(Connector.decode({ id: 'c', views: { on: true, domains: ['https://esm.sh'] } }).views).toEqual({ on: true, domains: ['https://esm.sh'] })
    expect(Connector.decode({ id: 'c', views: { on: false, domains: [] } }).views?.on).toBe(false)
    expect(Connector.decode({ id: 'c' }).views).toBeNull()
  })

  test('asks once per connector, on its newest view', () => {
    const all: JSON[] = [
      { id: 'v1', connectorId: 'c1', name: 'Board', domains: [], state: 'on', page: 'ab', input: {}, result: {} },
      { id: 'v2', connectorId: 'c2', name: 'Mapa', domains: ['https://esm.sh'], state: 'ask' },
      { id: 'v3', connectorId: 'c2', name: 'Mapa', domains: ['https://esm.sh', 'https://mapa.example'], state: 'ask' },
    ]
    const cards = ConnectorView.cards(all.map((j) => ConnectorView.read(j)!))
    expect(cards.map((v) => [v.id, v.asking])).toEqual([['v1', false], ['v3', true]])
    expect(ConnectorView.read(null)).toBeNull()
  })

  test("opens on the server's own address", () => {
    const v = ConnectorView.read({ id: '0f8fad5b-d9cb-469f-a165-70867728950e', state: 'on' })!
    for (const origin of ['https://ana.example.com', 'https://192.168.0.7:47800']) {
      const url = ConnectorView.page(v, origin)
      expect(url).toBe(`${origin}/?view=0f8fad5b-d9cb-469f-a165-70867728950e`)
      expect(Navigation.decide(url, origin)).toBe('stay')
    }
  })
})
