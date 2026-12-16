package sh.tucano.android.screens

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.UnfoldMore
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.GroupLabel
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t

// The pieces group C's screens share: the iPhone's Form (sections on the paper, rows of fields,
// toggles and pickers), a sheet whose changes aren't lost by a swipe (Forms.swift), pull to
// refresh, the round ink button by a tab's title, and the haptics.

/** The iPhone's feedback generators, as Android's haptics. */
internal class Haptics(private val h: HapticFeedback) {
    /** UISelectionFeedbackGenerator: a chip, a toggle in a list. */
    fun selection() = h.performHapticFeedback(HapticFeedbackType.SegmentTick)
    /** UINotificationFeedbackGenerator(.success): a save that went through. */
    fun success() = h.performHapticFeedback(HapticFeedbackType.Confirm)
    /** UIImpactFeedbackGenerator: a big tap (Conversar), a tap on the browser's picture. */
    fun impact() = h.performHapticFeedback(HapticFeedbackType.ContextClick)
}

@Composable
internal fun rememberHaptics(): Haptics {
    val h = LocalHapticFeedback.current
    return remember(h) { Haptics(h) }
}

/** A form's page: its sections one under the other, scrolling. */
@Composable
internal fun FormColumn(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(top = 8.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
        content = content,
    )
}

/** A Form's Section: a label over it, its rows on the panel, a line under it. */
@Composable
internal fun FormSection(
    header: String? = null,
    footer: String? = null,
    footerColor: Color = Theme.text3,
    background: Color = Theme.panel,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (!header.isNullOrEmpty()) GroupLabel(header, Modifier.padding(start = 4.dp, top = 2.dp))
        Column(Modifier.fillMaxWidth().background(background, RoundedCornerShape(22.dp)).padding(horizontal = 16.dp, vertical = 4.dp), content = content)
        if (!footer.isNullOrEmpty()) Text(footer, style = body(13), color = footerColor, modifier = Modifier.padding(horizontal = 4.dp))
    }
}

/** A row of a section: at least a finger tall. */
@Composable
internal fun FormRow(
    modifier: Modifier = Modifier,
    minHeight: Dp = 48.dp,
    onClick: (() -> Unit)? = null,
    enabled: Boolean = true,
    content: @Composable RowScope.() -> Unit,
) {
    Row(
        modifier.fillMaxWidth().heightIn(min = minHeight)
            .then(if (onClick != null) Modifier.clickable(enabled = enabled, role = Role.Button, onClick = onClick) else Modifier),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        content = content,
    )
}

/** A text field in a row: plain, with its placeholder. */
@Composable
internal fun FormField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    style: TextStyle = body(16),
    singleLine: Boolean = true,
    minLines: Int = 1,
    maxLines: Int = if (singleLine) 1 else Int.MAX_VALUE,
    capitalization: KeyboardCapitalization = KeyboardCapitalization.Sentences,
    autoCorrect: Boolean = true,
    keyboardType: KeyboardType = KeyboardType.Text,
    imeAction: ImeAction = ImeAction.Default,
    onSubmit: (() -> Unit)? = null,
    enabled: Boolean = true,
    color: Color = Theme.text,
) {
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        enabled = enabled,
        singleLine = singleLine,
        minLines = minLines,
        maxLines = maxLines,
        textStyle = style.copy(color = if (enabled) color else Theme.text3),
        cursorBrush = SolidColor(Theme.accent),
        keyboardOptions = KeyboardOptions(capitalization = capitalization, autoCorrectEnabled = autoCorrect, keyboardType = keyboardType, imeAction = if (onSubmit != null && imeAction == ImeAction.Default) ImeAction.Done else imeAction),
        keyboardActions = KeyboardActions(onAny = { onSubmit?.invoke() }),
        modifier = modifier.fillMaxWidth().padding(vertical = 12.dp),
        decorationBox = { inner ->
            Box {
                if (value.isEmpty()) Text(placeholder, style = style, color = Theme.text3)
                inner()
            }
        },
    )
}

/** A toggle row: its words, and the switch in the toucan's orange. */
@Composable
internal fun FormToggle(title: String, checked: Boolean, onChange: (Boolean) -> Unit, enabled: Boolean = true, detail: String? = null) {
    FormRow(Modifier.semantics(mergeDescendants = true) {}, onClick = { onChange(!checked) }, enabled = enabled) {
        Column(Modifier.weight(1f).padding(vertical = 8.dp)) {
            Text(title, style = body(16), color = if (enabled) Theme.text else Theme.text3)
            if (detail != null) Text(detail, style = body(13), color = Theme.text3)
        }
        Switch(
            checked = checked,
            onCheckedChange = onChange,
            enabled = enabled,
            colors = SwitchDefaults.colors(checkedTrackColor = Theme.accent, checkedThumbColor = Color.White, uncheckedTrackColor = Theme.track, uncheckedThumbColor = Color.White, uncheckedBorderColor = Color.Transparent),
        )
    }
}

