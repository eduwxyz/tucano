package sh.tucano.pin

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import java.util.Calendar
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Only launcher aliases change. Links and notifications still target MainActivity. */
class LauncherIconModule : Module() {
    private val variants = setOf("Original", "Christmas", "Rose", "Winter", "Pixel", "Headphones", "Heart", "Party", "Ninja", "Crown", "Wizard")

    private val studio = Regex("Tuca[0-8]{3}")
    private fun valid(name: String) = name in variants || studio.matches(name)

    private fun active(context: Context): List<String> {
        val query = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(context.packageName)
        return context.packageManager.queryIntentActivities(query, 0).mapNotNull {
            val name = it.activityInfo.name
            if (!name.startsWith(context.packageName + ".") || !name.endsWith("Launcher")) return@mapNotNull null
            name.removePrefix(context.packageName + ".").removeSuffix("Launcher").takeIf { valid(it) }
        }.distinct()
    }

    @Synchronized
    private fun select(context: Context, name: String) {
        require(valid(name))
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

    private fun prefs(context: Context) = context.getSharedPreferences("launcher", Context.MODE_PRIVATE)

    private fun festive(base: String): String {
        val today = Calendar.getInstance()
        val month = today.get(Calendar.MONTH) + 1
        val day = today.get(Calendar.DAY_OF_MONTH)
        val style = when {
            month == 12 && day == 31 || month == 1 && day == 1 -> 5
            month == 1 && day == 6 -> 7
            month == 6 && day == 12 -> 4
            month == 10 && day == 31 -> 8
            month == 12 || month == 1 && day <= 5 -> 1
            else -> return base
        }
        return "Tuca" + style + base.takeLast(2)
    }

    @Synchronized
    private fun apply(context: Context, name: String, automatic: Boolean) {
        require(!automatic || studio.matches(name))
        select(context, if (automatic) festive(name) else name)
        prefs(context).edit().putString("seasonalBase", if (automatic) name else null).apply()
    }

    @Synchronized
    private fun refresh(context: Context) {
        val base = prefs(context).getString("seasonalBase", null) ?: return
        if (studio.matches(base)) select(context, festive(base))
    }

    override fun definition() = ModuleDefinition {
        Name("TucanoLauncherIcon")
        Function("current") { active(requireNotNull(appContext.reactContext)).firstOrNull() ?: "Original" }
        Function("seasonalBase") { prefs(requireNotNull(appContext.reactContext)).getString("seasonalBase", null) }
        AsyncFunction("select") { name: String -> apply(requireNotNull(appContext.reactContext), name, false) }
        AsyncFunction("schedule") { name: String -> apply(requireNotNull(appContext.reactContext), name, true) }
        OnActivityEntersForeground {
            // A launcher failure must never prevent opening the app. Retry on the next resume.
            appContext.reactContext?.let { context -> runCatching { refresh(context) } }
        }
    }
}
