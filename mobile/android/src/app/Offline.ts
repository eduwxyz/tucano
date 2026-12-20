import { Directory, File, Paths } from 'expo-file-system'
import { randomUUID } from 'expo-crypto'
import { Snapshot, type JSON, type Message } from '../core/Models'
import AsyncStorage from '@react-native-async-storage/async-storage'

export type Attachment = { name: string; mime: string; data: string; size: number; thumbnail: string | null }
export type MediaDraft = { images: Attachment[]; docs: Attachment[] }
export type PendingSend = MediaDraft & {
  id: string
  conversation: string
  thread: string | null
  text: string
  created: number
  state: 'queued' | 'sending' | 'failed'
}
const directory = (id: string) => new Directory(Paths.document, 'tucano-offline', id)
export function eraseOffline(id: string) {
  const folder = directory(id)
  if (folder.exists) folder.delete()
  void AsyncStorage.multiRemove(['store-' + id + ':drafts', 'backup-' + id]).catch(() => {})
}

// One file per outgoing message. A crash after the network request is ambiguous:
// restore "sending" as failed and let the user check before retrying.
export class Offline {
  private folder: Directory
  private media = new Map<string, MediaDraft>()
  pending: PendingSend[] = []
  constructor(id: string) {
    this.folder = directory(id)
    if (!this.folder.exists) return
    for (const file of this.folder.list()) {
      if (!(file instanceof File)) continue
      if (file.name.startsWith('tmp-')) {
        try {
          file.delete()
        } catch {}
      }
      if (!file.name.startsWith('send-')) continue
      try {
        const item: PendingSend = JSON.parse(file.textSync())
        if (item.state === 'sending') item.state = 'failed'
        this.pending.push(item)
      } catch {
        /* An interrupted file cannot be sent. */
      }
    }
    this.pending.sort((a, b) => a.created - b.created)
  }
  private file(name: string) {
    return new File(this.folder, name + '.json')
  }
  private write(name: string, value: unknown) {
    if (!this.folder.exists) this.folder.create({ intermediates: true, idempotent: true })
    const temp = this.file('tmp-' + randomUUID())
    try {
      temp.writeSync(JSON.stringify(value))
      temp.moveSync(this.file(name), { overwrite: true })
    } finally {
      if (temp.exists && temp.name.startsWith('tmp-')) temp.delete()
    }
  }
  private remove(name: string) {
    const file = this.file(name)
    if (file.exists) file.delete()
  }
  private key(chat: string, thread: string | null) {
    return (
      'media-' +
      encodeURIComponent(JSON.stringify([chat, thread]))
        .replaceAll('_', '%5F')
        .replaceAll('%', '_')
    )
  }
  draft(chat: string, thread: string | null): MediaDraft {
    const key = this.key(chat, thread)
    const existing = this.media.get(key)
    if (existing) return existing
    try {
      const file = this.file(key)
      if (file.exists) {
        const saved: MediaDraft = JSON.parse(file.textSync())
        for (const img of saved.images) img.thumbnail = 'data:' + img.mime + ';base64,' + img.data
        this.media.set(key, saved)
        return saved
      }
    } catch {
      /* A missing local draft is not a send. */
    }
    return { images: [], docs: [] }
  }
  saveDraft(chat: string, thread: string | null, media: MediaDraft) {
    const key = this.key(chat, thread)
    this.media.set(key, media)
    if (!media.docs.length && !media.images.length) this.remove(key)
    else this.write(key, media)
  }
  enqueue(conversation: string, thread: string | null, text: string, media: MediaDraft) {
    const item: PendingSend = { id: randomUUID(), conversation, thread, text, ...media, created: Date.now(), state: 'queued' }
    this.write('send-' + item.id, item)
    this.pending.push(item)
  }
  setState(item: PendingSend, state: PendingSend['state']) {
    this.write('send-' + item.id, { ...item, state })
    item.state = state
  }
  discard(item: PendingSend) {
    this.remove('send-' + item.id)
    this.pending = this.pending.filter((p) => p.id !== item.id)
  }
  reset() {
    this.pending = []
    this.media.clear()
  }
  chatPins(): Set<string> {
    try {
      const ids: unknown = JSON.parse(this.file('chat-pins').textSync())
      if (Array.isArray(ids) && ids.every(id => typeof id === 'string')) return new Set(ids)
    } catch { /* No pins yet, or an unreadable file. */ }
    return new Set()
  }
  saveChatPins(ids: Set<string>) {
    this.write('chat-pins', [...ids])
  }
  favorites(): [string, string][] {
    try {
      const rows: unknown = JSON.parse(this.file('favorites').textSync())
      if (Array.isArray(rows)) return rows.filter(row => Array.isArray(row) && row.length === 2 && row.every(v => typeof v === 'string'))
    } catch { /* No favorites yet. */ }
    return []
  }
  saveFavorites(rows: [string, string][]) { this.write('favorites', rows) }
  muted(): string[] {
    try {
      return JSON.parse(this.file('muted').textSync())
    } catch {
      return []
    }
  }
  saveMuted(ids: string[]) {
    this.write('muted', ids)
  }
  recent(): Snapshot | null {
    try {
      const file = this.file('recent')
      return file.exists ? Snapshot.decode(JSON.parse(file.textSync())) : null
    } catch {
      return null
    }
  }
  cache(s: Snapshot) {
    // Only enough to read recent conversations. No account settings, credentials or tool arguments.
    const messages = Array.from(s.messages)
      .sort((a, b) => b.at - a.at)
      .slice(0, 300)
      .map(({ id, at, conversationId, text, author, threadId }: Message) => ({ id, at, conversationId, text, author, threadId }))
    const data: JSON = {
      you: s.you,
      people: s.people.map(({ id, name, role }) => ({ id, name, role })),
      agents: s.agents.map(({ id, name, handle, color, kind, archived }) => ({ id, name, handle, color, kind, archived })),
      conversations: s.conversations.map(({ id, name, kind, members }) => ({ id, name, kind, members })),
      messages,
    }
    this.write('recent', data)
  }
}