/** A picker row (the iPhone's menu Picker): the title, the choice, a menu of the others. */
@Composable
internal fun FormPicker(
    title: String,
    selected: String,
    options: List<Pair<String, String>>, // id to label
    onSelect: (String) -> Unit,
    enabled: Boolean = true,
) {
    var open by remember { mutableStateOf(false) }
    val label = options.firstOrNull { it.first == selected }?.second ?: ""
    Box {
        FormRow(onClick = { open = true }, enabled = enabled) {
            Text(title, style = body(16), color = if (enabled) Theme.text else Theme.text3, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(label, style = body(16), color = if (enabled) Theme.text2 else Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            Icon(Icons.UnfoldMore, null, tint = Theme.text3, modifier = Modifier.size(18.dp))
        }
        Box(Modifier.align(Alignment.TopEnd)) {
            DropdownMenu(expanded = open, onDismissRequest = { open = false }, containerColor = Theme.panel) {
                for ((id, text) in options) {
                    DropdownMenuItem(
                        text = { Text(text, style = body(16), color = Theme.text) },
                        trailingIcon = if (id == selected) ({ Icon(Icons.Check, null, tint = Theme.actionText) }) else null,
                        onClick = { open = false; onSelect(id) },
                    )
                }
            }
        }
    }
}

/** A row that's a button: its words in the orange, or red when it destroys. */
@Composable
internal fun FormButton(title: String, destructive: Boolean = false, enabled: Boolean = true, icon: ImageVector? = null, busy: Boolean = false, onClick: () -> Unit) {
    val color = if (destructive) Theme.danger else Theme.actionText
    FormRow(onClick = onClick, enabled = enabled && !busy) {
        if (icon != null) Icon(icon, null, tint = if (enabled) color else Theme.text3, modifier = Modifier.size(20.dp))
        Text(title, style = body(16, FontWeight.Medium), color = if (enabled) color else Theme.text3, modifier = Modifier.weight(1f))
        if (busy) CircularProgressIndicator(color = Theme.text3, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
    }
}

/** A line in red, inside a form: what went wrong there. */
@Composable
internal fun FormError(text: String) {
    FormSection { Text(text, style = body(15), color = Theme.danger, modifier = Modifier.padding(vertical = 12.dp)) }
}

/**
 * A form in a sheet, as Forms.swift guards it: Cancelar with changes not saved asks "Descartar as
 * mudanças?", a swipe down waits, and while a save goes nothing closes it.
 */
@Composable
internal fun FormSheet(
    onDismiss: () -> Unit,
    title: String,
    dirty: Boolean,
    busy: Boolean = false,
    confirm: String? = null,
    confirmEnabled: Boolean = true,
    onConfirm: () -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    var asking by remember { mutableStateOf(false) }
    Sheet(
        onDismiss = onDismiss,
        title = title,
        onCancel = { if (!busy) { if (dirty) asking = true else onDismiss() } },
        confirm = confirm,
        confirmEnabled = confirmEnabled,
        busy = busy,
        onConfirm = onConfirm,
        dismissable = !dirty && !busy,
        content = content,
    )
    if (asking) {
        Confirm(t("Descartar as mudanças?"), action = t("Descartar"), destructive = true, cancel = t("Continuar editando"), onDismiss = { asking = false }, onConfirm = onDismiss)
    }
}

/** Pull down to load again (`.refreshable`). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun Refreshable(onRefresh: suspend () -> Unit, modifier: Modifier = Modifier, content: @Composable BoxScope.() -> Unit) {
    var refreshing by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = { scope.launch { refreshing = true; try { onRefresh() } finally { refreshing = false } } },
        modifier = modifier,
        content = content,
    )
}

/** The round ink button by a tab's big title: "+", invite. */
@Composable
internal fun RoundInkButton(icon: ImageVector, label: String, onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).clip(CircleShape).background(Theme.ink).clickable(role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = Theme.onInk, modifier = Modifier.size(22.dp)) }
}

/** One choice of a menu: an icon and its words, red when it destroys. */
@Composable
internal fun MenuChoice(title: String, icon: ImageVector?, destructive: Boolean = false, onClick: () -> Unit) {
    val color = if (destructive) Theme.danger else Theme.text
    DropdownMenuItem(
        text = { Text(title, style = body(16), color = color) },
        leadingIcon = icon?.let { { Icon(it, null, tint = color) } },
        onClick = onClick,
    )
}

/** A segmented choice on a track: the chosen one a light capsule (Agentes · Pessoas · Wiki). */
@Composable
internal fun SegmentedTrack(titles: List<String>, selected: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().background(Theme.sunk, CircleShape).padding(4.dp)) {
        titles.forEachIndexed { i, title ->
            val on = selected == i
            val fill by animateColorAsState(if (on) Theme.panel else Color.Transparent, label = "segment")
            Box(
                Modifier.weight(1f).heightIn(min = 38.dp)
                    .then(if (on) Modifier.shadow(1.5.dp, CircleShape, clip = false) else Modifier)
                    .clip(CircleShape).background(fill)
                    .clickable(role = Role.Tab) { onSelect(i) }
                    .semantics { this.selected = on },
                contentAlignment = Alignment.Center,
            ) {
                Text(title, style = body(14, if (on) FontWeight.Bold else FontWeight.SemiBold), color = if (on) Theme.text else Theme.text2, maxLines = 1)
            }
        }
    }
}

/** A small bordered capsule button (`.bordered`, `.controlSize(.small)`). */
@Composable
internal fun SmallButton(title: String, icon: ImageVector? = null, prominent: Boolean = false, tint: Color = Theme.actionText, destructive: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    val text = when {
        prominent -> Color.White
        destructive -> Theme.danger
        else -> tint
    }
    val fill = when {
        prominent -> Theme.action
        destructive -> Theme.danger.copy(alpha = 0.12f)
        else -> tint.copy(alpha = 0.12f)
    }
    Row(
        Modifier.heightIn(min = 32.dp).clip(CircleShape).background(if (enabled) fill else fill.copy(alpha = 0.06f))
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) { Icon(icon, null, tint = if (enabled) text else Theme.text3, modifier = Modifier.size(14.dp)); Spacer(Modifier.width(5.dp)) }
        Text(title, style = body(13, FontWeight.SemiBold), color = if (enabled) text else Theme.text3)
    }
}
