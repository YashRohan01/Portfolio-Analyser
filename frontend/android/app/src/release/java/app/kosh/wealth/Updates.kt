package app.kosh.wealth

import android.app.Application
import android.content.Context

class Release(val code: Int)

/** The Play Store updates a released app. The one that updates itself is in src/own. */
object Updates {
    fun start(app: Application) = Unit

    fun find(context: Context): Release? = null

    fun mayInstall(context: Context) = false

    fun install(context: Context, release: Release) = Unit
}
