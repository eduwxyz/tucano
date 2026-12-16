package sh.tucano.core

import kotlinx.coroutines.runBlocking
import org.junit.Assume.assumeTrue
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The management calls the app makes, against a real server, with the same shapes the screens send.
 * Only with TUCANO_TEST_MANAGE: it creates a channel, a routine and a skill, and removes them.
 */
class LiveManageTests {
    @Test
    fun `wiki changes, channel, routine, skill, agent, settings`() = runBlocking {
        assumeTrue(env("TUCANO_TEST_MANAGE") != null)
        val (link, events) = liveLink()
        val snap = link.call("snapshot", type = Snapshot)
        println("skills: ${snap.skills.size}, isolated computers: ${snap.isolatedComputers}, settings fields: ${snap.settings.raw.size}")
        assertTrue(snap.agents.first().raw.isNotEmpty())

        // the wiki's pending changes, read only
        val changes = link.call("wikiChanges", mapOf("state" to JSON.String("pending")), type = WikiChange.list)
        println("pending wiki changes: ${changes.size}, first ops: ${changes.firstOrNull()?.ops?.map { it.op } ?: emptyList()}")
        changes.firstOrNull()?.let { c ->
            val one = link.call("wikiChange", mapOf("id" to JSON.String(c.id)), type = WikiChange)
            assertTrue(one.id == c.id && one.ops.isNotEmpty())
        }

        // a channel: create, members, topic, rename, delete
        val agent = assertNotNullOf(snap.agents.firstOrNull { it.isTeam })
        val channel = assertNotNullOf(link.call("createChannel", mapOf("name" to JSON.String("teste-android-app")))?.plain)
        link.call("setChannelMembers", mapOf("id" to JSON.String(channel), "agentIds" to JSON.Array(listOf(JSON.String(agent.id)))))
        link.call("setTopic", mapOf("id" to JSON.String(channel), "topic" to JSON.String("teste")))
        link.call("renameChannel", mapOf("id" to JSON.String(channel), "name" to JSON.String("teste-android-app-2")))

        // a routine there, off, by poll-less schedule; then removed
        val routine = mapOf(
            "name" to JSON.String("Teste do app Android"), "agentId" to JSON.String(agent.id), "conversationId" to JSON.String(channel),
            "prompt" to JSON.String("teste"), "enabled" to JSON.Bool(false),
            "schedule" to JSON.Object(mapOf("days" to JSON.Array(listOf(JSON.Number(1))), "time" to JSON.String("09:00"))),
        )
        val saved = link.call("saveRoutine", mapOf("routine" to JSON.Object(routine)), type = Routine)
        assertTrue(saved.name == "Teste do app Android" && !saved.enabled)
        link.call("removeRoutine", mapOf("id" to JSON.String(saved.id)))
        link.call("deleteConversation", mapOf("id" to JSON.String(channel)))

        // a skill: save, versions, remove
        val skill = link.call(
            "saveSkill",
            mapOf("skill" to JSON.Object(mapOf("name" to JSON.String("teste-android-app"), "description" to JSON.String("teste"), "body" to JSON.String("# teste"), "agents" to JSON.Array(emptyList())))),
            type = Skill,
        )
        val versions = link.call("skillVersions", mapOf("skillId" to JSON.String(skill.id)), type = SkillVersion.list)
        println("skill versions: ${versions.size}")
        link.call("removeSkill", mapOf("id" to JSON.String(skill.id)))

        // an agent saved as it is: the whole record goes back
        link.call("saveAgent", mapOf(
            "agent" to JSON.Object(agent.raw),
            "channelIds" to JSON.Array(snap.conversations.filter { it.isChannel && agent.id in it.members }.map { JSON.String(it.id) }),
        ))

        // a setting set to what it already is
        snap.settings.raw["approvalTtlHours"]?.let { ttl -> link.call("updateSettings", mapOf("patch" to JSON.Object(mapOf("approvalTtlHours" to ttl)))) }

        // a connector's tool list decodes
        println("connectors: " + snap.connectors.joinToString(", ") { "${it.name}(${it.auth}, ${it.tools.size})" })
        link.stop()
        events.cancel()
    }
}
