package ir.cafebrowser.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebViewDatabase
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast

abstract class IsolatedProfileActivity : Activity() {
    protected abstract val slot: Int
    private lateinit var address: EditText
    private lateinit var web: WebView
    private var webDestroyed = false

    companion object {
        const val ACTION_CLEAR_PROFILE = "ir.cafebrowser.app.action.CLEAR_PROFILE_DATA"
        @Volatile private var dataDirectoryConfigured = false
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.P) {
            Toast.makeText(this, "پروفایل مستقل به Android 9 یا بالاتر نیاز دارد", Toast.LENGTH_LONG).show()
            finish()
            return
        }
        // Every profile owns a dedicated process and WebView data directory.
        if (!dataDirectoryConfigured) {
            WebView.setDataDirectorySuffix("karsabt-profile-$slot")
            dataDirectoryConfigured = true
        }
        if (intent?.action == ACTION_CLEAR_PROFILE) {
            clearProfileDataAndExit()
            return
        }
        buildBrowser()
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.action == ACTION_CLEAR_PROFILE) clearProfileDataAndExit()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun buildBrowser() {
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(Color.rgb(245,248,251)) }
        root.addView(TextView(this).apply {
            text = "Karsabt Browser · پروفایل مستقل $slot"
            gravity = android.view.Gravity.CENTER
            setPadding(8,12,8,12)
        })
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        address = EditText(this).apply {
            hint = "نشانی وب‌سایت"
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_GO
            setTextColor(Color.BLACK)
            setOnEditorActionListener { _, action, _ ->
                if (action == EditorInfo.IME_ACTION_GO) { navigate(); true } else false
            }
        }
        bar.addView(address, LinearLayout.LayoutParams(0,-2,1f))
        bar.addView(Button(this).apply { text = "برو"; setOnClickListener { navigate() } })
        bar.addView(Button(this).apply { text = "بازگشت"; setOnClickListener { if (web.canGoBack()) web.goBack() } })
        bar.addView(Button(this).apply { text = "بستن"; setOnClickListener { finish() } })
        root.addView(bar)
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = false
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val scheme = request?.url?.scheme ?: return true
                return scheme != "https" && scheme != "http"
            }
            override fun onPageFinished(view: WebView?, url: String?) { address.setText(url.orEmpty()) }
        }
        root.addView(web, LinearLayout.LayoutParams(-1,0,1f))
        setContentView(root)
        web.loadUrl("https://www.google.com")
    }

    private fun clearProfileDataAndExit() {
        if (::web.isInitialized) {
            web.stopLoading()
            web.clearHistory()
            web.clearFormData()
            web.clearCache(true)
            web.destroy()
            webDestroyed = true
        }
        // Clear data only inside this profile's WebView process/data directory.
        WebStorage.getInstance().deleteAllData()
        runCatching {
            val database = WebViewDatabase.getInstance(this)
            database.clearFormData()
            database.clearHttpAuthUsernamePassword()
            database.clearUsernamePassword()
        }
        CookieManager.getInstance().removeAllCookies {
            CookieManager.getInstance().flush()
            runOnUiThread {
                Toast.makeText(this, "داده‌های وب این پروفایل پاک‌سازی شد", Toast.LENGTH_SHORT).show()
                finish()
                android.os.Handler(mainLooper).postDelayed({ android.os.Process.killProcess(android.os.Process.myPid()) }, 500)
            }
        }
    }

    private fun navigate() {
        val raw = address.text.toString().trim()
        if (raw.isEmpty()) return
        val target = when {
            raw.matches(Regex("^[a-zA-Z][a-zA-Z0-9+.-]*:.*")) -> raw
            raw.contains('.') && !raw.contains(' ') -> "https://$raw"
            else -> "https://www.google.com/search?q=" + Uri.encode(raw)
        }
        val uri = runCatching { Uri.parse(target) }.getOrNull() ?: return
        if (uri.scheme != "https" && uri.scheme != "http") {
            Toast.makeText(this, "فقط HTTP و HTTPS مجاز است", Toast.LENGTH_SHORT).show()
            return
        }
        (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(address.windowToken,0)
        web.loadUrl(uri.toString())
    }

    override fun onBackPressed() {
        if (::web.isInitialized && web.canGoBack()) web.goBack() else finish()
    }

    override fun onDestroy() {
        if (::web.isInitialized && !webDestroyed) {
            web.stopLoading()
            web.destroy()
            webDestroyed = true
        }
        super.onDestroy()
    }
}

class Profile1Activity : IsolatedProfileActivity() { override val slot = 1 }
class Profile2Activity : IsolatedProfileActivity() { override val slot = 2 }
class Profile3Activity : IsolatedProfileActivity() { override val slot = 3 }
class Profile4Activity : IsolatedProfileActivity() { override val slot = 4 }
