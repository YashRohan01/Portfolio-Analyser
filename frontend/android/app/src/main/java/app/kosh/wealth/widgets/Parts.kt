package app.kosh.wealth.widgets

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.annotation.DrawableRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.action.Action
import androidx.glance.action.ActionParameters
import androidx.glance.action.clickable
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ColumnScope
import androidx.glance.layout.Row
import androidx.glance.layout.RowScope
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import app.kosh.wealth.MainActivity
import app.kosh.wealth.R
import app.kosh.wealth.SheetActivity
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** The colours of src/styles.css. */
object Shade {
    val card = ColorProvider(Color(0xFF0D0D0D))
    val raised = ColorProvider(Color(0xFF262626))
    val ink = ColorProvider(Color.White)
    val soft = ColorProvider(Color(0xFFA3A3A3))
    val primary = ColorProvider(Color(0xFF00C278))
    val onPrimary = ColorProvider(Color.Black)
}

/** The rounded card around everything. A touch that hits no button opens Kosh. */
@Composable
fun Card(content: @Composable ColumnScope.() -> Unit) {
    Column(
        GlanceModifier.fillMaxSize()
            .appWidgetBackground()
            .background(Shade.card)
            .cornerRadius(24.dp)
            .clickable(openApp(LocalContext.current))
            .padding(14.dp),
    ) { content() }
}

/** The card once there are figures, or what is missing. */
@Composable
fun FiguresCard(state: HomeState, content: @Composable (Figures) -> Unit) = Card {
    val figures = state.figures
    when {
        !state.isLoggedIn -> Notice("Log in to Kosh", "Touch to open it")
        figures == null -> Column(GlanceModifier.fillMaxSize().clickable(actionRunCallback<Refresh>())) {
            Notice("No figures yet", "Touch to ask again")
        }
        else -> content(figures.on(state.today))
    }
}

@Composable
private fun Notice(title: String, hint: String) {
    Words(title, 16.sp, bold = true, lines = 2)
    Words(hint, color = Shade.soft, lines = 2)
}

@Composable
fun Words(
    text: String,
    size: TextUnit = 14.sp,
    color: ColorProvider = Shade.ink,
    bold: Boolean = false,
    lines: Int = 1,
    modifier: GlanceModifier = GlanceModifier,
) = Text(
    text,
    modifier,
    TextStyle(color = color, fontSize = size, fontWeight = if (bold) FontWeight.Bold else FontWeight.Medium),
    maxLines = lines,
)

/** What the widget is about, and a button that asks for new figures. The small size has it at the bottom instead. */
@Composable
fun Heading(title: String, figures: Figures, hasRefresh: Boolean, more: @Composable RowScope.() -> Unit = {}) {
    Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(GlanceModifier.defaultWeight()) {
            Words(title, color = Shade.soft)
            staleness(figures.at)?.let { Words(it, color = Shade.soft) }
        }
        more()
        if (hasRefresh) RefreshButton()
    }
}

@Composable
private fun RefreshButton() = IconButton(R.drawable.refresh, "Get new figures", actionRunCallback<Refresh>(), 40.dp)

/** The rest of a small widget, with the button in its corner. */
@Composable
fun BottomRefresh() = Box(GlanceModifier.fillMaxSize(), contentAlignment = Alignment.BottomEnd) { RefreshButton() }

private val CLOCK = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT)
private val FRESH_FOR = Duration.ofMinutes(100) // they are renewed about every hour

/** When the figures are from, once they are old enough to matter. */
private fun staleness(at: Instant): String? {
    val age = Duration.between(at, Instant.now())
    val then = at.atZone(ZoneId.systemDefault())
    return when {
        age < FRESH_FOR -> null
        then.toLocalDate() == LocalDate.now() -> "From ${CLOCK.format(then)}"
        else -> "From ${nearDay(then.toLocalDate(), LocalDate.now())}"
    }
}

@Composable
fun IconButton(
    @DrawableRes icon: Int,
    says: String,
    action: Action,
    size: Dp,
    color: ColorProvider = Shade.raised,
    ink: ColorProvider = Shade.ink,
) = Box(
    GlanceModifier.size(size).cornerRadius(size / 2).background(color).clickable(action)
        .semantics { contentDescription = says },
    contentAlignment = Alignment.Center,
) {
    Image(ImageProvider(icon), contentDescription = null, GlanceModifier.size(size * 0.5f), colorFilter = ColorFilter.tint(ink))
}

@Composable
fun MicButton(size: Dp) = IconButton(
    R.drawable.mic,
    "Speak a transaction",
    openSheet(LocalContext.current, "EXPENSE", speak = true),
    size,
    Shade.primary,
    Shade.onPrimary,
)

fun openApp(context: Context): Action =
    actionStartActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

/** The address makes each button's intent its own. Android would mix them up otherwise. */
fun openSheet(context: Context, kind: String, speak: Boolean): Action {
    val address = Uri.parse("kosh:/quick-add?kind=$kind${if (speak) "&speak" else ""}")
    return actionStartActivity(
        Intent(Intent.ACTION_VIEW, address, context, SheetActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    )
}

class Refresh : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) =
        RefreshWork.now(context)
}
