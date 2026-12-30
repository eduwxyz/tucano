import { describe, expect, test } from 'vitest'
import { Agent, type DecodableLike, Message, Run, Snapshot, decodeWith, parseJSON } from '../Models'
import { Org } from '../Org'
import { Incoming } from '../Wire'

/** Who answers to whom (OrgTests.swift). */
describe('OrgTests', () => {
  // orion ← atlas, bento, clara; bento ← nico, vera; clara ← otto; solo alone
  const team = [
    new Agent({ id: 'orion', name: 'Orion' }), new Agent({ id: 'atlas', name: 'Atlas', reportsTo: 'orion' }), new Agent({ id: 'bento', name: 'Bento', reportsTo: 'orion' }),
    new Agent({ id: 'clara', name: 'Clara', reportsTo: 'orion' }), new Agent({ id: 'nico', name: 'Nico', reportsTo: 'bento' }), new Agent({ id: 'vera', name: 'Vera', reportsTo: 'bento' }),
    new Agent({ id: 'otto', name: 'Otto', reportsTo: 'clara' }), new Agent({ id: 'solo', name: 'Solo' }),
  ]

  const ids = (list: Agent[]) => list.map((a) => a.id)
  const decode = <T,>(json: string, type: DecodableLike<T>): T => decodeWith(parseJSON(json), type)

  test('lists those straight below, and everyone below with the nearest first', () => {
    expect(ids(Org.direct('orion', team))).toEqual(['atlas', 'bento', 'clara'])
    expect(ids(Org.below('orion', team))).toEqual(['atlas', 'bento', 'clara', 'nico', 'vera', 'otto'])
    expect(Org.depth('orion', team)).toBe(2)
    expect(Org.depth('solo', team)).toBe(0)
  })

  test('passes over an archived agent, its people answer to whoever is above it', () => {
    const gone = [...team]
    gone[2] = new Agent({ id: 'bento', name: 'Bento', reportsTo: 'orion', archived: true })
    expect(Org.boss(gone[4], gone)?.id).toBe('orion')
    expect(ids(Org.direct('orion', gone))).toEqual(['atlas', 'clara', 'nico', 'vera'])
  })

  test('refuses a boss that would close a loop, the Tuca and the archived, however long the line gets', () => {
    expect(Org.loops('orion', 'nico', team)).toBe(true)
    expect(Org.loops('nico', 'orion', team)).toBe(false)
    const more = [...team, new Agent({ id: 'tuca', name: 'Tuca', kind: 'tuca' }), new Agent({ id: 'old', name: 'Old', archived: true })]
    expect(ids(Org.bosses('bento', more))).toEqual(['orion', 'atlas', 'clara', 'otto', 'solo'])
    expect(ids(Org.bosses('atlas', more))).toEqual(['orion', 'bento', 'clara', 'nico', 'vera', 'otto', 'solo'])
  })

  test('makes a sector of each tree, headed by its top, and tells how a request goes', () => {
    // Two trees: orion's and mira's (mira ← lino ← tito). Solo heads none; Gil's boss is archived.
    const all = [
      ...team,
      new Agent({ id: 'mira', name: 'Mira', sectorName: ' Financeiro ' }), new Agent({ id: 'lino', name: 'Lino', reportsTo: 'mira' }), new Agent({ id: 'tito', name: 'Tito', reportsTo: 'lino' }),
      new Agent({ id: 'tuca', name: 'Tuca', kind: 'tuca' }), new Agent({ id: 'old', name: 'Old', archived: true }), new Agent({ id: 'gil', name: 'Gil', reportsTo: 'old' }),
    ]
    expect(ids(Org.heads(all))).toEqual(['orion', 'mira'])
    expect(Org.sector('nico', all)?.id).toBe('orion')
    expect(Org.sector('tito', all)?.id).toBe('mira')
    expect(Org.sector('mira', all)?.id).toBe('mira')
    expect(Org.sector('solo', all)).toBeNull()
    expect(Org.sector('gil', all)).toBeNull()
    expect(Org.sectorName(all[8], 'Setor de')).toBe('Financeiro')
    expect(Org.sectorName(all[0], 'Setor de')).toBe('Setor de Orion')
    expect(Org.way('orion', 'nico', all)).toBe('down')
    expect(Org.way('nico', 'vera', all)).toBe('peer')
    expect(Org.way('tito', 'lino', all)).toBe('up')
    expect(Org.way('tito', 'mira', all)).toBe('up') // straight to its sector's head, past Lino
    expect(Org.way('mira', 'orion', all)).toBe('sector')
    expect(Org.way('mira', 'nico', all)).toBe('peer') // not a head: the tree changed since
    // A request passed up travels every line between the two.
    expect(Org.path('mira', 'tito', all)).toEqual(['mira', 'lino', 'tito'])
  })

  test('makes an agent the person chose the entry point, over the sectors and in none', () => {
    // Nothing is read off the tree: Orion over Bento's and Clara's teams heads one deep sector until chosen.
    expect(ids(Org.entries(team))).toEqual([])
    expect(ids(Org.heads(team))).toEqual(['orion'])
    const all = [...team, new Agent({ id: 'mira', name: 'Mira' }), new Agent({ id: 'lino', name: 'Lino', reportsTo: 'mira' })]
    all[0] = new Agent({ id: 'orion', name: 'Orion', entry: true })
    expect(ids(Org.entries(all))).toEqual(['orion'])
    expect(ids(Org.heads(all))).toEqual(['bento', 'clara', 'mira'])
    expect(Org.sector('nico', all)?.id).toBe('bento')
    expect(Org.sector('orion', all)).toBeNull() // over the sectors, in none
    expect(Org.sector('atlas', all)).toBeNull() // answers to the entry point, with no team of its own
    expect(Org.way('bento', 'clara', all)).toBe('sector')
    expect(Org.way('orion', 'bento', all)).toBe('sector') // down its own line, and still to a sector
    expect(Org.way('orion', 'mira', all)).toBe('sector')
    expect(Org.way('orion', 'atlas', all)).toBe('down')
    expect(Org.way('bento', 'orion', all)).toBe('up')
    expect(Org.way('nico', 'bento', all)).toBe('up')
    // Under someone, archived or the Tuca: not one. Alone and chosen: one all the same.
    const odd = [
      new Agent({ id: 'solo', name: 'Solo', entry: true }), new Agent({ id: 'x', name: 'X' }), new Agent({ id: 'y', name: 'Y', reportsTo: 'x', entry: true }),
      new Agent({ id: 'old', name: 'Old', archived: true, entry: true }),
    ]
    expect(ids(Org.entries(odd))).toEqual(['solo'])
    const wire = decode('{"id":"a","name":"Orion","entry":true}', Agent)
    expect(wire.entry).toBe(true)
  })

  test('lays the tree out as rows, each branch under its head, and those alone apart', () => {
    const { tree, loose } = Org.rows([...team, new Agent({ id: 'tuca', name: 'Tuca', kind: 'tuca' })])
    expect(tree.map((r) => `${r.level} ${r.agent.id}`)).toEqual(['0 orion', '1 atlas', '1 bento', '2 nico', '2 vera', '1 clara', '2 otto'])
    expect(tree.filter((r) => r.last).map((r) => r.agent.id)).toEqual(['orion', 'vera', 'clara', 'otto'])
    expect(ids(loose)).toEqual(['solo'])
    const none = Org.rows([new Agent({ id: 'a', name: 'A' }), new Agent({ id: 'b', name: 'B' })])
    expect(none.tree.length).toBe(0)
    expect(ids(none.loose)).toEqual(['a', 'b'])
  })

  test('places everyone on the board, me over the top, each one centered over its own, those alone under everything', () => {
    const b = Org.board(team)
    // Four at the bottom (atlas, nico, vera, otto) make it four cells wide.
    expect(b.width).toBe(4)
    expect(b.rows).toBe(5) // me, three levels of agents, and the row of those alone
    expect(b.spots.get('atlas')).toEqual(new Org.Spot(0.5, 2))
    expect(b.spots.get('nico')).toEqual(new Org.Spot(1.5, 3))
    expect(b.spots.get('vera')).toEqual(new Org.Spot(2.5, 3))
    expect(b.spots.get('bento')).toEqual(new Org.Spot(2, 2)) // over Nico and Vera
    expect(b.spots.get('clara')).toEqual(new Org.Spot(3.5, 2))
    expect(b.spots.get('orion')).toEqual(new Org.Spot(2, 1)) // over Atlas … Clara
    expect(b.spots.get(Org.me)).toEqual(new Org.Spot(2, 0))
    expect(b.spots.get('solo')).toEqual(new Org.Spot(2, 4))
    expect(b.lines.length).toBe(7)
    expect(b.lines[0]).toEqual(new Org.Board.Line(Org.me, 'orion'))
    // No line yet: me over a row of everyone.
    const flat = Org.board([new Agent({ id: 'a', name: 'A' }), new Agent({ id: 'b', name: 'B' }), new Agent({ id: 'c', name: 'C' })])
    expect(flat.lines.length).toBe(0)
    expect(flat.width).toBe(3)
    expect(flat.rows).toBe(2)
    expect(flat.spots.get(Org.me)).toEqual(new Org.Spot(1.5, 0))
    expect(flat.spots.get('b')).toEqual(new Org.Spot(1.5, 1))
    // A row of those alone wider than the tree: the tree sits in its middle.
    const wide = Org.board([new Agent({ id: 'l', name: 'L' }), new Agent({ id: 't', name: 'T', reportsTo: 'l' }), new Agent({ id: 'x', name: 'X' }), new Agent({ id: 'y', name: 'Y' }), new Agent({ id: 'z', name: 'Z' })])
    expect(wide.width).toBe(3)
    expect(wide.spots.get('l')?.x).toBe(1.5)
    expect(wide.spots.get('x')?.x).toBe(0.5)
  })

  test('finds the way a piece of handed work goes down', () => {
    expect(Org.path('orion', 'nico', team)).toEqual(['orion', 'bento', 'nico'])
    expect(Org.path('orion', 'solo', team).length).toBe(0)
    expect(Org.shared('bento', 'clara', team)).toBe('orion')
    expect(Org.shared('nico', 'clara', team)).toBeNull()
    expect(Org.shared('orion', 'solo', team)).toBeNull()
  })

  test('reads who an agent answers to, and the work handed down, as the server sends them', () => {
    const agent = decode('{"id":"a","name":"Theo","reportsTo":"lia","sectorName":"Dados","sectorDoes":"Relatórios"}', Agent)
    expect(agent.reportsTo).toBe('lia')
    expect(agent.sectorName).toBe('Dados')
    expect(agent.sectorDoes).toBe('Relatórios')
    expect(agent.raw['reportsTo']).toBe('lia')
    const m = decode('{"id":"m","conversationId":"dm","author":{"kind":"agent","id":"lia"},"text":"Pedi.","at":1,"run":{"status":"done","steps":[],"delegations":[{"id":"d1","to":"theo","conversationId":"dados","rootId":"r1"}]}}', Message)
    expect(m.run?.asks[0]?.rootId).toBe('r1')
    expect(m.run?.ask).toBeNull()
    const back = decode('{"id":"m2","conversationId":"dm","author":{"kind":"agent","id":"theo"},"text":"Sobre o pedido em #dados:\\n\\nFeito.","at":2,"run":{"status":"done","steps":[],"delegation":{"id":"d1","to":"theo","conversationId":"dados","rootId":"r1","back":"result"}}}', Message)
    expect(back.run?.ask?.back).toBe('result')
    const event = '{"event":{"type":"delegations","delegations":[{"id":"d1","from":"lia","to":"theo","conversationId":"dados","rootId":"r1","text":"veja a conversão","state":"open","createdAt":5,"asking":"m9"}]}}'
    const parsed = Incoming.parse('message', event)
    const list = parsed?.kind === 'event' && parsed.event.kind === 'asks' ? parsed.event.asks : null
    if (list === null) throw new Error('asks')
    expect(list.length).toBe(1)
    expect(list[0].isOpen).toBe(true)
    expect(list[0].asking).toBe('m9')
    expect(list[0].from).toBe('lia')
    const old = decode('{}', Snapshot)
    expect(old.asks.length).toBe(0)
    // An older server: an agent with no one above it, a reply that handed nothing.
    expect(decode('{"id":"a","name":"Theo"}', Agent).reportsTo).toBeNull()
    const r = decode('{"status":"done","steps":[]}', Run)
    expect(r.ask === null && r.asks.length === 0).toBe(true)
  })
})
