package app.kosh.wealth

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Rect
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.compose
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.WorkQuery
import app.kosh.wealth.widgets.Figure
import app.kosh.wealth.widgets.Home
import app.kosh.wealth.widgets.INDIA
import app.kosh.wealth.widgets.MyView
import app.kosh.wealth.widgets.MyViewReceiver
import app.kosh.wealth.widgets.QuickAdd
import app.kosh.wealth.widgets.QuickButton
import app.kosh.wealth.widgets.Setup
import app.kosh.wealth.widgets.TodaySpending
import java.io.File
import java.time.Instant
import java.time.LocalDate
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** Draws every widget as the home screen does, at the sizes that phones give 2×2, 4×2 and 4×4 cells. */
@RunWith(AndroidJUnit4::class)
class WidgetSizesTest {
    private val context: Context = InstrumentationRegistry.getInstrumentation().targetContext
    private val pictures = File(context.getExternalFilesDir(null), "widgets").apply { mkdirs() }
    private val sizes = mapOf(
        "2x2" to DpSize(130.dp, 175.dp),
        "4x2" to DpSize(280.dp, 175.dp),
        "4x4" to DpSize(280.dp, 370.dp),
        "4x4 on a tall phone" to DpSize(330.dp, 440.dp),
    )

    private val homeScreen = HomeScreen(context)

    @Before
    fun logIn() {
        Session.of(context).keep("access", "refresh")
        val today = LocalDate.now(INDIA)
        Vault(context).write("figures", ANSWER.replace("TODAY", "$today").replace("TOMORROW", "${today.plusDays(1)}"))
        Vault(context).write("figures_at", Instant.now().toString())
        runBlocking { Home.of(context).redraw() }
    }

    @After
    fun logOut() {
        homeScreen.clear()
        Session.of(context).end()
    }

    @Test
    fun quickAdd() = check("quick-add", QuickAdd(), "2x2", "4x2")

    @Test
    fun todaySpending() = check("today", TodaySpending(), "2x2", "4x2", "4x4")

    @Test
    fun myView() = check("my-view", MyView(), "2x2", "4x2", "4x4")

    /** With as many figures as there can be, and beside another widget with a setup of its own. */
    @Test
    fun myViewsWithTheirOwnSetup() {
        val full = Setup(Figure.entries.take(6))
        val hidden = Setup(listOf(Figure.TODAY, Figure.WEALTH), button = QuickButton.TYPE, hidesAmounts = true)
        val (first, second) = List(2) { homeScreen.place(MyViewReceiver::class.java) }
        waitForTheFirstRefresh()
        logIn() // a backend that answers has refused the made-up login
        runBlocking {
            Home.of(context).save(first, full)
            Home.of(context).save(second, hidden)
        }
        check("my-view-full", MyView(), "4x2", "4x4", "4x4 on a tall phone", id = first)
        for (cell in listOf("2x2", "4x2", "4x4")) {
            val view = draw(MyView(), sizes.getValue(cell), second)
            save(view, "my-view-hidden-$cell")
            assertTrue("no amount shows in $cell", texts(view).none { it.text.contains(Regex("₹ ?[0-9]")) })
            assertEquals("cut off in $cell", emptyList<String>(), cutOff(view))
        }
    }

    @Test
    fun askToLogInWithoutALogin() {
        Session.of(context).end()
        runBlocking { Home.of(context).redraw() }
        for (widget in listOf(TodaySpending(), MyView())) {
            val view = draw(widget, sizes.getValue("2x2"))
            assertEquals(listOf("Log in to Kosh", "Touch to open it"), texts(view).map { it.text.toString() })
            assertEquals(emptyList<String>(), cutOff(view))
        }
    }

