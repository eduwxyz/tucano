package sh.tucano.android.screens

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.snapping.SnapPosition
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PageSize
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.rounded.AdminPanelSettings
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.FilterNone
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.WorkspacePremium
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import sh.tucano.android.app.Help
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Store
import sh.tucano.android.app.js
import sh.tucano.android.app.jsObj
import sh.tucano.android.app.str
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.BigButton
import sh.tucano.android.ui.BigField
import sh.tucano.android.ui.Chip
import sh.tucano.android.ui.FaceStack
import sh.tucano.android.ui.Flow
import sh.tucano.android.ui.Headline
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.PersonFace
import sh.tucano.android.ui.QuietButton
import sh.tucano.android.ui.Suggestions
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t
import sh.tucano.core.Agent
import sh.tucano.core.JSON
import sh.tucano.core.Person

/** The space has no name of its own yet: empty, or the person's name a new server gives it. */
internal fun Store.spaceIsDefault(): Boolean {
    val space = settings.workspaceName.trim()
    return space.isEmpty() || space == me?.name?.trim() || space == me?.firstName
}

private enum class Step { Found, Deal, You, FirstAgent, Team }

/**
 * The first minutes on a Tucano, once per Tucano on this phone. RootView shows it in place of the
 * tabs until `done` (which is what records the agreement), and `leave` goes back to the servers.
 *
 * - Owner, admin, or anyone who connected by QR code or link: Achamos seu Tucano → O combinado →
 *   Primeiro, você (skipped when there's a name and the space has one) → the first agent (an admin
 *   with an empty team: FirstAgentFlow) → done.
 * - Someone who joined by an invite (InviteSheet was their step 1): O combinado → Conheça o time
 *   (when there is one) → done.
 *
 * The steps are decided once, when the first snapshot arrives; until then, a calm wait. (Onboarding.swift)
 */
@Composable
fun OnboardingFlow(done: () -> Unit, leave: () -> Unit) {
    val store = LocalStore.current
    val servers = LocalServers.current
    val context = LocalContext.current
    var steps by remember { mutableStateOf(listOf<Step>()) }
    var at by remember { mutableIntStateOf(0) }
    var forward by remember { mutableStateOf(true) }
    var invited by remember { mutableStateOf(false) }

    fun plan() {
        if (steps.isNotEmpty() || store.phase != Store.Phase.Live) return
        invited = OnboardingMemo.invited(context, store.server)
        val s = mutableListOf<Step>()
        if (invited && !store.isAdmin) {
            s += Step.Deal
            if (store.team.isNotEmpty()) s += Step.Team
        } else {
            s += listOf(Step.Found, Step.Deal)
            val noName = store.you != null && (store.needsName || (store.me?.name ?: "").isBlank())
            val noSpace = store.isAdmin && store.spaceIsDefault()
            if (noName || noSpace) s += Step.You
            if (store.isAdmin && store.team.isEmpty()) s += Step.FirstAgent
        }
        steps = s
    }
    LaunchedEffect(store.phase) { plan() }

    // The steps with dots: all but "Achamos"; for the invitee, the invite was the first.
    val extra = if (invited && Step.Found !in steps) 1 else 0
    val dotted = steps.filter { it != Step.Found }
    val dots = dotted.size + extra
    fun dot(of: Step) = dotted.indexOf(of).coerceAtLeast(0) + 1 + extra

    fun go(to: Int) {
        if (to !in steps.indices) return
        forward = to > at
        at = to
    }
    fun next() { if (at + 1 < steps.size) go(at + 1) else { OnboardingMemo.clear(context, store.server); done() } }
    fun back() = go(at - 1)
    fun finish() { OnboardingMemo.clear(context, store.server); done() }
    // "Combinado, continuar". What an invitee said they do is saved now, as their "about".
    fun agreed() {
        val about = OnboardingMemo.about(context, store.server)
        val me = store.me
        if (about != null && me != null && me.about.isEmpty()) store.launch { runCatching { store.setMyName(me.name, about) } }
        OnboardingMemo.clearAbout(context, store.server)
        next()
    }
    // "Não é esse": this phone forgets that Tucano, and goes back.
    fun notThis() {
        val s = store.server
        servers?.forget(s)
        forgetServerPage(s)
        leave()
    }

    // Android's back: the step before, or out to the servers from the first (the iPhone's Voltar there).
    BackHandler { if (steps.isNotEmpty() && at > 0) back() else leave() }

    Box(Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.safeDrawing)) {
        AnimatedContent(
            targetState = steps.getOrNull(at),
            transitionSpec = {
                if (initialState == null || targetState == null) {
                    fadeIn(tween(300)) togetherWith fadeOut(tween(300))
                } else if (forward) {
                    (slideInHorizontally(spring(dampingRatio = 0.88f, stiffness = 300f)) { it } + fadeIn()) togetherWith (slideOutHorizontally(spring(dampingRatio = 0.88f, stiffness = 300f)) { -it } + fadeOut())
                } else {
                    (slideInHorizontally(spring(dampingRatio = 0.88f, stiffness = 300f)) { -it } + fadeIn()) togetherWith (slideOutHorizontally(spring(dampingRatio = 0.88f, stiffness = 300f)) { it } + fadeOut())
                }
            },
            label = "steps",
        ) { step ->
            when (step) {
                null -> OnboardingWait(store.phase, home = store.server.pin != null, leave = leave)
                Step.Found -> FoundStep(next = ::next, notThis = ::notThis, back = leave)
                Step.Deal -> DealStep(back = if (steps.indexOf(Step.Deal) > 0) ({ back() }) else null, step = dot(Step.Deal), of = dots, agree = ::agreed, decline = leave)
                Step.You -> YouStep(back = ::back, step = dot(Step.You), of = dots, next = ::next)
                Step.FirstAgent -> FirstAgentFlow(done = ::finish)
                Step.Team -> TeamStep(step = dot(Step.Team), of = dots, done = ::finish)
            }
        }
    }
}

