package ir.cafebrowser.app

import android.app.Activity
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebStorage
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import android.graphics.Color
import android.view.inputmethod.InputMethodManager
import android.content.Context
import android.net.Uri

class PrivateBrowserActivity : Activity() {
    private var browser: WebView? = null
    private lateinit var address: EditText
    private var closing = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            Toast.makeText(this, "حالت ناشناس ایزوله به Android 9 یا بالاتر نیاز دارد", Toast.LENGTH_LONG).show()
            finish()
            return
        }
        // Must be set before the first WebView in this dedicated process is created.
        WebView.setDataDirectorySuffix("karsabt-private")
        buildChrome()
        val view = WebView(this)
        browser = view
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.allowFileAccess = false
        view.settings.allowContentAccess = false
        view.settings.javaScriptCanOpenWindowsAutomatically = false
        view.webChromeClient = WebChromeClient()
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val scheme = request?.url?.scheme ?: return true
                return scheme != "https" && scheme != "http"
            }
            override fun onPageFinished(view: WebView?, url: String?) {
                if (!url.isNullOrBlank() && (url.startsWith("https://") || url.startsWith("http://"))) address.setText(url)
            }
        }
        view.setDownloadListener { _, _, _, _, _ ->
            Toast.makeText(this, "دانلود در حالت ناشناس غیرفعال است", Toast.LENGTH_SHORT).show()
        }
        val root = findViewById<LinearLayout>(android.R.id.content).getChildAt(0) as LinearLayout
        root.addView(view, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        clearPrivateData { view.loadUrl("https://www.google.com") }
    }

    private fun buildChrome() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(245, 248, 251))
        }
        val banner = TextView(this).apply {
            text = "حالت ناشناس · داده‌ها پس از بستن پاک‌سازی می‌شوند"
            textSize = 13f
            setTextColor(Color.rgb(110, 75, 35))
            setBackgroundColor(Color.rgb(255, 242, 220))
            setPadding(14, 12, 14, 12)
            gravity = Gravity.CENTER
        }
        root.addView(banner, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(8, 8, 8, 8) }
        address = EditText(this).apply {
            hint = "نشانی وب‌سایت"
            textSize = 14f
            singleLine = true
            setTextColor(Color.BLACK)
            imeOptions = EditorInfo.IME_ACTION_GO
            setOnEditorActionListener { _, action, _ ->
                if (action == EditorInfo.IME_ACTION_GO) { navigateAddress(); true } else false
            }
        }
        bar.addView(address, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(Button(this).apply { text = "برو"; setOnClickListener { navigateAddress() } })
        bar.addView(Button(this).apply { text = "بازگشت"; setOnClickListener { browser?.let { if (it.canGoBack()) it.goBack() } } })
        bar.addView(Button(this).apply { text = "بستن"; setOnClickListener { closePrivateSession() } })
        root.addView(bar)
        setContentView(root)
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
        browser?.loadUrl(uri.toString())
    }

    private fun clearPrivateData(done: () -> Unit) {
        WebStorage.getInstance().deleteAllData()
        val cookies = CookieManager.getInstance()
        cookies.removeAllCookies {
            cookies.flush()
            browser?.let { it.clearCache(true); it.clearHistory(); it.clearFormData() }
            done()
        }
    }

    private fun closePrivateSession() {
        if (closing) return
        closing = true
        browser?.stopLoading()
        clearPrivateData {
            browser?.loadUrl("about:blank")
            browser?.postDelayed({
                browser?.destroy()
                browser = null
                finish()
            }, 100)
        }
    }

    override fun onBackPressed() {
        val view = browser
        if (view != null && view.canGoBack()) view.goBack() else closePrivateSession()
    }

    override fun onDestroy() {
        if (!closing) {
            browser?.stopLoading()
            browser?.destroy()
            browser = null
        }
        super.onDestroy()
    }
}
