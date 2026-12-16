package sh.tucano.android

import android.content.Intent
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The app driven by taps, on the Tucano this emulator is already paired with (scripts/uitest.sh
 * installs over it, keeping the key). Read-only: nothing here sends a message or changes the server.
 * The test server has the channels #tucano and #conteudo and the agents Vera and Lia; the app runs
 * in Portuguese. The same flows as the iPhone's UITests/NavigationTests.swift.
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
class NavigationTests {
    @get:Rule val compose = createEmptyComposeRule()
    private var scenario: ActivityScenario<MainActivity>? = null

    private fun launch(extras: Map<String, String> = emptyMap()) {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val intent = Intent(context, MainActivity::class.java).apply { extras.forEach { (k, v) -> putExtra(k, v) } }
        scenario = ActivityScenario.launch(intent)
    }

    @get:Rule val shots = object : org.junit.rules.TestWatcher() {
        override fun failed(e: Throwable?, d: org.junit.runner.Description) {
            val bmp = InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot() ?: return
            val dir = InstrumentationRegistry.getInstrumentation().targetContext.getExternalFilesDir(null) ?: return
            java.io.File(dir, "failed-${d.methodName}.png").outputStream().use { bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 90, it) }
        }
    }

    @After fun close() { scenario?.close() }

    // MARK: helpers

    private fun waitFor(matcher: SemanticsMatcher, timeout: Long = 20_000) = compose.waitUntilAtLeastOneExists(matcher, timeout)

    private fun tab(name: String): SemanticsNodeInteraction =
        compose.onAllNodes(hasContentDescription(name, substring = true) and hasClickAction() and SemanticsMatcher.keyIsDefined(SemanticsProperties.Selected)).onFirst()

    /** Another tab, once its fade is over (the one before is still there while it fades). */
    private fun goTab(name: String) {
        tab(name).performClick()
        Thread.sleep(600)
        compose.waitForIdle()
    }

    /** A conversation in the list, by its title. */
    private fun row(title: String): SemanticsNodeInteraction = compose.onAllNodes(hasText(title) and hasAnyAncestor(hasScrollAction())).onFirst()

    private val composer = hasSetTextAction() and hasAnyAncestor(hasScrollAction()).not()

    private fun back() {
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            scenario?.onActivity { it.onBackPressedDispatcher.onBackPressed() }
        }
        compose.waitForIdle()
    }

    /** A step that names itself when it fails. */
    private fun step(name: String, block: () -> Unit) {
        try { block() } catch (e: Throwable) { throw AssertionError("$name: ${e.message}", e) }
    }

    private fun ready() {
        launch()
        waitFor(hasText("Hoje"))
        goTab("Conversas")
        waitFor(hasText("# tucano") and hasAnyAncestor(hasScrollAction()), 30_000)
    }

    /** The conversation shows messages: it didn't open blank. */
    private fun assertMessagesShown() {
        waitFor(composer)
        compose.waitUntil(10_000) { compose.onAllNodes(hasAnyAncestor(hasScrollAction()) and SemanticsMatcher.keyIsDefined(SemanticsProperties.Text)).fetchSemanticsNodes().size >= 3 }
    }

    /** Still answering touches: another tab opens. */
    private fun assertResponsive() {
        goTab("Hoje")
        waitFor(hasText("Peça algo", substring = true))
        goTab("Conversas")
        waitFor(hasText("Buscar conversas"))
    }

    // MARK: the bug people hit on the iPhone: back from a conversation, then another, froze or opened blank

    @Test fun channelsOpenAndGoBackRepeatedly() {
        ready()
        for (title in listOf("# tucano", "# conteudo", "# tucano", "Lia", "# tucano", "Vera", "# conteudo")) {
            row(title).performClick()
            assertMessagesShown()
            back()
            waitFor(hasText("Buscar conversas"))
        }
        assertResponsive()
    }

    // MARK: threads: a page of their own, with back

    @Test fun threadOpensWithBackAndRightCount() {
        ready()
        row("# tucano").performClick()
        assertMessagesShown()
        val chip = hasText("respostas ·", substring = true) or hasText("resposta ·", substring = true)
        waitFor(chip)
        compose.onAllNodes(chip).onLast().performClick() // the latest message's, on screen
        waitFor(hasText("Thread"))
        val separator = SemanticsMatcher("a reply count") { n -> n.config.getOrElseNullable(SemanticsProperties.Text) { null }?.any { Regex("^[0-9]+ respostas?$").matches(it.text) } == true }
        waitFor(separator)
        val text = compose.onAllNodes(separator).fetchSemanticsNodes().first().config[SemanticsProperties.Text].first().text
        if (text.startsWith("1 ")) assertEquals("1 resposta", text)
        back()
        waitFor(composer)
        back()
        assertResponsive()
    }

    // MARK: tabs reachable deep in a stack; the same screen isn't stacked twice

    @Test fun tabBarOnPushedScreensAndBackToTop() {
        ready()
        goTab("Time")
        waitFor(hasText("Lia"))
        compose.onAllNodes(hasText("Lia") and hasText("Produtora", substring = true) and hasClickAction()).onFirst().performClick()
        waitFor(hasText("Conversar"))
        goTab("Time") // the tab bar is there on the agent's page: back to the top
        compose.waitUntil(5_000) { compose.onAllNodesWithText("Conversar").fetchSemanticsNodes().isEmpty() }
    }

    @Test fun agentAndConversationDontStackUp() {
        ready()
        step("open Time") { goTab("Time") }
        waitFor(hasText("Lia"))
        step("open Lia") { compose.onAllNodes(hasText("Lia") and hasText("Produtora", substring = true) and hasClickAction()).onFirst().performClick() }
        repeat(2) { i ->
            waitFor(hasText("Conversar"))
            Thread.sleep(800)
            step("Conversar $i") { compose.onAllNodesWithText("Conversar").onFirst().performClick() }
            assertMessagesShown()
            Thread.sleep(800)
            // The header (the agent) goes back to its page, already under this conversation.
            step("header $i") {
                compose.onAllNodes(SemanticsMatcher("opens the agent's page") { it.config.getOrElseNullable(androidx.compose.ui.semantics.SemanticsActions.OnClick) { null }?.label?.startsWith("Abre a página de") == true }).onFirst().performClick()
            }
        }
        waitFor(hasText("Conversar"))
        back() // the agent's page → Time, not another copy of the conversation
        waitFor(hasText("Agentes"))
        assertTrue(compose.onAllNodes(composer).fetchSemanticsNodes().isEmpty())
    }

    // MARK: the composer

    @Test fun draftKeptWhenLeaving() {
        ready()
        row("Vera").performClick()
        assertMessagesShown()
        compose.onNode(composer).performTextClearance()
        compose.onNode(composer).performTextInput("rascunho do teste")
        back()
        waitFor(hasText("Buscar conversas"))
        row("Vera").performClick()
        waitFor(composer and hasText("rascunho do teste"))
        compose.onNode(composer).performTextClearance() // the next run starts empty
        back()
    }

    @Test fun searchHasCancel() {
        ready()
        compose.onAllNodes(hasSetTextAction()).onFirst().performClick()
        compose.onAllNodes(hasSetTextAction()).onFirst().performTextInput("tuc")
        waitFor(hasText("Cancelar"))
        compose.onAllNodesWithText("Cancelar").onFirst().performClick()
        waitFor(hasText("Buscar conversas"))
        goTab("Hoje") // the tab bar is back
    }

    // MARK: forms

    @Test fun agentEditorAsksBeforeDiscarding() {
        ready()
        goTab("Time")
        waitFor(hasText("Lia"))
        compose.onAllNodes(hasText("Lia") and hasText("Produtora", substring = true) and hasClickAction()).onFirst().performClick()
        waitFor(hasContentDescription("Editar Lia"))
        compose.onNode(hasContentDescription("Editar Lia")).performClick()
        waitFor(hasText("Cancelar"))
        compose.onAllNodes(hasSetTextAction() and hasText("Lia")).onFirst().performTextInput("x")
        compose.onAllNodesWithText("Cancelar").onFirst().performClick()
        waitFor(hasText("Descartar as mudanças?"))
        compose.onAllNodesWithText("Descartar").onFirst().performClick()
        waitFor(hasText("Conversar"))
    }

    // MARK: above everything, and from outside

    @Test fun problemBannerOverASheet() {
        launch(mapOf("problem" to "Problema de teste"))
        waitFor(hasText("Hoje"))
        goTab("Conversas")
        waitFor(hasContentDescription("Nova conversa"))
        compose.onNode(hasContentDescription("Nova conversa")).performClick()
        compose.onAllNodesWithText("Nova conversa").onFirst().performClick() // a sheet up before the problem comes
        waitFor(hasText("Problema de teste"), 15_000)
        compose.onAllNodes(hasContentDescription("Fechar")).onFirst().performClick()
        compose.waitUntil(5_000) { compose.onAllNodesWithText("Problema de teste").fetchSemanticsNodes().isEmpty() }
    }

    @Test fun notificationOpensOnConversas() {
        launch(mapOf("notify" to "conteudo"))
        waitFor(hasText("Hoje"))
        goTab("Você")
        waitFor(composer, 30_000)
        waitFor(hasText("# conteudo"))
        back()
        waitFor(hasText("Buscar conversas"))
    }
}
