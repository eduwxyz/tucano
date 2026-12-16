package sh.tucano.android.screens

import android.app.DatePickerDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.IosShare
import androidx.compose.material.icons.rounded.ManageAccounts
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material.icons.rounded.PersonRemove
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import kotlinx.coroutines.delay
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Servers
import sh.tucano.android.app.js
import sh.tucano.android.app.obj
import sh.tucano.android.ui.BigButton
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.GroupLabel
import sh.tucano.android.ui.IconTile
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.PersonFace
import sh.tucano.android.ui.QuietButton
import sh.tucano.android.ui.Screen
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.SoftButton
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.card
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t
import sh.tucano.core.Person
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

// A Tucano shared by several people (src/core/people.ts): who they are, covering for each other,
// and inviting someone. (People.swift; the questions agents ask people are in Asked.kt.)

/** Who has access, who covers for me while I'm away, and (admins) inviting someone. (PeopleScreen) */
@Composable
fun PeopleScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    var inviting by remember { mutableStateOf(false) }
    val invite = t("Convidar")
    Screen(t("Pessoas"), onBack = { nav.back() }, actions = {
        if (store.isAdmin) {
            Box(Modifier.size(44.dp).clip(CircleShape).clickable { inviting = true }.semantics { contentDescription = invite }, contentAlignment = Alignment.Center) {
                Icon(Icons.PersonAdd, null, tint = Theme.actionText, modifier = Modifier.size(22.dp))
            }
        }
    }) {
        Refreshable(onRefresh = { store.reload() }, modifier = Modifier.weight(1f)) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(top = 8.dp, bottom = 32.dp)) {
                PeopleContent(inviting = inviting, onInviting = { inviting = it })
            }
        }
    }
}

