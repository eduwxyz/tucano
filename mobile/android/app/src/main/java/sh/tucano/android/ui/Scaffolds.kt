package sh.tucano.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

// How screens are framed, the iPhone's way: a pushed screen has a bar on top with back and its
// title in the middle (the system back gesture also goes back); a sheet rises from the bottom with
// Cancelar on the left and its action on the right; a question is a small dialog.

/** The bar on top of a pushed screen: back, the title (or a header of its own), actions on the right. */
@Composable
fun TopBar(
    title: String = "",
    onBack: (() -> Unit)?,
    background: Color = Theme.bg,
    center: (@Composable () -> Unit)? = null,
    actions: @Composable RowScope.() -> Unit = {},
) {
    Row(
        Modifier
            .fillMaxWidth()
            .background(background)
            .windowInsetsPadding(WindowInsets.statusBars)
            .heightIn(min = 56.dp)
            .padding(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (onBack != null) {
            val back = t("Voltar")
            Box(
                Modifier.size(44.dp).clip(CircleShape).background(Theme.panel.copy(alpha = 0.9f)).clickable(onClick = onBack).semantics { contentDescription = back },
                contentAlignment = Alignment.Center,
            ) { Icon(androidx.compose.material.icons.Icons.AutoMirrored.Rounded.ArrowBack, null, tint = Theme.text, modifier = Modifier.size(22.dp)) }
        } else {
            Spacer(Modifier.width(8.dp))
        }
        Box(Modifier.weight(1f).padding(horizontal = 8.dp), contentAlignment = if (center != null) Alignment.CenterStart else Alignment.Center) {
            if (center != null) center() else if (title.isNotEmpty()) {
                Text(title, style = body(17, FontWeight.Bold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, content = actions)
        if (onBack != null && center == null) Spacer(Modifier.width(4.dp))
    }
}

/** A pushed screen: the bar on top, the paper, the content under it. */
@Composable
fun Screen(
    title: String,
    onBack: (() -> Unit)?,
    actions: @Composable RowScope.() -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxSize().background(Theme.bg)) {
        TopBar(title, onBack, actions = actions)
        content()
    }
}

/** An action in a bar: a word in the orange ("Salvar"), or a spinner while it runs. */
@Composable
fun BarAction(title: String, enabled: Boolean = true, busy: Boolean = false, color: Color = Theme.actionText, onClick: () -> Unit) {
    if (busy) {
        CircularProgressIndicator(strokeWidth = 2.dp, color = color, modifier = Modifier.padding(horizontal = 14.dp).size(20.dp))
    } else {
        TextButton(onClick = onClick, enabled = enabled) {
            Text(title, style = body(16, FontWeight.SemiBold), color = if (enabled) color else Theme.text3)
        }
    }
}

/**
 * A sheet, as the iPhone's: it rises over the screen, the whole height, with its own bar
 * (Cancelar on the left, the title, the action on the right). A sheet with changes that would be
 * lost passes `dismissable = false` and asks before closing (see DiscardGuard).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Sheet(
    onDismiss: () -> Unit,
    title: String = "",
    cancel: String? = t("Cancelar"),
    onCancel: () -> Unit = onDismiss,
    confirm: String? = null,
    confirmEnabled: Boolean = true,
    busy: Boolean = false,
    onConfirm: () -> Unit = {},
    dismissable: Boolean = true,
    content: @Composable ColumnScope.() -> Unit,
) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = { dismissable || it != androidx.compose.material3.SheetValue.Hidden })
    ModalBottomSheet(
        onDismissRequest = { if (dismissable) onDismiss() else onCancel() },
        sheetState = state,
        containerColor = Theme.bg,
        dragHandle = null,
        contentWindowInsets = { WindowInsets.statusBars },
    ) {
        Column(Modifier.fillMaxWidth().imePadding()) {
            Box(Modifier.fillMaxWidth().padding(top = 8.dp), contentAlignment = Alignment.Center) {
                Box(Modifier.width(36.dp).height(5.dp).background(Theme.track, CircleShape))
            }
            Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                    if (cancel != null) BarAction(cancel, enabled = !busy, color = Theme.actionText, onClick = onCancel)
                }
                Text(title, style = body(17, FontWeight.Bold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(2f).semantics { heading() }, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
                    if (confirm != null) BarAction(confirm, enabled = confirmEnabled, busy = busy, onClick = onConfirm)
                }
            }
            content()
        }
    }
}

/** A question before something happens: a title, a line, and the choices ("Apagar", "Cancelar"). */
@Composable
fun Confirm(
    title: String,
    message: String? = null,
    action: String,
    destructive: Boolean = false,
    cancel: String = t("Cancelar"),
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = Theme.panel,
        title = { Text(title, style = body(18, FontWeight.Bold), color = Theme.text) },
        text = message?.let { { Text(it, style = body(15), color = Theme.text2) } },
        confirmButton = { TextButton(onClick = { onDismiss(); onConfirm() }) { Text(action, color = if (destructive) Theme.danger else Theme.actionText, style = body(16, FontWeight.SemiBold)) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(cancel, color = Theme.text2, style = body(16, FontWeight.SemiBold)) } },
    )
}

/** Something to say, with one OK. */
@Composable
fun Notice(title: String, message: String? = null, ok: String = "OK", onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = Theme.panel,
        title = { Text(title, style = body(18, FontWeight.Bold), color = Theme.text) },
        text = message?.let { { Text(it, style = body(15), color = Theme.text2) } },
        confirmButton = { TextButton(onClick = onDismiss) { Text(ok, color = Theme.actionText, style = body(16, FontWeight.SemiBold)) } },
    )
}

/** Nothing here yet: an icon, a line, maybe a way to start. */
@Composable
fun Empty(title: String, icon: androidx.compose.ui.graphics.vector.ImageVector? = null, detail: String? = null, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (icon != null) Icon(icon, null, tint = Theme.text3, modifier = Modifier.size(40.dp))
        Text(title, style = body(17, FontWeight.SemiBold), color = Theme.text2, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        if (detail != null) Text(detail, style = body(15), color = Theme.text3, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
    }
}