/** A step's frame: its bar, what scrolls, and its buttons at the bottom on the paper. */
@Composable
private fun StepFrame(
    bar: @Composable () -> Unit,
    bottom: @Composable ColumnScope.() -> Unit,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.padding(horizontal = 24.dp).padding(top = 8.dp)) { bar() }
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 20.dp), content = content)
        Column(
            Modifier.fillMaxWidth().background(Theme.bg).padding(horizontal = 24.dp).padding(top = 8.dp, bottom = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
            content = bottom,
        )
    }
}

// MARK: waiting for the first snapshot

/**
 * Until the first snapshot. Never a dead end: when the Tucano doesn't answer (it's off, the phone
 * is away from the home Wi-Fi, the address changed), it says so after a few seconds, with a way back.
 */
@Composable
private fun OnboardingWait(phase: Store.Phase, home: Boolean, leave: () -> Unit) {
    var slow by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(8000); slow = true }
    val still = reduceMotion()
    val breathe = rememberInfiniteTransition(label = "breathe")
    val b by breathe.animateFloat(0.97f, 1.04f, infiniteRepeatable(tween(1400), RepeatMode.Reverse), label = "b")
    // Not there yet: it said it can't reach the Tucano, or it has been trying for a while.
    val stuck = phase == Store.Phase.Offline || (phase == Store.Phase.Connecting && slow)
    val title = when {
        phase == Store.Phase.SignedOut -> t("O acesso a este Tucano não vale mais")
        stuck -> if (home) t("Não achei seu computador") else t("Seu Tucano não respondeu")
        else -> if (home) t("Procurando seu computador…") else t("Abrindo seu Tucano…")
    }
    val subtitle = when {
        phase == Store.Phase.SignedOut -> t("Peça um novo convite, ou conecte de novo com o QR code.")
        stuck -> if (home) {
            t("Deixe o celular no mesmo Wi-Fi do computador, com o computador ligado e o Tucano aberto. Se o computador mudou de rede, volte e leia o QR de novo.")
        } else {
            t("Veja se o celular está na internet. Continuo tentando enquanto isso.")
        }
        else -> t("Só um instante.")
    }
    Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
        Spacer(Modifier.weight(1f))
        ToucanOnBlob(150.dp, 110.dp, BlobShape.small, Modifier.scale(if (still) 1f else b))
        Column(Modifier.padding(horizontal = 32.dp).padding(top = 22.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = display(24, FontWeight.Black), color = Theme.text, textAlign = TextAlign.Center)
            Text(subtitle, style = body(15), color = Theme.text2, textAlign = TextAlign.Center)
        }
        if (phase != Store.Phase.SignedOut) CircularProgressIndicator(color = Theme.text3, strokeWidth = 2.dp, modifier = Modifier.padding(top = 22.dp).size(22.dp))
        Spacer(Modifier.weight(1f))
        AnimatedVisibility(stuck || phase == Store.Phase.SignedOut, enter = fadeIn(), exit = fadeOut()) {
            QuietButton(t("Voltar"), Modifier.padding(horizontal = 24.dp).padding(bottom = 8.dp), onClick = leave)
        }
    }
}

