package sh.tucano.pin

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Only launcher aliases change. Links and notifications still target MainActivity. */
class LauncherIconModule : Module() {
    private val variants = setOf("Original", "Christmas", "Rose", "Winter", "Pixel", "Headphones", "Heart", "Party", "Ninja", "Crown", "Wizard")

    private fun active(context: Context): List<String> {
        val query = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(context.packageName)
        return context.packageManager.queryIntentActivities(query, 0).mapNotNull {
            val name = it.activityInfo.name
            if (!name.startsWith(context.packageName + ".") || !name.endsWith("Launcher")) return@mapNotNull null
            name.removePrefix(context.packageName + ".").removeSuffix("Launcher").takeIf { it in variants }
        }.distinct()
    }

    @Synchronized
    private fun select(context: Context, name: String) {
        require(name in variants)
        val pm = context.packageManager
        val previous = active(context)
        val changes = buildList {
            if (name !in previous) add(name to PackageManager.COMPONENT_ENABLED_STATE_ENABLED)
            for (old in previous) if (old != name) add(old to PackageManager.COMPONENT_ENABLED_STATE_DISABLED)
        }
        if (changes.isEmpty()) return
        fun alias(id: String) = ComponentName(context, "${context.packageName}.${id}Launcher")
        if (Build.VERSION.SDK_INT >= 33) {
            pm.setComponentEnabledSettings(changes.map { (id, state) ->
                PackageManager.ComponentEnabledSetting(alias(id), state, PackageManager.DONT_KILL_APP)
            })
        } else {
            // Enable the destination first so an interrupted switch stays launchable.
            for ((id, state) in changes) {
                pm.setComponentEnabledSetting(alias(id), state, PackageManager.DONT_KILL_APP)
            }
        }
    }

    override fun definition() = ModuleDefinition {
        Name("TucanoLauncherIcon")
        Function("current") { active(requireNotNull(appContext.reactContext)).firstOrNull() ?: "Original" }
        AsyncFunction("select") { name: String -> select(requireNotNull(appContext.reactContext), name) }
    }
}
