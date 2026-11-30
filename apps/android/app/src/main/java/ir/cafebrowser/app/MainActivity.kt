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
    private lateinit var progress: ProgressBar
    private val browserViews = linkedMapOf<String, WebView>()
    private var activeTabId: String? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = FrameLayout(this)
        uiView = createWebView()
        uiView.settings.allowFileAccess = true
        uiView.settings.allowUniversalAccessFromFileURLs = false
        uiView.addJavascriptInterface(CafeBridge(), "AndroidCafeBrowser")
        uiView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                uiView.evaluateJavascript(
                    "window.cafeBrowser = {" +
                    "createTab: (id) => Promise.resolve(AndroidCafeBrowser.createTab(String(id)))," +
                    "activateTab: (id) => Promise.resolve(AndroidCafeBrowser.activateTab(String(id)))," +
                    "closeTab: (id) => Promise.resolve(AndroidCafeBrowser.closeTab(String(id)))," +
                    "navigate: (u,id) => Promise.resolve(AndroidCafeBrowser.navigate(u,String(id)))," +
                    "goBack: (id) => Promise.resolve(AndroidCafeBrowser.goBack(String(id)))," +
                    "goForward: (id) => Promise.resolve(AndroidCafeBrowser.goForward(String(id)))," +
                    "reload: (id) => Promise.resolve(AndroidCafeBrowser.reload(String(id)))," +
                    "showBrowser: (v,id) => Promise.resolve(AndroidCafeBrowser.showBrowser(v,id === undefined ? '' : String(id)))" +
                    "};", null
                )
            }
        }
        root.addView(uiView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal)
        progress.max = 100
        root.addView(progress, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 5))
        setContentView(root)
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

    private fun browserLayoutParams(): FrameLayout.LayoutParams {
        val params = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        val density = resources.displayMetrics.density
        val widthDp = resources.configuration.screenWidthDp
        params.leftMargin = ((if (widthDp > 720) 206 else 58) * density).toInt()
        params.topMargin = (120 * density).toInt()
        return params
    }

    private fun createBrowserTab(id: String): WebView {
        browserViews[id]?.let { return it }
        val view = createWebView()
        view.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (activeTabId == id) {
                    progress.progress = newProgress
                    progress.visibility = if (newProgress >= 100) View.GONE else View.VISIBLE
                }
            }
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val scheme = request?.url?.scheme ?: return true
                return scheme != "https" && scheme != "http"
            }
        }
        root.addView(view, browserLayoutParams())
        root.bringChildToFront(progress)
        view.visibility = View.GONE
        browserViews[id] = view
        return view
    }

    private fun activateBrowserTab(id: String) {
        activeTabId?.let { browserViews[it]?.visibility = View.GONE }
        activeTabId = id
        browserViews[id]?.visibility = View.VISIBLE
    }

    inner class CafeBridge {
        @JavascriptInterface fun createTab(id: String): Boolean {
            runOnUiThread { createBrowserTab(id) }
            return true
        }
        @JavascriptInterface fun activateTab(id: String): Boolean {
            runOnUiThread { if (browserViews.containsKey(id)) activateBrowserTab(id) }
            return true
        }
        @JavascriptInterface fun closeTab(id: String): Boolean {
            runOnUiThread {
                val view = browserViews.remove(id)
                if (view != null) {
                    root.removeView(view)
                    view.stopLoading()
                    view.destroy()
                }
                if (activeTabId == id) activeTabId = null
            }
            return true
        }
        @JavascriptInterface fun navigate(raw: String, id: String) {
            runOnUiThread {
                val candidate = if (raw.matches(Regex("^[a-zA-Z][a-zA-Z0-9+.-]*:.*"))) raw else if (raw.contains('.') && !raw.contains(' ')) "https://$raw" else "https://www.google.com/search?q=${Uri.encode(raw)}"
                val uri = runCatching { Uri.parse(candidate) }.getOrNull() ?: return@runOnUiThread
                if (uri.scheme != "http" && uri.scheme != "https") return@runOnUiThread
                val view = createBrowserTab(id)
                activateBrowserTab(id)
                view.loadUrl(uri.toString())
            }
        }
        @JavascriptInterface fun goBack(id: String) { runOnUiThread { browserViews[id]?.let { if (it.canGoBack()) it.goBack() } } }
        @JavascriptInterface fun goForward(id: String) { runOnUiThread { browserViews[id]?.let { if (it.canGoForward()) it.goForward() } } }
        @JavascriptInterface fun reload(id: String) { runOnUiThread { browserViews[id]?.reload() } }
        @JavascriptInterface fun showBrowser(visible: Boolean, id: String) {
            runOnUiThread {
                if (visible && id.isNotBlank()) activateBrowserTab(id)
                else activeTabId?.let { browserViews[it]?.visibility = View.GONE }
            }
        }
    }

    override fun onBackPressed() {
        val active = activeTabId?.let { browserViews[it] }
        if (active != null && active.canGoBack()) active.goBack()
        else if (active != null) active.visibility = View.GONE
        else super.onBackPressed()
    }

    override fun onDestroy() {
        if (::uiView.isInitialized) { uiView.stopLoading(); uiView.destroy() }
        browserViews.values.forEach { it.stopLoading(); it.destroy() }
        browserViews.clear()
        super.onDestroy()
    }
}
