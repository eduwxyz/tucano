package sh.tucano.android.screens

import android.Manifest
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Notifications
import sh.tucano.android.app.Route
import sh.tucano.android.app.Store
import sh.tucano.android.app.bool
import sh.tucano.android.app.obj
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t

/**
 * An owner's first days: what's left to set the Tucano up, on Hoje until done or hidden. It decides
 * by itself whether to show: admins only, while a step is left, unless hidden. (FirstSteps.swift)
 */
@Composable
fun FirstSteps() {
    val store = LocalStore.current
    if (store.isAdmin && store.phase != Store.Phase.Connecting) FirstStepsCard(store, "first-steps-hidden-${store.server.id}")
}

private enum class FirstStep { Ai, Agent, Task, Invite, Tool, Alerts }

@Composable
private fun FirstStepsCard(store: Store, hiddenKey: String) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("app", Context.MODE_PRIVATE) }
    var hidden by remember(hiddenKey) { mutableStateOf(prefs.getBoolean(hiddenKey, false)) }
    var alerts by remember { mutableStateOf(notificationsOn(context)) }
    var makingAgent by remember { mutableStateOf(false) }

    // Back from the phone's settings, where the notifications may have been turned on.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME) alerts = notificationsOn(context) }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    val askAlerts = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { alerts = notificationsOn(context); store.registerPush() }

    // The AI is the person's own (not one that comes with the Tucano), on a server that says which harnesses it has.
    val engines = store.settings.raw["engines"]?.obj
    val needsAi = store.settings.raw["managedLlm"]?.bool != true && engines != null
    // Some harness is signed in, so the agents have an AI to think with.
    val aiConnected = engines == null || engines.values.any { it.obj?.get("loggedIn")?.bool == true }
    // Something I wrote in a conversation with the team (the Tuca's, where agents get made, doesn't count).
    val askedSomething = run {
        val tuca = store.conversations.filter { !it.isChannel && store.agent(it.name)?.kind == "tuca" }.map { it.id }.toSet()
        store.messages.values.any { store.isMine(it.author) && it.conversationId !in tuca }
    }

    fun isDone(s: FirstStep): Boolean = when (s) {
        FirstStep.Ai -> aiConnected
        FirstStep.Agent -> store.team.isNotEmpty()
        FirstStep.Task -> askedSomething
        FirstStep.Invite -> store.people.size > 1
        FirstStep.Tool -> store.connectors.any { it.status == "connected" }
        FirstStep.Alerts -> alerts
    }

    fun go(s: FirstStep) {
        when (s) {
            FirstStep.Ai -> store.go(Route.Advanced)
            FirstStep.Agent -> makingAgent = true
            FirstStep.Task -> store.launch {
                val a = store.team.firstOrNull()
                val c = a?.let { store.dm(it) }
                if (c != null) store.go(Route.Chat(c)) else makingAgent = true
            }
            // The invite maker lives in Pessoas (People.kt).
            FirstStep.Invite -> store.go(Route.People)
            FirstStep.Tool -> store.go(Route.Connectors)
            FirstStep.Alerts -> {
                val asked = prefs.getBoolean("asked-notifications", false)
                if (Build.VERSION.SDK_INT >= 33 && !asked && !Notifications.allowed(context)) {
                    prefs.edit().putBoolean("asked-notifications", true).apply()
                    askAlerts.launch(Manifest.permission.POST_NOTIFICATIONS)
                } else {
                    // Said no before: only the phone's settings can change it now.
                    runCatching {
                        context.startActivity(
                            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                        )
                    }
                }
            }
        }
    }

    // An older server has no one else to invite; a Tucano whose AI comes with it has nothing to connect.
    val steps = FirstStep.entries.filter { (it != FirstStep.Invite || store.you != null) && (it != FirstStep.Ai || needsAi) }
    val done = steps.count(::isDone)
    val next = steps.firstOrNull { !isDone(it) }

    AnimatedVisibility(!hidden && next != null, enter = fadeIn() + scaleIn(initialScale = 0.98f), exit = fadeOut() + scaleOut(targetScale = 0.98f)) {
        Column(Modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(28.dp)).padding(18.dp).animateContentSize(spring())) {
            Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(t("Primeiros passos"), style = display(21, FontWeight.Black), color = Theme.text, modifier = Modifier.weight(1f))
                Text(t("%lld de %lld", done, steps.size), style = body(14, FontWeight.Bold), color = Theme.actionText)
                val hide = t("Esconder")
                Box(
                    Modifier.offset(x = 10.dp).size(44.dp).clip(CircleShape).clickable(role = Role.Button) {
                        hidden = true
                        prefs.edit().putBoolean(hiddenKey, true).apply()
                    }.semantics { contentDescription = hide },
                    contentAlignment = Alignment.Center,
                ) {
                    Box(Modifier.size(28.dp).background(Theme.chip, CircleShape), contentAlignment = Alignment.Center) {
                        Icon(Icons.Close, null, tint = Theme.text3, modifier = Modifier.size(14.dp))
                    }
                }
            }
            val progress by animateFloatAsState(done.toFloat() / maxOf(steps.size, 1), spring(), label = "progress")
            Box(Modifier.padding(top = 4.dp).fillMaxWidth().height(6.dp).background(Theme.chip, CircleShape).clearAndSetSemantics {}) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(progress).background(Theme.action, CircleShape))
            }
            Column(Modifier.padding(top = 10.dp)) {
                steps.forEach { s -> StepRow(title(s), subtitle(s), isDone(s), s == next) { go(s) } }
            }
        }
    }

    if (makingAgent) {
        Sheet(onDismiss = { makingAgent = false }, cancel = null) {
            Box(Modifier.fillMaxSize().pullUp(44.dp)) { FirstAgentFlow(done = { makingAgent = false }) }
        }
    }
}

