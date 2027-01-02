package app.kosh.wealth

import android.app.Activity
import android.app.Application
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageInstaller.SessionParams
import android.os.Build
import android.os.Bundle
import androidx.core.content.IntentCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.FileNotFoundException
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.DigestOutputStream
import java.security.MessageDigest
import java.time.Duration
import org.json.JSONObject

/** A version on GitHub that is newer than this one. */
class Release(val code: Int, val sha256: String) {
    companion object {
        /** Null when it is the one that is installed, or an older one. */
        fun read(text: String, installed: Int): Release? {
            val said = JSONObject(text)
            val sha256 = said.getString("sha256")
            require(sha256.matches(Regex("[0-9a-f]{64}"))) { "Not a SHA-256: $sha256" }
            return Release(said.getInt("code"), sha256).takeIf { it.code > installed }
        }
    }
}

/**
 * Keeps an app that was installed by hand up to date. Every merge into main puts a new version on GitHub (ci.yml).
 *
 * Not in the released app: the Play Store updates that one, and doesn't allow it to install anything itself.
 */
object Updates {
    private const val GITHUB = "https://github.com/YashRohan01/Portfolio-Analyser/releases"
    private const val DAILY = "update daily"
    private const val AWAY = "update while away"

    /** Long enough to come back from choosing a file, or from a call, and find everything as it was. */
    private const val AWAY_SECONDS = 30 * 60L

    private var openPages = 0
    val isOpen get() = openPages > 0

    /** A test build has no updates but those of test-on-phone.sh, which writes here. */
    private fun test(context: Context, name: String) =
        if (BuildConfig.DEBUG) context.getSharedPreferences("updates", Context.MODE_PRIVATE).getString(name, null) else null

    private fun source(context: Context) = if (BuildConfig.DEBUG) test(context, "source") else GITHUB

    fun start(app: Application) {
        val daily = PeriodicWorkRequestBuilder<UpdateWork>(Duration.ofHours(12)).setConstraints(WIFI).build()
        WorkManager.getInstance(app).enqueueUniquePeriodicWork(DAILY, ExistingPeriodicWorkPolicy.KEEP, daily)
        app.registerActivityLifecycleCallbacks(Pages(app))
    }

    private val WIFI = Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).build()

    private class Pages(private val app: Application) : Application.ActivityLifecycleCallbacks {
        override fun onActivityStarted(activity: Activity) {
            openPages++
            WorkManager.getInstance(app).cancelUniqueWork(AWAY)
        }

        override fun onActivityStopped(activity: Activity) {
            openPages--
            if (isOpen) return
            val wait = Duration.ofSeconds(test(app, "away")?.toLong() ?: AWAY_SECONDS)
            val work = OneTimeWorkRequestBuilder<UpdateWork>().setInitialDelay(wait).setConstraints(WIFI).build()
            WorkManager.getInstance(app).enqueueUniqueWork(AWAY, ExistingWorkPolicy.REPLACE, work)
        }

        override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
        override fun onActivityResumed(activity: Activity) = Unit
        override fun onActivityPaused(activity: Activity) = Unit
        override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
        override fun onActivityDestroyed(activity: Activity) = Unit
    }

    /** Asks GitHub. Null when there is nothing newer. */
    @Throws(IOException::class)
    fun find(context: Context): Release? {
        val source = source(context) ?: return null
        val text = try {
            read("$source/latest/download/version.json") { it.reader().readText() }
        } catch (_: FileNotFoundException) {
            return null // nothing was published yet
        }
        return Release.read(text, BuildConfig.VERSION_CODE)
    }

    /** The user allows this once, in Android's own settings. */
    fun mayInstall(context: Context) = context.packageManager.canRequestPackageInstalls()

    /**
     * Android only takes it when it is signed with the same key as this one. After the first time it no longer asks,
     * from Android 12 on.
     */
    @Throws(IOException::class)
    fun install(context: Context, release: Release) {
        val installer = context.packageManager.packageInstaller
        installer.mySessions.forEach { installer.abandonSession(it.sessionId) } // what was left of earlier tries
        val params = SessionParams(SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) params.setRequireUserAction(SessionParams.USER_ACTION_NOT_REQUIRED)
        val id = installer.createSession(params)
        try {
            installer.openSession(id).use { session ->
                val digest = MessageDigest.getInstance("SHA-256")
                session.openWrite("kosh", 0, -1).use { file ->
                    val both = DigestOutputStream(file, digest)
                    read("${source(context)}/download/app-${release.code}/kosh.apk") { it.copyTo(both) }
                    both.flush()
                    session.fsync(file)
                }
                val sha256 = digest.digest().joinToString("") { "%02x".format(it) }
                if (sha256 != release.sha256) throw IOException("The new version didn't arrive whole. Try again.")
                val answer = Intent(context, UpdateReceiver::class.java)
                // Android writes its answer into this intent, which goes to no other app
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                session.commit(PendingIntent.getBroadcast(context, id, answer, flags).intentSender)
            }
        } catch (problem: IOException) {
            installer.abandonSession(id)
            throw problem
        }
    }

    private fun <T> read(address: String, use: (java.io.InputStream) -> T): T {
        val connection = URL(address).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            return connection.inputStream.use(use)
        } finally {
            connection.disconnect()
        }
    }
}

/** Updates while nobody uses Kosh, if Android lets it do that without asking. Otherwise Kosh says so when it is opened. */
class UpdateWork(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    override fun doWork(): Result {
        val context = applicationContext
        if (Updates.isOpen || Build.VERSION.SDK_INT < Build.VERSION_CODES.S || !Updates.mayInstall(context)) return Result.success()
        return try {
            Updates.find(context)?.let { Updates.install(context, it) }
            Result.success()
        } catch (_: IOException) {
            Result.retry()
        }
    }
}

/** What Android says about an installation. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -1) != PackageInstaller.STATUS_PENDING_USER_ACTION) return
        val question = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
        if (Updates.isOpen && question != null) context.startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}
