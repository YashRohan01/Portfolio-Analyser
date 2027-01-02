package app.kosh.wealth

import android.os.Bundle
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.getcapacitor.BridgeActivity

/** Shows the packed website. Capacitor connects it to the phone, KoshPlugin adds what Capacitor lacks. */
class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        registerPlugin(KoshPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
