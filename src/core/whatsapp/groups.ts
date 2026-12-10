// WhatsApp groups for agents, on a number linked by QR code. Listing who is in a group an agent may read
// runs at once; creating a group, adding or removing people and making the invite link are risky, so
// each one waits for a person's approval (marked high risk), needs the admin to have named the agent,
// and is limited per day and per action. The approval is checked again at the moment it runs.
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { accessFor, dayStart, GROUP_ACTIONS_PER_DAY, GROUP_PEOPLE_PER_ACTION, phoneDigits, type WhatsAppChat } from '../../shared/whatsapp'
import type { Host, ToolOutcome } from './agent'
import { driverOf, type Shared } from './extras'
import { jidPhone, type QrDriver } from './qr'
import { groupAdd, groupCreate, groupInvite, groupPeople, groupRemove } from './qr-actions'
import type { NumberRow } from './store'
import { GROUP_ACTIONS, listOf, pick, str, type GroupAction } from './tools'

const NAME_LIMIT = 100 // WhatsApp's own limit for a group's name

interface Person {
  id: string // as WhatsApp knows them (phone@s.whatsapp.net)
  nome: string
}

export class Groups {
  constructor(
    private h: Host,
    private s: Shared
  ) {}

  // The administrator must have named this agent, and the number's day must have room.
  private allowed(n: NumberRow, agentId: string): void {
    if (!n.settings.groupManagers.includes(agentId)) {
      throw new UserError(L('core.whatsapp.groups.youAreNotAllowedToCreate'))
    }
    if (this.h.store().groupActionsToday(n.id, dayStart(Date.now())) >= GROUP_ACTIONS_PER_DAY) {
      throw new UserError(L('core.whatsapp.groups.thisNumberAlreadyMadeGroupactionsperday', { groupActionsPerDay: GROUP_ACTIONS_PER_DAY }))
    }
  }

  // A group the agent may read, by name or id.
  private group(n: NumberRow, agentId: string, query: string): WhatsAppChat {
    if (!query) throw new UserError(L('core.whatsapp.groups.sayWhichGroupGrupoSeeWhatsapp'))
    return pick(
      this.s.usable(n, agentId).filter((c) => c.kind === 'group'),
      query,
      'chat'
    )
  }

  // Changing a group (adding or removing people, the invite link) takes "read and answer" on it; reading only lets the agent list who is in it.
  private canChange(n: NumberRow, agentId: string, group: WhatsAppChat): void {
    if (accessFor(this.h.store().access(n.id), agentId, group.id)?.level !== 'reply') {
      throw new UserError(L('core.whatsapp.groups.toChangeTheGroupNameItMust', { name: group.name }))
    }
  }

  // The phones the agent wrote, checked to be on WhatsApp, with the name the number already has for each.
  private async people(n: NumberRow, driver: QrDriver, phones: string[]): Promise<Person[]> {
    if (!phones.length) throw new UserError(L('core.whatsapp.groups.sayWhoGiveThePeoplesPhones'))
    if (phones.length > GROUP_PEOPLE_PER_ACTION) throw new UserError(L('core.whatsapp.groups.thatIsTooManyPeopleAtOnce', { groupPeoplePerAction: GROUP_PEOPLE_PER_ACTION }))
    const digits = phones.map((p) => phoneDigits(p))
    const bad = phones.filter((_, i) => !digits[i])
    if (bad.length) throw new UserError(L('core.whatsapp.groups.thesePhonesDontLookValid', { bad: bad.join(', ') }))
    const known = this.h.store().chats(n.id)
    const out: Person[] = []
    const missing: string[] = []
    for (const d of [...new Set(digits as string[])]) {
      const jid = await driver.resolvePhone(d)
      if (jid) out.push({ id: jid, nome: known.find((c) => c.phone === d)?.name ?? d })
      else missing.push(d)
    }
    if (missing.length) throw new UserError(L('core.whatsapp.groups.theseNumbersArentOnWhatsapp', { missing: missing.join(', ') }))
    return out
  }

  async call(agentId: string, args: Record<string, unknown>, label: string): Promise<ToolOutcome> {
    const n = this.s.pickNumber(agentId, str(args['numero']))
    const acao = str(args['acao']).toLowerCase()
    if (!(GROUP_ACTIONS as readonly string[]).includes(acao)) throw new UserError(L('core.whatsapp.groups.unknownActionAcaoUseOneOf', { acao, groupActions: GROUP_ACTIONS.join(', ') }))
    const action = acao as GroupAction
    const driver = driverOf(this.h, n)
    if (action === 'participantes') {
      const group = this.group(n, agentId, str(args['grupo']))
      const list = await groupPeople(driver, group.id)
      const lines = list.slice(0, 200).map((p) => `- ${p.name ?? p.phone ?? p.id}${p.name && p.phone ? ` (${p.phone})` : ''}${p.admin ? L('core.whatsapp.groups.admin') : ''}`)
      return { text: L('core.whatsapp.groups.groupNameListcountPeople', { name: group.name, listCount: list.length, lines: lines.join('\n') }), outside: true, step: { label, detail: `${n.name} · ${group.name}` } }
    }
    this.allowed(n, agentId)
    const nome = str(args['nome'])
    if (action === 'criar' && (!nome || nome.length > NAME_LIMIT)) throw new UserError(L('core.whatsapp.groups.giveTheGroupsNameNomeUpTo', { nameLimit: NAME_LIMIT }))
    const group = action === 'criar' ? undefined : this.group(n, agentId, str(args['grupo']))
    // Every change but criar needs "read and answer" on its group (participantes returned above).
    if (group) this.canChange(n, agentId, group)
    const people = action === 'convite' ? [] : await this.people(n, driver, listOf(args['pessoas'], GROUP_PEOPLE_PER_ACTION + 5))
    const target = group?.name ?? nome
    const names = people.map((p) => p.nome).join(', ')
    return {
      text: L('core.whatsapp.groups.thisGroupActionWaitsForA'),
      step: { label, detail: `${n.name} · ${target}` },
      approval: {
        args: { numero_id: n.id, numero: n.name, acao: action, ...(group ? { grupo_id: group.id, grupo: group.name } : {}), ...(action === 'criar' ? { nome } : {}), ...(people.length ? { pessoas: people } : {}) },
        why: L('core.whatsapp.groups.whatsappGroupChangeAction', { action, name: n.name }),
        detail: `${action} · ${target}${names ? `: ${names}` : ''}`,
        highRisk: true
      }
    }
  }