    private fun check(name: String, widget: GlanceAppWidget, vararg cells: String, id: Int? = null) {
        for (cell in cells) {
            val view = draw(widget, sizes.getValue(cell), id)
            save(view, "$name-$cell")
            assertTrue("$name $cell shows today's total", texts(view).any { it.text.contains("₹760") })
            assertEquals("cut off in $name $cell", emptyList<String>(), cutOff(view))
        }
    }

    /** What a launcher does when a widget is dropped on the home screen. Returns its number. */
    /** The first widget asks for figures at once, and every hour from then on. */
    private fun waitForTheFirstRefresh() {
        val work = WorkManager.getInstance(context)
        val end = System.currentTimeMillis() + 60_000
        do {
            assertTrue("the widgets were not refreshed", System.currentTimeMillis() < end)
            Thread.sleep(200)
            val soon = System.currentTimeMillis() + 60_000
            val known = work.getWorkInfos(WorkQuery.fromUniqueWorkNames("widgets now", "widgets hourly")).get()
        } while (known.size < 2 || known.any { !it.state.isFinished && (it.state == WorkInfo.State.RUNNING || it.nextScheduleTimeMillis < soon) })
    }

    private fun draw(widget: GlanceAppWidget, size: DpSize, id: Int? = null): View {
        val remote = runBlocking {
            if (id == null) widget.compose(context, size = size)
            else widget.compose(context, GlanceAppWidgetManager(context).getGlanceIdBy(id), size = size)
        }
        val density = context.resources.displayMetrics.density
        val width = (size.width.value * density).toInt()
        val height = (size.height.value * density).toInt()
        val parent = FrameLayout(context)
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            parent.addView(remote.apply(context, parent), ViewGroup.LayoutParams(width, height))
            parent.measure(exactly(width), exactly(height))
            parent.layout(0, 0, width, height)
        }
        return parent
    }

    private fun exactly(size: Int) = View.MeasureSpec.makeMeasureSpec(size, View.MeasureSpec.EXACTLY)

    private fun texts(view: View): List<TextView> = when {
        view.visibility != View.VISIBLE -> emptyList()
        view is TextView -> listOf(view)
        view is ViewGroup -> (0 until view.childCount).flatMap { texts(view.getChildAt(it)) }
        else -> emptyList()
    }

    /** The words that don't fit in the height they have. A long name may end in three dots. */
    private fun cutOff(view: View): List<String> = texts(view).filter { text ->
        val seen = Rect(0, 0, text.width, text.height)
        (view as ViewGroup).offsetDescendantRectToMyCoords(text, seen)
        text.layout.height > text.height || seen.bottom > view.height
    }.map { it.text.toString() }

    private fun save(view: View, name: String) {
        val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        InstrumentationRegistry.getInstrumentation().runOnMainSync { view.draw(Canvas(picture)) }
        File(pictures, "$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private companion object {
        const val ANSWER = """{
          "day": "TODAY", "today": "760.00", "daily_average": "500.00", "month": "19400.00",
          "by_category": [{"name": "Food", "amount": "520.00", "share": 0.68}, {"name": "Transport", "amount": "160.00", "share": 0.21},
            {"name": "Children and family", "amount": "80.00", "share": 0.11}],
          "last_expenses": [{"name": "Swiggy", "amount": "520.00", "on": "TODAY"}, {"name": "Uber", "amount": "160.00", "on": "TODAY"},
            {"name": "Corner shop of the family", "amount": "80.00", "on": "TODAY"}],
          "two_weeks": [320, 910, 0, 450, 1200, 640, 80, 500, 720, 0, 380, 1450, 260, 760],
          "accounts": [{"id": "a", "name": "HDFC Salary", "balance": "152000.00"}, {"id": "b", "name": "Axis Card", "balance": "-2000.00"}],
          "wealth": "1250000.00", "portfolio": "900000.00", "portfolio_gain": "45000.00",
          "next_payment": {"name": "Car loan", "amount": "12000.00", "on": "TOMORROW", "is_estimate": false}, "next_sip": null
        }"""
    }
}
