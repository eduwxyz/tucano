package sh.tucano.android.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material.icons.rounded.TouchApp
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

// The pieces the redesign repeats (the "nova proposta" canvas): the big pill buttons, the chips,
// the step dots, a title and its line under it. Screens use these instead of Material's styles, so
// the app keeps one look with the iPhone's: the paper, the ink, the toucan's orange, round everything.

/** A card: the panel on the paper, big soft corners, no hairline. */
@Composable
fun Modifier.card(padding: Dp = 16.dp, color: Color = Theme.panel): Modifier =
    this.background(color, RoundedCornerShape(26.dp)).padding(padding)

/** Pressed: a touch dimmer and smaller, as the iPhone's buttons are. */
@Composable
private fun Modifier.pressable(enabled: Boolean, onClick: () -> Unit, dim: Float = 0.85f, shrink: Boolean = true): Modifier {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed && shrink) 0.98f else 1f, label = "press")
    return this
        .scale(scale)
        .then(if (pressed) Modifier.drawWithContent { drawContent(); drawRect(Color.White.copy(alpha = 1 - dim)) } else Modifier)
        .clickable(interactionSource = source, indication = null, enabled = enabled, role = Role.Button, onClick = onClick)
}

/** The one big action of a screen: an orange pill, full width. */
@Composable
fun BigButton(
    title: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    color: Color = Theme.action,
    text: Color = Color.White,
    icon: ImageVector? = null,
    busy: Boolean = false,
    onClick: () -> Unit,
) {
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = 58.dp)
            .clip(CircleShape)
            .background(if (enabled) color else color.copy(alpha = 0.45f))
            .pressable(enabled && !busy, onClick),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (busy) {
            androidx.compose.material3.CircularProgressIndicator(color = text, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
        } else {
            if (icon != null) { Icon(icon, null, tint = text, modifier = Modifier.size(20.dp)); Spacer(Modifier.width(8.dp)) }
            Text(title, style = body(18, FontWeight.Bold), color = text)
        }
    }
}

/** A second way out under the big one: no fill, quieter text. */
@Composable
fun QuietButton(title: String, modifier: Modifier = Modifier, color: Color = Theme.text2, enabled: Boolean = true, onClick: () -> Unit) {
    Box(modifier.fillMaxWidth().heightIn(min = 48.dp).pressable(enabled, onClick, dim = 0.6f, shrink = false), contentAlignment = Alignment.Center) {
        Text(title, style = body(16, FontWeight.SemiBold), color = if (enabled) color else color.copy(alpha = 0.4f))
    }
}

/** A soft pill: a secondary action with a fill (Pedir ajuste, Copiar o link). */
@Composable
fun SoftButton(
    title: String,
    modifier: Modifier = Modifier,
    color: Color = Theme.chip,
    text: Color = Theme.text,
    icon: ImageVector? = null,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    Row(
        modifier.heightIn(min = 50.dp).clip(CircleShape).background(color).pressable(enabled, onClick).padding(horizontal = 18.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) { Icon(icon, null, tint = text, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)) }
        Text(title, style = body(16, FontWeight.SemiBold), color = if (enabled) text else text.copy(alpha = 0.4f))
    }
}

/** A small pill button: an icon and a word ("Parar", "Tentar de novo"). */
@Composable
fun PillButton(title: String, icon: ImageVector?, fill: Color, text: Color, modifier: Modifier = Modifier, enabled: Boolean = true, onClick: () -> Unit) {
    Row(
        modifier.heightIn(min = 34.dp).clip(CircleShape).background(fill).pressable(enabled, onClick).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) { Icon(icon, null, tint = text, modifier = Modifier.size(14.dp)); Spacer(Modifier.width(6.dp)) }
        Text(title, style = body(13, FontWeight.SemiBold), color = text)
    }
}