// MARK: Achamos seu Tucano

@Composable
private fun FoundStep(next: () -> Unit, notThis: () -> Unit, back: () -> Unit) {
    val store = LocalStore.current
    val team = store.team
    val home = store.server.pin != null
    val found = when {
        // On a computer at home it's the person's own Tucano, maybe with no team at all: no talk of one.
        home -> if (team.isEmpty()) t("Ele está no seu computador e pronto pra ganhar agentes.") else t("Ele está no seu computador, com seus agentes.")
        else -> if (team.isEmpty()) t("Ele está no ar e pronto pra ganhar um time.") else t("Ele está no ar, com o time pronto pra trabalhar.")
    }
    // Where it runs: Tucano Pro (hosted for you), a computer at home, or a server of one's own.
    val place = when {
        store.server.origin.host?.endsWith(".pro.tucano.sh") == true -> t("Tucano Pro · no ar")
        home -> t("No seu computador · no ar")
        else -> t("No seu servidor · no ar")
    }
    val role = if (store.isOwner) "owner" else store.me?.role ?: "member"
    val roleIcon = when (role) { "owner" -> Icons.WorkspacePremium; "admin" -> Icons.AdminPanelSettings; else -> Icons.Person }
    val roleTitle = when (role) {
        "owner" -> t("Você entra como dono")
        "admin" -> t("Você entra como admin")
        else -> t("Você entra como membro")
    }
    val roleDetail = when {
        role == "owner" && home -> t("Suas conversas e aprovações, aqui no celular")
        role == "owner" -> t("Quem cria agentes e chama o time é você")
        role == "admin" -> t("Você também cria agentes e chama o time")
        else -> t("Você conversa com os agentes e o time")
    }
    val teamTitle = when (team.size) {
        0 -> t("Nenhum agente ainda")
        1 -> t("1 agente no time")
        else -> t("%lld agentes no time", team.size)
    }
    val teamDetail = if (team.isEmpty()) {
        if (store.isAdmin) t("A gente monta o primeiro junto, em 1 minuto") else t("Quem cuida do Tucano cria os agentes")
    } else {
        listAnd(team.take(4).map { it.name })
    }

    StepFrame(
        bar = { OnboardingBar(back = back) },
        bottom = {
            BigButton(t("Conectar"), onClick = next)
            QuietButton(t("Não é esse"), onClick = notThis)
        },
    ) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.padding(top = 30.dp).size(180.dp)) {
                ToucanOnBlob(180.dp, 132.dp, BlobShape.small)
                Box(
                    Modifier.align(Alignment.BottomEnd).offset((-4).dp, (-6).dp).size(46.dp).background(Theme.good, CircleShape).border(4.dp, Theme.bg, CircleShape)
                        .clearAndSetSemantics {},
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.Check, null, tint = Color.White, modifier = Modifier.size(24.dp)) }
            }
            Text(t("Achamos seu Tucano"), style = display(34, FontWeight.Black), color = Theme.text, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 30.dp))
            Text(found, style = body(16), color = Theme.text2, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 10.dp))
            Column(Modifier.padding(top = 28.dp).fillMaxWidth().background(Theme.panel, RoundedCornerShape(26.dp)).padding(horizontal = 18.dp, vertical = 6.dp)) {
                FoundRow(store.server.name, place) { Box(Modifier.size(10.dp).background(Theme.good, CircleShape)) }
                Box(Modifier.fillMaxWidth().height(1.dp).background(Theme.bg))
                FoundRow(roleTitle, roleDetail) { Icon(roleIcon, null, tint = Theme.actionText, modifier = Modifier.size(20.dp)) }
                Box(Modifier.fillMaxWidth().height(1.dp).background(Theme.bg))
                FoundRow(teamTitle, teamDetail) {
                    if (team.isEmpty()) Icon(Icons.FilterNone, null, tint = Theme.text2, modifier = Modifier.size(20.dp))
                    else FaceStack(team, size = 30.dp, max = 3, ring = Theme.panel)
                }
            }
        }
    }
}

