package dev.piremote.boxtest

import android.webkit.WebView
import dev.piremote.closed.Closed

class MainActivity : TauriActivity() {
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    // To prove that the test would notice: adb shell setprop debug.box.open 1
    val open = Runtime.getRuntime().exec(arrayOf("getprop", "debug.box.open")).inputStream.bufferedReader().readText().trim() == "1"
    if (!open) Closed.shut()
  }
}
