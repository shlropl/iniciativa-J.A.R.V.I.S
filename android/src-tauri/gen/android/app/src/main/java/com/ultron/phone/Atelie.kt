package com.ultron.phone

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.MotionEvent
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.ViewOutlineProvider
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.ByteArrayOutputStream

/**
 * Runs a page the AI wrote, in a window of its own. It is not Jarvis's own WebView on purpose: that one hands
 * its bridge (the phone's plugins and your keys) to every frame. This one has no bridge, no internet and no files.
 */
fun showCreation(activity: Activity, id: String, title: String, html: String) {
    require(Regex("a\\d{1,16}").matches(id))
    val page = lockedPage(activity)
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

@SuppressLint("SetJavaScriptEnabled")
private fun lockedPage(activity: Activity) = WebView(activity).apply {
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

/** The same locked page, small, over a square that Jarvis's own page leaves free. */
class Peek(private val activity: Activity) {
    var under: WebView? = null
    private var page: WebView? = null
    private var id = ""

    @SuppressLint("ClickableViewAccessibility")
    fun show(a: PeekArgs, done: (String) -> Unit) {
        val base = under ?: return done("")
        val root = activity.findViewById<FrameLayout>(android.R.id.content)
        if (a.move) {
            page?.takeIf { a.id == id }?.layoutParams = place(base, root, a)
            return done("")
        }
        if (page != null && (a.html.isEmpty() || a.id != id)) {
            root.removeView(page)
            page?.destroy()
            page = null
        }
        if (a.html.isEmpty()) return done("")
        require(Regex("a\\d{1,16}").matches(a.id))
        val place = place(base, root, a)
        page?.let { it.layoutParams = place; return done("") } // the same one, moved
        id = a.id
        val now = lockedPage(activity).apply {
            clipToOutline = true
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) = outline.setRoundRect(0, 0, view.width, view.height, 20 * resources.displayMetrics.density)
            }
        }
        // Jarvis's page feels the same fingers, so the TV can turn its copy too.
        now.setOnTouchListener { v, e ->
            val here = IntArray(2).also(v::getLocationInWindow)
            val there = IntArray(2).also(base::getLocationInWindow)
            MotionEvent.obtain(e).apply { offsetLocation((here[0] - there[0]).toFloat(), (here[1] - there[1]).toFloat()) }.also(base::dispatchTouchEvent).recycle()
            false
        }
        page = now
        root.addView(now, place)
        now.loadDataWithBaseURL("https://${a.id}.atelie.invalid/", a.html, "text/html", "utf-8", null)
        now.postDelayed({ if (page === now) picture(now, done) else done("") }, 1_800)
    }

    private fun place(base: View, root: View, a: PeekArgs): FrameLayout.LayoutParams {
        val from = IntArray(2).also(base::getLocationInWindow)
        val to = IntArray(2).also(root::getLocationInWindow)
        return FrameLayout.LayoutParams(a.w, a.h).apply { leftMargin = a.x + from[0] - to[0]; topMargin = a.y + from[1] - to[1] }
    }

    private fun picture(view: View, done: (String) -> Unit) {
        if (Build.VERSION.SDK_INT < 26 || view.width < 10 || view.height < 10) return done("")
        val at = IntArray(2).also(view::getLocationInWindow)
        val shot = Bitmap.createBitmap(240, 240 * view.height / view.width, Bitmap.Config.ARGB_8888)
        PixelCopy.request(activity.window, Rect(at[0], at[1], at[0] + view.width, at[1] + view.height), shot, { result ->
            if (result != PixelCopy.SUCCESS) return@request done("")
            val out = ByteArrayOutputStream()
            shot.compress(Bitmap.CompressFormat.JPEG, 70, out)
            done(Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP))
        }, Handler(Looper.getMainLooper()))
    }
}