/**
 * The people, as soft cards: me (and who covers for me), the team, and leaving. Its own sheets and
 * dialogs come with it, so a screen can show it inside its own scroll (the Team tab's Pessoas). (PeopleContent)
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun PeopleContent(inviting: Boolean = false, onInviting: (Boolean) -> Unit = {}) {
    val store = LocalStore.current
    val context = LocalContext.current
    var leaving by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    var covering by remember { mutableStateOf(false) }
    var editingMe by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf<Person?>(null) }
    var menuFor by remember { mutableStateOf<String?>(null) }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        store.me?.let { me ->
            GroupLabel(t("Você"))
            Column(Modifier.fillMaxWidth().card()) {
                val hint = t("Mudar seu nome")
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable { editingMe = true }.semantics(mergeDescendants = true) { contentDescription = hint },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    PersonFace(me, size = 44.dp)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(me.name.ifEmpty { t("Você") }, style = body(17, FontWeight.Bold), color = Theme.text)
                        Text(listOfNotNull(role(me.role), me.about.ifEmpty { null }).joinToString(" · "), style = body(13), color = Theme.text3, maxLines = 2)
                    }
                    Icon(androidx.compose.material.icons.Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Theme.text3, modifier = Modifier.size(20.dp))
                }
                val canCover = store.people.size >= 2
                Row(
                    Modifier.padding(top = 6.dp).fillMaxWidth().heightIn(min = 52.dp).alpha(if (canCover) 1f else 0.5f)
                        .clickable(enabled = canCover) { covering = true },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    IconTile(Icons.ManageAccounts, size = 40.dp)
                    Text(t("Quem me cobre"), style = body(15, FontWeight.SemiBold), color = Theme.text, modifier = Modifier.weight(1f))
                    Text(coverLine(store, me), style = body(14), color = Theme.text3, maxLines = 1)
                    Icon(androidx.compose.material.icons.Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Theme.text3, modifier = Modifier.size(20.dp))
                }
            }
            Text(
                t("Enquanto você estiver fora, quem te cobre responde às perguntas e decide as aprovações que seriam suas."),
                style = body(13), color = Theme.text3, modifier = Modifier.padding(horizontal = 4.dp),
            )
        }

        GroupLabel(t("No time"), Modifier.padding(top = 14.dp))
        Column(Modifier.fillMaxWidth().card()) {
            val others = store.people.filter { it.id != store.you }
            for (p in others) {
                // An admin takes someone out of the Tucano (abuse, or they left the company).
                val removable = store.isAdmin && p.role != "owner"
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp)
                        .combinedClickable(enabled = removable, onLongClick = { menuFor = p.id }, onClick = {}),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    PersonFace(p, size = 40.dp)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(p.name, style = body(15, FontWeight.SemiBold), color = Theme.text)
                        val covered = store.person(p.covering())?.let { t("coberto por %@", it.firstName) }
                        Text(listOfNotNull(role(p.role), p.about.ifEmpty { null }, covered).joinToString(" · "), style = body(13), color = Theme.text3, maxLines = 2)
                    }
                    if (removable) {
                        Box {
                            val more = t("Mais sobre %@", p.name)
                            Box(Modifier.size(44.dp).clip(CircleShape).clickable { menuFor = p.id }.semantics { contentDescription = more }, contentAlignment = Alignment.Center) {
                                Icon(Icons.MoreHoriz, null, tint = Theme.text2, modifier = Modifier.size(20.dp))
                            }
                            DropdownMenu(expanded = menuFor == p.id, onDismissRequest = { menuFor = null }, containerColor = Theme.panel) {
                                MenuChoice(t("Remover do Tucano"), Icons.PersonRemove, destructive = true) { menuFor = null; removing = p }
                            }
                        }
                    }
                }
            }
            if (others.isEmpty()) {
                Box(Modifier.fillMaxWidth().heightIn(min = 44.dp), contentAlignment = Alignment.CenterStart) {
                    Text(t("Só você por enquanto."), style = body(15), color = Theme.text3)
                }
            }
            if (store.isAdmin) {
                Row(
                    Modifier.padding(top = if (others.isEmpty()) 2.dp else 6.dp).fillMaxWidth().heightIn(min = 52.dp).clickable { onInviting(true) },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    IconTile(Icons.PersonAdd, size = 40.dp)
                    Text(t("Chamar alguém do time"), style = body(15, FontWeight.Bold), color = Theme.actionText)
                }
            }
        }

        Column(Modifier.padding(top = 18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (store.isOwner) {
                Text(
                    t("Este Tucano é seu: ele não tem como sair de você. Pra apagar tudo, desligue o servidor e apague a pasta de dados dele. Neste celular, dá pra só esquecer o servidor em Você › Trocar de servidor."),
                    style = body(13), color = Theme.text3, modifier = Modifier.padding(horizontal = 4.dp),
                )
            } else {
                SoftButton(t("Sair deste Tucano"), Modifier.fillMaxWidth(), color = Theme.chip, text = Theme.danger) { leaving = true }
                Text(
                    t("Seu acesso acaba na hora, em todos os aparelhos. Suas conversas diretas, memórias e rotinas são apagadas. O que você disse nos canais fica com o time."),
                    style = body(13), color = Theme.text3, modifier = Modifier.padding(horizontal = 4.dp),
                )
            }
            problem?.let { Text(it, style = body(13), color = Theme.danger, modifier = Modifier.padding(horizontal = 4.dp)) }
        }
    }

    if (leaving) {
        Confirm(
            title = t("Sair deste Tucano?"),
            message = t("Suas conversas diretas, memórias e rotinas vão embora agora, e não dá pra desfazer. Pra voltar, só com um convite novo."),
            action = t("Sair e apagar meus dados"), destructive = true,
            onDismiss = { leaving = false },
            onConfirm = {
                store.launch {
                    try {
                        store.leave()
                        // This phone forgets the server: its key (the access is gone anyway).
                        (LocalServersHolder.servers ?: Servers(context.applicationContext)).forget(store.server)
                    } catch (e: Refusal) { problem = e.why }
                }
            },
        )
    }
    removing?.let { p ->
        Confirm(
            title = t("Remover %@ do Tucano?", p.name),
            message = t("O acesso acaba na hora, em todos os aparelhos dessa pessoa."),
            action = t("Remover"), destructive = true,
            onDismiss = { removing = null },
            onConfirm = {
                store.launch {
                    try { store.request("removePerson", mapOf("id" to js(p.id))) } catch (e: Refusal) { problem = e.why }
                }
            },
        )
    }
    if (inviting) InviteMaker(onDismiss = { onInviting(false) })
    if (covering) CoverSheet(onDismiss = { covering = false })
    if (editingMe) NameSheet(onDismiss = { editingMe = false })
}

private fun role(r: String): String? = when (r) {
    "owner" -> t("dono")
    "admin" -> t("admin")
    "member" -> t("membro")
    else -> null
}

/** "15 de nov", "Nov 15": a day and its month, short. */
private fun dayMonth(ms: Double): String {
    val pattern = android.text.format.DateFormat.getBestDateTimePattern(Locale.getDefault(), "dMMM")
    return DateTimeFormatter.ofPattern(pattern, Locale.getDefault()).format(Instant.ofEpochMilli(ms.toLong()).atZone(ZoneId.systemDefault()))
}

