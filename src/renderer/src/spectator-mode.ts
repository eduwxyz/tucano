// Spectator mode: the real interface of a workspace, opened only to watch. A proxy in front of the
// server marks the snapshot (`spectator: true`); the core never does. From then on nothing this
// window does may reach the core except the reads below, and the screens leave out or disable
// whatever acts. Kept apart from rpc.ts and store.ts so neither depends on the other: the store turns
// it on when the snapshot arrives, the rpc only reads it.
import type { Method } from '../../shared/rpc'

// What a spectator's window may still ask the core: the snapshot, a conversation's history and its
// threads, a finished reply's steps, search, and the usage page's report and routines' calls.
export const SPECTATOR_READS: readonly Method[] = ['snapshot', 'olderMessages', 'threadMessages', 'runSteps', 'searchMessages', 'usage', 'routineCalls']

// The screens someone watching may be on: the conversations, the routines and the usage.
export const SPECTATOR_VIEWS: readonly string[] = ['conversation', 'routines', 'usage']

let on = false

export const isSpectator = (): boolean => on

export function setSpectator(value: boolean): void {
  on = value
}

// Whether a call may leave this window: always, unless it's a spectator's and not a read.
export const mayCall = (method: Method): boolean => !on || SPECTATOR_READS.includes(method)
