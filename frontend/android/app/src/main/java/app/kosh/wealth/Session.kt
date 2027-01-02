package app.kosh.wealth

import android.content.Context
import java.io.IOException
import org.json.JSONObject

/**
 * The login on this phone. The app and the widgets share it.
 *
 * Every refresh token works once, so only one renewal may run at a time: everything here takes the same lock.
 */
class Session private constructor(context: Context) {
    private val vault = Vault(context)

    @Volatile
    private var accessToken: String? = null

    val isLoggedIn get() = vault.read(REFRESH) != null

    @Synchronized
    fun keep(accessToken: String, refreshToken: String) {
        vault.write(REFRESH, refreshToken)
        this.accessToken = accessToken
    }

    /** A new access token, or null when nobody is logged in. */
    @Synchronized
    @Throws(IOException::class)
    fun renew(): String? {
        val refreshToken = vault.read(REFRESH) ?: return null
        val reply = Server.call("/auth/app/refresh", tokenBody(refreshToken))
        if (reply.status == 401 || reply.status == 403) {
            forget()
            return null
        }
        if (!reply.ok) throw IOException("The server answered ${reply.status}")
        val tokens = JSONObject(reply.text)
        keep(tokens.getString("access_token"), tokens.getString("refresh_token"))
        return accessToken
    }

    /** What this page of the backend says to the logged-in user, or null when nobody is logged in. */
    @Throws(IOException::class)
    fun call(path: String): Reply? {
        val known = accessToken
        if (known != null) {
            val reply = Server.call(path, accessToken = known)
            if (reply.status != 401) return reply
        }
        return Server.call(path, accessToken = renew() ?: return null)
    }

    /** Forgets the login. What it returns ends the session on the server too, and may fail without harm. */
    @Synchronized
    fun end(): () -> Unit {
        val refreshToken = vault.read(REFRESH)
        forget()
        return { if (refreshToken != null) Server.call("/auth/app/logout", tokenBody(refreshToken)) }
    }

    private fun forget() {
        vault.write(REFRESH, null)
        accessToken = null
    }

    private fun tokenBody(refreshToken: String) = JSONObject().put("refresh_token", refreshToken).toString()

    companion object {
        private const val REFRESH = "refresh_token"

        @Volatile
        private var shared: Session? = null

        fun of(context: Context): Session =
            shared ?: synchronized(this) { shared ?: Session(context.applicationContext).also { shared = it } }
    }
}
