package sh.tucano.pin

import android.content.ComponentName
import android.content.pm.PackageManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Switch only launcher aliases. MainActivity always handles links and notifications. */
class LauncherIconModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("TucanoLauncherIcon")

        Function("christmas") {
            val context = requireNotNull(appContext.reactContext)
            val alias = ComponentName(context, "${context.packageName}.ChristmasLauncher")
            context.packageManager.getComponentEnabledSetting(alias) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED
        }

        AsyncFunction("select") { christmas: Boolean ->
            val context = requireNotNull(appContext.reactContext)
            val pm = context.packageManager
            fun alias(name: String) = ComponentName(context, "${context.packageName}.${name}Launcher")
            val next = alias(if (christmas) "Christmas" else "Original")
            val previous = alias(if (christmas) "Original" else "Christmas")
            // Always leave a launchable component, even if the launcher refreshes in between.
            pm.setComponentEnabledSetting(next, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP)
            pm.setComponentEnabledSetting(previous, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
        }
    }
}
