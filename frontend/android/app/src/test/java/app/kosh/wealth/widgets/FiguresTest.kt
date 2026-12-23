package app.kosh.wealth.widgets

import java.math.BigDecimal
import java.time.Instant
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

private const val ANSWER = """{
  "day": "2026-12-23", "today": "760.50", "daily_average": "500.00", "month": "9400.00",
  "by_category": [{"name": "Food", "amount": "600.50", "share": 0.79}, {"name": "Transport", "amount": "160.00", "share": 0.21}],
  "last_expenses": [{"name": "Swiggy", "amount": "600.50", "on": "2026-12-23"}],
  "two_weeks": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 760.5],
  "accounts": [{"id": "acc_a", "name": "HDFC", "balance": "52000.00"}, {"id": "acc_b", "name": "SBI", "balance": "-2000.00"}],
  "wealth": "1250000.00", "portfolio": "900000.00", "portfolio_gain": "-45000.00",
  "next_payment": {"name": "Car loan", "amount": "12000.00", "on": "2026-12-24", "is_estimate": false}, "next_sip": null
}"""

private val AT: Instant = Instant.parse("2026-12-23T09:00:00Z")

fun figures(today: String = "760.50", average: String? = "500.00"): Figures =
    Figures.read(ANSWER, AT).copy(today = BigDecimal(today), average = average?.let(::BigDecimal))

class FiguresTest {
    @Test
    fun `the server's answer is read`() {
        val read = figures()
        assertEquals(BigDecimal("760.50"), read.today)
        assertEquals("Food", read.categories.first().name)
        assertEquals(LocalDate.of(2026, 12, 23), read.expenses.single().on)
        assertEquals(BigDecimal("-2000.00"), read.accounts.last().amount)
        assertNull(read.sip)
    }

    @Test
    fun `after midnight nothing is spent yet`() {
        val next = figures().on(LocalDate.of(2026, 12, 24))
        assertEquals(BigDecimal.ZERO, next.today)
        assertEquals(BigDecimal("9400.00"), next.month)
        assertEquals(emptyList<Part>(), next.categories)
        assertEquals(listOf(760.5f, 0f), next.twoWeeks.takeLast(2))
        assertEquals(14, next.twoWeeks.size)
    }

    @Test
    fun `a new month starts at zero, and a phone unused for weeks shows an empty graph`() {
        val later = figures().on(LocalDate.of(2027, 1, 20))
        assertEquals(BigDecimal.ZERO, later.month)
        assertEquals(List(14) { 0f }, later.twoWeeks)
    }

    @Test
    fun `a phone with yesterday's date keeps the figures`() {
        assertEquals(figures(), figures().on(LocalDate.of(2026, 12, 22)))
    }
}