private fun coverLine(store: sh.tucano.android.app.Store, me: Person): String {
    val to = me.covering() ?: return t("ninguém")
    val until = me.delegateUntil ?: return t("ninguém")
    return t("%@ até %@", store.name(to), dayMonth(until))
}

/** Someone answers and approves for me until a day; or no one. (CoverSheet) */
@Composable
fun CoverSheet(onDismiss: () -> Unit) {
    val store = LocalStore.current
    val context = LocalContext.current
    val me = remember { store.me }
    var who by remember { mutableStateOf(me?.covering() ?: "") }
    var until by remember {
        mutableStateOf(me?.takeIf { it.covering() != null }?.delegateUntil?.let { Instant.ofEpochMilli(it.toLong()).atZone(ZoneId.systemDefault()).toLocalDate() } ?: LocalDate.now().plusDays(7))
    }
    var problem by remember { mutableStateOf<String?>(null) }

    fun save() {
        store.launch {
            try {
                val end = until.atTime(LocalTime.of(23, 59)).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
                store.delegate(who.ifEmpty { null }, if (who.isEmpty()) null else end)
                onDismiss()
            } catch (e: Refusal) { problem = e.why }
        }
    }

    Sheet(onDismiss = onDismiss, title = t("Quem me cobre"), confirm = t("Salvar"), onConfirm = { save() }) {
        FormColumn {
            FormSection {
                FormPicker(t("Quem"), who, listOf("" to t("Ninguém")) + store.people.filter { it.id != store.you }.map { it.id to it.name }, { who = it })
                if (who.isNotEmpty()) {
                    FormRow(onClick = {
                        DatePickerDialog(context, { _, y, m, d -> until = LocalDate.of(y, m + 1, d) }, until.year, until.monthValue - 1, until.dayOfMonth).apply {
                            datePicker.minDate = System.currentTimeMillis() - 1000
                        }.show()
                    }) {
                        Text(t("Até"), style = body(16), color = Theme.text, modifier = Modifier.weight(1f))
                        val locale = LocalConfiguration.current.locales[0]
                        Text(
                            DateTimeFormatter.ofPattern(android.text.format.DateFormat.getBestDateTimePattern(locale, "dMMMy"), locale).format(until),
                            style = body(16, FontWeight.Medium), color = Theme.text,
                            modifier = Modifier.background(Theme.chip, CircleShape).padding(horizontal = 12.dp, vertical = 6.dp),
                        )
                    }
                }
                problem?.let { Text(it, style = body(15), color = Theme.danger, modifier = Modifier.padding(vertical = 12.dp)) }
            }
        }
    }
}

/**
 * An admin invites someone: a link good once, for a week, to send however they like, or a QR code
 * for someone right there. The link is made as the sheet opens, and again for another role. (InviteMaker)
 */
