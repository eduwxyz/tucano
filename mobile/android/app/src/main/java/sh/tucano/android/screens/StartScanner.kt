package sh.tucano.android.screens

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Computer
import androidx.compose.material.icons.rounded.FlashlightOff
import androidx.compose.material.icons.rounded.FlashlightOn
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.IconTile
import sh.tucano.android.ui.SoftButton
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.display
import sh.tucano.android.ui.inline
import sh.tucano.android.ui.t
import java.util.concurrent.Executors

/**
 * The camera, full screen, reading the QR code the Tucano shows; under it, where that QR is, and a
 * way to paste a link instead. The first time, it asks for the camera; refused, it says so, points
 * to the phone's settings and to the paste. Where there's no camera, it says so. (Scanner.swift)
 */
@Composable
internal fun StartScanner(found: (String) -> Unit, paste: (() -> Unit)? = null, close: () -> Unit) {
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val hasCamera = remember { context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY) }
    var granted by remember { mutableStateOf(cameraAllowed(context)) }
    var refused by remember { mutableStateOf(false) }
    var torch by remember { mutableStateOf(false) }
    var camera by remember { mutableStateOf<Camera?>(null) }
    val still = reduceMotion()

    val on = granted && hasCamera
    val asking = !granted && !refused && hasCamera
    val denied = !granted && refused
    val hasTorch = on && camera?.cameraInfo?.hasFlashUnit() == true

    // The system asks once; the answer turns the camera on (or the way to the settings).
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        granted = ok
        refused = !ok
    }
    LaunchedEffect(Unit) { if (!granted && hasCamera) ask.launch(Manifest.permission.CAMERA) }
    // Back from the settings, where the camera may have been allowed.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME && cameraAllowed(context)) { granted = true; refused = false } }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    // White status bar icons on the camera, in both modes; the app's again when it closes.
    val view = LocalView.current
    DisposableEffect(Unit) {
        val window = (view.context as? Activity)?.window
        val bars = window?.let { WindowCompat.getInsetsController(it, view) }
        val light = bars?.isAppearanceLightStatusBars
        bars?.isAppearanceLightStatusBars = false
        onDispose {
            if (light != null) bars.isAppearanceLightStatusBars = light
            camera?.cameraControl?.enableTorch(false)
        }
    }
    BackHandler(onBack = close)

    BoxWithConstraints(
        Modifier.fillMaxSize().background(Color.Black).clickable(interactionSource = null, indication = null) {},
    ) {
        val frame = minOf(260.dp, maxWidth - 130.dp)
        if (on) {
            QRReader(found = { text ->
                haptic.performHapticFeedback(HapticFeedbackType.Confirm)
                found(text)
            }, ready = { camera = it })
        }
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).padding(bottom = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Round(Icons.Close, t("Fechar"), onClick = close)
                Text(t("Ler o QR do Tucano"), style = body(16, FontWeight.Bold), color = Color.White, textAlign = TextAlign.Center, modifier = Modifier.weight(1f))
                if (hasTorch) {
                    Round(if (torch) Icons.FlashlightOn else Icons.FlashlightOff, t("Lanterna"), selected = torch) {
                        torch = !torch
                        camera?.cameraControl?.enableTorch(torch)
                    }
                } else {
                    Spacer(Modifier.size(44.dp))
                }
            }
            Spacer(Modifier.weight(1f).heightIn(min = 16.dp))
            Corners(frame, still)
            Text(
                when {
                    on || asking -> t("Aponte pro QR que o seu Tucano mostra")
                    denied -> t("O Tucano não tem acesso à câmera. Libere nas configurações do celular, ou cole um link.")
                    else -> t("Neste aparelho a câmera não está disponível. Use Colar um link.")
                },
                style = body(15), color = Color.White.copy(alpha = 0.82f), textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = 40.dp).padding(top = 22.dp),
            )
            if (denied) {
                Box(Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button) { openAppSettings(context) }.padding(horizontal = 8.dp), contentAlignment = Alignment.Center) {
                    Text(t("Abrir as configurações"), style = body(15, FontWeight.SemiBold), color = onboardingBlob)
                }
            }
            Spacer(Modifier.weight(1f).heightIn(min = 16.dp))
            WhereIsTheQR(paste)
        }
    }
}

private fun cameraAllowed(c: Context) = ContextCompat.checkSelfPermission(c, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

@Composable
private fun Round(icon: ImageVector, label: String, selected: Boolean = false, onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.14f)).clickable(role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label; this.selected = selected },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = Color.White, modifier = Modifier.size(20.dp)) }
}

