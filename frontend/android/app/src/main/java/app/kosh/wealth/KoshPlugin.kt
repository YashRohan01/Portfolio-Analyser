package app.kosh.wealth

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import android.webkit.WebSettings
import android.widget.Toast
import androidx.activity.result.ActivityResult
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import androidx.lifecycle.lifecycleScope
import app.kosh.wealth.widgets.Home
import app.kosh.wealth.widgets.RefreshWork
import app.kosh.wealth.widgets.Setup
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import java.io.IOException
import java.util.concurrent.Executors
import kotlinx.coroutines.launch

/** What the website's code can ask of the phone. Its other half is src/app/phone.ts. */
@CapacitorPlugin(name = "Kosh")
class KoshPlugin : Plugin() {
    private val worker = Executors.newCachedThreadPool()
    private val session get() = Session.of(context)

    override fun load() {
        // Another app can't lay something over Kosh that leads a finger to a button below it
        bridge.webView.filterTouchesWhenObscured = true
        // The list of recent apps shows no balances. Screenshots still work
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) activity.setRecentsScreenshotEnabled(false)
        // A backend on somebody's own computer has no HTTPS
        if (BuildConfig.OWN_SERVER) bridge.webView.settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
    }

    override fun handleOnDestroy() = worker.shutdown()

    @PluginMethod
    fun server(call: PluginCall) {
        // The first call of every page. Capacitor hears it on the main thread, and only learns afterwards which page asked:
        // answered any sooner, a page that was loaded again would never get its answer
        activity.runOnUiThread {
            call.resolve(JSObject().put("address", Server.address).put("can_change", BuildConfig.OWN_SERVER))
        }
    }

    @PluginMethod
    fun moveServer(call: PluginCall) {
        if (!BuildConfig.OWN_SERVER) return call.reject("This version has one server")
        move(call)
    }

    private fun move(call: PluginCall) = inBackground(call) {
        val address = call.getString("address")!!
        if (!Server.call("/health", at = address).ok) throw IOException("Something else than Kosh answers at $address")
        session.end() // a login belongs to one server
        Server.move(context, address)
        call.resolve()
        RefreshWork.now(context)
    }

    @PluginMethod
    fun keepSession(call: PluginCall) = inBackground(call) {
        session.keep(call.getString("access_token")!!, call.getString("refresh_token")!!)
        call.resolve()
        RefreshWork.now(context)
    }

    @PluginMethod
    fun renew(call: PluginCall) = inBackground(call) {
        call.resolve(JSObject().put("access_token", session.renew() ?: JSObject.NULL))
    }

    @PluginMethod
    fun endSession(call: PluginCall) = inBackground(call) {
        val endOnServer = session.end()
        call.resolve()
        RefreshWork.now(context) // without a login the widgets show no figures
        endOnServer()
    }

    @PluginMethod
    fun chooseGoogleAccount(call: PluginCall) {
        val option = GetSignInWithGoogleOption.Builder(call.getString("client_id")!!)
            .setNonce(call.getString("nonce")!!)
            .build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        activity.lifecycleScope.launch {
            try {
                val answer = CredentialManager.create(activity).getCredential(activity, request)
                val account = GoogleIdTokenCredential.createFrom(answer.credential.data)
                call.resolve(JSObject().put("id_token", account.idToken))
            } catch (_: GetCredentialCancellationException) {
                call.resolve(JSObject().put("id_token", JSObject.NULL))
            } catch (_: NoCredentialException) {
                call.reject("No Google account is ready on this phone. Add one in the phone's settings, or use your password.")
            } catch (problem: GetCredentialException) {
                call.reject("Google login didn't finish. Try again, or use your password.", problem)
            }
        }
    }

    @PluginMethod
    fun saveFile(call: PluginCall) {
        val ask = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type")?.ifEmpty { null } ?: "application/octet-stream")
            .putExtra(Intent.EXTRA_TITLE, call.getString("name"))
        startActivityForResult(call, ask, "placeChosen")
    }

    @ActivityCallback
    private fun placeChosen(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val place = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || place == null) {
            call.resolve(JSObject().put("saved", false))
            return
        }
        inBackground(call) {
            val content = Base64.decode(call.getString("base64")!!, Base64.DEFAULT)
            val file = context.contentResolver.openOutputStream(place, "wt") ?: throw IOException("Can't write to $place")
            file.use { it.write(content) }
            call.resolve(JSObject().put("saved", true))
        }
    }

    /** Which version this is, and whether there is a newer one that it can install itself. */
    @PluginMethod
    fun version(call: PluginCall) = inBackground(call) {
        val isNewer = try {
            Updates.find(context) != null
        } catch (_: IOException) {
            false // it asks again next time
        }
        call.resolve(JSObject().put("name", BuildConfig.VERSION_NAME).put("has_update", isNewer))
    }

    @PluginMethod
    fun installUpdate(call: PluginCall) {
        if (!BuildConfig.OWN_SERVER) return call.reject("The Play Store updates this version")
        if (Updates.mayInstall(context)) return install(call)
        val ask = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
        startActivityForResult(call, ask, "installingAllowed")
    }

    @ActivityCallback
    private fun installingAllowed(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (Updates.mayInstall(context)) install(call)
        else call.reject("Android didn't allow it. Press Update again and turn on \"Allow from this source\" for Kosh.")
    }

    private fun install(call: PluginCall) = inBackground(call) {
        Updates.find(context)?.let { Updates.install(context, it) }
        call.resolve()
    }

    @PluginMethod
    fun refreshWidgets(call: PluginCall) {
        RefreshWork.now(context)
        call.resolve()
    }

    @PluginMethod
    fun closeSheet(call: PluginCall) {
        call.resolve()
        activity.runOnUiThread {
            call.getString("message")?.let { Toast.makeText(context, it, Toast.LENGTH_SHORT).show() }
            if (call.getBoolean("open_app") == true) activity.startActivity(Intent(context, MainActivity::class.java))
            activity.finish()
        }
    }

    @PluginMethod
    fun widget(call: PluginCall) = inBackground(call) {
        val state = Home.of(context).state.value
        val setup = state.setups[(activity as WidgetSetupActivity).widget]
        val accounts = state.figures?.accounts.orEmpty().map { JSObject().put("id", it.id).put("name", it.name) }
        call.resolve(
            JSObject()
                .put("setup", setup?.let { JSObject(it.write()) } ?: JSObject.NULL)
                .put("accounts", JSArray(accounts)),
        )
    }

    @PluginMethod
    fun saveWidget(call: PluginCall) {
        val setting = activity as WidgetSetupActivity
        setting.lifecycleScope.launch {
            Home.of(context).save(setting.widget, Setup.read(call.data.toString()))
            call.resolve()
            setting.done()
        }
    }

    private fun inBackground(call: PluginCall, work: () -> Unit) {
        worker.execute {
            try {
                work()
            } catch (problem: IOException) {
                call.reject(problem.message, problem)
            }
        }
    }
}
