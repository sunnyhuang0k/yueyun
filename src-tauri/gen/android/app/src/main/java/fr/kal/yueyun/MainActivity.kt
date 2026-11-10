package fr.kal.yueyun

// No enableEdgeToEdge(): older Android WebViews (Android 10, WebView 156
// on the Redmi Note 7) report no bottom safe-area inset, so the app's tab
// bar ended up under the system navigation buttons.  The system bars keep
// their own space instead.
class MainActivity : TauriActivity()
