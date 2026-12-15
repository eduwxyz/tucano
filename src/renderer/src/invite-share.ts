// How an invite goes out: the message that carries its link, written to whom it's for, ready to send on
// WhatsApp, by e-mail or to copy. The person who invites may change the text before sending.
import { L } from '../../shared/lang'

// "Oi, Júlia! Te chamei pro Tucano da Costa & Lima, onde a gente trabalha junto com os agentes. Entra por
// aqui:" and the link on its own line. In the Leve's words, the agents are the AI team.
export function inviteText(o: { name?: string; team?: string; link: string; leve?: boolean }): string {
  const name = o.name?.trim() ?? ''
  const team = o.team?.trim() ?? ''
  return L('ui.inviteShare.text', { name, hasName: !!name, team, hasTeam: !!team, leve: !!o.leve, link: o.link })
}

// The e-mail's subject: "Convite pro Tucano da Costa & Lima".
export function inviteSubject(team?: string): string {
  const t = team?.trim() ?? ''
  return L('ui.inviteShare.subject', { team: t, hasTeam: !!t })
}

// WhatsApp's own link for a message to pick a contact for (on a phone it opens the app).
export const whatsappUrl = (text: string): string => `https://wa.me/?text=${encodeURIComponent(text)}`

// An e-mail ready to send, with no one in To yet.
export const mailtoUrl = (subject: string, body: string): string => `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
