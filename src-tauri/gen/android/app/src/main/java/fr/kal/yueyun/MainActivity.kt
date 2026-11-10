package fr.kal.yueyun

import android.content.Context
import android.net.wifi.WifiManager
import android.os.Bundle

// No enableEdgeToEdge(): older Android WebViews (Android 10, WebView 156
// on the Redmi Note 7) report no bottom safe-area inset, so the app's tab
// bar ended up under the system navigation buttons.  The system bars keep
// their own space instead.
class MainActivity : TauriActivity() {
  // Android drops multicast packets unless an app holds this lock: without
  // it, devices on the same Wi-Fi do not find each other (mDNS), and sync
  // goes through a relay server.  Held while the app runs.
  private var multicastLock: WifiManager.MulticastLock? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    multicastLock = wifi.createMulticastLock("yueyun-local-discovery").apply {
      setReferenceCounted(false)
      acquire()
    }
  }

  override fun onDestroy() {
    multicastLock?.release()
    multicastLock = null
    super.onDestroy()
  }
}