/** A choice in a row of them: ink when chosen, a soft fill when not. */
@Composable
fun Chip(title: String, selected: Boolean = false, modifier: Modifier = Modifier, onClick: () -> Unit = {}) {
    Box(
        modifier
            .heightIn(min = 40.dp)
            .clip(CircleShape)
            .background(if (selected) Theme.ink else Theme.chip)
            .clickable(role = Role.Tab, onClick = onClick)
            .semantics { this.selected = selected }
            .padding(horizontal = 16.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(title, style = body(14, FontWeight.SemiBold), color = if (selected) Theme.onInk else Theme.text)
    }
}

/** Where you are in a few steps: the current one a longer dash. */
@Composable
fun StepDots(step: Int, of: Int, modifier: Modifier = Modifier) {
    val label = t("Passo %lld de %lld", step, of)
    Row(modifier.semantics { contentDescription = label }, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        for (i in 1..maxOf(of, 1)) {
            Box(Modifier.width(if (i == step) 22.dp else 6.dp).height(6.dp).clip(CircleShape).background(if (i <= step) Theme.action else Theme.track))
        }
    }
}

/** A screen's big title and the line under it, as every onboarding step opens. */
@Composable
fun Headline(title: String, subtitle: String? = null, size: Int = 34, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(title, style = display(size, FontWeight.Black), color = Theme.text)
        if (subtitle != null) Text(subtitle, style = body(16), color = Theme.text2)
    }
}

/** A small label over a group: "PODE USAR", "ESTE MÊS". */
@Composable
fun GroupLabel(text: String, modifier: Modifier = Modifier) {
    Text(text.uppercase(), style = body(12, FontWeight.Bold).copy(letterSpacing = 0.6.sp), color = Theme.text3, modifier = modifier.fillMaxWidth())
}

/** A big text field on the paper: rounded type, a fill, the orange ring when focused. */
@Composable
fun BigField(
    placeholder: String,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    capitalization: KeyboardCapitalization = KeyboardCapitalization.Words,
    imeAction: ImeAction = ImeAction.Done,
    onDone: () -> Unit = {},
) {
    var focused by remember { mutableStateOf(false) }
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        singleLine = true,
        textStyle = display(22, FontWeight.ExtraBold).copy(color = Theme.text),
        cursorBrush = SolidColor(Theme.action),
        keyboardOptions = KeyboardOptions(capitalization = capitalization, imeAction = imeAction),
        keyboardActions = KeyboardActions(onAny = { onDone() }),
        modifier = modifier.fillMaxWidth().onFocusChanged { focused = it.isFocused },
        decorationBox = { inner ->
            Box(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 58.dp)
                    .background(Theme.panel, RoundedCornerShape(20.dp))
                    .border(2.dp, if (focused) Theme.action else Color.Transparent, RoundedCornerShape(20.dp))
                    .padding(horizontal = 18.dp),
                contentAlignment = Alignment.CenterStart,
            ) {
                if (value.isEmpty()) Text(placeholder, style = display(22, FontWeight.ExtraBold), color = Theme.text3)
                inner()
            }
        },
    )
}

/** A round icon tile: the colored square an option or a row starts with. */
@Composable
fun IconTile(icon: ImageVector, tint: Color = Theme.actionText, fill: Color = Theme.accentSoft, size: Dp = 44.dp) {
    Box(Modifier.size(size).background(fill, RoundedCornerShape(size * 0.34f)), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = tint, modifier = Modifier.size(size * 0.46f))
    }
}

/** A small colored label: what state something is in. */
@Composable
fun Pill(text: String, color: Color = Theme.text2) {
    Text(
        text,
        style = body(12, FontWeight.SemiBold),
        color = color,
        modifier = Modifier.background(color.copy(alpha = 0.12f), CircleShape).padding(horizontal = 8.dp, vertical = 3.dp),
    )
}

/** A chat bubble: round, with the bottom corner by the speaker tighter (on the last of a group). */
class BubbleShape(private val mine: Boolean, private val tail: Boolean = true) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val r = with(density) { 22.dp.toPx() }
        val t = if (tail) with(density) { 6.dp.toPx() } else r
        val shape = RoundedCornerShape(
            topStart = r.toDp(density), topEnd = r.toDp(density),
            bottomStart = (if (mine) r else t).toDp(density), bottomEnd = (if (mine) t else r).toDp(density),
        )
        return shape.createOutline(size, layoutDirection, density)
    }

    private fun Float.toDp(d: Density) = with(d) { this@toDp.toDp() }
}

