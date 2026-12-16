package sh.tucano.android.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.UnfoldMore
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import sh.tucano.android.app.Refusal
import sh.tucano.android.ui.Empty
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.PillButton
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t
import kotlin.math.abs
import kotlin.math.roundToInt

// The iPhone's grouped lists and forms (List, Form, Section, Toggle, Picker…), the redesign's way:
// soft panels on the paper, a small label over each group, a quiet line under it. Shared by the
// Você tab's screens (settings, accounts, connectors, skills, the wiki).

/** A list of groups that scrolls; pulled down, it loads again when `refresh` is given. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun YouList(
    modifier: Modifier = Modifier,
    refresh: (suspend () -> Unit)? = null,
    content: LazyListScope.() -> Unit,
) {
    val list = @Composable {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(top = 4.dp, bottom = 28.dp), content = content)
    }
    if (refresh == null) {
        Box(modifier.fillMaxSize().background(Theme.bg)) { list() }
    } else {
        var refreshing by remember { mutableStateOf(false) }
        val scope = rememberCoroutineScope()
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = { scope.launch { refreshing = true; try { refresh() } finally { refreshing = false } } },
            modifier = modifier.fillMaxSize().background(Theme.bg),
        ) { list() }
    }
}

/** A group in a list: its label, its rows on a panel, a line under it. */
internal fun LazyListScope.youSection(
    header: String? = null,
    footer: String? = null,
    key: Any? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    item(key = key) { YouSection(header, footer, content = content) }
}

@Composable
internal fun YouSection(header: String? = null, footer: String? = null, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
        if (!header.isNullOrEmpty()) sh.tucano.android.ui.GroupLabel(header, Modifier.padding(start = 8.dp, bottom = 8.dp))
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Theme.panel).padding(vertical = 4.dp), content = content)
        if (!footer.isNullOrEmpty()) Text(footer, style = body(13), color = Theme.text3, modifier = Modifier.padding(start = 8.dp, end = 8.dp, top = 8.dp))
    }
}

/** A hairline between two rows of a group. */
@Composable
internal fun YouDivider() {
    HorizontalDivider(Modifier.padding(start = 16.dp), thickness = 0.5.dp, color = Theme.border)
}

/** YouRows of a group, a hairline between each. */
@Composable
internal fun <T> YouRows(items: List<T>, row: @Composable (T) -> Unit) {
    items.forEachIndexed { i, item ->
        if (i > 0) YouDivider()
        row(item)
    }
}

