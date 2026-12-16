package sh.tucano.android.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp
import sh.tucano.android.R

/** Dark or light, as the phone (or the app's own setting, Você › Aparência) says. */
val LocalDark = staticCompositionLocalOf { false }

/**
 * Tucano's own colors, as the desktop draws them (styles.css): a warm paper and ink, the toucan's
 * orange. The same values as the iPhone's Theme.swift; each one reads light or dark from LocalDark.
 */
object Theme {
    val bg: Color @Composable @ReadOnlyComposable get() = pick(0xF4EFE6, 0x121110)
    val panel: Color @Composable @ReadOnlyComposable get() = pick(0xFFFDF9, 0x1C1A18)
    val raised: Color @Composable @ReadOnlyComposable get() = pick(0xFFFFFF, 0x22201D)
    val border: Color @Composable @ReadOnlyComposable get() = pick(0xE8E3DA, 0x2A2825)
    val text: Color @Composable @ReadOnlyComposable get() = pick(0x1D1A16, 0xEFEAE2)
    val text2: Color @Composable @ReadOnlyComposable get() = pick(0x5F584E, 0xAAA39A)
    val text3: Color @Composable @ReadOnlyComposable get() = pick(0x8E877C, 0x7A746B)
    val accent: Color @Composable @ReadOnlyComposable get() = pick(0xD9581A, 0xFF8A3D)
    val accentSoft: Color @Composable @ReadOnlyComposable get() = pick(0xFBE9DE, 0x3A2316)
    val good: Color @Composable @ReadOnlyComposable get() = pick(0x1F9D55, 0x3CCB7F)
    val warn: Color @Composable @ReadOnlyComposable get() = pick(0xC27803, 0xF2B84B)
    val danger: Color @Composable @ReadOnlyComposable get() = pick(0xD23B3B, 0xFF6B6B)

    // The 2026 redesign: fewer boxes, soft fills instead of hairlines.
    /** A primary button's fill: a deeper orange, so white text on it reads (4.5:1). */
    val action: Color @Composable @ReadOnlyComposable get() = pick(0xC84E12, 0xE8692A)
    /** The orange for text and links on the paper. */
    val actionText: Color @Composable @ReadOnlyComposable get() = pick(0xB8460F, 0xFF9A55)
    /** The dark pill: the tab bar, a chosen chip, a strong button. Inverts in dark mode. */
    val ink: Color @Composable @ReadOnlyComposable get() = pick(0x1D1A16, 0xEFEAE2)
    val onInk: Color @Composable @ReadOnlyComposable get() = pick(0xF4EFE6, 0x1D1A16)
    /** A chip or a quiet button's fill, a sunk area. */
    val chip: Color @Composable @ReadOnlyComposable get() = pick(0xEAE3D7, 0x2A2724)
    val sunk: Color @Composable @ReadOnlyComposable get() = pick(0xE9E1D4, 0x22201D)
    /** A dot not reached yet, a track. */
    val track: Color @Composable @ReadOnlyComposable get() = pick(0xD9D2C6, 0x3A3632)

    @Composable @ReadOnlyComposable
    private fun pick(light: Long, dark: Long): Color = Color((if (LocalDark.current) dark else light) or 0xFF000000)

    private val agentHex = mapOf(
        "sky" to 0x3B9EEA, "indigo" to 0x5B6CF0, "violet" to 0x8B5CF6, "rose" to 0xE5557A,
        "amber" to 0xE3A008, "green" to 0x22A35A, "teal" to 0x14A3A3, "graphite" to 0x5D6470,
    )

    /** The eight colors an agent can have (ui.tsx HEX), or its own #rrggbb. */
    fun agent(name: String?, custom: String? = null): Color {
        if (custom != null && custom.startsWith("#") && custom.length == 7) custom.drop(1).toLongOrNull(16)?.let { return Color(it or 0xFF000000) }
        return Color((agentHex[name] ?: 0x5D6470).toLong() or 0xFF000000)
    }