  // The people an approval carries, read defensively (it is stored data), within the per-action limit.
  private peopleOf(v: unknown): Person[] {
    if (!Array.isArray(v)) return []
    const out = v
      .slice(0, GROUP_PEOPLE_PER_ACTION + 1)
      .map((p: unknown) => (p && typeof p === 'object' ? { id: str((p as Record<string, unknown>)['id']), nome: str((p as Record<string, unknown>)['nome']) } : { id: '', nome: '' }))
      .filter((p) => p.id)
    if (out.length > GROUP_PEOPLE_PER_ACTION) throw new UserError(L('core.whatsapp.groups.thatIsTooManyPeopleAtOnce2', { groupPeoplePerAction: GROUP_PEOPLE_PER_ACTION }))
    return out
  }

  // Does what a person approved, after checking it all again: the number, the permission, the day, the access and the connection.
  async approved(agentId: string, args: Record<string, unknown>): Promise<string> {
    const n = this.h.store().number(str(args['numero_id']))
    if (!n) throw new UserError(L('core.whatsapp.groups.thatWhatsappNumberNoLonger'))
    const acao = str(args['acao'])
    if (acao !== 'criar' && acao !== 'adicionar' && acao !== 'remover' && acao !== 'convite') throw new UserError(L('core.whatsapp.groups.iDidntUnderstandThatGroup'))
    this.allowed(n, agentId)
    const driver = driverOf(this.h, n)
    const people = this.peopleOf(args['pessoas'])
    const nameOf = (jid: string): string => people.find((p) => p.id === jid)?.nome || jidPhone(jid) || jid
    if (acao === 'criar') {
      const nome = str(args['nome'])
      if (!nome || !people.length) throw new UserError(L('core.whatsapp.groups.groupsNameOrPeopleAreMissing'))
      this.count(n)
      const made = await groupCreate(driver, nome, people.map((p) => p.id))
      this.done(n, agentId, made.id, made.name, people.length + 1)
      return L('core.whatsapp.groups.createdTheGroupNameWithPeoplecount', { name: made.name, peopleCount: people.length })
    }
    const id = str(args['grupo_id'])
    const group = this.s.usable(n, agentId).find((c) => c.id === id && c.kind === 'group')
    if (!group) throw new UserError(L('core.whatsapp.groups.youNoLongerHaveAccessToThat'))
    this.canChange(n, agentId, group)
    if (acao === 'convite') {
      this.count(n)
      const link = await groupInvite(driver, id)
      return L('core.whatsapp.groups.inviteLinkOfTheGroupName', { name: group.name, link })
    }
    if (!people.length) throw new UserError(L('core.whatsapp.groups.sayWhoNothingWasDone'))
    this.count(n)
    const result = await (acao === 'adicionar' ? groupAdd : groupRemove)(driver, id, people.map((p) => p.id))
    const lines = result.map((r) => `${r.ok ? '✓' : '✗'} ${nameOf(r.jid)}${r.reason ? ` — ${r.reason}` : ''}`)
    const did = acao === 'adicionar' ? L('core.whatsapp.groups.add') : L('core.whatsapp.groups.remove')
    return L('core.whatsapp.groups.askedWhatsappToDidThePeople', { did, name: group.name, lines: lines.join('\n') })
  }

  // Takes one of the day's slots before the action starts, so calls in parallel can't all pass the check. A group action that
  // fails still keeps its slot: it may have reached WhatsApp, and this is the simplest rule that is also safe.
  private count(n: NumberRow): void {
    try {
      this.h.store().addEvent(n.id, 'group')
    } catch (e) {
      this.h.fail(e) // the action still goes; only its count may be lost
    }
  }

  // A group the agent made is its own: it can read it and answer there (each answer still waits for approval).
  private done(n: NumberRow, agentId: string, id: string, name: string, size: number): void {
    try {
      const store = this.h.store()
      store.upsertChat(n.id, { id, name, kind: 'group', size })
      if (accessFor(store.access(n.id), agentId, id)?.level !== 'reply') store.setSend(n.id, agentId, id, 'reply', 'ask')
      this.h.changed()
    } catch (e) {
      this.h.fail(e) // the group exists; the agent can be given access from the screen
    }
  }

  // The sentence of a decision.
  what(args: Record<string, unknown>): string {
    const number = str(args['numero']) || str(args['numero_id'])
    const people = Array.isArray(args['pessoas']) ? args['pessoas'].length : 0
    const group = str(args['grupo']) || str(args['grupo_id'])
    switch (str(args['acao'])) {
      case 'criar':
        return L('core.whatsapp.groups.createTheGroupStrWithPeople', { str: str(args['nome']), people, number })
      case 'adicionar':
        return L('core.whatsapp.groups.addPeoplePeopleToTheGroup', { people, group, number })
      case 'remover':
        return L('core.whatsapp.groups.removePeoplePeopleFromThe', { people, group, number })
      default:
        return L('core.whatsapp.groups.makeTheInviteLinkOfTheGroup', { group, number })
    }
  }
}
