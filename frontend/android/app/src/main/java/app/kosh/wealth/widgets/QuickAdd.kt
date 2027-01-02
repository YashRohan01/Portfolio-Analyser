package app.kosh.wealth.widgets

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ColumnScope
import androidx.glance.layout.Row
import androidx.glance.layout.RowScope
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.width
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics

val SMALL = DpSize(110.dp, 110.dp)
val WIDE = DpSize(250.dp, 110.dp)
val LARGE = DpSize(250.dp, 340.dp)
val TALL = DpSize(250.dp, 430.dp)

/** Adds a transaction from the home screen. Small: one large microphone. Wide: also a form for each kind. Spoken words say themselves which kind it is. */
class QuickAdd : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(SMALL, WIDE))

    override suspend fun provideGlance(context: Context, id: GlanceId) = provideContent {
        val state by Home.of(context).state.collectAsState()
        Card { if (LocalSize.current.width < WIDE.width) Small(state) else Wide(state) }
    }

    @Composable
    private fun Small(state: HomeState) {
        Total(state)
        Box(GlanceModifier.fillMaxSize(), contentAlignment = Alignment.BottomEnd) { MicButton(64.dp) }
    }

    @Composable
    private fun ColumnScope.Wide(state: HomeState) {
        Row(GlanceModifier.fillMaxWidth()) {
            Column(GlanceModifier.defaultWeight()) { Total(state) }
            MicButton(64.dp)
        }
        Spacer(GlanceModifier.defaultWeight())
        Row(GlanceModifier.fillMaxWidth()) {
            Type("EXPENSE", "Expense")
            Spacer(GlanceModifier.width(8.dp))
            Type("INCOME", "Income")
            Spacer(GlanceModifier.width(8.dp))
            Type("TRANSFER", "Transfer")
        }
    }

    @Composable
    private fun RowScope.Type(kind: String, name: String) {
        Box(
            GlanceModifier.defaultWeight().height(48.dp).cornerRadius(14.dp).background(Shade.raised)
                .clickable(openSheet(LocalContext.current, kind, speak = false))
                .semantics { contentDescription = "Type: $name" },
            contentAlignment = Alignment.Center,
        ) { Words(name) }
    }

    @Composable
    private fun Total(state: HomeState) {
        val figures = state.figures?.takeIf { state.isLoggedIn }?.on(state.today)
        Words("Spent today", color = Shade.soft)
        Words(figures?.let { shortRupees(it.today) } ?: "–", 22.sp, bold = true)
    }
}