@Composable
fun InviteMaker(onDismiss: () -> Unit) {
    val store = LocalStore.current
    val context = LocalContext.current
    val haptics = rememberHaptics()
    var role by remember { mutableStateOf("member") }
    var link by remember { mutableStateOf<String?>(null) }
    var qr by remember { mutableStateOf<Bitmap?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    var copied by remember { mutableStateOf(false) }
    var attempt by remember { mutableIntStateOf(0) }

    // The link, made for the role chosen: a new choice cancels the one on its way (that one's link loses).
    LaunchedEffect(role, attempt) {
        link = null
        qr = null
        problem = null
        try {
            val code = store.request("createInvite", mapOf("role" to js(role)))?.obj?.get("code")?.plain ?: throw Refusal(t("O servidor não devolveu o convite."))
            val url = Uri.parse(store.server.origin.toString()).buildUpon().path("/").clearQuery().fragment(null).appendQueryParameter("invite", code).build().toString()
            link = url
            qr = QRCode.image(url)
        } catch (e: Refusal) {
            problem = e.why
        }
    }
    LaunchedEffect(copied) { if (copied) { delay(2000); copied = false } }

    Sheet(onDismiss = onDismiss, cancel = null, confirm = t("Fechar"), onConfirm = onDismiss) {
        Column(Modifier.fillMaxWidth().weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(horizontal = 22.dp).padding(top = 4.dp, bottom = 16.dp)) {
            Text(t("Chame seu time"), style = display(30, FontWeight.Black), color = Theme.text)
            Text(
                t("Cada pessoa tem conversas próprias com os agentes, e as perguntas e aprovações que são dela."),
                style = body(15), color = Theme.text2, modifier = Modifier.padding(top = 8.dp),
            )
            Text(t("Entra como"), style = body(14, FontWeight.SemiBold), color = Theme.text2, modifier = Modifier.padding(top = 20.dp))
            Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                RoleCard("member", t("Membro"), t("Conversa e pede"), role, Modifier.weight(1f)) { haptics.selection(); role = it }
                if (store.isOwner) RoleCard("admin", t("Admin"), t("Também cria agentes"), role, Modifier.weight(1f)) { haptics.selection(); role = it }
            }
            Row(Modifier.padding(top = 18.dp).fillMaxWidth().card(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Box(Modifier.size(112.dp), contentAlignment = Alignment.Center) {
                    val code = qr
                    when {
                        code != null -> {
                            val label = t("QR code do convite")
                            Image(
                                code.asImageBitmap(), null, contentScale = ContentScale.Fit, filterQuality = FilterQuality.None,
                                modifier = Modifier.fillMaxSize().clip(RoundedCornerShape(12.dp)).semantics { contentDescription = label },
                            )
                        }
                        problem == null -> CircularProgressIndicator(color = Theme.text3, strokeWidth = 2.dp, modifier = Modifier.size(24.dp))
                        else -> {
                            val again = t("Tentar de novo")
                            Box(Modifier.size(44.dp).clip(CircleShape).clickable { attempt++ }.semantics { contentDescription = again }, contentAlignment = Alignment.Center) {
                                Icon(Icons.Refresh, null, tint = Theme.actionText, modifier = Modifier.size(26.dp))
                            }
                        }
                    }
                }
                Text(t("Do lado? Peça pra pessoa apontar a câmera do celular aqui."), style = body(14), color = Theme.text2, modifier = Modifier.weight(1f))
            }
            problem?.let { Text(it, style = body(13), color = Theme.danger, modifier = Modifier.padding(top = 10.dp)) }
        }
        Column(
            Modifier.fillMaxWidth().background(Theme.bg).navigationBarsPadding().padding(horizontal = 22.dp).padding(top = 8.dp, bottom = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            BigButton(t("Mandar o convite"), icon = Icons.IosShare, enabled = link != null) {
                val l = link ?: return@BigButton
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_TEXT, t("Entre no nosso Tucano por este link (vale uma vez, por 7 dias)") + "\n" + l)
                }
                runCatching { context.startActivity(Intent.createChooser(send, null)) }
            }
            QuietButton(if (copied) t("Link copiado") else t("Copiar o link"), color = Theme.text, enabled = link != null) {
                val l = link ?: return@QuietButton
                context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Tucano", l))
                haptics.success()
                copied = true
            }
            Text(t("Vale por 7 dias, pra uma pessoa."), style = body(13), color = Theme.text3)
        }
    }
}

@Composable
private fun RoleCard(id: String, title: String, detail: String, chosen: String, modifier: Modifier, pick: (String) -> Unit) {
    val on = chosen == id
    val shape = RoundedCornerShape(20.dp)
    Column(
        modifier.heightIn(min = 56.dp).clip(shape).background(if (on) Theme.ink else Theme.sunk)
            .clickable(role = Role.RadioButton) { if (!on) pick(id) }.semantics(mergeDescendants = true) { selected = on }
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(title, style = body(15, FontWeight.Bold), color = if (on) Theme.onInk else Theme.text)
        Text(detail, style = body(12), color = if (on) Theme.onInk.copy(alpha = 0.75f) else Theme.text2)
    }
}

/** A QR code, drawn sharp: ink modules on the paper, so a camera reads it in dark mode too. (QRCode) */
object QRCode {
    private const val INK = 0xFF1D1A16.toInt()
    private const val PAPER = 0xFFFFFDF9.toInt()

    fun image(text: String, scale: Int = 10): Bitmap? = runCatching {
        val matrix = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M, EncodeHintType.MARGIN to 1))
        val w = matrix.width
        val h = matrix.height
        val pixels = IntArray(w * scale * h * scale)
        for (y in 0 until h * scale) for (x in 0 until w * scale) {
            pixels[y * w * scale + x] = if (matrix.get(x / scale, y / scale)) INK else PAPER
        }
        Bitmap.createBitmap(pixels, w * scale, h * scale, Bitmap.Config.ARGB_8888)
    }.getOrNull()
}
