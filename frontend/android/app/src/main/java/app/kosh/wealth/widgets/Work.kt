package app.kosh.wealth.widgets

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.time.Duration
import java.time.ZonedDateTime
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Gets new figures and draws the widgets again. Without a connection it still draws: the day may have changed. */
class RefreshWork(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result {
        if (!hasWidgets(applicationContext)) {
            stop(applicationContext)
            return Result.success()
        }
        val home = Home.of(applicationContext)
        withContext(Dispatchers.IO) { home.refresh() }
        home.redraw()
        return Result.success()
    }

    companion object {
        private const val HOURLY = "widgets hourly"
        private const val NOW = "widgets now"
        private const val MIDNIGHT = "widgets midnight"

        fun now(context: Context) {
            val work = OneTimeWorkRequestBuilder<RefreshWork>().build()
            WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, work)
        }

        /** For as long as there is a widget. */
        fun start(context: Context) {
            val manager = WorkManager.getInstance(context)
            val hourly = PeriodicWorkRequestBuilder<RefreshWork>(Duration.ofHours(1)).build()
            manager.enqueueUniquePeriodicWork(HOURLY, ExistingPeriodicWorkPolicy.KEEP, hourly)
            // Shortly after midnight, when today's total starts again
            val now = ZonedDateTime.now(INDIA)
            val midnight = now.toLocalDate().plusDays(1).atStartOfDay(INDIA).plusMinutes(1)
            val daily = PeriodicWorkRequestBuilder<RefreshWork>(Duration.ofDays(1))
                .setInitialDelay(Duration.between(now, midnight))
                .build()
            manager.enqueueUniquePeriodicWork(MIDNIGHT, ExistingPeriodicWorkPolicy.KEEP, daily)
        }

        private fun stop(context: Context) {
            val manager = WorkManager.getInstance(context)
            manager.cancelUniqueWork(HOURLY)
            manager.cancelUniqueWork(MIDNIGHT)
        }
    }
}

private fun hasWidgets(context: Context): Boolean {
    val manager = AppWidgetManager.getInstance(context)
    return listOf(QuickAddReceiver::class, TodaySpendingReceiver::class, MyViewReceiver::class)
        .any { manager.getAppWidgetIds(ComponentName(context, it.java)).isNotEmpty() }
}

/** Hides amounts again, a while after they were tapped. */
class HideWork(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result {
        val home = Home.of(applicationContext)
        home.hide(inputData.getInt(WIDGET, 0))
        home.redraw()
        return Result.success()
    }

    companion object {
        private const val WIDGET = "widget"
        private val SHOWN_FOR = Duration.ofSeconds(20)

        fun soon(context: Context, widget: Int) {
            val work = OneTimeWorkRequestBuilder<HideWork>()
                .setInitialDelay(SHOWN_FOR)
                .setInputData(workDataOf(WIDGET to widget))
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("hide $widget", ExistingWorkPolicy.REPLACE, work)
        }
    }
}
