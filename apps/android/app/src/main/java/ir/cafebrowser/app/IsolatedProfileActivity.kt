package ir.cafebrowser.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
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
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray

abstract class IsolatedProfileActivity : Activity() {
    private val sitePermissions by lazy { SitePermissionController(this) }
    protected abstract val slot: Int

    private lateinit var address: EditText
    private lateinit var webContainer: FrameLayout
    private lateinit var tabStrip: LinearLayout
    private val tabs = linkedMapOf<Int, ProfileTab>()
    private var activeTabId: Int? = null
    private var nextTabId = 1
    private var webViewsDestroyed = false

    private class ProfileTab(
        val id: Int,
        val web: WebView,
        var title: String,
        var url: String
    ) {
        lateinit var button: Button
    }

    companion object {
        const val ACTION_CLEAR_PROFILE = "ir.cafebrowser.app.action.CLEAR_PROFILE_DATA"
        const val ACTION_CONTROL_PROFILE = "ir.cafebrowser.app.action.CONTROL_PROFILE"
        private const val MAX_TABS = 12
        private const val STATE_URLS = "profile_tab_urls"
        private const val STATE_ACTIVE = "profile_active_tab"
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
        // Each profile process must configure its own WebView data directory before creating WebViews.
        if (!dataDirectoryConfigured) {
            WebView.setDataDirectorySuffix("karsabt-profile-$slot")
            dataDirectoryConfigured = true
        }
        if (intent?.action == ACTION_CLEAR_PROFILE) {
            clearProfileDataAndExit()
            return
        }
        buildBrowser(savedInstanceState)
        handleControlIntent(intent)
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        when (intent.action) {
            ACTION_CLEAR_PROFILE -> clearProfileDataAndExit()
            ACTION_CONTROL_PROFILE -> handleControlIntent(intent)
        }
    }

    private fun handleControlIntent(commandIntent: android.content.Intent?) {
        if (commandIntent?.action != ACTION_CONTROL_PROFILE || !::webContainer.isInitialized) return
        val command = commandIntent.getStringExtra("command") ?: return
        val requestedTabId = commandIntent.getIntExtra("tabId", -1)
        val tabId = if (requestedTabId > 0) tabs.keys.elementAtOrNull(requestedTabId - 1) ?: -1 else -1
        val rawUrl = commandIntent.getStringExtra("url").orEmpty()
        when (command) {
            "new" -> createTab(validatedWebUrl(rawUrl) ?: "https://www.google.com")
            "activate" -> if (tabId > 0) activateTab(tabId)
            "close" -> if (tabId > 0 && tabs.containsKey(tabId)) {
                if (activeTabId == tabId) closeActiveTab() else {
                    val tab = tabs.remove(tabId)
                    if (tab != null) {
                        tab.web.stopLoading()
                        webContainer.removeView(tab.web)
                        tab.web.destroy()
                        tabStrip.removeView(tab.button)
                        persistTabs()
                    }
                }
            }
            "navigate" -> {
                val safeUrl = validatedWebUrl(rawUrl)
                if (safeUrl != null) (tabs[tabId] ?: activeTabId?.let { tabs[it] })?.web?.loadUrl(safeUrl)
            }
            "back" -> activeWeb()?.let { if (it.canGoBack()) it.goBack() }
            "forward" -> activeWeb()?.let { if (it.canGoForward()) it.goForward() }
            "reload" -> activeWeb()?.reload()
        }
        persistTabs()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun buildBrowser(savedInstanceState: Bundle?) {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(245, 248, 251))
        }
        root.addView(TextView(this).apply {
            text = "Karsabt Browser · پروفایل مستقل $slot"
            gravity = Gravity.CENTER
            setPadding(8, 10, 8, 10)
        })

