package sh.tucano.android.ui

import java.text.DateFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Date
import java.util.Locale

/** Time, the way a person says it: "agora", "há 5 min", "ontem", "12 de out". */
object When {
    private fun day(ms: Double): LocalDate = Instant.ofEpochMilli(ms.toLong()).atZone(ZoneId.systemDefault()).toLocalDate()
    private fun time(ms: Double): String = DateFormat.getTimeInstance(DateFormat.SHORT, Locale.getDefault()).format(Date(ms.toLong()))

    fun ago(ms: Double): String {
        val s = (System.currentTimeMillis() - ms) / 1000
        if (s < 60) return t("agora")
        if (s < 3600) return t("há %lld min", (s / 60).toLong())
        val d = day(ms)
        val today = LocalDate.now()
        if (d == today) return time(ms)
        if (d == today.minusDays(1)) return t("ontem")
        val pattern = if (L10n.isEnglish) "MMM d" else "d 'de' MMM"
        return d.format(DateTimeFormatter.ofPattern(pattern, Locale.getDefault()))
    }

    fun ahead(ms: Double): String {
        val d = day(ms)
        val today = LocalDate.now()
        if (d == today) return t("hoje, %@", time(ms))
        if (d == today.plusDays(1)) return t("amanhã, %@", time(ms))
        val zdt = Instant.ofEpochMilli(ms.toLong()).atZone(ZoneId.systemDefault())
        return DateTimeFormatter.ofPattern("EEEE", Locale.getDefault()).format(zdt) + " " + time(ms)
    }

    fun duration(ms: Double): String {
        val s = (ms / 1000).toInt()
        return if (s < 60) "${maxOf(s, 1)} s" else "${s / 60} min ${s % 60} s"
    }

    fun date(ms: Double): String = DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(Locale.getDefault()).format(day(ms))
}
