package app.kosh.wealth

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import app.kosh.wealth.widgets.MyViewReceiver
import com.getcapacitor.BridgeActivity
import com.getcapacitor.CapConfig
import org.json.JSONObject

/** One page of the packed website in a window of its own. */
abstract class PageActivity : BridgeActivity() {
    /** The address of the page, and the colour behind it. */
    protected abstract fun page(): String
    protected open val background = "#000000"

    override fun onCreate(savedInstanceState: Bundle?) {
        val dark = JSONObject().put("style", "DARK").put("initialViewportFitValueHint", "cover")
        config = CapConfig.Builder(this)
            .setStartPath(page())
            .setBackgroundColor(background)
            .setPluginsConfiguration(JSONObject().put("SystemBars", dark))
            .create()
        registerPlugin(KoshPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}

/** Adds a transaction over the home screen, spoken or typed. Which one is in the address of the intent. */
class SheetActivity : PageActivity() {
    override val background = "#00000000"

    override fun page() = "/quick-add?${intent.data?.encodedQuery.orEmpty()}"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT)) // Capacitor's own theme has a black one
    }

    /** Another button was pressed while this was still open. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.data == this.intent.data) return
        setIntent(intent)
        recreate()
    }
}

/** What "My view" shows. Android waits for the result before it keeps the new widget. */
class WidgetSetupActivity : PageActivity() {
    var widget = AppWidgetManager.INVALID_APPWIDGET_ID
        private set

    override fun page() = "/widget-setup"

    override fun onCreate(savedInstanceState: Bundle?) {
        widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget)
        setResult(Activity.RESULT_CANCELED, answer())
        super.onCreate(savedInstanceState)
        if (!isOurs()) finish()
    }

    /** Any app can open this page. It is only there for a widget that Android made for Kosh. */
    private fun isOurs() =
        AppWidgetManager.getInstance(this).getAppWidgetInfo(widget)?.provider == ComponentName(this, MyViewReceiver::class.java)

    fun done() {
        setResult(Activity.RESULT_OK, answer())
        finish()
    }

    private fun answer() = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget)
}