        val tabsScroll = HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false }
        tabStrip = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        tabsScroll.addView(tabStrip)
        root.addView(tabsScroll, LinearLayout.LayoutParams(-1, -2))

        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        address = EditText(this).apply {
            hint = "نشانی وب‌سایت"
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_GO
            setTextColor(Color.BLACK)
            setTextSize(13f)
            setOnEditorActionListener { _, action, _ ->
                if (action == EditorInfo.IME_ACTION_GO) { navigate(); true } else false
            }
        }
        bar.addView(address, LinearLayout.LayoutParams(0, -2, 1f))
        bar.addView(Button(this).apply { text = "برو"; setOnClickListener { navigate() } })
        bar.addView(Button(this).apply { text = "بازگشت"; setOnClickListener { activeWeb()?.let { if (it.canGoBack()) it.goBack() } } })
        bar.addView(Button(this).apply { text = "جلو"; setOnClickListener { activeWeb()?.let { if (it.canGoForward()) it.goForward() } } })
        bar.addView(Button(this).apply { text = "تازه‌سازی"; setOnClickListener { activeWeb()?.reload() } })
        bar.addView(Button(this).apply { text = "+"; contentDescription = "تب جدید"; setOnClickListener { createTab("https://www.google.com") } })
        bar.addView(Button(this).apply { text = "×"; contentDescription = "بستن تب"; setOnClickListener { closeActiveTab() } })
        root.addView(bar)

        webContainer = FrameLayout(this)
        root.addView(webContainer, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)

        val preferences = profileTabPreferences()
        // Read the persisted selection before createTab/activateTab can write a new index.
        val storedActiveIndex = preferences.getInt("activeIndex", 0)
        val instanceUrls = savedInstanceState?.getStringArrayList(STATE_URLS)
        val storedUrls = runCatching {
            val array = JSONArray(preferences.getString("urls", "[]") ?: "[]")
            List(array.length()) { index -> array.getString(index) }
        }.getOrDefault(emptyList())
        val savedUrls = (instanceUrls?.takeIf { it.isNotEmpty() } ?: storedUrls)
            .mapNotNull(::validatedWebUrl)
            .take(MAX_TABS)
        if (savedUrls.isNotEmpty()) {
            savedUrls.forEach { url -> createTab(url) }
            val savedActive = (savedInstanceState?.getInt(STATE_ACTIVE) ?: storedActiveIndex)
                .coerceIn(0, tabs.size - 1)
            val ids = tabs.keys.toList()
            activateTab(ids[savedActive])
        } else {
            createTab("https://www.google.com")
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createTab(initialUrl: String): Int {
        if (tabs.size >= MAX_TABS) {
            Toast.makeText(this, "حداکثر $MAX_TABS تب در هر پروفایل مجاز است", Toast.LENGTH_SHORT).show()
            return activeTabId ?: -1
        }
        val id = nextTabId++
        val view = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            setBackgroundColor(Color.WHITE)
        }
        val tab = ProfileTab(id, view, "تب جدید", initialUrl)
        tab.button = Button(this).apply {
            textSize = 11f
            isAllCaps = false
            setOnClickListener { activateTab(id) }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: android.webkit.PermissionRequest?) {
                sitePermissions.onPermissionRequest(request)
            }
            override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: android.webkit.GeolocationPermissions.Callback?) {
                sitePermissions.onGeolocationPrompt(origin, callback)
            }
            override fun onReceivedTitle(view: WebView?, title: String?) {
                if (!title.isNullOrBlank()) {
                    tab.title = title
                    refreshTabButton(tab)
                }
            }
        }
        view.webViewClient = object : WebViewClient() {
            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: android.webkit.WebResourceError?) {
                if (request?.isForMainFrame == true) BrowserDiagnostics.record(this@IsolatedProfileActivity, "isolated-profile", "webview-${error?.errorCode}", error?.description)
            }
            override fun onReceivedHttpError(view: WebView?, request: WebResourceRequest?, response: android.webkit.WebResourceResponse?) {
                if (request?.isForMainFrame == true) BrowserDiagnostics.record(this@IsolatedProfileActivity, "isolated-profile-http", "http-${response?.statusCode}", response?.reasonPhrase)
            }
            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                val safeUrl = url?.let(::validatedWebUrl) ?: return
                tab.url = safeUrl
                if (activeTabId == id) address.setText(safeUrl)
                persistTabs()
            }
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val scheme = request?.url?.scheme ?: return true
                return scheme != "https" && scheme != "http"
            }
            override fun onPageFinished(view: WebView?, url: String?) {
                if (!url.isNullOrBlank()) {
                    tab.url = url
                    if (activeTabId == id) address.setText(url)
                }
                tab.title = view?.title?.takeIf { it.isNotBlank() } ?: Uri.parse(tab.url).host ?: "تب جدید"
                refreshTabButton(tab)
                persistTabs()
            }
        }
        tabs[id] = tab
        tabStrip.addView(tab.button)
        webContainer.addView(view, FrameLayout.LayoutParams(-1, -1))
        if (initialUrl.isNotBlank()) view.loadUrl(initialUrl)
        refreshTabButton(tab)
        activateTab(id)
        persistTabs()
        return id
    }

    private fun refreshTabButton(tab: ProfileTab) {
        val index = tabs.keys.indexOf(tab.id) + 1
        tab.button.text = "$index · ${tab.title.take(13)}"
    }

    private fun activateTab(id: Int) {
        val selected = tabs[id] ?: return
        activeTabId = id
        tabs.values.forEach { it.web.visibility = if (it.id == id) android.view.View.VISIBLE else android.view.View.GONE }
        address.setText(selected.url)
        tabs.values.forEach(::refreshTabButton)
        persistTabs()
    }

    private fun closeActiveTab() {
        val id = activeTabId ?: return
        val tab = tabs.remove(id) ?: return
        tab.web.stopLoading()
        webContainer.removeView(tab.web)
        tab.web.destroy()
        tabStrip.removeView(tab.button)
        if (tabs.isEmpty()) {
            createTab("https://www.google.com")
        } else {
            activateTab(tabs.keys.last())
        }
        persistTabs()
    }

    private fun activeWeb(): WebView? = activeTabId?.let { tabs[it]?.web }

    private fun validatedWebUrl(raw: String): String? {
        val uri = runCatching { Uri.parse(raw) }.getOrNull() ?: return null
        if (uri.scheme != "https" && uri.scheme != "http") return null
        if (uri.host.isNullOrBlank()) return null
        return uri.toString()
    }

    private fun profileTabPreferences() =
        getSharedPreferences("karsabt_profile_tabs_$slot", Context.MODE_PRIVATE)

    private fun persistTabs() {
        if (!::tabStrip.isInitialized) return
        val urls = JSONArray()
        tabs.values.forEach { urls.put(it.url) }
        val activeIndex = activeTabId?.let { tabs.keys.indexOf(it) }?.coerceAtLeast(0) ?: 0
        profileTabPreferences().edit()
            .putString("urls", urls.toString())
            .putInt("activeIndex", activeIndex)
            .apply()
        val snapshotTabs = JSONArray()
        tabs.values.forEach { tab ->
            snapshotTabs.put(org.json.JSONObject().put("id", tabs.keys.indexOf(tab.id) + 1).put("title", tab.title).put("url", tab.url))
        }
        runCatching {
            contentResolver.call(ProfileBridgeProvider.URI, ProfileBridgeProvider.METHOD_PUBLISH, null,
                Bundle().apply {
                    putInt("slot", slot)
                    putString("tabs", snapshotTabs.toString())
                    putInt("activeTabId", activeTabId?.let { tabs.keys.indexOf(it) + 1 } ?: -1)
                })
        }
    }

    private fun clearProfileDataAndExit() {
        tabs.values.forEach { tab ->
            tab.web.stopLoading()
            tab.web.clearHistory()
            tab.web.clearFormData()
            tab.web.clearCache(true)
            webContainerOrNull()?.removeView(tab.web)
            tab.web.destroy()
        }
        tabs.clear()
        webViewsDestroyed = true
        profileTabPreferences().edit().clear().apply()
        runCatching { contentResolver.call(ProfileBridgeProvider.URI, ProfileBridgeProvider.METHOD_CLEAR, null, Bundle().apply { putInt("slot", slot) }) }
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

    private fun webContainerOrNull(): FrameLayout? = if (::webContainer.isInitialized) webContainer else null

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
        (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager)
            .hideSoftInputFromWindow(address.windowToken, 0)
        activeWeb()?.loadUrl(uri.toString())
    }

    override fun onPause() {
        persistTabs()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        persistTabs()
        outState.putStringArrayList(STATE_URLS, ArrayList(tabs.values.map { it.url }))
        outState.putInt(STATE_ACTIVE, activeTabId?.let { tabs.keys.indexOf(it) } ?: 0)
        super.onSaveInstanceState(outState)
    }

    @Deprecated("Deprecated in Android API; retained for backward compatibility")
    override fun onBackPressed() {
        val current = activeWeb()
        if (current?.canGoBack() == true) current.goBack() else if (tabs.size > 1) closeActiveTab() else finish()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        if (!sitePermissions.onRequestPermissionsResult(requestCode, grantResults)) super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    }

    override fun onDestroy() {
        sitePermissions.cancelPending()
        if (!webViewsDestroyed) {
            tabs.values.forEach { tab ->
                tab.web.stopLoading()
                tab.web.destroy()
            }
            tabs.clear()
            webViewsDestroyed = true
        }
        super.onDestroy()
    }
}

class Profile1Activity : IsolatedProfileActivity() { override val slot = 1 }
class Profile2Activity : IsolatedProfileActivity() { override val slot = 2 }
class Profile3Activity : IsolatedProfileActivity() { override val slot = 3 }
class Profile4Activity : IsolatedProfileActivity() { override val slot = 4 }
