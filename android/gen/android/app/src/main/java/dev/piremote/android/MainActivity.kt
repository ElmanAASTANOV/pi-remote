package dev.piremote.android

import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * The page reaches below the bars of Android and keeps clear of them by itself. Not every web view tells a page how high
 * they are, so this does. The keyboard takes its room away from the page.
 */
class MainActivity : TauriActivity() {
  private var page: WebView? = null
  /** Heights of the upper and the lower bar, as the page counts. */
  var bars = Pair(0f, 0f)
    private set

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
      val system = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      view.setPadding(system.left, 0, system.right, keyboard)
      val density = resources.displayMetrics.density
      bars = Pair(system.top / density, if (keyboard > 0) 0f else system.bottom / density)
      page?.evaluateJavascript("window.setBars&&setBars(${bars.first},${bars.second},${keyboard > 0})", null)
      WindowInsetsCompat.CONSUMED
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    page = webView
  }

  /** Light signs in the upper bar over a dark page, or as the look of the phone says. */
  fun ground(dark: Boolean) = runOnUiThread {
    val night = resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK == android.content.res.Configuration.UI_MODE_NIGHT_YES
    WindowInsetsControllerCompat(window, window.decorView).isAppearanceLightStatusBars = !dark && !night
  }
}