/** A row of a group: its content in a line, tappable when it does something. */
@Composable
internal fun YouRow(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    enabled: Boolean = true,
    vertical: Int = 10,
    content: @Composable RowScope.() -> Unit,
) {
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .then(if (onClick != null) Modifier.clickable(enabled = enabled, role = Role.Button, onClick = onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = vertical.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        content = content,
    )
}

/** A line of text in a group (an explanation, an error). */
@Composable
internal fun YouText(text: String, color: Color = Theme.text2, size: Int = 15, weight: FontWeight = FontWeight.Normal, mono: Boolean = false) {
    Text(
        text,
        style = body(size, weight).let { if (mono) it.copy(fontFamily = FontFamily.Monospace) else it },
        color = color,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
    )
}

/** A button in a group, as the iPhone's in a List: the word in the orange (red when it destroys). */
@Composable
internal fun YouAction(title: String, icon: ImageVector? = null, enabled: Boolean = true, color: Color = Theme.actionText, onClick: () -> Unit) {
    YouRow(onClick = onClick, enabled = enabled) {
        val c = if (enabled) color else Theme.text3
        if (icon != null) Icon(icon, null, tint = c, modifier = Modifier.size(20.dp))
        Text(title, style = body(16), color = c, modifier = Modifier.weight(1f))
    }
}

/** A title and its value, opening another screen (LabeledContent in a NavigationLink). */
@Composable
internal fun YouLink(title: String, value: String = "", onClick: () -> Unit) {
    YouRow(onClick = onClick) {
        Text(title, style = body(16), color = Theme.text, modifier = Modifier.weight(1f))
        if (value.isNotEmpty()) Text(value, style = body(15), color = Theme.text3, maxLines = 1)
        Icon(Icons.ChevronRight, null, tint = Theme.text3, modifier = Modifier.size(18.dp))
    }
}

/** An on/off, with a line under its title. */
@Composable
internal fun YouToggle(
    title: String,
    checked: Boolean,
    onChange: (Boolean) -> Unit,
    subtitle: String? = null,
    icon: ImageVector? = null,
    iconTint: Color = Theme.accent,
    enabled: Boolean = true,
    titleContent: (@Composable () -> Unit)? = null,
) {
    YouRow(onClick = { onChange(!checked) }, enabled = enabled) {
        if (icon != null) Icon(icon, null, tint = iconTint, modifier = Modifier.size(24.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            if (titleContent != null) titleContent() else Text(title, style = body(16), color = Theme.text)
            if (subtitle != null) Text(subtitle, style = body(12), color = Theme.text3)
        }
        YouSwitch(checked, onChange, enabled)
    }
}

@Composable
internal fun YouSwitch(checked: Boolean, onChange: (Boolean) -> Unit, enabled: Boolean = true) {
    Switch(
        checked = checked,
        onCheckedChange = onChange,
        enabled = enabled,
        colors = SwitchDefaults.colors(
            checkedThumbColor = Color.White,
            checkedTrackColor = Theme.good,
            checkedBorderColor = Theme.good,
            uncheckedThumbColor = Color.White,
            uncheckedTrackColor = Theme.track,
            uncheckedBorderColor = Theme.track,
        ),
    )
}

/** A choice among a few (the iPhone's Picker in a Form): the title, the chosen one, a menu. */
@Composable
internal fun YouPicker(title: String, options: List<Pair<String, String>>, selected: String, enabled: Boolean = true, onSelect: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        YouRow(onClick = { open = true }, enabled = enabled) {
            Text(title, style = body(16), color = Theme.text, modifier = Modifier.weight(1f))
            Text(options.firstOrNull { it.first == selected }?.second ?: selected, style = body(15), color = Theme.text2, maxLines = 1)
            Icon(Icons.UnfoldMore, null, tint = Theme.text3, modifier = Modifier.size(16.dp))
        }
        DropdownMenu(open, onDismissRequest = { open = false }, containerColor = Theme.raised, modifier = Modifier.align(Alignment.CenterEnd)) {
            for ((value, label) in options) {
                DropdownMenuItem(
                    text = { Text(label, style = body(16), color = Theme.text) },
                    trailingIcon = if (value == selected) ({ Icon(Icons.Check, null, tint = Theme.actionText) }) else null,
                    onClick = { open = false; if (value != selected) onSelect(value) },
                )
            }
        }
    }
}

/** A text field in a group: a placeholder in grey, a line or several, secret when it's a token. */
@Composable
internal fun YouField(
    placeholder: String,
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    secret: Boolean = false,
    mono: Boolean = false,
    singleLine: Boolean = true,
    minLines: Int = 1,
    size: Int = 16,
    enabled: Boolean = true,
    keyboard: KeyboardType = KeyboardType.Text,
    capitalization: KeyboardCapitalization = KeyboardCapitalization.Sentences,
    autocorrect: Boolean = true,
    imeAction: ImeAction = ImeAction.Done,
    onDone: (() -> Unit)? = null,
    align: TextAlign = TextAlign.Start,
    padding: PaddingValues = PaddingValues(horizontal = 16.dp, vertical = 13.dp),
) {
    val style: TextStyle = body(size).copy(color = if (enabled) Theme.text else Theme.text3, textAlign = align).let { if (mono) it.copy(fontFamily = FontFamily.Monospace) else it }
    BasicTextField(
        value = value,
        onValueChange = onChange,
        enabled = enabled,
        singleLine = singleLine,
        minLines = if (singleLine) 1 else minLines,
        textStyle = style,
        cursorBrush = SolidColor(Theme.action),
        visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(
            capitalization = if (secret) KeyboardCapitalization.None else capitalization,
            autoCorrectEnabled = autocorrect && !secret,
            keyboardType = if (secret) KeyboardType.Password else keyboard,
            imeAction = if (singleLine) imeAction else ImeAction.Default,
        ),
        keyboardActions = KeyboardActions(onAny = { onDone?.invoke() }),
        modifier = modifier.fillMaxWidth().padding(padding),
        decorationBox = { inner ->
            Box(contentAlignment = if (align == TextAlign.End) Alignment.CenterEnd else Alignment.CenterStart) {
                if (value.isEmpty()) Text(placeholder, style = style.copy(color = Theme.text3))
                inner()
            }
        },
    )
}

/** A small round button on a row ("Entrar", "Testar"), the iPhone's bordered small one. */
@Composable
internal fun YouSmallButton(title: String, enabled: Boolean = true, icon: ImageVector? = null, color: Color = Theme.actionText, onClick: () -> Unit) {
    PillButton(title, icon, fill = Theme.chip, text = if (enabled) color else Theme.text3, enabled = enabled, onClick = onClick)
}

/** Waiting for something: the toucan's orange, turning. */
@Composable
internal fun YouSpinner(modifier: Modifier = Modifier, size: Int = 22) {
    CircularProgressIndicator(color = Theme.accent, strokeWidth = 2.5.dp, modifier = modifier.size(size.dp))
}

/** A spinner in the middle of what's left of the screen. */
@Composable
internal fun YouLoading(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) { YouSpinner() }
}

