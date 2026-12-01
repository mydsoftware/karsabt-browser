package ir.cafebrowser.app

import android.app.Activity
import android.os.Build
import android.os.Bundle
import android.graphics.Color
import android.net.Uri
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebStorage
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import android.content.Context

class PrivateBrowserActivity : Activity() {
    private val sitePermissions by lazy { SitePermissionController(this) }
    private val privateTabs = mutableListOf<WebView>()
    private var activeTabIndex = -1
    private lateinit var address: EditText
    private lateinit var tabStrip: LinearLayout
    private lateinit var pageContainer: FrameLayout
    private var closing = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            Toast.makeText(this, "حالت ناشناس ایزوله به Android 9 یا بالاتر نیاز دارد", Toast.LENGTH_LONG).show()
            finish()
            return
        }
        WebView.setDataDirectorySuffix("karsabt-private")
        buildChrome()
        clearPrivateData { createPrivateTab("https://www.google.com") }
    }

    private fun buildChrome() {
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(Color.rgb(245, 248, 251)) }
        val banner = TextView(this).apply {
            text = "حالت ناشناس · تب‌ها و داده‌ها پس از بستن نشست پاک‌سازی می‌شوند"
            textSize = 13f
            setTextColor(Color.rgb(110, 75, 35))
            setBackgroundColor(Color.rgb(255, 242, 220))
            setPadding(12, 10, 12, 10)
            gravity = Gravity.CENTER
        }
        root.addView(banner, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(6, 6, 6, 6) }
        address = EditText(this).apply {
            hint = "نشانی وب‌سایت"
            textSize = 14f
            setSingleLine(true)
            setTextColor(Color.BLACK)
            imeOptions = EditorInfo.IME_ACTION_GO
            setOnEditorActionListener { _, action, _ -> if (action == EditorInfo.IME_ACTION_GO) { navigateAddress(); true } else false }
        }
        bar.addView(address, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(Button(this).apply { text = "برو"; setOnClickListener { navigateAddress() } })
        bar.addView(Button(this).apply { text = "بازگشت"; setOnClickListener { activeWebView()?.let { if (it.canGoBack()) it.goBack() } } })
        bar.addView(Button(this).apply { text = "تب جدید"; setOnClickListener { createPrivateTab("https://www.google.com") } })
        bar.addView(Button(this).apply { text = "بستن نشست"; setOnClickListener { closePrivateSession() } })
        root.addView(bar)
        val tabsScroll = HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false }
        tabStrip = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(6, 2, 6, 6) }
        tabsScroll.addView(tabStrip)
        root.addView(tabsScroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        pageContainer = FrameLayout(this)
        root.addView(pageContainer, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
    }

    private fun createPrivateTab(initialUrl: String) {
        if (closing) return
        val webView = WebView(this)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.allowFileAccess = false
        webView.settings.allowContentAccess = false
        webView.settings.javaScriptCanOpenWindowsAutomatically = false
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: android.webkit.PermissionRequest?) {
                sitePermissions.onPermissionRequest(request)
            }
            override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: android.webkit.GeolocationPermissions.Callback?) {
                sitePermissions.onGeolocationPrompt(origin, callback)
            }
        }
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val scheme = request?.url?.scheme ?: return true
                return scheme != "https" && scheme != "http"
            }
            override fun onPageFinished(view: WebView?, url: String?) {
                if (view === activeWebView() && !url.isNullOrBlank() && (url.startsWith("https://") || url.startsWith("http://"))) {
                    address.setText(url)
                    refreshTabStrip()
                }
            }
        }
        webView.setDownloadListener { _, _, _, _, _ -> Toast.makeText(this, "دانلود در حالت ناشناس غیرفعال است", Toast.LENGTH_SHORT).show() }
        privateTabs.add(webView)
        pageContainer.addView(webView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        activateTab(privateTabs.lastIndex)
        webView.loadUrl(initialUrl)
    }

    private fun activeWebView(): WebView? = if (activeTabIndex in privateTabs.indices) privateTabs[activeTabIndex] else null

    private fun activateTab(index: Int) {
        if (index !in privateTabs.indices) return
        activeTabIndex = index
        privateTabs.forEachIndexed { i, webView -> webView.visibility = if (i == index) View.VISIBLE else View.GONE }
        address.setText(activeWebView()?.url.orEmpty())
        refreshTabStrip()
    }

    private fun refreshTabStrip() {
        if (!::tabStrip.isInitialized) return
        tabStrip.removeAllViews()
        privateTabs.forEachIndexed { index, webView ->
            val label = webView.url?.let { runCatching { Uri.parse(it).host }.getOrNull() }?.take(18) ?: "تب ${index + 1}"
            tabStrip.addView(Button(this).apply {
                text = if (index == activeTabIndex) "● $label ×" else "$label ×"
                textSize = 11f
                setOnClickListener { if (index == activeTabIndex) closePrivateTab(index) else activateTab(index) }
            })
        }
    }

    private fun closePrivateTab(index: Int) {
        if (index !in privateTabs.indices || closing) return
        val closingView = privateTabs.removeAt(index)
        pageContainer.removeView(closingView)
        closingView.stopLoading()
        closingView.loadUrl("about:blank")
        closingView.destroy()
        if (privateTabs.isEmpty()) { closePrivateSession(); return }
        val next = when {
            index < activeTabIndex -> activeTabIndex - 1
            index == activeTabIndex -> minOf(index, privateTabs.lastIndex)
            else -> activeTabIndex
        }
        activateTab(next)
    }

    private fun navigateAddress() {
        val raw = address.text.toString().trim()
        if (raw.isEmpty()) return
        val target = when {
            raw.matches(Regex("^[a-zA-Z][a-zA-Z0-9+.-]*:.*")) -> raw
            raw.contains('.') && !raw.contains(' ') -> "https://$raw"
            else -> "https://www.google.com/search?q=" + Uri.encode(raw)
        }
        val uri = runCatching { Uri.parse(target) }.getOrNull() ?: return
        if (uri.scheme != "https" && uri.scheme != "http") {
            Toast.makeText(this, "فقط نشانی‌های HTTP و HTTPS مجاز هستند", Toast.LENGTH_SHORT).show()
            return
        }
        (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(address.windowToken, 0)
        activeWebView()?.loadUrl(uri.toString())
    }

    private fun clearPrivateData(done: () -> Unit) {
        WebStorage.getInstance().deleteAllData()
        CookieManager.getInstance().removeAllCookies {
            CookieManager.getInstance().flush()
            done()
        }
    }

    private fun closePrivateSession() {
        if (closing) return
        closing = true
        privateTabs.forEach { it.stopLoading() }
        clearPrivateData {
            privateTabs.forEach { it.loadUrl("about:blank"); it.destroy() }
            privateTabs.clear()
            finish()
        }
    }

    @Deprecated("Deprecated in Android API")
    override fun onBackPressed() {
        val view = activeWebView()
        if (view != null && view.canGoBack()) view.goBack() else closePrivateSession()
    }

    override fun onDestroy() {
        sitePermissions.cancelPending()
        if (!closing) {
            privateTabs.forEach { it.stopLoading(); it.destroy() }
            privateTabs.clear()
        }
        super.onDestroy()
    }
}
