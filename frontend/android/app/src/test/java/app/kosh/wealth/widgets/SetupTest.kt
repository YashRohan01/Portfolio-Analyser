package app.kosh.wealth.widgets

import java.math.BigDecimal
import org.junit.Assert.assertEquals
import org.junit.Test

class SetupTest {
    private val figures = figures()

    private fun shown(figure: Figure, vararg accountIds: String) = show(figure, Setup(accountIds = accountIds.toList()), figures)

    @Test
    fun `a setup is read as it was written`() {
        val setup = Setup(listOf(Figure.WEALTH, Figure.NEXT_SIP), listOf("acc_a"), QuickButton.TYPE, hidesAmounts = true)
        assertEquals(setup, Setup.read(setup.write()))
    }

    @Test
    fun `balances add up the chosen accounts, or all of them`() {
        assertEquals(Shown("Balances", BigDecimal("50000.00"), "All accounts"), shown(Figure.BALANCES))
        assertEquals(Shown("Balances", BigDecimal("52000.00"), "HDFC"), shown(Figure.BALANCES, "acc_a"))
        assertEquals(Shown("Balances", BigDecimal("50000.00"), "2 accounts"), shown(Figure.BALANCES, "acc_a", "acc_b"))
    }

    @Test
    fun `a loss is called one`() {
        assertEquals("₹45,000 loss", shown(Figure.PORTFOLIO).detail)
    }

    @Test
    fun `what comes next says when and what for`() {
        assertEquals(Shown("Next to pay", BigDecimal("12000.00"), "Tomorrow, Car loan"), shown(Figure.NEXT_PAYMENT))
        assertEquals(Shown("Next SIP", null, "Nothing planned"), shown(Figure.NEXT_SIP))
    }
}
