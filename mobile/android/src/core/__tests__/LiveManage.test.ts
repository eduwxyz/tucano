import { describe, expect, test } from 'vitest'
import { Routine, Skill, SkillVersion, Snapshot, WikiChange, at, plain } from '../Models'
import { assertNotNullOf, env, liveLink } from './live'

/**
 * The management calls the app makes, against a real server, with the same shapes the screens send.
 * Only with TUCANO_TEST_MANAGE: it creates a channel, a routine and a skill, and removes them.
 */
describe.skipIf(!env('TUCANO_TEST_LINK') || !env('TUCANO_TEST_MANAGE'))('LiveManageTests', () => {
  test('wiki changes, channel, routine, skill, agent, settings', async () => {
    const [link, events] = await liveLink()
    const snap = await link.call('snapshot', Snapshot)
    console.log(`skills: ${snap.skills.length}, isolated computers: ${snap.isolatedComputers}, settings fields: ${Object.keys(snap.settings.raw).length}`)
    expect(Object.keys(snap.agents[0].raw).length).toBeGreaterThan(0)

    // the wiki's pending changes, read only
    const changes = await link.call('wikiChanges', { state: 'pending' }, WikiChange.list)
    console.log(`pending wiki changes: ${changes.length}, first ops: ${JSON.stringify(changes[0]?.ops.map((o) => o.op) ?? [])}`)
    const c = changes[0]
    if (c !== undefined) {
      const one = await link.call('wikiChange', { id: c.id }, WikiChange)
      expect(one.id === c.id && one.ops.length > 0).toBe(true)
    }

    // a channel: create, members, topic, rename, delete
    const agent = assertNotNullOf(snap.agents.find((a) => a.isTeam))
    const channel = assertNotNullOf(plain(await link.call('createChannel', { name: 'teste-android-app' })))
    await link.call('setChannelMembers', { id: channel, agentIds: [agent.id] })
    await link.call('setTopic', { id: channel, topic: 'teste' })
    await link.call('renameChannel', { id: channel, name: 'teste-android-app-2' })

    // a routine there, off, by poll-less schedule; then removed
    const routine = {
      name: 'Teste do app Android', agentId: agent.id, conversationId: channel,
      prompt: 'teste', enabled: false,
      schedule: { days: [1], time: '09:00' },
    }
    const saved = await link.call('saveRoutine', { routine }, Routine)
    expect(saved.name === 'Teste do app Android' && !saved.enabled).toBe(true)
    await link.call('removeRoutine', { id: saved.id })
    await link.call('deleteConversation', { id: channel })

    // a skill: save, versions, remove
    const skill = await link.call('saveSkill', { skill: { name: 'teste-android-app', description: 'teste', body: '# teste', agents: [] } }, Skill)
    const versions = await link.call('skillVersions', { skillId: skill.id }, SkillVersion.list)
    console.log(`skill versions: ${versions.length}`)
    await link.call('removeSkill', { id: skill.id })

    // an agent saved as it is: the whole record goes back
    await link.call('saveAgent', {
      agent: agent.raw,
      channelIds: snap.conversations.filter((x) => x.isChannel && x.members.includes(agent.id)).map((x) => x.id),
    })

    // a setting set to what it already is
    const ttl = at(snap.settings.raw, 'approvalTtlHours')
    if (ttl !== undefined) await link.call('updateSettings', { patch: { approvalTtlHours: ttl } })

    // a connector's tool list decodes
    console.log('connectors: ' + snap.connectors.map((x) => `${x.name}(${x.auth}, ${x.tools.length})`).join(', '))
    link.stop()
    events.cancel()
  }, 120_000)
})
