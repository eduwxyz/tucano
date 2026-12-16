package sh.tucano.core

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** When a reply offers Continue, by the desktop's rule (src/shared/run-progress.ts canContinue). */
class ContinueTests {
    private fun run(status: String, vararg steps: Pair<String, String>) = Run(status = status, steps = steps.map { Step(id = it.first, label = it.first, status = it.second) })

    @Test
    fun `a reply cut after a tool came back goes on`() {
        for (status in listOf("interrupted", "stopped", "failed")) {
            val r = run(status, "Thought" to "done", "Saved to memory" to "done", "Thinking" to "error")
            assertTrue(r.workedOn)
            assertTrue(r.canContinue)
        }
        // A tool call that failed is still work: it came back.
        assertTrue(run("interrupted", "Ran a command" to "error").canContinue)
    }

    @Test
    fun `a reply cut before anything came back only tries again`() {
        assertFalse(run("interrupted", "Thinking" to "running").canContinue)
        assertFalse(run("stopped", "Pensou" to "done", "Pensando" to "error").canContinue)
        assertFalse(run("interrupted", "Read a file" to "running").canContinue)
    }

    @Test
    fun `a paused reply always goes on, a finished or limited one doesn't`() {
        assertTrue(run("paused").canContinue)
        assertFalse(run("done", "Saved to memory" to "done").canContinue)
        assertFalse(run("limit_reached", "Saved to memory" to "done").canContinue)
    }
}
