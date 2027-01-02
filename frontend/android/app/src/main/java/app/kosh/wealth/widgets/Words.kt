package app.kosh.wealth.widgets

import java.math.BigDecimal
import java.math.RoundingMode
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Amounts and dates in the words of the website (src/lib/format.ts). */

private val ENGLISH: Locale = Locale.forLanguageTag("en-IN")
private val DAY = DateTimeFormatter.ofPattern("d MMM", ENGLISH)

/** ₹1,23,456: the last three digits, then groups of two. */
fun rupees(amount: BigDecimal): String {
    val whole = amount.setScale(0, RoundingMode.HALF_UP)
    val digits = whole.abs().toPlainString()
    val rest = digits.dropLast(3).reversed().chunked(2).joinToString(",").reversed()
    val grouped = if (rest.isEmpty()) digits else "$rest,${digits.takeLast(3)}"
    return (if (whole.signum() < 0) "−₹" else "₹") + grouped
}

/** ₹45,000, ₹1.2L or ₹3.4Cr, where a longer amount doesn't fit. */
fun shortRupees(amount: BigDecimal): String {
    val size = amount.abs()
    val (scale, suffix) = when {
        size >= BigDecimal(10_000_000) -> 10_000_000 to "Cr"
        size >= BigDecimal(100_000) -> 100_000 to "L"
        else -> return rupees(amount)
    }
    val short = size.divide(BigDecimal(scale), 2, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString()
    return "${if (amount.signum() < 0) "−" else ""}₹$short$suffix"
}

fun nearDay(day: LocalDate, today: LocalDate): String = when (day.toEpochDay() - today.toEpochDay()) {
    -1L -> "Yesterday"
    0L -> "Today"
    1L -> "Tomorrow"
    in 2L..4L -> "In ${day.toEpochDay() - today.toEpochDay()} days"
    else -> DAY.format(day)
}

/** Today's spending next to a usual day, in words because colour alone says nothing. */
fun comparison(figures: Figures): String {
    val average = figures.average ?: return "No daily average yet"
    val difference = figures.today.subtract(average).setScale(0, RoundingMode.HALF_UP)
    return when (difference.signum()) {
        0 -> "As much as usual"
        1 -> "${shortRupees(difference)} above average"
        else -> "${shortRupees(difference.abs())} below average"
    }
}
