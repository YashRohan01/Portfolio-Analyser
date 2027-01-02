package app.kosh.wealth.widgets

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Build
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.provideContent
import androidx.glance.layout.Column
import androidx.glance.layout.ContentScale
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.width
import app.kosh.wealth.R
import app.kosh.wealth.WidgetSetupActivity

/** The figures that the user chose for this very widget. Several can stand side by side, each with its own. */
class MyView : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(SMALL, WIDE, LARGE, TALL))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val widget = GlanceAppWidgetManager(context).getAppWidgetId(id)
        provideContent {
            val state by Home.of(context).state.collectAsState()
            val setup = state.setups[widget] ?: Setup()
            FiguresCard(state) { figures ->
                val isHidden = setup.hidesAmounts && widget !in state.revealed
                val reveal = if (isHidden) actionRunCallback<Reveal>(actionParametersOf(WIDGET to widget)) else null
                View(setup, figures, widget, reveal)
            }
        }
    }

    @Composable
    private fun View(setup: Setup, figures: Figures, widget: Int, reveal: Action?) {
        val size = LocalSize.current
        val isWide = size.width >= WIDE.width
        val isLarge = isWide && size.height >= LARGE.height
        val shown = setup.figures.map { show(it, setup, figures) }
        Heading(if (isWide) "Kosh" else shown.first().label, figures, hasRefresh = isWide) {
            if (isWide || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) Tools(setup, widget, isWide)
        }
        if (isWide) Spacer(GlanceModifier.height(8.dp))
        when {
            isLarge -> {
                for (pair in shown.chunked(2)) {
                    Line(pair, 2, 20.sp, reveal)
                    Spacer(GlanceModifier.height(10.dp))
                }
                val hasRoom = shown.size <= 4 || size.height >= TALL.height
                if (reveal == null && hasRoom) Column { Graph(figures.twoWeeks) }
            }
            isWide -> Line(shown.take(3), minOf(shown.size, 3), 18.sp, reveal)
            else -> {
                Shown(shown.first(), 26.sp, hasLabel = false, reveal = reveal)
                BottomRefresh()
            }
        }
    }

    @Composable
    private fun Tools(setup: Setup, widget: Int, isWide: Boolean) {
        Row {
            if (isWide && setup.button == QuickButton.SPEAK) MicButton(40.dp)
            if (isWide && setup.button == QuickButton.TYPE) {
                val type = openSheet(LocalContext.current, "EXPENSE", speak = false)
                IconButton(R.drawable.plus, "Type an expense", type, 40.dp, Shade.primary, Shade.onPrimary)
            }
            Spacer(GlanceModifier.width(8.dp))
            // Later Android versions offer this themselves when the widget is touched and held
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                IconButton(R.drawable.gear, "Set up this widget", setUp(LocalContext.current, widget), 40.dp)
                Spacer(GlanceModifier.width(8.dp))
            }
        }
    }

    @Composable
    private fun Line(items: List<Shown>, columns: Int, size: TextUnit, reveal: Action?) {
        Row(GlanceModifier.fillMaxWidth()) {
            for (index in 0 until columns) {
                if (index > 0) Spacer(GlanceModifier.width(10.dp))
                Column(GlanceModifier.defaultWeight()) {
                    items.getOrNull(index)?.let { Shown(it, size, hasLabel = true, reveal = reveal) }
                }
            }
        }
    }

    @Composable
    private fun Shown(shown: Shown, size: TextUnit, hasLabel: Boolean, reveal: Action?) {
        Column(if (reveal != null) GlanceModifier.fillMaxWidth().clickable(reveal) else GlanceModifier.fillMaxWidth()) {
            if (hasLabel) Words(shown.label, color = Shade.soft)
            when {
                reveal != null -> Words("₹ ••••", size, bold = true)
                shown.amount != null -> Words(shortRupees(shown.amount), size, bold = true)
            }
            val detail = if (reveal != null) "Touch to show" else shown.detail
            detail?.let { Words(it, color = Shade.soft, lines = 2) }
        }
    }

    @Composable
    private fun Graph(days: List<Float>) {
        Words("Spending, last two weeks", color = Shade.soft)
        Spacer(GlanceModifier.height(6.dp))
        Image(
            ImageProvider(bars(days)),
            contentDescription = "Spending of the last ${days.size} days",
            GlanceModifier.fillMaxWidth().height(64.dp),
            contentScale = ContentScale.FillBounds,
        )
    }

    /** One bar for each day, today's in green. Widgets can't draw, so it is a picture. */
    private fun bars(days: List<Float>): Bitmap {
        val picture = Bitmap.createBitmap(GRAPH_WIDTH, GRAPH_HEIGHT, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(picture)
        val step = GRAPH_WIDTH / days.size.toFloat()
        val top = days.max().coerceAtLeast(1f)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        days.forEachIndexed { index, amount ->
            val height = (amount / top * GRAPH_HEIGHT).coerceAtLeast(6f) // a day without spending is a low line
            paint.color = if (index == days.lastIndex) Color.rgb(0, 194, 120) else Color.rgb(115, 115, 115)
            canvas.drawRoundRect(index * step + 4, GRAPH_HEIGHT - height, (index + 1) * step - 4, GRAPH_HEIGHT.toFloat(), 8f, 8f, paint)
        }
        return picture
    }

    companion object {
        val WIDGET = ActionParameters.Key<Int>("widget")
        private const val GRAPH_WIDTH = 840
        private const val GRAPH_HEIGHT = 192

        private fun setUp(context: Context, widget: Int): Action = actionStartActivity(
            Intent(context, WidgetSetupActivity::class.java)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget)
                .setAction("set up $widget") // each widget's own intent
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }
}

/** Shows hidden amounts for a while. */
class Reveal : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val widget = parameters[MyView.WIDGET] ?: return
        val home = Home.of(context)
        home.reveal(widget)
        home.redraw()
        HideWork.soon(context, widget)
    }
}