@Composable
private fun FoundRow(title: String, detail: String, icon: @Composable () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 60.dp).semantics(mergeDescendants = true) {},
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.width(22.dp), contentAlignment = Alignment.Center) { icon() }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(title, style = body(15, FontWeight.Bold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(detail, style = body(13), color = Theme.text3, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

// MARK: O combinado

/** What goes to the AI providers, who decides, and the respect: the agreement before the tabs. */
@Composable
private fun DealStep(back: (() -> Unit)?, step: Int, of: Int, agree: () -> Unit, decline: () -> Unit) {
    val context = LocalContext.current
    StepFrame(
        bar = { OnboardingBar(back = back, step = step, of = of) },
        bottom = {
            Box(
                Modifier.heightIn(min = 44.dp).clickable(role = Role.Button) { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Help.privacy))) } }
                    .padding(horizontal = 8.dp).padding(bottom = 2.dp),
                contentAlignment = Alignment.Center,
            ) { Text(t("Ler a política de privacidade"), style = body(14, FontWeight.SemiBold), color = Theme.actionText) }
            BigButton(t("Combinado, continuar"), onClick = agree)
            QuietButton(t("Agora não"), onClick = decline)
        },
    ) {
        Column(Modifier.padding(horizontal = 24.dp)) {
            Headline(t("O combinado"), t("Quatro coisas antes de começar. Leva 20 segundos."), modifier = Modifier.padding(top = 26.dp))
            Column(Modifier.padding(top = 26.dp), verticalArrangement = Arrangement.spacedBy(22.dp)) {
                Point(Icons.AutoAwesome, Theme.agentText("violet"), Theme.agentSoft("violet"), t("Seus agentes são IA"),
                    t("O que você manda vai pros provedores de IA deste Tucano, como Anthropic, OpenAI ou Google, pra gerar as respostas."))
                Point(Icons.AdminPanelSettings, Theme.actionText, Theme.accentSoft, t("Quem cuida do Tucano decide"),
                    t("Os provedores e o que os agentes acessam são escolha do dono do time."))
                Point(Icons.Lock, Theme.agentText("teal"), Theme.agentSoft("teal"), t("Sem anúncio, sem rastreamento"),
                    t("O app só fala com o seu Tucano."))
                Point(Icons.Flag, Theme.danger, Theme.danger.copy(alpha = 0.14f), t("Respeito, sem exceção"),
                    t("Conteúdo ofensivo ou abusivo tira o acesso. Pra denunciar algo, toque e segure."))
            }
        }
    }
}

@Composable
private fun Point(icon: ImageVector, tint: Color, fill: Color, title: String, text: String) {
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Box(Modifier.size(44.dp).background(fill, RoundedCornerShape(15.dp)), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = tint, modifier = Modifier.size(22.dp))
        }
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(title, style = body(17, FontWeight.Bold), color = Theme.text)
            Text(text, style = body(15, lineHeight = 21.sp), color = Theme.text2)
        }
    }
}

// MARK: Primeiro, você

