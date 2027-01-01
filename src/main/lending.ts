// This computer lent to a server from that server's own page (Settings › Computer there), so the person never has to
// leave it for this computer's Tucano. The page is the server's, which could be anyone's: it only asks. Whatever gives
// it more (the computer, its internet, a folder) is decided in a dialog of the app's, naming the server by its
// address; what takes away is done at once.
import { L } from '../shared/lang'
import type { Lending, LendingAnswer, LendingAsk } from '../shared/servers'
import type { NodeInfo } from '../shared/types'

export interface LendingDeps {
  server: (id: string) => { name: string; node: boolean; net: boolean } | undefined // name: its address
  lentTo: () => number // how many servers use this computer now
  set: (id: string, on: boolean, what: 'node' | 'net') => void
  name: () => string
  info: () => (NodeInfo & { device?: string }) | undefined // the core's last word on what is lent
  folder: (do_: 'add' | 'remove', path: string) => Promise<string | undefined> // why not, in people's words
  confirm: (message: string, detail: string) => Promise<boolean>
  pick: (message: string) => Promise<string | undefined>
}

export class LendingDesk {
  private asking = false // one dialog at a time: a page can't pile them up

  constructor(private deps: LendingDeps) {}

  state(id: string): Lending | null {
    const s = this.deps.server(id)
    if (!s) return null
    const info = this.deps.info()
    const line = s.node ? info?.links.find((l) => l.serverId === id) : undefined
    return {
      name: this.deps.name(),
      on: s.node,
      net: s.net,
      folders: s.node ? (info?.folders ?? []) : [],
      ...(info?.device ? { device: info.device } : {}),
      ...(s.node ? { state: line?.state ?? 'connecting' } : {}),
      ...(line?.error ? { error: line.error } : {})
    }
  }

  async ask(id: string, ask: LendingAsk): Promise<LendingAnswer> {
    const s = this.deps.server(id)
    if (!s) return { done: false }
    if (ask.do === 'stop' || ask.do === 'net-off') {
      this.deps.set(id, false, ask.do === 'stop' ? 'node' : 'net')
      return { done: true }
    }
    // Folders are this computer's, for the servers that use it: one it isn't lent to has no say in them.
    if ((ask.do === 'add-folder' || ask.do === 'remove-folder') && !s.node) return { done: false }
    if (ask.do === 'remove-folder') return answer(await this.deps.folder('remove', ask.path))
    if (this.asking) return { done: false }
    this.asking = true
    try {
      if (ask.do === 'add-folder') {
        const path = await this.deps.pick(this.deps.lentTo() > 1 ? L('main.lending.pickAFolderForEveryServer') : L('main.lending.pickAFolder', { name: s.name }))
        return path ? answer(await this.deps.folder('add', path)) : { done: false }
      }
      const node = ask.do === 'lend'
      const yes = await this.deps.confirm(
        node ? L('main.lending.letItUseThisComputer', { name: s.name }) : L('main.lending.letItUseTheInternet', { name: s.name }),
        node ? L('main.lending.whatItUses') : L('main.lending.whatTheInternetMeans')
      )
      // Forgotten while the dialog was up: nothing to lend to.
      if (!yes || !this.deps.server(id)) return { done: false }
      this.deps.set(id, true, node ? 'node' : 'net')
      return { done: true }
    } finally {
      this.asking = false
    }
  }
}

const answer = (error: string | undefined): LendingAnswer => (error ? { done: false, error } : { done: true })
