package app.kosh.wealth

import android.app.Application

/** Runs before anything else, also when Android only wakes a widget. */
class KoshApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Server.start(this)
        Updates.start(this)
    }
}
