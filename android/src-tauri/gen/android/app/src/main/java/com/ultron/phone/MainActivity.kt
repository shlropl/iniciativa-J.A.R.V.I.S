package com.ultron.phone

import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  private var page: WebView? = null

  override fun onWebViewCreate(webView: WebView) {
    page = webView
    BackgroundService.onStop = { webView.evaluateJavascript("window.dispatchEvent(new Event('jarvis-stop'))", null) }
    TvScreen.onOk = { runOnUiThread { webView.evaluateJavascript("window.dispatchEvent(new Event('jarvis-ok'))", null) } }
    // One of a few fixed words, or places like "mus:69,9;" (TvScreen.kt checks both): never text from the TV.
    // JSONObject.quote makes it one string: data, whatever the TV wrote in it.
    TvScreen.onBoard = { op -> runOnUiThread { webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('jarvis-board',{detail:${org.json.JSONObject.quote(op)}}))", null) } }
    TvScreen.onLayout = { at -> runOnUiThread { webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('jarvis-layout',{detail:'$at'}))", null) } }
    TvScreen.onMedia = { act -> runOnUiThread { webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('jarvis-media',{detail:'$act'}))", null) } }
    // The Radar's senses (Field.kt): a small JSON reading, re-quoted as one string.
    Field.onRead = { r -> runOnUiThread { webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('jarvis-field',{detail:${'$'}{org.json.JSONObject.quote(r)}}))", null) } }
  }

  // Tauri pauses the page when you leave the app: a conversation in the background goes on.
  override fun onPause() {
    super.onPause()
    onScreen = false
    if (BackgroundService.running) page?.onResume()
  }

  override fun onResume() {
    super.onResume()
    onScreen = true
  }

  override fun onDestroy() {
    BackgroundService.onStop = null
    TvScreen.onOk = null
    TvScreen.onMedia = null
    TvScreen.onLayout = null
    TvScreen.onBoard = null
    Field.onRead = null
    BackgroundService.set(this, false)
    super.onDestroy()
  }

  companion object {
    @Volatile var onScreen = false
      private set
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // Ultron is always dark: light status and navigation icons, whatever the phone's theme.
    enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
    super.onCreate(savedInstanceState)
    // Edge to edge, Android no longer makes room for the keyboard: lift Ultron above it.
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
      view.setPadding(0, 0, 0, insets.getInsets(WindowInsetsCompat.Type.ime()).bottom)
      insets
    }
  }
}
