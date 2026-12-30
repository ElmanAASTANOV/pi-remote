package dev.piremote.closed

import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature

/**
 * Takes the network away from the web views of the app, before an app from the Store opens. See src-tauri/src/closed.rs.
 * All of it goes to a proxy that nobody runs. The page itself needs none: what it shows comes through Rust.
 */
object Closed {
  /** True while the page itself comes over the network, from the computer of a developer. */
  private external fun open(): Boolean
  /** Lets apps from the Store open. */
  private external fun done()

  /** Call it once there is a web view, since the Rust part is there by then. */
  fun shut() {
    if (open()) return done()
    // A web view too old for one of these does not keep the frame of an app apart from the page. Then none opens.
    val can = listOf(WebViewFeature.PROXY_OVERRIDE, WebViewFeature.DOCUMENT_START_SCRIPT, WebViewFeature.WEB_MESSAGE_LISTENER)
    if (!can.all { WebViewFeature.isFeatureSupported(it) }) return
    // Port 9 throws all away. Without the second part, addresses on the phone itself would go around the proxy.
    val nowhere = ProxyConfig.Builder().addProxyRule("127.0.0.1:9").removeImplicitRules().build()
    ProxyController.getInstance().setProxyOverride(nowhere, { it.run() }, { done() })
  }
}
