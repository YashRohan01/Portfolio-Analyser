package app.kosh.wealth.widgets

import java.math.BigDecimal
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Test

class WordsTest {
    @Test
    fun `amounts are grouped the Indian way`() {
        assertEquals("₹0", rupees(BigDecimal.ZERO))
        assertEquals("₹999", rupees(BigDecimal("999.49")))
        assertEquals("₹1,000", rupees(BigDecimal("999.50")))
        assertEquals("₹45,000", rupees(BigDecimal("45000")))
        assertEquals("₹1,23,456", rupees(BigDecimal("123456")))
        assertEquals("−₹12,34,56,789", rupees(BigDecimal("-123456789")))
    }

    @Test
    fun `lakhs and crores are shortened, smaller amounts are not`() {
        assertEquals("₹99,999", shortRupees(BigDecimal("99999")))
        assertEquals("₹1.2L", shortRupees(BigDecimal("120000")))
        assertEquals("₹10L", shortRupees(BigDecimal("1000000")))
        assertEquals("−₹3.46Cr", shortRupees(BigDecimal("-34567890")))
    }

    @Test
    fun `days close by are named`() {
        val today = LocalDate.of(2026, 12, 30)
        assertEquals("Yesterday", nearDay(today.minusDays(1), today))
        assertEquals("Today", nearDay(today, today))
        assertEquals("Tomorrow", nearDay(today.plusDays(1), today))
        assertEquals("In 4 days", nearDay(today.plusDays(4), today))
        assertEquals("4 Jan", nearDay(today.plusDays(5), today))
    }

    @Test
    fun `today is compared with a usual day`() {
        assertEquals("₹260 above average", comparison(figures(today = "760", average = "500")))
        assertEquals("₹500 below average", comparison(figures(today = "0", average = "500")))
        assertEquals("As much as usual", comparison(figures(today = "500.30", average = "500")))
        assertEquals("No daily average yet", comparison(figures(today = "500", average = null)))
    }
}
