package app.kosh.wealth.widgets

import java.math.BigDecimal
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import org.json.JSONArray
import org.json.JSONObject

/** The server's days begin at midnight in India, so those of the widgets do too. */
val INDIA: ZoneId = ZoneId.of("Asia/Kolkata")

data class Expense(val name: String, val amount: BigDecimal, val on: LocalDate)

data class Part(val name: String, val amount: BigDecimal, val share: Float)

data class Balance(val id: String, val name: String, val amount: BigDecimal)

data class Payment(val name: String, val amount: BigDecimal, val on: LocalDate)

/** What the server said last, and when. Its other half is backend/app/schemas/widgets.py. */
data class Figures(
    val at: Instant,
    val day: LocalDate,
    val today: BigDecimal,
    val average: BigDecimal?,
    val month: BigDecimal,
    val categories: List<Part>,
    val expenses: List<Expense>,
    val twoWeeks: List<Float>,
    val accounts: List<Balance>,
    val wealth: BigDecimal,
    val portfolio: BigDecimal,
    val gain: BigDecimal,
    val payment: Payment?,
    val sip: Payment?,
) {
    /** The same figures on a later day: nothing is spent yet, and a new month starts at zero. */
    fun on(date: LocalDate): Figures {
        if (!date.isAfter(day)) return this
        val passed = date.toEpochDay() - day.toEpochDay()
        val days = minOf(passed, twoWeeks.size.toLong()).toInt()
        return copy(
            day = date,
            today = BigDecimal.ZERO,
            month = if (date.year == day.year && date.month == day.month) month else BigDecimal.ZERO,
            categories = emptyList(),
            twoWeeks = twoWeeks.drop(days) + List(days) { 0f },
        )
    }

    companion object {
        fun read(json: String, at: Instant): Figures {
            val from = JSONObject(json)
            return Figures(
                at = at,
                day = from.date("day"),
                today = from.amount("today"),
                average = if (from.isNull("daily_average")) null else from.amount("daily_average"),
                month = from.amount("month"),
                categories = from.getJSONArray("by_category").map {
                    Part(it.getString("name"), it.amount("amount"), it.getDouble("share").toFloat())
                },
                expenses = from.getJSONArray("last_expenses").map {
                    Expense(it.getString("name"), it.amount("amount"), it.date("on"))
                },
                twoWeeks = from.getJSONArray("two_weeks").let { days -> List(days.length()) { days.getDouble(it).toFloat() } },
                accounts = from.getJSONArray("accounts").map {
                    Balance(it.getString("id"), it.getString("name"), it.amount("balance"))
                },
                wealth = from.amount("wealth"),
                portfolio = from.amount("portfolio"),
                gain = from.amount("portfolio_gain"),
                payment = from.payment("next_payment"),
                sip = from.payment("next_sip"),
            )
        }

        private fun JSONObject.amount(name: String) = BigDecimal(getString(name))

        private fun JSONObject.date(name: String) = LocalDate.parse(getString(name))

        private fun JSONObject.payment(name: String) =
            optJSONObject(name)?.let { Payment(it.getString("name"), it.amount("amount"), it.date("on")) }

        private fun <T> JSONArray.map(read: (JSONObject) -> T): List<T> = List(length()) { read(getJSONObject(it)) }
    }
}