/** "Writing…", as a chat says it: three dots hopping in a bubble, and what it's doing now. */
@Composable
fun TypingBubble(label: String? = null) {
    val hop = rememberInfiniteTransition(label = "hop")
    Row(
        Modifier.background(Theme.panel, BubbleShape(mine = false)).padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            repeat(3) { i ->
                val y by hop.animateFloat(2f, -3f, infiniteRepeatable(tween(420, delayMillis = i * 140), RepeatMode.Reverse), label = "dot$i")
                Box(Modifier.offset(y = y.dp).size(7.dp).background(Theme.text3, CircleShape))
            }
        }
        if (label != null) Text(label, style = body(15), color = Theme.text2, maxLines = 1)
    }
}

/** Dots that breathe while something works. */
@Composable
fun WorkingDots() {
    val on = rememberInfiniteTransition(label = "breathe")
    Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        repeat(3) { i ->
            val a by on.animateFloat(0.25f, 1f, infiniteRepeatable(tween(600, delayMillis = i * 200), RepeatMode.Reverse), label = "d$i")
            Box(Modifier.size(5.dp).background(Theme.accent.copy(alpha = a), CircleShape))
        }
    }
}

/** A ring that turns around whoever's working: the toucan's orange chasing the agent's color. */
@Composable
fun WorkingRing(color: Color = Theme.accent, corner: Dp = 14.dp, width: Dp = 2.5.dp, modifier: Modifier = Modifier) {
    val spin = rememberInfiniteTransition(label = "ring")
    val angle by spin.animateFloat(0f, 360f, infiniteRepeatable(tween(1600, easing = LinearEasing)), label = "angle")
    val accent = Theme.accent
    Box(
        modifier.drawWithContent {
            val stroke = width.toPx()
            rotate(angle) {
                val brush = Brush.sweepGradient(listOf(accent, color, accent.copy(alpha = 0.1f), accent))
                drawRoundRect(brush, topLeft = Offset(stroke / 2, stroke / 2), size = Size(size.width - stroke, size.height - stroke), cornerRadius = CornerRadius(corner.toPx()), style = Stroke(stroke))
            }
        },
    )
}

/**
 * Approve by holding, for what can't be undone (an e-mail sent, a payment): a slip of the thumb
 * doesn't count. The fill takes 1.2 s; letting go before resets it.
 */
@Composable
fun HoldToApprove(onApprove: () -> Unit) {
    var holding by remember { mutableStateOf(false) }
    val progress by animateFloatAsState(if (holding) 1f else 0f, if (holding) tween(1200, easing = LinearEasing) else tween(300), label = "hold")
    val haptic = LocalHapticFeedback.current
    val label = t("Segure pra aprovar")
    LaunchedEffect(holding) {
        if (holding) {
            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
            delay(1200)
            if (holding) { holding = false; haptic.performHapticFeedback(HapticFeedbackType.Confirm); onApprove() }
        }
    }
    Box(
        Modifier
            .fillMaxWidth()
            .height(58.dp)
            .clip(CircleShape)
            .background(Theme.danger.copy(alpha = 0.15f))
            .pointerInput(Unit) {
                detectTapGestures(onPress = {
                    holding = true
                    tryAwaitRelease()
                    holding = false
                })
            }
            .semantics { contentDescription = label; role = Role.Button; onClick { onApprove(); true } },
        contentAlignment = Alignment.CenterStart,
    ) {
        Box(Modifier.fillMaxHeight().fillMaxWidth(progress).background(Theme.danger))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.TouchApp, null, tint = if (progress > 0.5f) Color.White else Theme.danger, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
            Text(if (holding) t("Segure…") else label, style = body(18, FontWeight.Bold), color = if (progress > 0.5f) Color.White else Theme.danger)
        }
    }
}

/** A row of things that wrap to the next line when they don't fit (Flow on the iPhone). */
@Composable
fun Flow(spacing: Dp = 8.dp, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    androidx.compose.foundation.layout.FlowRow(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(spacing),
        verticalArrangement = Arrangement.spacedBy(spacing),
    ) { content() }
}

/** The SF Symbols the screens use, as Material's. */
typealias Icons = androidx.compose.material.icons.Icons.Rounded