/** Nothing here, or it didn't open: the word, maybe a way out (ContentUnavailableView). */
@Composable
internal fun YouUnavailable(title: String, icon: ImageVector? = null, detail: String? = null, action: String? = null, onAction: () -> Unit = {}, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        Empty(title, icon, detail)
        if (action != null) PillButton(action, null, fill = Theme.action, text = Color.White, onClick = onAction)
    }
}

/** An item of a bar's menu (the iPhone's Menu): a word, an icon, maybe red. */
internal class YouMenuItem(val title: String, val icon: ImageVector? = null, val destructive: Boolean = false, val onClick: () -> Unit)

/** A round icon in a bar that opens a menu (the "+" or "…" of the iPhone's toolbars). */
@Composable
internal fun YouBarMenu(icon: ImageVector, label: String, items: List<YouMenuItem>, onTap: (() -> Unit)? = null) {
    var open by remember { mutableStateOf(false) }
    Box {
        // A primary action (onTap): a tap does it, a long press shows the menu, as the iPhone's Menu.
        YouBarIcon(icon, label, onLongClick = if (onTap != null) ({ open = true }) else null) { if (onTap != null) onTap() else open = true }
        DropdownMenu(open, onDismissRequest = { open = false }, containerColor = Theme.raised) {
            for (item in items) {
                val color = if (item.destructive) Theme.danger else Theme.text
                DropdownMenuItem(
                    text = { Text(item.title, style = body(16), color = color) },
                    leadingIcon = item.icon?.let { i -> { Icon(i, null, tint = color) } },
                    onClick = { open = false; item.onClick() },
                )
            }
        }
    }
}

/** A round icon button in a bar, with its words for TalkBack. */
@Composable
internal fun YouBarIcon(icon: ImageVector, label: String, onLongClick: (() -> Unit)? = null, onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).clip(CircleShape).background(Theme.panel.copy(alpha = 0.9f))
            .combinedClickable(role = Role.Button, onLongClick = onLongClick, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = Theme.text, modifier = Modifier.size(22.dp)) }
}

/** A row's swipe (the iPhone's swipeActions): past a third of the way, it does it and springs back. */
internal class YouSwipe(val title: String, val icon: ImageVector, val color: Color, val action: () -> Unit)

@Composable
internal fun YouSwipeRow(start: YouSwipe? = null, end: YouSwipe? = null, content: @Composable () -> Unit) {
    if (start == null && end == null) { content(); return }
    // The gesture outlives a recomposition: it reads the row's latest actions, not the first ones.
    val latestStart by rememberUpdatedState(start)
    val latestEnd by rememberUpdatedState(end)
    val offset = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()
    val haptic = LocalHapticFeedback.current
    var width by remember { mutableStateOf(1) }
    val past = offset.value.let { abs(it) > width / 3f }
    Box(
        Modifier
            .fillMaxWidth()
            .onSizeChanged { width = maxOf(it.width, 1) }
            .semantics {
                customActions = listOfNotNull(start, end).map { s -> CustomAccessibilityAction(s.title) { s.action(); true } }
            },
    ) {
        val shown = when {
            offset.value > 0 -> start
            offset.value < 0 -> end
            else -> null
        }
        if (shown != null) {
            Row(
                Modifier.matchParentSize().background(if (past) shown.color else shown.color.copy(alpha = 0.75f)).padding(horizontal = 20.dp),
                horizontalArrangement = if (offset.value > 0) Arrangement.Start else Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(shown.icon, null, tint = Color.White, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(6.dp))
                Text(shown.title, style = body(14, FontWeight.SemiBold), color = Color.White)
            }
        }
        Box(
            Modifier
                .offset { IntOffset(offset.value.roundToInt(), 0) }
                .background(Theme.panel)
                .pointerInput(start != null, end != null) {
                    var wasPast = false
                    detectHorizontalDragGestures(
                        onDragEnd = {
                            val v = offset.value
                            val action = if (abs(v) > width / 3f) (if (v > 0) latestStart else latestEnd) else null
                            scope.launch { offset.animateTo(0f) }
                            wasPast = false
                            action?.action?.invoke()
                        },
                        onDragCancel = { scope.launch { offset.animateTo(0f) } },
                    ) { change, drag ->
                        val next = offset.value + drag
                        val allowed = when {
                            next > 0 && start == null -> 0f
                            next < 0 && end == null -> 0f
                            else -> next
                        }
                        change.consume()
                        scope.launch { offset.snapTo(allowed) }
                        val isPast = abs(allowed) > width / 3f
                        if (isPast != wasPast) { wasPast = isPast; if (isPast) haptic.performHapticFeedback(HapticFeedbackType.SegmentTick) }
                    }
                },
        ) { content() }
    }
}

