package app.kosh.wealth.widgets

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.LocalSize
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.LinearProgressIndicator
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.provideContent
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.width

/** What was spent today. Wide adds the last expenses, large also what today's money went to. */
class TodaySpending : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(SMALL, WIDE, LARGE))

    override suspend fun provideGlance(context: Context, id: GlanceId) = provideContent {
        val state by Home.of(context).state.collectAsState()
        FiguresCard(state) { figures ->
            val size = LocalSize.current
            val isSmall = size.width < WIDE.width
            Heading("Spent today", figures, hasRefresh = !isSmall)
            when {
                isSmall -> {
                    Total(figures)
                    BottomRefresh()
                }
                size.height < LARGE.height -> Row(GlanceModifier.fillMaxWidth()) {
                    Column(GlanceModifier.defaultWeight()) { Total(figures) }
                    Spacer(GlanceModifier.width(12.dp))
                    Column(GlanceModifier.defaultWeight()) { Expenses(figures) }
                }
                else -> {
                    // Columns within the column: Glance shows ten things in each and drops the rest
                    Column { Total(figures) }
                    Spacer(GlanceModifier.height(14.dp))
                    Column { Categories(figures) }
                    Spacer(GlanceModifier.height(14.dp))
                    Words("Last expenses", color = Shade.soft)
                    Column { Expenses(figures) }
                }
            }
        }
    }

    @Composable
    private fun Total(figures: Figures) {
        Words(shortRupees(figures.today), 26.sp, bold = true)
        Words(comparison(figures), color = Shade.soft, lines = 2)
    }

    @Composable
    private fun Expenses(figures: Figures) {
        if (figures.expenses.isEmpty()) Words("Nothing added yet", color = Shade.soft, lines = 2)
        for (expense in figures.expenses) {
            Row(GlanceModifier.fillMaxWidth()) {
                Words(expense.name, modifier = GlanceModifier.defaultWeight())
                Spacer(GlanceModifier.width(8.dp))
                Words(shortRupees(expense.amount), bold = true)
            }
            Spacer(GlanceModifier.height(4.dp))
        }
    }

    @Composable
    private fun Categories(figures: Figures) {
        if (figures.categories.isEmpty()) Words("Nothing spent today", color = Shade.soft)
        for (part in figures.categories.take(MOST_CATEGORIES)) {
            Row(GlanceModifier.fillMaxWidth()) {
                Words(part.name, modifier = GlanceModifier.defaultWeight())
                Spacer(GlanceModifier.width(8.dp))
                Words(shortRupees(part.amount), bold = true)
            }
            LinearProgressIndicator(
                part.share,
                GlanceModifier.fillMaxWidth().height(6.dp),
                color = Shade.primary,
                backgroundColor = Shade.raised,
            )
            Spacer(GlanceModifier.height(6.dp))
        }
    }

    private companion object {
        const val MOST_CATEGORIES = 3
    }
}