/** The orange corners where the code goes, and a line that sweeps gently through them. */
@Composable
private fun Corners(size: Dp, still: Boolean) {
    val color = onboardingBlob
    val sweep = rememberInfiniteTransition(label = "sweep")
    val at by sweep.animateFloat(0.22f, 0.78f, infiniteRepeatable(tween(1800, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "line")
    Box(Modifier.size(size).clearAndSetSemantics {}) {
        Canvas(Modifier.fillMaxSize()) {
            val i = 2.5.dp.toPx() // half the line, so it stays inside
            val arm = 52.dp.toPx()
            val r = 26.dp.toPx()
            val l = i
            val tp = i
            val rt = this.size.width - i
            val bt = this.size.height - i
            val p = Path().apply {
                moveTo(l, tp + arm); lineTo(l, tp + r); quadraticTo(l, tp, l + r, tp); lineTo(l + arm, tp)
                moveTo(rt - arm, tp); lineTo(rt - r, tp); quadraticTo(rt, tp, rt, tp + r); lineTo(rt, tp + arm)
                moveTo(rt, bt - arm); lineTo(rt, bt - r); quadraticTo(rt, bt, rt - r, bt); lineTo(rt - arm, bt)
                moveTo(l + arm, bt); lineTo(l + r, bt); quadraticTo(l, bt, l, bt - r); lineTo(l, bt - arm)
            }
            drawPath(p, color, style = Stroke(width = 5.dp.toPx(), cap = StrokeCap.Round))
        }
        val y = size * (if (still) 0.5f else at)
        Box(Modifier.fillMaxWidth().padding(horizontal = 28.dp).offset(y = y - 1.5.dp).height(3.dp).background(color.copy(alpha = 0.7f), CircleShape))
    }
}

/** "Onde está o QR?": on the paper, as the rest of the app. */
@Composable
private fun WhereIsTheQR(paste: (() -> Unit)?) {
    Column(
        Modifier.padding(horizontal = 12.dp).fillMaxWidth().background(Theme.bg, RoundedCornerShape(30.dp)).padding(20.dp),
    ) {
        Text(t("Onde está o QR?"), style = display(20, FontWeight.Black), color = Theme.text)
        Spot(Icons.Computer, Theme.text2, Theme.sunk, t("**No computador:** Configurações › Celular › Seu iPhone › Conectar meu iPhone. Deixe o celular no mesmo Wi-Fi."), Modifier.padding(top = 14.dp))
        Spot(Icons.Language, Theme.actionText, Theme.accentSoft, t("**Num servidor ou no Tucano Pro:** entre no navegador (no Pro, pelo link do e-mail de boas-vindas) e abra Configurações › Pessoas › Conectar um celular."), Modifier.padding(top = 12.dp))
        if (paste != null) {
            SoftButton(t("Colar um link"), Modifier.fillMaxWidth().padding(top = 16.dp), color = Theme.sunk, icon = Icons.Link, onClick = paste)
        }
    }
}

@Composable
private fun Spot(icon: ImageVector, tint: Color, fill: Color, text: String, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        IconTile(icon, tint = tint, fill = fill, size = 36.dp)
        Text(inline(text, Theme.actionText) {}, style = body(14, lineHeight = 20.sp), color = Theme.text2)
    }
}

/** CameraX's preview with ML Kit reading QR codes from it; the first one read is the one. */
@OptIn(ExperimentalGetImage::class)
@Composable
private fun QRReader(found: (String) -> Unit, ready: (Camera) -> Unit) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val executor = remember { Executors.newSingleThreadExecutor() }
    val reader = remember { BarcodeScanning.getClient(BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()) }
    var done by remember { mutableStateOf(false) }
    val preview = remember { PreviewView(context).apply { scaleType = PreviewView.ScaleType.FILL_CENTER } }
    DisposableEffect(owner) {
        val future = ProcessCameraProvider.getInstance(context)
        var provider: ProcessCameraProvider? = null
        future.addListener({
            val p = runCatching { future.get() }.getOrNull() ?: return@addListener
            provider = p
            val shown = Preview.Builder().build().also { it.surfaceProvider = preview.surfaceProvider }
            val analysis = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
            analysis.setAnalyzer(executor) { frame ->
                val image = frame.image
                if (image == null || done) { frame.close(); return@setAnalyzer }
                reader.process(InputImage.fromMediaImage(image, frame.imageInfo.rotationDegrees))
                    .addOnSuccessListener { codes ->
                        val text = codes.firstNotNullOfOrNull { it.rawValue }
                        if (text != null && !done) {
                            done = true
                            p.unbindAll()
                            found(text)
                        }
                    }
                    .addOnCompleteListener { frame.close() }
            }
            runCatching {
                p.unbindAll()
                ready(p.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, shown, analysis))
            }
        }, ContextCompat.getMainExecutor(context))
        onDispose {
            provider?.unbindAll()
            reader.close()
            executor.shutdown()
        }
    }
    AndroidView({ preview }, Modifier.fillMaxSize())
}
