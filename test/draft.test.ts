import { describe, expect, it } from 'vitest'
import { draftKind, parseDraft } from '../src/shared/draft'

describe('a draft for someone to send', () => {
  it('reads who it goes to, its subject and where, then the text as it will be sent', () => {
    expect(parseDraft('Para: Ana\nAssunto: Sua vaga abriu\nOnde: e-mail\n\nOi, Ana!\n\nAbraço')).toEqual({ to: 'Ana', subject: 'Sua vaga abriu', via: 'e-mail', body: 'Oi, Ana!\n\nAbraço' })
    expect(parseDraft('To: Ana\nSubject: Hi\n\nHello')).toEqual({ to: 'Ana', subject: 'Hi', body: 'Hello' })
  })

  it('is all text when it has no headers', () => {
    expect(parseDraft('Oi, pessoal! A release sai sexta.')).toEqual({ body: 'Oi, pessoal! A release sai sexta.' })
  })

  it('keeps as text a first line that only looks like a header', () => {
    expect(parseDraft('Para: quem chegou agora, um aviso\nhoje não tem reunião.')).toEqual({ body: 'Para: quem chegou agora, um aviso\nhoje não tem reunião.' })
  })

  it('is named by where it goes, or as an email when it has a subject', () => {
    expect(draftKind(parseDraft('Onde: whatsapp\n\noi'), 'E-mail')).toBe('Whatsapp')
    expect(draftKind(parseDraft('Assunto: x\n\noi'), 'E-mail')).toBe('E-mail')
    expect(draftKind(parseDraft('oi'), 'E-mail')).toBeUndefined()
  })
})