/** The iPhone's success tap (UINotificationFeedbackGenerator.success). */
@Composable
internal fun rememberYouSuccess(): () -> Unit {
    val haptic = LocalHapticFeedback.current
    return remember(haptic) { { haptic.performHapticFeedback(HapticFeedbackType.Confirm) } }
}

/** What a failed call says: the server's own words, or the line's. */
internal val Throwable.youWords: String get() = (this as? Refusal)?.why ?: message ?: t("Sem conexão com o seu Tucano.")

/** A page inside the app, with the browser's own sign-ins (the iPhone's SFSafariViewController): a Custom Tab. */
internal fun youOpenInApp(context: Context, url: String, toolbar: Color? = null) {
    val uri = Uri.parse(url)
    runCatching {
        val b = CustomTabsIntent.Builder().setShowTitle(true)
        if (toolbar != null) b.setDefaultColorSchemeParams(CustomTabColorSchemeParams.Builder().setToolbarColor(toolbar.toArgb()).build())
        b.build().launchUrl(context, uri)
    }.onFailure { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
}

/** Out of the app, to the browser (or mail). */
internal fun youOpenOutside(context: Context, url: String) {
    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

internal fun youCopy(context: Context, text: String) {
    context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Tucano", text))
}

internal fun youPaste(context: Context): String? =
    context.getSystemService(ClipboardManager::class.java)?.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()

/** A file the person picked: its name and its bytes. */
internal fun youReadPicked(context: Context, uri: Uri): Pair<String, ByteArray>? = runCatching {
    val name = context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
        if (c.moveToFirst()) c.getString(0) else null
    } ?: uri.lastPathSegment ?: "file"
    val data = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return@runCatching null
    name to data
}.getOrNull()

/** "Descartar as mudanças?": a form with changes, closed by Cancel or a swipe. (DiscardGuard, Forms.swift) */
@Composable
internal fun YouDiscardAsk(onDiscard: () -> Unit, onDismiss: () -> Unit) {
    sh.tucano.android.ui.Confirm(
        title = t("Descartar as mudanças?"),
        action = t("Descartar"),
        destructive = true,
        cancel = t("Continuar editando"),
        onDismiss = onDismiss,
        onConfirm = onDiscard,
    )
}

/** An error inside a sheet or a form, in red. */
@Composable
internal fun YouErrorLine(text: String, modifier: Modifier = Modifier) {
    Text(text, style = body(14), color = Theme.danger, modifier = modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp))
}

/** One of two buttons side by side (Recusar · Aprovar): the strong one filled with the orange. */
@Composable
internal fun YouHalfButton(title: String, prominent: Boolean, modifier: Modifier = Modifier, enabled: Boolean = true, onClick: () -> Unit) {
    val fill = if (prominent) Theme.action else Theme.chip
    Box(
        modifier
            .heightIn(min = 48.dp)
            .clip(CircleShape)
            .background(if (enabled) fill else fill.copy(alpha = 0.45f))
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(title, style = body(16, FontWeight.SemiBold), color = if (prominent) Color.White else if (enabled) Theme.actionText else Theme.text3)
    }
}

/** A few choices side by side on a soft track, the chosen one a light capsule (the iPhone's segmented Picker). */
@Composable
internal fun YouSegmented(options: List<Pair<String, String>>, selected: String, modifier: Modifier = Modifier, onSelect: (String) -> Unit) {
    val haptic = LocalHapticFeedback.current
    Row(modifier.fillMaxWidth().clip(CircleShape).background(Theme.sunk).padding(4.dp)) {
        for ((value, label) in options) {
            val chosen = value == selected
            Box(
                Modifier
                    .weight(1f)
                    .heightIn(min = 36.dp)
                    .clip(CircleShape)
                    .background(if (chosen) Theme.panel else Color.Transparent)
                    .clickable(role = Role.Tab) {
                        if (!chosen) { haptic.performHapticFeedback(HapticFeedbackType.SegmentTick); onSelect(value) }
                    }
                    .semantics { this.selected = chosen },
                contentAlignment = Alignment.Center,
            ) {
                Text(label, style = body(14, if (chosen) FontWeight.Bold else FontWeight.SemiBold), color = if (chosen) Theme.text else Theme.text2, maxLines = 1)
            }
        }
    }
}
