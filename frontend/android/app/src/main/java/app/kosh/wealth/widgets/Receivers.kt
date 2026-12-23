package app.kosh.wealth.widgets

import android.content.Context
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver

/** Android calls these when a widget is put on the home screen, resized or taken away. */
sealed class Receiver(override val glanceAppWidget: GlanceAppWidget) : GlanceAppWidgetReceiver() {
    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        RefreshWork.start(context)
        RefreshWork.now(context)
    }
}

class QuickAddReceiver : Receiver(QuickAdd())

class TodaySpendingReceiver : Receiver(TodaySpending())

class MyViewReceiver : Receiver(MyView()) {
    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        super.onDeleted(context, appWidgetIds)
        Home.of(context).forget(appWidgetIds.asIterable())
    }
}