@Composable
private fun StepRow(title: String, subtitle: String, done: Boolean, next: Boolean, onClick: () -> Unit) {
    if (done) {
        val state = t("Feito")
        Row(
            Modifier.fillMaxWidth().heightIn(min = 46.dp).semantics(mergeDescendants = true) { stateDescription = state },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.size(26.dp).background(Theme.good, CircleShape), contentAlignment = Alignment.Center) {
                Icon(Icons.Check, null, tint = Color.White, modifier = Modifier.size(15.dp))
            }
            Text(title, style = body(15).copy(textDecoration = TextDecoration.LineThrough), color = Theme.text3)
        }
    } else {
        Row(
            Modifier.fillMaxWidth().padding(vertical = if (next) 2.dp else 0.dp).clip(RoundedCornerShape(18.dp))
                .background(if (next) Theme.accentSoft else Color.Transparent)
                .clickable(role = Role.Button, onClick = onClick)
                .heightIn(min = if (next) 58.dp else 50.dp)
                .padding(horizontal = if (next) 10.dp else 0.dp, vertical = if (next) 8.dp else 0.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.size(26.dp).border(2.5.dp, if (next) Theme.action else Theme.track, CircleShape))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(title, style = body(15, if (next) FontWeight.Bold else FontWeight.SemiBold), color = Theme.text)
                if (next) Text(subtitle, style = body(13), color = Theme.text2)
            }
            Icon(androidx.compose.material.icons.Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = if (next) Theme.actionText else Theme.text3, modifier = Modifier.size(22.dp))
        }
    }
}

private fun title(s: FirstStep): String = when (s) {
    FirstStep.Ai -> t("Conectar a sua IA")
    FirstStep.Agent -> t("Montar o primeiro agente")
    FirstStep.Task -> t("Pedir a primeira tarefa")
    FirstStep.Invite -> t("Chamar alguém do time")
    FirstStep.Tool -> t("Ligar uma ferramenta: Gmail, Drive, Agenda")
    FirstStep.Alerts -> t("Saber quando um agente terminar")
}

private fun subtitle(s: FirstStep): String = when (s) {
    FirstStep.Ai -> t("Claude, ChatGPT, Gemini…: os agentes pensam com a assinatura que você já tem")
    FirstStep.Agent -> t("Você escolhe o que ele faz, a Tuca monta")
    FirstStep.Task -> t("Peça algo a um agente, ele começa na hora")
    FirstStep.Invite -> t("Cada pessoa ganha conversas próprias")
    FirstStep.Tool -> t("Os agentes passam a usar seus e-mails, arquivos e a agenda")
    FirstStep.Alerts -> t("Um aviso no celular quando a resposta chegar")
}

/** Notifications on for this app: the permission (Android 13+) and the app's switch in the settings. */
private fun notificationsOn(c: Context): Boolean = Notifications.allowed(c) && NotificationManagerCompat.from(c).areNotificationsEnabled()
