// An invite goes out as a message with its link, to send on WhatsApp, by e-mail or to copy.
import { afterEach, describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
import { inviteSubject, inviteText, mailtoUrl, whatsappUrl } from '../src/renderer/src/invite-share'

const link = 'https://x.tucano.sh/?invite=abc%2B1'
afterEach(() => setLang('pt'))

describe('the message that carries an invite', () => {
  it('says hi to whom it is for, names the team, and puts the link on its own line', () => {
    setLang('pt')
    expect(inviteText({ name: 'Júlia', team: 'Costa & Lima', link })).toBe(`Oi, Júlia! Te chamei pro Tucano da Costa & Lima, onde a gente trabalha junto com os agentes. Entra por aqui:\n${link}`)
    expect(inviteText({ link })).toBe(`Oi! Te chamei pro Tucano, onde a gente trabalha junto com os agentes. Entra por aqui:\n${link}`)
    expect(inviteText({ name: ' ', team: ' ', link, leve: true })).toContain('com o time de IA')
    setLang('en')
    expect(inviteText({ name: 'Júlia', team: 'Costa & Lima', link })).toBe(`Hi, Júlia! I invited you to Costa & Lima's Tucano, where we work together with the agents. Come in here:\n${link}`)
  })

  it('has a subject for an e-mail', () => {
    setLang('pt')
    expect(inviteSubject('Costa & Lima')).toBe('Convite pro Tucano da Costa & Lima')
    expect(inviteSubject()).toBe('Convite pro Tucano')
  })

  it('becomes a WhatsApp link and an e-mail, with the text whole', () => {
    const text = inviteText({ name: 'Júlia', link })
    expect(whatsappUrl(text).startsWith('https://wa.me/?text=')).toBe(true)
    expect(decodeURIComponent(whatsappUrl(text).slice('https://wa.me/?text='.length))).toBe(text)
    const mail = mailtoUrl(inviteSubject('Costa & Lima'), text)
    expect(mail.startsWith('mailto:?subject=')).toBe(true)
    expect(decodeURIComponent(mail.split('&body=')[0]!.slice('mailto:?subject='.length))).toBe('Convite pro Tucano da Costa & Lima')
    expect(decodeURIComponent(mail.split('&body=')[1]!)).toBe(text)
  })
})
