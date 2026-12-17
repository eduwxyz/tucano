// WhatsApp works in any workspace, not only the default one: each keeps its own numbers.
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bootCore } from './helpers/core'
import type { WhatsAppNumber, WhatsAppState } from '../src/shared/whatsapp'

describe('WhatsApp in a workspace that is not the default', () => {
  it('adds a QR number there', async () => {
    // No link program here: linking fails quietly on the number, which is still kept.
    process.env['TUCANO_WHATSAPP_BIN'] = join('/nonexistent', 'tucano-whatsapp')
    const core = await bootCore({ seed: false })
    expect(process.env['TUCANO_DEFAULT_WORKSPACE']).toBe('0')
    const client = core.connect()
    const added = await client.call<WhatsAppNumber>('whatsappAdd', { number: { kind: 'qr', name: 'Atendimento', description: '' } })
    expect(added.name).toBe('Atendimento')
    const state = await client.call<WhatsAppState>('whatsappState')
    expect(state.numbers.map((n) => n.id)).toContain(added.id)
  })
})
