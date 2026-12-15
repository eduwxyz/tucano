// The Tucano account (site/conta.js): optional, made with a code by email. It publishes in the Loja,
// and the Tucano whose owner signs in is linked to it. Linking copies nothing of the Tucano.
import type { StoreAccount } from './store-data'

export type TucanoPlatform = 'mac' | 'windows' | 'linux' | 'server'

// A Tucano in the account's list. here: the one this window belongs to.
export interface LinkedTucano {
  id: string
  name: string
  platform: TucanoPlatform
  version: string | null
  linkedAt: string
  lastSeenAt: string
  here: boolean
}

// Who is signed in here, and the account's Tucanos. linked: this Tucano is one of them (its owner signed in).
export interface AccountState {
  account: StoreAccount
  tucanos: LinkedTucano[]
  linked: boolean
}
