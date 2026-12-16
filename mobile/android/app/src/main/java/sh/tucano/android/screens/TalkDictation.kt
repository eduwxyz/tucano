package sh.tucano.android.screens

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.WindowManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import sh.tucano.android.ui.L10n
import sh.tucano.android.ui.t

/**
 * Speaking instead of typing, turned into text by the phone's own speech recognizer, as the
 * iPhone's Dictation.swift does with Apple's. Partial results fill the field while the person talks;
 * the recognizer is asked to stay on the phone when it can.
 *
 * Android's recognizer ends by itself after a pause (Apple's keeps going until stopped): what was
 * said is kept, and it listens again, until the person stops it, sends, or leaves the screen.
 *
 * Make one with [rememberDictation]: it brings the microphone permission's request with it.
 */
class Dictation internal constructor(private val context: Context) {
    var listening by mutableStateOf(false)
        private set

    /** Why the last try didn't start, for the screen to show; null when there's nothing to say. */
    var problem by mutableStateOf<String?>(null)

    /** Where the problem gets fixed: the app's page in Settings (a permission), or the voice input's. */
    var settings by mutableStateOf<String?>(null)
        private set

    /** The problem is something only Settings changes. */
    val needsSettings: Boolean get() = settings != null

    internal var askPermission: () -> Unit = {}
    private var recognizer: SpeechRecognizer? = null
    private var onText: ((String) -> Unit)? = null
    private var waiting: ((String) -> Unit)? = null // a start waiting for the permission's answer

    /** What was said before the recognizer paused: the next round adds to it. */
    private var said = ""

    /** Bumped on every start and stop: a result for an older session is dropped, so text already sent never comes back. */
    private var session = 0

    fun toggle(text: (String) -> Unit) {
        if (listening) { stop(); return }
        problem = null
        settings = null
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            start(text)
        } else {
            waiting = text
            askPermission()
        }
    }

    /** The permission's answer: start, or say how to allow it. */
    internal fun permitted(granted: Boolean) {
        val text = waiting ?: return
        waiting = null
        if (granted) { start(text); return }
        problem = t("Pra ditar, libere o Microfone pro Tucano nas Configurações do Android.")
        settings = Settings.ACTION_APPLICATION_DETAILS_SETTINGS
    }

    private fun start(text: (String) -> Unit) {
        if (listening) return
        if (!SpeechRecognizer.isRecognitionAvailable(context)) {
            problem = t("Este aparelho não tem um reconhecedor de fala. Instale o app Google ou ligue a digitação por voz nas Configurações.")
            settings = Settings.ACTION_VOICE_INPUT_SETTINGS
            return
        }
        session++
        said = ""
        onText = text
        listening = true
        keepScreenOn(true)
        listen(session)
    }

    private fun listen(s: Int) {
        recognizer?.destroy()
        val r = runCatching { SpeechRecognizer.createSpeechRecognizer(context) }.getOrNull()
        if (r == null) {
            fail(t("O ditado não está disponível agora. Tente de novo em instantes."))
            return
        }
        recognizer = r
        r.setRecognitionListener(Listener(s))
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            // In the language the app is in: English or Portuguese, as the person set it.
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, if (L10n.isEnglish) "en-US" else "pt-BR")
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
        }
        runCatching { r.startListening(intent) }.onFailure { fail(t("Não consegui usar o microfone agora. Ele pode estar em uso numa ligação.")) }
    }

    private fun joined(now: String): String = listOf(said, now).filter { it.isNotBlank() }.joinToString(" ")

    private inner class Listener(private val s: Int) : RecognitionListener {
        private fun current() = s == session && listening

        private fun best(results: Bundle?): String? =
            results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()

        override fun onPartialResults(partialResults: Bundle?) {
            if (!current()) return
            best(partialResults)?.takeIf { it.isNotEmpty() }?.let { onText?.invoke(joined(it)) }
        }

        override fun onResults(results: Bundle?) {
            if (!current()) return
            val now = best(results).orEmpty()
            said = joined(now)
            onText?.invoke(said)
            // It paused: listening on until the person stops it.
            listen(s)
        }

        override fun onError(error: Int) {
            if (!current()) return
            when (error) {
                // Silence, or nothing it understood: the end of this dictation, nothing to say.
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> stop()
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> {
                    fail(t("Pra ditar, libere o Microfone pro Tucano nas Configurações do Android."))
                    settings = Settings.ACTION_APPLICATION_DETAILS_SETTINGS
                }
                SpeechRecognizer.ERROR_AUDIO -> fail(t("Não consegui usar o microfone agora. Ele pode estar em uso numa ligação."))
                else -> fail(t("O ditado não está disponível agora. Tente de novo em instantes."))
            }
        }

        override fun onReadyForSpeech(params: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(eventType: Int, params: Bundle?) {}
    }

    private fun fail(why: String) {
        stop()
        problem = why
    }

    fun stop() {
        session++
        waiting = null
        if (!listening && recognizer == null) return
        recognizer?.let { r -> runCatching { r.cancel() }; runCatching { r.destroy() } }
        recognizer = null
        onText = null
        listening = false
        keepScreenOn(false)
    }

    /** Opens where the problem gets fixed. */
    fun openSettings() {
        val action = settings ?: return
        val intent = Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (action == Settings.ACTION_APPLICATION_DETAILS_SETTINGS) intent.data = Uri.fromParts("package", context.packageName, null)
        runCatching { context.startActivity(intent) }
    }

    /** The screen stays on while it listens, as the iPhone's does. */
    private fun keepScreenOn(on: Boolean) {
        val window = context.activity()?.window ?: return
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
}

internal tailrec fun Context.activity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.activity()
    else -> null
}

/** A dictation for this screen: it asks for the microphone when needed, and stops when the screen goes or the app is put away. */
@Composable
fun rememberDictation(): Dictation {
    val context = LocalContext.current
    val dictation = remember { Dictation(context) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> dictation.permitted(granted) }
    dictation.askPermission = { ask.launch(Manifest.permission.RECORD_AUDIO) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(dictation, lifecycle) {
        val observer = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_STOP) dictation.stop() }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            dictation.stop()
        }
    }
    return dictation
}
