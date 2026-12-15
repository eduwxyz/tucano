import { describe, expect, it } from 'vitest'
import { updatedFrom, type StoreItemData } from '../src/shared/store-data'

const agent = (handle: string, extra: Partial<StoreItemData['agents'][number]> = {}): StoreItemData['agents'][number] =>
  ({ handle, name: handle, role: 'Papel', color: 'sky', does: `${handle} faz`, keeps: '', instructions: `antes ${handle}`, needs: [], routines: [], tasks: [], ...extra })

describe('a new version updated from the agents here', () => {
  it('takes the agents as they are now and keeps what the last version said on its page', () => {
    const was: StoreItemData = {
      kind: 'team', tint: 'amber', title: 'Fechamento', headline: 'Mês fechado', pitch: 'Resumo.', about: 'Como funciona.', rhythm: 'month',
      channel: { name: 'fechamento', topic: 'O tópico escrito' },
      agents: [agent('bia', { does: 'Texto da Loja', tasks: ['Pedido de teste'] }), agent('caio')],
      steps: [{ agent: 'bia', title: 'Confere', text: '…' }, { agent: 'caio', title: 'Escreve', text: '…' }]
    }
    const now: StoreItemData = {
      kind: 'team', tint: 'sky', title: 'Nome local', headline: '', pitch: '', about: '',
      channel: { name: 'fechamento-2', topic: '' },
      agents: [agent('bia', { instructions: 'novas instruções', does: 'texto do agente aqui' }), agent('lia')],
      steps: []
    }
    const out = updatedFrom(was, now)
    expect(out).toMatchObject({ tint: 'amber', title: 'Fechamento', headline: 'Mês fechado', pitch: 'Resumo.', about: 'Como funciona.', rhythm: 'month', channel: { name: 'fechamento-2', topic: 'O tópico escrito' } })
    expect(out.agents.map((a) => [a.handle, a.instructions, a.does, a.tasks])).toEqual([
      ['bia', 'novas instruções', 'Texto da Loja', ['Pedido de teste']],
      ['lia', 'antes lia', 'lia faz', []]
    ])
    expect(out.steps.map((s) => s.agent)).toEqual(['bia']) // Caio left: his step goes with him
  })
})
