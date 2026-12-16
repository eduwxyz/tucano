package sh.tucano.core

import kotlinx.coroutines.runBlocking
import org.junit.Assume.assumeTrue
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The rest of what the app reads, against a real server: usage, the wiki's extras, the server's own
 * skills and MCPs, artifacts, computers. Only with TUCANO_TEST_MORE. Reads only, plus one tiny upload.
 */
class LiveMoreTests {
    @Test
    fun `usage, wiki extras, local skills and MCPs, artifacts, computers, upload`() = runBlocking {
        assumeTrue(env("TUCANO_TEST_MORE") != null)
        val (link, events) = liveLink()
        val snap = link.call("snapshot", type = Snapshot)
        println("artifacts: ${snap.artifacts.size} (${snap.artifacts.mapNotNull { it.kind }.toSortedSet().joinToString(",")}), computers: ${snap.computers.map { "${it.state ?: "?"}/${it.services?.size ?: 0}" }}, browsers: ${snap.browsers.size}, memories: ${snap.memories.size} pending ${snap.memories.count { it.state == "pending" }}")
        snap.artifacts.firstOrNull { it.kind == "image" }?.let { img ->
            val data = link.fetch(img.path)
            println("artifact image: ${data.size} bytes")
            assertTrue(data.size > 100)
        }
        val usage = link.call("usage", type = UsageReport)
        println("usage: total ${(usage.total ?: 0.0).toInt()}, who ${usage.who?.size ?: 0}, days ${usage.days?.size ?: 0}")
        val review = link.call("wikiReview", type = WikiReview)
        println("wiki review: findings ${review.findings?.size ?: 0}, running ${review.running ?: false}")
        val sources = link.call("wikiSources", type = WikiSource.list)
        println("wiki sources: ${sources.size}")
        val schema = link.call("wikiSchema")?.plain ?: ""
        println("wiki schema: ${schema.length} chars")
        val index = link.call("wiki", type = WikiIndex)
        index.pages.firstOrNull()?.let { p ->
            val h = link.call("wikiHistory", mapOf("title" to JSON.String(p.title)), type = WikiVersion.list)
            println("history of '${p.title}': ${h.size}")
        }
        val applied = link.call("wikiChanges", mapOf("state" to JSON.String("applied")), type = WikiChange.list)
        println("applied wiki changes: ${applied.size}")
        val skills = link.call("localSkills", type = LocalSkill.list)
        println("server's own skills: ${skills.size}")
        val mcps = link.call("harnessMcps", type = HarnessMcp.list)
        println("server's MCPs: ${mcps.size}")
        (snap.settings.raw["engines"] as? JSON.Object)?.value?.let { e ->
            println("engines: " + e.mapNotNull { (k, v) ->
                runCatching { v.decode(EngineStatus) }.getOrNull()?.let { "$k=${if (it.installed == true) (if (it.loggedIn == true) "ok" else "no login") else "missing"}" }
            }.sorted().joinToString(" "))
        }
        val path = link.upload("teste do app Android\n".toByteArray(), "teste-app-android.txt", forMessage = true)
        println("uploaded to $path")
        assertTrue(path.endsWith(".txt"))
        link.stop()
        events.cancel()
    }
}
