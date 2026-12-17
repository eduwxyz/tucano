package sh.tucano.pin

import android.content.ComponentName
import android.content.pm.PackageManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Switch only launcher aliases. MainActivity always handles links and notifications. */
class LauncherIconModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("TucanoLauncherIcon")

        val variants = listOf("Original", "Christmas", "Rose", "Winter", "Pixel", "Headphones", "Heart", "Party", "Ninja", "Crown", "Wizard")
        Function("current") {
            val context = requireNotNull(appContext.reactContext)
            variants.drop(1).firstOrNull { name ->
                val alias = ComponentName(context, "${context.packageName}.${name}Launcher")
                context.packageManager.getComponentEnabledSetting(alias) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            } ?: "Original"
        }

        AsyncFunction("select") { name: String ->
            require(name in variants)
            val context = requireNotNull(appContext.reactContext)
            val pm = context.packageManager
            fun alias(id: String) = ComponentName(context, "${context.packageName}.${id}Launcher")
            pm.setComponentEnabledSetting(alias(name), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP)
            for (other in variants) {
                if (other == name) continue
                val component = alias(other)
                val state = pm.getComponentEnabledSetting(component)
                if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED ||
                    (other == "Original" && state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT)) {
                    pm.setComponentEnabledSetting(component, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
                }
            }
        }
    }
}
