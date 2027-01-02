package app.kosh.wealth

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import android.view.KeyEvent
import android.view.WindowInsets
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import app.kosh.wealth.widgets.Home
import app.kosh.wealth.widgets.QuickAddReceiver
import com.getcapacitor.BridgeActivity
import java.io.File
import java.math.BigDecimal
import java.util.UUID
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.json.JSONTokener
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The whole app on a phone, against a real backend on port 8000 of the computer it is connected to (adb reverse).
 * The pages themselves are tested in a browser; this is about what only a phone has.
 */
@RunWith(AndroidJUnit4::class)
class AppTest {
    private val phone = InstrumentationRegistry.getInstrumentation()
    private val context: Context = phone.targetContext
    private val email = "app-${UUID.randomUUID()}@example.com"
    private val password = "correct horse battery"

    private val homeScreen = HomeScreen(context)

    @After
    fun clearTheHomeScreen() = homeScreen.clear()

    @Before
    fun startLoggedOut() {
        Session.of(context).end()
        Server.move(context, BuildConfig.API)
    }

    @Test
    fun aNewPersonUsesTheApp() {
        ActivityScenario.launch(MainActivity::class.java).use { app ->
            app.waitFor("Create an account", "a")
            if (Build.HARDWARE == "ranchu") movesToTheComputerOfTheEmulator(app)
            app.press("Create an account", "a")
            app.waitFor("Create account", "button")
            app.fill("First name", "Priya")
            app.fill("Email", email)
            app.fill("Password", password)
            picture("sign-up")
            app.press("Create account")
            app.waitUntil("a username is asked for", "[...document.querySelectorAll('label')].some((it) => it.textContent.includes('sername'))")
            app.fill("Username", "p" + UUID.randomUUID().toString().take(12).replace("-", ""))
            app.waitUntil("the username is free", "document.body.innerText.includes(' is free') && !document.querySelector('form button[type=submit]').ariaDisabled")
            app.press("Use this username")
            app.waitUntil("the menu shows", "document.querySelector('nav') !== null")
            picture("dashboard")

            staysClearOfTheEdges(app)
            backGoesToThePageBefore(app)
        }
        val account = JSONObject()
            .put("type", "SAVINGS").put("name", "HDFC Salary").put("opening_balance", "50000").put("opened_on", "2026-01-01")
        val made = Server.call("/accounts", account.toString(), Session.of(context).renew())
        assertEquals(made.text, 201, made.status)

        // The login is kept, as after Android closed the app
        ActivityScenario.launch(MainActivity::class.java).use { app ->
            app.waitUntil("the account shows without logging in again", "document.body.innerText.includes('HDFC Salary')")
            picture("account")
        }
        homeScreen.place(QuickAddReceiver::class.java)
        aButtonOnTheHomeScreenAddsAnExpense()
        loggingOutReachesTheWidgets()
    }

    /** As on a phone in the same Wi-Fi: another address, and without HTTPS. */
    private fun movesToTheComputerOfTheEmulator(app: ActivityScenario<out BridgeActivity>) {
        app.waitFor("Change", "button")
        app.press("Change")
        app.waitFor("Connect", "button")
        app.fill("Address of your computer", "10.0.2.2:8000")
        app.press("Connect")
        app.waitUntil("the new address shows", "document.body.innerText.includes('Kosh runs at 10.0.2.2:8000')")
        assertEquals("http://10.0.2.2:8000", Server.address)
    }

    private fun staysClearOfTheEdges(app: ActivityScenario<out BridgeActivity>) {
        var top = 0
        val start = IntArray(2) // an older WebView is moved down itself, a newer one leaves the space in the page
        app.onActivity {
            top = it.window.decorView.rootWindowInsets.getInsets(WindowInsets.Type.systemBars()).top
            it.bridge.webView.getLocationOnScreen(start)
        }
        val density = context.resources.displayMetrics.density
        val notch = app.js("parseFloat(getComputedStyle(document.body).paddingTop)") as Number
        assertEquals("the page starts under the status bar", top / density, start[1] / density + notch.toFloat(), 1.5f)
        assertEquals("nothing scrolls sideways", true, app.js("document.documentElement.scrollWidth <= innerWidth"))
    }

