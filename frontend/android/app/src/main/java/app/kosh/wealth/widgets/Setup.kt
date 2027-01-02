package app.kosh.wealth.widgets

import java.math.BigDecimal
import org.json.JSONArray
import org.json.JSONObject

/** Keep these in step with src/app/phone.ts. */
enum class Figure(val label: String) {
    TODAY("Spent today"),
    MONTH("This month"),
    BALANCES("Balances"),
    WEALTH("Wealth"),
    PORTFOLIO("Portfolio"),
    NEXT_PAYMENT("Next to pay"),
    NEXT_SIP("Next SIP"),
}

enum class QuickButton { SPEAK, TYPE, NONE }

/** What one "My view" shows, as the user set it up. */
data class Setup(
    val figures: List<Figure> = listOf(Figure.TODAY, Figure.MONTH, Figure.BALANCES),
    val accountIds: List<String> = emptyList(),
    val button: QuickButton = QuickButton.SPEAK,
    val hidesAmounts: Boolean = false,
) {
    fun write(): String = JSONObject()
        .put("figures", JSONArray(figures.map { it.name }))
        .put("account_ids", JSONArray(accountIds))
        .put("button", button.name)
        .put("hides_amounts", hidesAmounts)
        .toString()

    companion object {
        fun read(json: String): Setup {
            val from = JSONObject(json)
            return Setup(
                from.getJSONArray("figures").strings().map { Figure.valueOf(it) },
                from.getJSONArray("account_ids").strings(),
                QuickButton.valueOf(from.getString("button")),
                from.getBoolean("hides_amounts"),
            )
        }

        private fun JSONArray.strings() = List(length()) { getString(it) }
    }
}

/** One figure in words: its name, the amount, and what belongs to it. */
data class Shown(val label: String, val amount: BigDecimal?, val detail: String?)

fun show(figure: Figure, setup: Setup, figures: Figures): Shown = when (figure) {
    Figure.TODAY -> Shown(figure.label, figures.today, comparison(figures))
    Figure.MONTH -> Shown(figure.label, figures.month, "Spent so far")
    Figure.BALANCES -> {
        val chosen = figures.accounts.filter { setup.accountIds.isEmpty() || it.id in setup.accountIds }
        val what = when {
            setup.accountIds.isEmpty() -> "All accounts"
            chosen.size == 1 -> chosen.single().name
            else -> "${chosen.size} accounts"
        }
        Shown(figure.label, chosen.fold(BigDecimal.ZERO) { sum, account -> sum + account.amount }, what)
    }
    Figure.WEALTH -> Shown(figure.label, figures.wealth, "After debts")
    Figure.PORTFOLIO -> {
        val word = if (figures.gain.signum() < 0) "loss" else "gain"
        Shown(figure.label, figures.portfolio, "${shortRupees(figures.gain.abs())} $word")
    }
    Figure.NEXT_PAYMENT -> coming(figure, figures.payment, figures)
    Figure.NEXT_SIP -> coming(figure, figures.sip, figures)
}

private fun coming(figure: Figure, payment: Payment?, figures: Figures): Shown =
    if (payment == null) Shown(figure.label, null, "Nothing planned")
    else Shown(figure.label, payment.amount, "${nearDay(payment.on, figures.day)}, ${payment.name}")
