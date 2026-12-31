package com.ultron.phone

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.graphics.Color
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Runs a page the AI wrote, in a window of its own. It is not Jarvis's own WebView on purpose: that one hands
 * its bridge (the phone's plugins and your keys) to every frame. This one has no bridge, no internet and no files.
 */
@SuppressLint("SetJavaScriptEnabled")
fun showCreation(activity: Activity, id: String, title: String, html: String) {
    require(Regex("a\\d{1,16}").matches(id))
    val page = WebView(activity).apply {
        setBackgroundColor(Color.BLACK)
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true // each creation keeps its own data, by its address below
        settings.blockNetworkLoads = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        webChromeClient = WebChromeClient() // refuses camera, microphone and location
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true // links lead nowhere
        }
    }
    val dialog = Dialog(activity, android.R.style.Theme_DeviceDefault_NoActionBar)
    val close = Button(activity).apply {
        text = "Fechar $title"
        isAllCaps = false
        setOnClickListener { dialog.dismiss() }
    }
    val all = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        setBackgroundColor(Color.BLACK)
        addView(close, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        addView(page as View, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
    }
    ViewCompat.setOnApplyWindowInsetsListener(all) { v, insets ->
        val i = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
        v.setPadding(i.left, i.top, i.right, i.bottom)
        WindowInsetsCompat.CONSUMED
    }
    dialog.setContentView(all)
    dialog.setOnDismissListener { page.destroy() }
    dialog.show()
    page.loadDataWithBaseURL("https://$id.atelie.invalid/", html, "text/html", "utf-8", null)
}
