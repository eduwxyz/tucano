package sh.tucano.android.screens

import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import sh.tucano.android.R
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Server
import sh.tucano.android.app.Servers
import sh.tucano.android.app.words
import sh.tucano.android.ui.BigButton
import sh.tucano.android.ui.BigField
import sh.tucano.android.ui.Chip
import sh.tucano.android.ui.Flow
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.PersonFace
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t
import sh.tucano.core.Pairing
import sh.tucano.core.Person

/**
 * "Eduardo te chamou pro time": the first of the invitee's three steps (then O combinado and the
 * team, in OnboardingFlow). A name and what they do, and in: the server makes this person and a key
 * of theirs, kept on this phone like any other. What they do is saved as their "about" once the
 * Tucano is open (OnboardingMemo). Full screen, over Home. (Join.swift)
 */
@Composable
internal fun InviteSheet(pairing: Pairing, servers: Servers, joined: (Server) -> Unit, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    var owner by remember { mutableStateOf<String?>(null) }
    var name by remember { mutableStateOf("") }
    var role by remember { mutableStateOf<String?>(null) } // one of the chips
    var other by remember { mutableStateOf("") } // or their own words
    var otherFocused by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val roles = listOf(t("Atendimento"), t("Vendas"), t("Marketing"), t("Financeiro"))
    val ready = name.isNotBlank()

    LaunchedEffect(pairing) {
        val invite = pairing.invite
        val info = if (invite != null) Pairing.inviteInfo(pairing.origin, invite) else null
        if (info == null) { owner = owner ?: ""; return@LaunchedEffect }
        owner = info.owner
        if (name.isEmpty() && info.name != null) name = info.name ?: ""
    }

    fun join() {
        val invite = pairing.invite ?: return
        if (busy || !ready) return
        busy = true
        problem = null
        focus.clearFocus()
        val about = (role ?: other).trim()
        scope.launch {
            try {
                val key = Pairing.join(pairing.origin, invite, name.trim())
                val s = servers.keep(pairing.origin, key)
                OnboardingMemo.joined(context, s, about)
                onDismiss()
                joined(s)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Pairing.RedeemError) {
                problem = if (e is Pairing.RedeemError.Refused) t("Esse convite já foi usado ou passou do prazo. Peça um novo a quem te convidou.") else e.words
            } catch (e: Exception) {
                problem = e.message
            }
            busy = false
        }
    }

    BackHandler(onBack = onDismiss)
    Column(
        Modifier.fillMaxSize().background(Theme.bg).clickable(interactionSource = null, indication = null) {}
            .windowInsetsPadding(WindowInsets.safeDrawing).imePadding(),
    ) {
        OnboardingBar(back = onDismiss, step = 1, of = 3, modifier = Modifier.padding(horizontal = 24.dp).padding(top = 8.dp))
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 24.dp).padding(bottom = 24.dp)) {
            Invitation(pairing, owner, Modifier.padding(top = 22.dp))

            Text(t("Como te chamam?"), style = display(30, FontWeight.Black), color = Theme.text, modifier = Modifier.padding(top = 34.dp))
            Text(t("É assim que o time e os agentes vão falar com você."), style = body(15), color = Theme.text2, modifier = Modifier.padding(top = 8.dp))
            BigField(t("Seu nome"), name, { name = it }, Modifier.padding(top = 18.dp), imeAction = ImeAction.Go, onDone = ::join)

            Text(
                buildAnnotatedString {
                    append(t("O que você faz no time?"))
                    append(" ")
                    withStyle(SpanStyle(fontWeight = FontWeight.Normal)) { append(t("(opcional)")) }
                },
                style = body(14, FontWeight.SemiBold), color = Theme.text2, modifier = Modifier.padding(top = 22.dp),
            )
            Flow(8.dp, Modifier.padding(top = 10.dp)) {
                roles.forEach { r ->
                    Chip(r, selected = role == r) {
                        role = if (role == r) null else r
                        if (role != null) { other = ""; focus.clearFocus() }
                    }
                }
                BasicTextField(
                    value = other,
                    onValueChange = { other = it; if (it.isNotEmpty()) role = null },
                    singleLine = true,
                    textStyle = body(14, FontWeight.SemiBold).copy(color = Theme.text),
                    cursorBrush = SolidColor(Theme.action),
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }),
                    modifier = Modifier.onFocusChanged { otherFocused = it.isFocused },
                    decorationBox = { inner ->
                        Box(
                            Modifier.animateContentSize(spring()).width(if (other.isEmpty()) 96.dp else 180.dp).height(40.dp)
                                .background(if (other.isEmpty()) Theme.chip else Theme.panel, CircleShape)
                                .border(2.dp, if (otherFocused || other.isNotEmpty()) Theme.ink else Color.Transparent, CircleShape)
                                .padding(horizontal = 16.dp),
                            contentAlignment = Alignment.CenterStart,
                        ) {
                            if (other.isEmpty()) Text(t("Outro…"), style = body(14, FontWeight.SemiBold), color = Theme.text3, maxLines = 1)
                            inner()
                        }
                    },
                )
            }

            problem?.let { p -> ProblemLine(p, Modifier.padding(top = 18.dp)) }
        }
        Column(
            Modifier.fillMaxWidth().background(Theme.bg).padding(horizontal = 24.dp).padding(top = 10.dp, bottom = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            BigButton(t("Entrar no time"), Modifier.alpha(if (ready) 1f else 0.5f), enabled = !busy && ready, busy = busy, onClick = ::join)
            Text(t("Seu acesso é só seu. Dá pra sair e apagar seus dados quando quiser."), style = body(13), color = Theme.text3, textAlign = TextAlign.Center)
        }
    }
}

