package sh.tucano.android.screens

import android.content.Context
import android.icu.text.ListFormatter
import android.webkit.CookieManager
import android.webkit.WebStorage
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import sh.tucano.android.R
import sh.tucano.android.app.Server
import sh.tucano.android.ui.L10n
import sh.tucano.android.ui.LocalDark
import sh.tucano.android.ui.StepDots
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t
import java.util.Locale

// The pieces the first minutes share (Home, the scanner, Join, Onboarding, the first agent): the
// orange blob the toucan sits on, the bar with Voltar and the step dots, and what an invite leaves
// for the steps after it. (OnboardingPieces.swift)

/** The warm orange the toucan sits on in the first minutes (the blob, the scanner's frame). */
internal val onboardingBlob: Color
    @Composable @ReadOnlyComposable
    get() = Color((if (LocalDark.current) 0xD9702AL else 0xF08A3EL) or 0xFF000000L)

/**
 * A soft, uneven round shape: each corner its own pair of radii, as a fraction of the size
 * (CSS `border-radius: 42% 58% 55% 45% / 48% 42% 58% 52%`).
 */
internal class BlobShape(
    // horizontal radii: top-left, top-right, bottom-right, bottom-left; then the vertical ones
    private val h: List<Float> = listOf(0.42f, 0.58f, 0.55f, 0.45f),
    private val v: List<Float> = listOf(0.48f, 0.42f, 0.58f, 0.52f),
) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val k = 0.5523f // a quarter ellipse, as Bézier
        val w = size.width
        val hh = size.height
        val tl = Size(h[0] * w, v[0] * hh)
        val tr = Size(h[1] * w, v[1] * hh)
        val br = Size(h[2] * w, v[2] * hh)
        val bl = Size(h[3] * w, v[3] * hh)
        val p = Path()
        p.moveTo(tl.width, 0f)
        p.lineTo(w - tr.width, 0f)
        p.cubicTo(w - tr.width * (1 - k), 0f, w, tr.height * (1 - k), w, tr.height)
        p.lineTo(w, hh - br.height)
        p.cubicTo(w, hh - br.height * (1 - k), w - br.width * (1 - k), hh, w - br.width, hh)
        p.lineTo(bl.width, hh)
        p.cubicTo(bl.width * (1 - k), hh, 0f, hh - bl.height * (1 - k), 0f, hh - bl.height)
        p.lineTo(0f, tl.height)
        p.cubicTo(0f, tl.height * (1 - k), tl.width * (1 - k), 0f, tl.width, 0f)
        p.close()
        return Outline.Generic(p)
    }

    companion object {
        /** The rounder one of the smaller toucans ("Achamos seu Tucano", the wait). */
        val small = BlobShape(listOf(0.44f, 0.56f, 0.52f, 0.48f), listOf(0.50f, 0.44f, 0.56f, 0.50f))
    }
}

/** The toucan on its blob: the welcome's, smaller on "Achamos seu Tucano". */
@Composable
internal fun ToucanOnBlob(blob: Dp = 250.dp, toucan: Dp = 196.dp, shape: Shape = BlobShape(), modifier: Modifier = Modifier) {
    Box(modifier.size(blob).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        Box(Modifier.size(blob).background(onboardingBlob, shape))
        val corner = RoundedCornerShape(toucan * 0.265f)
        Image(
            painterResource(R.drawable.toucan), null, contentScale = ContentScale.Crop,
            modifier = Modifier.size(toucan).shadow(toucan * 0.1f, corner).clip(corner),
        )
    }
}

/** The toucan as an app icon: a rounded square (the picker, the Tuca's header). */
@Composable
internal fun ToucanTile(size: Dp, corner: Dp) {
    Image(
        painterResource(R.drawable.toucan), null, contentScale = ContentScale.Crop,
        modifier = Modifier.size(size).clip(RoundedCornerShape(corner)).clearAndSetSemantics {},
    )
}

/** The top of a step: Voltar on the left, the dots in the middle, and maybe Pular on the right. */
@Composable
internal fun OnboardingBar(back: (() -> Unit)? = null, step: Int? = null, of: Int = 3, skip: (() -> Unit)? = null, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(44.dp), contentAlignment = Alignment.Center) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            if (back != null) BarWord(t("Voltar"), back)
            Spacer(Modifier.weight(1f))
            if (skip != null) BarWord(t("Pular"), skip)
        }
        if (step != null) StepDots(step, of)
    }
}

@Composable
private fun BarWord(title: String, onClick: () -> Unit) {
    Box(Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button, onClick = onClick).padding(horizontal = 4.dp), contentAlignment = Alignment.Center) {
        Text(title, style = body(16, FontWeight.SemiBold), color = Theme.text2)
    }
}

/**
 * What joining by an invite leaves for the first minutes on that Tucano, on this phone: that it
 * was an invite (the steps are the invitee's), and what the person said they do (saved as their
 * "about" once the Tucano is open and they agreed).
 */
internal object OnboardingMemo {
    private fun prefs(c: Context) = c.getSharedPreferences("app", Context.MODE_PRIVATE)
    private fun key(what: String, server: Server) = "onboarding-$what-${server.id}"

    fun joined(c: Context, server: Server, about: String) {
        val text = about.trim()
        prefs(c).edit().putBoolean(key("invited", server), true).apply {
            if (text.isEmpty()) remove(key("about", server)) else putString(key("about", server), text)
        }.apply()
    }

    fun invited(c: Context, server: Server): Boolean = prefs(c).getBoolean(key("invited", server), false)
    fun about(c: Context, server: Server): String? = prefs(c).getString(key("about", server), null)
    fun clear(c: Context, server: Server) { prefs(c).edit().remove(key("invited", server)).remove(key("about", server)).apply() }
    fun clearAbout(c: Context, server: Server) { prefs(c).edit().remove(key("about", server)).apply() }
}


/** "Ana, Rafa e Bia": a list, in the app's language. */
internal fun listAnd(items: List<String>): String =
    ListFormatter.getInstance(if (L10n.isEnglish) Locale.ENGLISH else Locale.forLanguageTag("pt-BR")).format(items)

/** The phone asks for less motion (animations off): the floating and the sweeps stand still. */
@Composable
internal fun reduceMotion(): Boolean {
    val c = LocalContext.current
    return remember { android.provider.Settings.Global.getFloat(c.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
}

/** The app's page in the phone's settings: where a permission said no to is turned back on. */
internal fun openAppSettings(c: Context) {
    runCatching {
        c.startActivity(
            android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.fromParts("package", c.packageName, null))
                .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }
}

/** Drawn higher by that much, and that much shorter: into a sheet's empty bar. */
internal fun Modifier.pullUp(by: Dp): Modifier = layout { m, c ->
    val shift = by.roundToPx()
    val p = m.measure(c)
    layout(p.width, maxOf(0, p.height - shift)) { p.place(0, -shift) }
}
