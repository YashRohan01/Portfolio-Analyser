package app.kosh.wealth.widgets

import android.content.Context
import androidx.glance.appwidget.updateAll
import app.kosh.wealth.Session
import app.kosh.wealth.Vault
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update

/** What the widgets know. They redraw by themselves whenever this changes. */
data class HomeState(
    val isLoggedIn: Boolean,
    val figures: Figures?,
    val today: LocalDate,
    val setups: Map<Int, Setup>,
    /** The widgets whose hidden amounts were tapped a moment ago. */
    val revealed: Set<Int> = emptySet(),
)

/** Keeps the last figures and the setup of each widget on the phone, so that they are there without a connection. */
class Home private constructor(private val context: Context) {
    private val vault = Vault(context) // figures are as private as the login
    private val setups = context.getSharedPreferences("widgets", Context.MODE_PRIVATE)
    private val session = Session.of(context)

    private val changing = MutableStateFlow(
        HomeState(session.isLoggedIn, savedFigures(), today(), savedSetups()),
    )
    val state: StateFlow<HomeState> = changing

    /** Asks the server. False when it can't be reached: the last figures stay. */
    fun refresh(): Boolean {
        val answer = try {
            session.call("/widgets")
        } catch (_: IOException) {
            return false
        }
        if (answer != null && !answer.ok) return false
        vault.write(FIGURES, answer?.text)
        vault.write(AT, answer?.let { Instant.now().toString() })
        return true
    }

    suspend fun redraw() {
        changing.update { it.copy(isLoggedIn = session.isLoggedIn, figures = savedFigures(), today = today()) }
        // The state reaches the widgets that Android has loaded, this the others
        QuickAdd().updateAll(context)
        TodaySpending().updateAll(context)
        MyView().updateAll(context)
    }

    suspend fun save(widget: Int, setup: Setup) {
        setups.edit().putString(widget.toString(), setup.write()).commit()
        changing.update { it.copy(setups = it.setups + (widget to setup)) }
        MyView().updateAll(context)
    }

    fun forget(widgets: Iterable<Int>) {
        setups.edit().apply { widgets.forEach { remove(it.toString()) } }.apply()
        changing.update { it.copy(setups = it.setups - widgets.toSet()) }
    }

    fun reveal(widget: Int) = changing.update { it.copy(revealed = it.revealed + widget) }

    fun hide(widget: Int) = changing.update { it.copy(revealed = it.revealed - widget) }

    private fun today() = LocalDate.now(INDIA)

    private fun savedFigures(): Figures? {
        val text = vault.read(FIGURES) ?: return null
        val at = vault.read(AT) ?: return null
        // After an update of the app, figures in an older form are asked for again
        return runCatching { Figures.read(text, Instant.parse(at)) }.getOrNull()
    }

    private fun savedSetups(): Map<Int, Setup> =
        setups.all.entries.associate { (widget, setup) -> widget.toInt() to Setup.read(setup as String) }

    companion object {
        private const val FIGURES = "figures"
        private const val AT = "figures_at"

        @Volatile
        private var shared: Home? = null

        fun of(context: Context): Home =
            shared ?: synchronized(this) { shared ?: Home(context.applicationContext).also { shared = it } }
    }
}
