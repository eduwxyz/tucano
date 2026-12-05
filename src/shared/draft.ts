// A text for someone to send, as an agent writes it in a reply: a ```rascunho (```draft) block whose
// first lines may say who it goes to, its subject and where it goes, and after a blank line the text
// exactly as it will be sent. The app draws it as a card ready to copy.
export interface Draft {
  to?: string
  subject?: string
  via?: string // where it goes: "e-mail", "WhatsApp", "LinkedIn"
  body: string
}

export const DRAFT_LANGS = ['rascunho', 'draft']
const HEADER = /^\s*(para|to|assunto|subject|onde|via|canal)\s*:\s*(.*)$/i
const FIELD: Record<string, keyof Omit<Draft, 'body'>> = { para: 'to', to: 'to', assunto: 'subject', subject: 'subject', onde: 'via', via: 'via', canal: 'via' }

export function parseDraft(text: string): Draft {
  const lines = text.replace(/\s+$/, '').split('\n')
  const out: Draft = { body: '' }
  let i = 0
  for (; i < lines.length; i++) {
    const m = HEADER.exec(lines[i]!)
    if (!m) break
    const value = m[2]!.trim()
    if (value) out[FIELD[m[1]!.toLowerCase()]!] = value
  }
  // Headers end at a blank line; a first line that only looked like one ("Para: …" in the text) stays text.
  if (i > 0 && i < lines.length && lines[i]!.trim() !== '') return { body: lines.join('\n').trim() }
  out.body = lines.slice(i).join('\n').trim()
  return out
}

// What the card calls it: where it goes, or an email when it has a subject.
export const draftKind = (d: Draft, email: string): string | undefined => (d.via ? d.via.charAt(0).toUpperCase() + d.via.slice(1) : d.subject ? email : undefined)
