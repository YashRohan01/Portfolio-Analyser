package app.kosh.wealth

import android.content.Context
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** What the server said. It can also not answer at all, which is an IOException. */
class Reply(val status: Int, val text: String) {
    val ok get() = status in 200..299
}

/** Calls to the backend that don't come from the website's own code. Never on the main thread. */
object Server {
    private const val ADDRESS = "address"

    /** Fixed in a released app. Others can move to the backend on somebody's own computer. */
    @Volatile
    var address: String = BuildConfig.API
        private set

    fun start(context: Context) {
        if (BuildConfig.OWN_SERVER) address = saved(context).getString(ADDRESS, null) ?: BuildConfig.API
    }

    fun move(context: Context, address: String) {
        check(BuildConfig.OWN_SERVER)
        saved(context).edit().putString(ADDRESS, address).commit()
        this.address = address
    }

    private fun saved(context: Context) = context.getSharedPreferences("server", Context.MODE_PRIVATE)

    @Throws(IOException::class)
    fun call(path: String, json: String? = null, accessToken: String? = null, at: String = address): Reply {
        val connection = URL(at + path).openConnection() as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false // the login goes to this server and nowhere else
            connection.connectTimeout = 15_000
            connection.readTimeout = 100_000 // a server that was asleep needs about a minute to start
            connection.setRequestProperty("Accept", "application/json")
            accessToken?.let { connection.setRequestProperty("Authorization", "Bearer $it") }
            if (json != null) {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(json.toByteArray()) }
            }
            val status = connection.responseCode
            val body = if (status < 400) connection.inputStream else connection.errorStream
            return Reply(status, body?.bufferedReader()?.use { it.readText() }.orEmpty())
        } finally {
            connection.disconnect()
        }
    }
}
