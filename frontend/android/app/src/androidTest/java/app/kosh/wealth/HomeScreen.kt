package app.kosh.wealth

import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import androidx.test.platform.app.InstrumentationRegistry
import java.io.FileInputStream
import org.junit.Assert.assertTrue

/** A home screen that only tests see. Kosh doesn't ask the server for figures while no home screen has a widget. */
class HomeScreen(private val context: Context) {
    private val host = AppWidgetHost(context, 1)

    /** The id that Android gives the new widget. */
    fun place(receiver: Class<*>): Int {
        InstrumentationRegistry.getInstrumentation().uiAutomation
            .executeShellCommand("appwidget grantbind --package ${context.packageName} --user 0")
            .use { FileInputStream(it.fileDescriptor).readBytes() } // waits until it is done
        val id = host.allocateAppWidgetId()
        assertTrue(AppWidgetManager.getInstance(context).bindAppWidgetIdIfAllowed(id, ComponentName(context, receiver)))
        return id
    }

    fun clear() = host.deleteHost()
}