    /** One of the eight colors as #rrggbb, the way a drawn character takes it. */
    fun hex(name: String?): String = "#%06x".format(agentHex[name] ?: 0x5D6470)

    /** An agent's color as a soft background: its card, its chat's header. */
    @Composable @ReadOnlyComposable
    fun agentSoft(name: String?, custom: String? = null): Color {
        val dark = LocalDark.current
        val under = if (dark) Color(0xFF1C1A18) else Color.White
        return lerp(under, agent(name, custom), if (dark) 0.24f else 0.17f)
    }

    /** An agent's color for text: on the light paper a deeper shade of it, so a pale pink still reads. */
    @Composable @ReadOnlyComposable
    fun agentText(name: String?, custom: String? = null): Color {
        val base = agent(name, custom)
        if (LocalDark.current) return base
        val hsv = FloatArray(3)
        android.graphics.Color.colorToHSV(base.toArgb(), hsv)
        hsv[1] = minOf(1f, hsv[1] * 1.15f)
        hsv[2] = minOf(hsv[2], 0.62f)
        return Color(android.graphics.Color.HSVToColor(hsv))
    }

    /** White on a strong color, a dark ink on a light one. */
    fun ink(onHex: String): Color {
        val v = onHex.removePrefix("#").toLongOrNull(16) ?: return Color.White
        if (onHex.length != 7) return Color.White
        val r = ((v shr 16) and 0xFF) / 255.0
        val g = ((v shr 8) and 0xFF) / 255.0
        val b = (v and 0xFF) / 255.0
        return if (0.299 * r + 0.587 * g + 0.114 * b > 0.62) Color(0xFF1D1A16) else Color.White
    }
}

/** The redesign's rounded, heavy titles (SF Pro Rounded on the iPhone; Nunito here). */
private fun nunito(weight: FontWeight) =
    Font(R.font.nunito, weight, variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight)))

val Rounded = FontFamily(
    nunito(FontWeight.Normal), nunito(FontWeight.Medium), nunito(FontWeight.SemiBold),
    nunito(FontWeight.Bold), nunito(FontWeight.ExtraBold), nunito(FontWeight.Black),
)

/** `display(34, FontWeight.Black)`: a screen's big title. */
fun display(size: Int, weight: FontWeight = FontWeight.ExtraBold): TextStyle = TextStyle(fontFamily = Rounded, fontSize = size.sp, fontWeight = weight)

/** The body text: the system's, at a size and weight. */
fun body(size: Int, weight: FontWeight = FontWeight.Normal, lineHeight: TextUnit = TextUnit.Unspecified): TextStyle =
    TextStyle(fontSize = size.sp, fontWeight = weight, lineHeight = lineHeight)

/** Light, dark, or as the phone: the app's setting (Você › Aparência). */
@Composable
fun TucanoTheme(appearance: String = "system", content: @Composable () -> Unit) {
    val dark = when (appearance) {
        "dark" -> true
        "light" -> false
        else -> isSystemInDarkTheme()
    }
    CompositionLocalProvider(LocalDark provides dark) {
        val scheme = if (dark) {
            darkColorScheme(primary = Theme.accent, onPrimary = Color.White, background = Theme.bg, surface = Theme.panel, onBackground = Theme.text, onSurface = Theme.text, surfaceVariant = Theme.chip, onSurfaceVariant = Theme.text2, outline = Theme.border, error = Theme.danger)
        } else {
            lightColorScheme(primary = Theme.action, onPrimary = Color.White, background = Theme.bg, surface = Theme.panel, onBackground = Theme.text, onSurface = Theme.text, surfaceVariant = Theme.chip, onSurfaceVariant = Theme.text2, outline = Theme.border, error = Theme.danger)
        }
        MaterialTheme(colorScheme = scheme, content = content)
    }
}