@Composable
private fun YouStep(back: () -> Unit, step: Int, of: Int, next: () -> Unit) {
    val store = LocalStore.current
    val focus = LocalFocusManager.current
    val uses = listOf(
        t("Minha empresa") to t("Uso o Tucano pra minha empresa."),
        t("Meu trabalho") to t("Uso o Tucano pro meu trabalho."),
        t("Clientes") to t("Uso o Tucano pra atender meus clientes."),
        t("Vida pessoal") to t("Uso o Tucano na minha vida pessoal."),
    )
    val asksName = store.you != null
    var name by remember { mutableStateOf(store.me?.name ?: "") }
    // A new server names its space after the person ("Eduardo"): that's no name yet.
    var space by remember { mutableStateOf(if (store.spaceIsDefault()) "" else store.settings.workspaceName) }
    var use by remember { mutableStateOf<Int?>(null) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val ready = !asksName || name.isNotBlank()
    val nameField = remember { FocusRequester() }
    LaunchedEffect(Unit) { if (asksName && name.isEmpty()) runCatching { nameField.requestFocus() } }

    fun save() {
        if (!ready || busy) return
        busy = true
        problem = null
        focus.clearFocus()
        val n = name.trim()
        val sp = space.trim()
        store.launch {
            try {
                if (asksName && (n != store.me?.name || store.needsName)) store.setMyName(n, store.me?.about ?: "")
                if (store.isAdmin) {
                    val patch = mutableMapOf<String, JSON>()
                    if (sp.isNotEmpty() && sp != store.settings.workspaceName) patch["workspaceName"] = js(sp)
                    // What it's for, as a line of the Tucano's context: only when that's still empty.
                    val context = store.settings.raw["context"]?.str?.trim() ?: ""
                    use?.let { if (context.isEmpty()) patch["context"] = js(uses[it].second) }
                    // Here, not as the tabs' banner later: a refusal shows under the fields.
                    if (patch.isNotEmpty()) {
                        try {
                            store.request("updateSettings", mapOf("patch" to jsObj(patch)))
                        } catch (e: Refusal) {
                            throw Refusal(t("Não consegui salvar a configuração.") + " " + e.why)
                        }
                    }
                }
                busy = false
                next()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                problem = e.message
                busy = false
            }
        }
    }

    StepFrame(
        bar = { OnboardingBar(back = back, step = step, of = of) },
        bottom = { BigButton(t("Continuar"), Modifier.alpha(if (ready) 1f else 0.5f), enabled = !busy && ready, busy = busy, onClick = ::save) },
    ) {
        Column(Modifier.padding(horizontal = 24.dp)) {
            Headline(t("Primeiro, você"), t("Os agentes usam isso pra saber com quem falam e pra quem trabalham."), modifier = Modifier.padding(top = 26.dp))
            if (asksName) {
                FieldLabel(t("Como te chamam?"), Modifier.padding(top = 26.dp))
                BigField(
                    t("Seu nome"), name, { name = it }, Modifier.padding(top = 8.dp).focusRequester(nameField),
                    imeAction = if (store.isAdmin) ImeAction.Next else ImeAction.Go,
                    onDone = { if (store.isAdmin) focus.moveFocus(androidx.compose.ui.focus.FocusDirection.Down) else save() },
                )
            }
            if (store.isAdmin) {
                FieldLabel(t("Como se chama seu espaço?"), Modifier.padding(top = if (asksName) 18.dp else 26.dp))
                BigField(t("Ex.: Agência Norte"), space, { space = it }, Modifier.padding(top = 8.dp), capitalization = KeyboardCapitalization.Words, onDone = { focus.clearFocus() })
                Text(t("Aparece no topo do app e nos convites pro time."), style = body(13), color = Theme.text3, modifier = Modifier.padding(top = 6.dp))
                FieldLabel(t("Pra que você vai usar?"), Modifier.padding(top = 20.dp))
                Flow(8.dp, Modifier.padding(top = 10.dp)) {
                    uses.forEachIndexed { i, u -> Chip(u.first, selected = use == i) { use = if (use == i) null else i } }
                }
            }
            problem?.let { ProblemLine(it, Modifier.padding(top = 18.dp)) }
        }
    }
}

@Composable
private fun FieldLabel(text: String, modifier: Modifier = Modifier) {
    Text(text, style = body(14, FontWeight.SemiBold), color = Theme.text2, modifier = modifier)
}

// MARK: Conheça o time

@Composable
private fun TeamStep(step: Int, of: Int, done: () -> Unit) {
    val store = LocalStore.current
    val team = store.team
    val first = store.me?.firstName ?: ""
    val hello = if (first.isEmpty()) t("Esse é o seu time.") else t("Oi, %@!\nEsse é o seu time.", first)
    val others = store.people.filter { it.id != store.you && it.name.isNotEmpty() }
    val pager = rememberPagerState { team.size }
    val page = pager.currentPage

    StepFrame(
        bar = { OnboardingBar(step = step, of = of, skip = done) },
        bottom = { BigButton(t("Começar"), onClick = done) },
    ) {
        Text(hello, style = display(32, FontWeight.Black), color = Theme.text, modifier = Modifier.padding(horizontal = 24.dp).padding(top = 22.dp))
        Text(
            t("Cada agente faz uma coisa bem. Fale com eles como falaria com um colega."),
            style = body(16), color = Theme.text2, modifier = Modifier.padding(horizontal = 24.dp).padding(top = 10.dp),
        )
        HorizontalPager(
            pager,
            contentPadding = PaddingValues(horizontal = 24.dp),
            pageSize = PageSize.Fixed(300.dp),
            pageSpacing = 14.dp,
            verticalAlignment = Alignment.Top,
            snapPosition = SnapPosition.Start,
            key = { team.getOrNull(it)?.id ?: it },
            modifier = Modifier.padding(top = 24.dp),
        ) { i -> team.getOrNull(i)?.let { AgentCard(it) } }
        if (team.size > 1) {
            Row(Modifier.fillMaxWidth().padding(top = 16.dp).clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally)) {
                team.forEachIndexed { i, _ ->
                    val on = i == page.coerceAtMost(team.lastIndex)
                    val w by animateDpAsState(if (on) 18.dp else 6.dp, spring(), label = "dot")
                    Box(Modifier.width(w).height(6.dp).background(if (on) Theme.ink else Theme.track, CircleShape))
                }
            }
        }
        if (others.isNotEmpty()) {
            Row(Modifier.padding(horizontal = 24.dp).padding(top = 22.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(Modifier.clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy((-10).dp)) {
                    others.take(3).forEach { p -> Box(Modifier.border(2.dp, Theme.bg, CircleShape)) { PersonFace(p, 34.dp) } }
                }
                Text(alsoHere(others), style = body(14), color = Theme.text2)
            }
        }
    }
}

/** "Eduardo, Ana e Rafa também estão aqui." */
private fun alsoHere(others: List<Person>): String {
    val names = others.map { it.firstName }
    return when {
        names.size == 1 -> t("%@ também está aqui.", names[0])
        names.size <= 3 -> t("%@ também estão aqui.", listAnd(names))
        else -> t("%@ e mais %lld também estão aqui.", names.take(3).joinToString(", "), names.size - 3)
    }
}

/** An agent of the team, as the invitee meets it: its face, name, role, and what to ask it. */
@Composable
private fun AgentCard(agent: Agent, modifier: Modifier = Modifier) {
    val tint = Theme.agentText(agent.color, agent.customColor)
    Column(modifier.background(Theme.agentSoft(agent.color, agent.customColor), RoundedCornerShape(32.dp)).padding(22.dp).semantics(mergeDescendants = true) {}) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(Modifier.shadow(10.dp, RoundedCornerShape(76.dp * 0.3f), spotColor = Theme.agent(agent.color, agent.customColor))) { AgentFace(agent, 76.dp) }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(agent.name, style = display(26, FontWeight.Black), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (agent.role.isNotEmpty()) Text(agent.role, style = body(14, FontWeight.SemiBold), color = tint, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        Text(t("Peça coisas como").uppercase(), style = body(12, FontWeight.Bold).copy(letterSpacing = 0.6.sp), color = tint, modifier = Modifier.padding(top = 18.dp))
        Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Suggestions.examples(agent).forEach { e ->
                Text(
                    e, style = body(14, lineHeight = 19.sp), color = Theme.text,
                    modifier = Modifier.fillMaxWidth().background(Theme.raised, RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomEnd = 16.dp, bottomStart = 4.dp))
                        .padding(horizontal = 14.dp, vertical = 11.dp),
                )
            }
        }
    }
}
