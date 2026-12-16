package sh.tucano.android

import android.graphics.Bitmap
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import sh.tucano.android.screens.AskCard
import sh.tucano.android.screens.AskMode
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.TucanoTheme
import sh.tucano.core.Answer
import sh.tucano.core.Decision
import sh.tucano.core.DecisionOption

/**
 * The question card (screens/Decisions.kt) on its own, no server: tapped through as a person
 * answers it, with what it hands the server. Each state saved as a picture in the app's files
 * (ask-*.png), for a look.
 */
@RunWith(AndroidJUnit4::class)
class AskCardTests {
    @get:Rule val compose = createComposeRule()

    private val split = Decision("Aprova publicar a divisão?", "single", listOf(DecisionOption("Aprovar divisão"), DecisionOption("Revisar divisão", "Volto pra ajustar antes de publicar")))
    private val channels = Decision("Onde publicar?", "multiple", listOf(DecisionOption("Blog"), DecisionOption("LinkedIn"), DecisionOption("X")))
    private val note = Decision("Algo mais que eu deva saber?", "text")

    private val answered = mutableListOf<Pair<Int, Answer?>>()
    private var sent = 0

    private fun show(questions: List<Decision>, mode: AskMode, saved: List<Answer?>? = null, badge: String = "Esperando você", byline: String? = null, dark: Boolean = false) {
        compose.setContent {
            TucanoTheme(if (dark) "dark" else "light") {
                Box(Modifier.background(Theme.bg).padding(16.dp).fillMaxWidth()) {
                    AskCard("m1", questions, saved, mode, badge, byline, answeredInText = false, onAnswer = { i, a -> answered += i to a }, onSend = { sent++ })
                }
            }
        }
    }

    private fun shot(name: String) {
        compose.waitForIdle()
        val bmp = compose.onRoot().captureToImage().asAndroidBitmap()
        val dir = InstrumentationRegistry.getInstrumentation().targetContext.getExternalFilesDir(null) ?: return
        java.io.File(dir, "ask-$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 95, it) }
    }

    @Test
    fun oneChoiceGoesAtTheTap() {
        show(listOf(split), AskMode.Answer)
        shot("1-single")
        compose.onNodeWithText("Revisar divisão").performClick()
        assertEquals(listOf(0 to Answer(chosen = listOf(1))), answered)
        assertEquals(1, sent)
    }

    @Test
    fun somethingElseIsWritten() {
        show(listOf(split), AskMode.Answer)
        compose.onNodeWithText("Outra coisa…").performClick()
        compose.onNode(androidx.compose.ui.test.hasSetTextAction()).performTextInput("Publica só amanhã")
        shot("2-other")
        compose.onNodeWithText("Enviar").performClick()
        assertEquals(listOf(0 to Answer(other = "Publica só amanhã")), answered)
        assertEquals(1, sent)
    }

    @Test
    fun severalDecisionsStepThroughThenSend() {
        show(listOf(split, channels, note), AskMode.Answer)
        compose.onNodeWithText("Aprovar divisão").performClick()
        compose.onNodeWithText("2 de 3").assertExists()
        compose.onNode(hasText("Blog") and isToggleable()).performClick()
        compose.onNode(hasText("X") and isToggleable()).performClick()
        shot("3-multiple")
        compose.onNodeWithText("Próxima").performClick()
        compose.onNode(androidx.compose.ui.test.hasSetTextAction()).performTextInput("Nada, pode seguir")
        compose.onNodeWithText("Próxima").performClick()
        compose.onNodeWithText("Confira antes de enviar").assertExists()
        shot("4-review")
        assertEquals(0, sent)
        compose.onNodeWithText("Enviar").performClick()
        assertEquals(listOf(0 to Answer(chosen = listOf(0)), 1 to Answer(chosen = listOf(0, 2)), 2 to Answer(text = "Nada, pode seguir")), answered)
        assertEquals(1, sent)
    }

    @Test
    fun theReviewChangesAnAnswer() {
        show(listOf(split, channels), AskMode.Answer, saved = listOf(Answer(chosen = listOf(0)), Answer(chosen = listOf(1))))
        compose.onNodeWithText("Confira antes de enviar").assertExists() // all answered already: straight to the review
        compose.onNodeWithText("Aprovar divisão").performClick()
        compose.onNode(hasText("Aprovar divisão")).assertIsSelected()
        compose.onNodeWithText("Revisar divisão").performClick()
        compose.onNodeWithText("Confira antes de enviar").assertExists()
        compose.onNodeWithText("Revisar divisão").assertExists()
        assertEquals(listOf(0 to Answer(chosen = listOf(1))), answered)
    }

    @Test
    fun someoneElsesReads() {
        show(listOf(split, channels), AskMode.View, badge = "Esperando Ana", byline = "Vera pergunta a Ana")
        compose.onNodeWithText("LinkedIn").assertExists()
        shot("5-view")
    }

    @Test
    fun answeredSums() {
        show(listOf(split, channels, note), AskMode.Done, saved = listOf(Answer(chosen = listOf(1)), Answer(chosen = listOf(0), other = "Threads"), Answer(skipped = true)), badge = "Respondida por Ana", byline = "Vera perguntou a Ana")
        compose.onNodeWithText("Blog, Outra coisa: Threads").assertExists()
        compose.onNodeWithText("(pulou)").assertExists()
        shot("6-done")
    }

    @Test
    fun answeredInWriting() {
        show(listOf(split), AskMode.Done, saved = null, badge = "Respondida")
        compose.onNodeWithText("respondida na mensagem abaixo").assertExists()
    }

    @Test
    fun darkToo() {
        show(listOf(split, channels, note), AskMode.Answer, dark = true)
        shot("7-dark")
    }
}
