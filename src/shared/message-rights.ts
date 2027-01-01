// Who may change a message after it was sent. One rule, the same in the core, which enforces it, and on the
// page, which only offers what will go through.
import type { Conversation, Message, Person } from './types'

type Who = Pick<Person, 'id' | 'role'>
type Where = Pick<Conversation, 'kind' | 'people' | 'pair' | 'createdBy'>

const wrote = (person: Pick<Person, 'id'>, m: Pick<Message, 'author'> | undefined): boolean => m?.author.kind === 'person' && m.author.id === person.id

// What a message says is its writer's alone to change.
export const mayEditMessage = (person: Pick<Person, 'id'>, m: Pick<Message, 'author'>): boolean => wrote(person, m)

// Deleting: one's own message; an agent's answer to it (`answers`: the message the reply answers); anything in
// one's own DM. In a channel, whoever may delete the channel may delete what is in it: an admin in an open one,
// its keeper in a closed one. Between two people, each deletes only their own.
export function mayDeleteMessage(person: Who, m: Pick<Message, 'author'>, c: Where, ownerId: string, answers?: Pick<Message, 'author'>): boolean {
  if (wrote(person, m)) return true
  if (m.author.kind !== 'person' && wrote(person, answers)) return true
  if (c.kind === 'dm') return m.author.kind !== 'person'
  if (c.pair) return false
  return c.people ? (c.createdBy ?? ownerId) === person.id : person.role === 'owner' || person.role === 'admin'
}
