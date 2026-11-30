package ir.cafebrowser.app

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.webkit.*
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.graphics.Color
import android.net.Uri

class MainActivity : Activity() {
    private lateinit var root: FrameLayout
    private lateinit var uiView: WebView
    private lateinit var browserView: WebView
    private lateinit var progress: ProgressBar

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = FrameLayout(this)
        uiView = createWebView()
        browserView = createWebView()
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal)
        progress.max = 100
        root.addView(uiView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        val browserParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        val density = resources.displayMetrics.density
        val widthDp = resources.configuration.screenWidthDp
        browserParams.leftMargin = ((if (widthDp > 720) 206 else 58) * density).toInt()
        browserParams.topMargin = (120 * density).toInt()
        root.addView(browserView, browserParams)
        browserView.visibility = View.GONE
        root.addView(progress, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 5))
        setContentView(root)

        uiView.settings.allowFileAccess = true
        uiView.settings.allowUniversalAccessFromFileURLs = false
        uiView.addJavascriptInterface(CafeBridge(), "AndroidCafeBrowser")
        uiView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                uiView.evaluateJavascript(
                    "window.cafeBrowser = {" +
                    "navigate: (u) => Promise.resolve(AndroidCafeBrowser.navigate(u))," +
                    "goBack: () => Promise.resolve(AndroidCafeBrowser.goBack())," +
                    "goForward: () => Promise.resolve(AndroidCafeBrowser.goForward())," +
                    "reload: () => Promise.resolve(AndroidCafeBrowser.reload())," +
                    "showBrowser: (v) => Promise.resolve(AndroidCafeBrowser.showBrowser(v))" +
                    "};", null
                )
            }
        }
        browserView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                progress.progress = newProgress
                progress.visibility = if (newProgress >= 100) View.GONE else View.VISIBLE
            }
        }
        browserView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val scheme = request?.url?.scheme ?: return true
                return scheme != "https" && scheme != "http"
            }
        }
        uiView.loadUrl("file:///android_asset/web/index.html")
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): WebView = WebView(this).apply {
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.javaScriptCanOpenWindowsAutomatically = false
        setBackgroundColor(Color.rgb(245, 248, 251))
    }

    inner class CafeBridge {
        @JavascriptInterface fun navigate(raw: String) { runOnUiThread {
            val candidate = if (raw.matches(Regex("^[a-zA-Z][a-zA-Z0-9+.-]*:.*"))) raw else if (raw.contains('.') && !raw.contains(' ')) "https://$raw" else "https://www.google.com/search?q=${Uri.encode(raw)}"
            val uri = runCatching { Uri.parse(candidate) }.getOrNull() ?: return@runOnUiThread
            if (uri.scheme != "http" && uri.scheme != "https") return@runOnUiThread
            browserView.visibility = View.VISIBLE
            browserView.loadUrl(uri.toString())
        } }
        @JavascriptInterface fun goBack() { runOnUiThread { if (browserView.canGoBack()) browserView.goBack() } }
        @JavascriptInterface fun goForward() { runOnUiThread { if (browserView.canGoForward()) browserView.goForward() } }
        @JavascriptInterface fun reload() { runOnUiThread { browserView.reload() } }
        @JavascriptInterface fun showBrowser(visible: Boolean) { runOnUiThread { browserView.visibility = if (visible) View.VISIBLE else View.GONE } }
    }

    override fun onBackPressed() {
        if (::browserView.isInitialized && browserView.visibility == View.VISIBLE && browserView.canGoBack()) browserView.goBack()
        else if (::browserView.isInitialized && browserView.visibility == View.VISIBLE) browserView.visibility = View.GONE
        else super.onBackPressed()
    }

    override fun onDestroy() {
        if (::uiView.isInitialized) { uiView.stopLoading(); uiView.destroy() }
        if (::browserView.isInitialized) { browserView.stopLoading(); browserView.destroy() }
        super.onDestroy()
    }
}