    private fun backGoesToThePageBefore(app: ActivityScenario<out BridgeActivity>) {
        val first = app.js("location.pathname")
        app.js("[...document.querySelectorAll('nav a')].find((it) => it.pathname !== location.pathname).click()")
        app.waitUntil("another page opened", "location.pathname !== ${JSONObject.quote("$first")}")
        phone.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK)
        app.waitUntil("the back button returned", "location.pathname === ${JSONObject.quote("$first")}")
    }

    private fun aButtonOnTheHomeScreenAddsAnExpense() {
        val press = Intent(Intent.ACTION_VIEW, Uri.parse("kosh:/quick-add?kind=EXPENSE"), context, SheetActivity::class.java)
        ActivityScenario.launch<SheetActivity>(press).use { sheet ->
            sheet.waitFor("Save expense", "button")
            sheet.fill("Amount", "249")
            theKeyboardHidesNothing(sheet)
            picture("quick-add")
            sheet.press("Save expense")
            waitUntil("the widgets know it") { Home.of(context).state.value.figures?.today?.compareTo(BigDecimal(249)) == 0 }
        }
    }

    private fun theKeyboardHidesNothing(sheet: ActivityScenario<out BridgeActivity>) {
        val place = sheet.js(
            """(() => { const box = $LABEL('Amount').getBoundingClientRect();
                return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 } })()""",
        ) as JSONObject
        val density = context.resources.displayMetrics.density
        val start = IntArray(2)
        sheet.onActivity { it.bridge.webView.getLocationOnScreen(start) }
        shell("input tap ${start[0] + (place.getDouble("x") * density).toInt()} ${start[1] + (place.getDouble("y") * density).toInt()}")
        var covered = 0
        waitUntil("the keyboard opened") {
            sheet.onActivity { covered = it.window.decorView.rootWindowInsets.getInsets(WindowInsets.Type.ime()).bottom }
            covered > 0
        }
        Thread.sleep(1000) // it slides in
        val screen = Rect()
        sheet.onActivity { it.window.decorView.getGlobalVisibleRect(screen) }
        val bottom = sheet.js("$LABEL('Amount').getBoundingClientRect().bottom") as Number
        picture("keyboard")
        assertTrue("the keyboard covers the field", start[1] + bottom.toFloat() * density <= screen.bottom - covered + 1)
    }

    private fun loggingOutReachesTheWidgets() {
        ActivityScenario.launch(MainActivity::class.java).use { app ->
            app.waitUntil("the menu shows", "document.querySelector('nav') !== null")
            app.waitFor("Log out", "button")
            app.press("Log out")
            waitUntil("the login is gone from the phone") { !Session.of(context).isLoggedIn }
            waitUntil("the widgets forget the figures") { !Home.of(context).state.value.isLoggedIn }
            assertNull(Home.of(context).state.value.figures)
        }
    }

    // ---------- Using a page as a person does ----------

    private fun ActivityScenario<out BridgeActivity>.js(code: String): Any? {
        val answers = LinkedBlockingQueue<String>()
        onActivity { it.bridge.webView.evaluateJavascript(code) { answer -> answers.add(answer) } }
        val answer = answers.poll(20, TimeUnit.SECONDS) ?: throw AssertionError("The page doesn't answer: $code")
        return JSONTokener(answer).nextValue().takeUnless { it == JSONObject.NULL }
    }

    private fun ActivityScenario<out BridgeActivity>.waitUntil(what: String, condition: String) = try {
        waitUntil(what) { js(condition) == true }
    } catch (problem: AssertionError) {
        val page = js("JSON.stringify([location.pathname, history.state, history.length, document.hasFocus(), document.visibilityState])")
        throw AssertionError("${problem.message}. The page is at $page and says: ${js("document.body.innerText")}")
    }

    private fun waitUntil(what: String, isTrue: () -> Boolean) {
        val end = System.nanoTime() + TimeUnit.SECONDS.toNanos(60)
        while (!isTrue()) {
            if (System.nanoTime() > end) {
                picture("stuck")
                throw AssertionError("Not after a minute: $what")
            }
            Thread.sleep(200)
        }
    }

    private fun named(name: String, tag: String) =
        "[...document.querySelectorAll('$tag')].find((it) => it.textContent.trim() === ${JSONObject.quote(name)} && !it.closest('.ghost'))"

    private fun ActivityScenario<out BridgeActivity>.waitFor(name: String, tag: String) =
        waitUntil("“$name” shows", "${named(name, tag)} !== undefined")

    private fun ActivityScenario<out BridgeActivity>.press(name: String, tag: String = "button") {
        js("${named(name, tag)}.click()")
    }

    /** React only notices a value that is set the way a browser does it. */
    private fun ActivityScenario<out BridgeActivity>.fill(label: String, value: String) {
        val found = js(
            """(() => { const input = $LABEL(${JSONObject.quote(label)});
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSONObject.quote(value)});
                input.dispatchEvent(new Event('input', { bubbles: true }));
                return input.value })()""",
        )
        assertEquals("“$label” is filled in", value, found)
    }

    private fun shell(command: String) = phone.uiAutomation.executeShellCommand(command).close()

    private fun picture(name: String) {
        Thread.sleep(1500) // an emulator without a graphics card draws late
        val folder = File(context.getExternalFilesDir(null), "app").apply { mkdirs() }
        val seen = phone.uiAutomation.takeScreenshot() ?: return
        File(folder, "$name.png").outputStream().use { seen.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private companion object {
        /** The input with a label that starts with these words. */
        const val LABEL = "((words) => [...document.querySelectorAll('label')].find((it) => it.textContent.trim().startsWith(words) && it.control).control)"
    }
}