/** Who invited, to where: the dark card. */
@Composable
private fun Invitation(pairing: Pairing, owner: String?, modifier: Modifier = Modifier) {
    val line = when {
        !owner.isNullOrEmpty() -> t("%@ te chamou pro time", owner)
        owner == null -> t("Convite pro time")
        else -> t("Você foi convidado pro time")
    }
    // The invite tells only who owns it: "Tucano de Eduardo", and where it runs, smaller.
    val title = owner?.let { if (it.isEmpty()) t("Um Tucano") else t("Tucano de %@", it) } ?: pairing.name
    val all = listOfNotNull(line, title, owner?.let { pairing.name }).joinToString(". ")
    Column(
        modifier.fillMaxWidth().background(Theme.ink, RoundedCornerShape(30.dp)).padding(22.dp).clearAndSetSemantics { contentDescription = all },
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (!owner.isNullOrEmpty()) {
                PersonFace(Person(id = owner, name = owner), 34.dp)
            } else {
                Image(painterResource(R.drawable.toucan), null, contentScale = ContentScale.Crop, modifier = Modifier.size(34.dp).clip(CircleShape))
            }
            // Still asking the server: a placeholder's look.
            Text(line, style = body(15), color = Theme.onInk.copy(alpha = if (owner == null) 0.35f else 0.78f))
        }
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(title, style = display(30, FontWeight.Black), color = Theme.onInk, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (owner != null) Text(pairing.name, style = body(14), color = Theme.onInk.copy(alpha = 0.6f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** A form's refusal, under its fields: the red circle and the server's words. */
@Composable
internal fun ProblemLine(text: String, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().semantics { contentDescription = text }, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(Icons.Error, null, tint = Theme.danger, modifier = Modifier.size(20.dp))
        Text(text, style = body(15, FontWeight.Medium), color = Theme.danger)
    }
}

/** The owner's first time on a server: their name, so the team and the agents know who they are. */
@Composable
fun NameSheet(onDismiss: () -> Unit) {
    val store = LocalStore.current
    var name by remember { mutableStateOf(store.me?.name ?: "") }
    var about by remember { mutableStateOf("") }
    var problem by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    Sheet(
        onDismiss = onDismiss,
        title = t("Como te chamam?"),
        cancel = t("Agora não"),
        confirm = t("Salvar"),
        confirmEnabled = name.isNotBlank(),
        busy = busy,
        onConfirm = {
            busy = true
            store.launch {
                try {
                    store.setMyName(name.trim(), about)
                    onDismiss()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    problem = e.message
                }
                busy = false
            }
        },
    ) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 8.dp, bottom = 24.dp)) {
            Column(Modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(16.dp))) {
                FormField(t("Seu nome"), name, { name = it }, KeyboardCapitalization.Words, singleLine = true)
                HorizontalDivider(Modifier.padding(start = 16.dp), color = Theme.border)
                FormField(t("O que você faz (opcional)"), about, { about = it }, KeyboardCapitalization.Sentences, singleLine = false)
            }
            Text(
                t("É como as pessoas e os agentes vão te chamar. \"O que você faz\" ajuda os agentes a saber quando perguntar pra você."),
                style = body(13), color = Theme.text3, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
            )
            problem?.let { p ->
                Text(p, style = body(15), color = Theme.danger, modifier = Modifier.padding(top = 12.dp).fillMaxWidth().background(Theme.panel, RoundedCornerShape(16.dp)).padding(16.dp))
            }
        }
    }
}

/** A row of a form: a field on the panel, its placeholder in the third gray. */
@Composable
private fun FormField(placeholder: String, value: String, onChange: (String) -> Unit, capitalization: KeyboardCapitalization, singleLine: Boolean) {
    BasicTextField(
        value = value,
        onValueChange = onChange,
        singleLine = singleLine,
        maxLines = if (singleLine) 1 else 5,
        textStyle = body(17).copy(color = Theme.text),
        cursorBrush = SolidColor(Theme.action),
        keyboardOptions = KeyboardOptions(capitalization = capitalization),
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = placeholder },
        decorationBox = { inner ->
            Box(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = 16.dp, vertical = 12.dp), contentAlignment = Alignment.CenterStart) {
                if (value.isEmpty()) Text(placeholder, style = body(17), color = Theme.text3)
                inner()
            }
        },
    )
}
