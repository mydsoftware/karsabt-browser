package ir.cafebrowser.app

import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import org.json.JSONObject
import android.os.Bundle
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.*
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.graphics.Color
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.File
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import androidx.webkit.WebViewAssetLoader

class MainActivity : Activity() {
    private val sitePermissions by lazy { SitePermissionController(this) }
    private lateinit var root: FrameLayout
    private lateinit var uiView: WebView
    private lateinit var progress: ProgressBar
    private lateinit var assetLoader: WebViewAssetLoader
    private val browserViews = linkedMapOf<String, WebView>()
    private var activeTabId: String? = null
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private val fileChooserRequestCode = 7412
    private val downloadManager by lazy { getSystemService(DOWNLOAD_SERVICE) as DownloadManager }
    private val activeDownloads = linkedMapOf<Long, Triple<String, String, String>>()
    private val downloadSamples = linkedMapOf<Long, Pair<Long, Long>>()
    private val downloadHandler = Handler(Looper.getMainLooper())
    private val downloadPoller = object : Runnable {
        override fun run() {
            if (activeDownloads.isEmpty()) return
            val ids = activeDownloads.keys.toLongArray()
            val cursor = downloadManager.query(DownloadManager.Query().setFilterById(*ids))
            cursor.use { c ->
                while (c.moveToNext()) {
                    val id = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID))
                    val meta = activeDownloads[id] ?: continue
                    val status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                    val received = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                    val total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
                    val state = when (status) {
                        DownloadManager.STATUS_SUCCESSFUL -> "completed"
                        DownloadManager.STATUS_FAILED -> "interrupted"
                        DownloadManager.STATUS_PAUSED -> "interrupted"
                        else -> "progressing"
                    }
                    val now = System.currentTimeMillis()
                    val previous = downloadSamples[id]
                    val elapsedMs = previous?.let { now - it.second } ?: 0L
                    val speedBps = if (state == "progressing" && previous != null && elapsedMs > 0) {
                        (((received - previous.first).coerceAtLeast(0L) * 1000L) / elapsedMs)
                    } else 0L
                    val remainingSeconds = if (speedBps > 0 && total > received) (total - received + speedBps - 1) / speedBps else -1L
                    downloadSamples[id] = received to now
                    val payload = JSONObject().put("id", id.toString()).put("url", meta.first).put("filename", meta.second)
                        .put("state", state).put("receivedBytes", received).put("totalBytes", total)
                        .put("speedBps", speedBps).put("startedAt", meta.third)
                    if (remainingSeconds >= 0) payload.put("remainingSeconds", remainingSeconds)
                    emitUiEvent("karsabt-download", payload)
                    if (status == DownloadManager.STATUS_SUCCESSFUL || status == DownloadManager.STATUS_FAILED) {
                        activeDownloads.remove(id)
                        downloadSamples.remove(id)
                    }
                }
            }
            if (activeDownloads.isNotEmpty()) downloadHandler.postDelayed(this, 500)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = FrameLayout(this)
        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        uiView = createWebView()
        uiView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView?, callback: ValueCallback<Array<Uri>>?, params: WebChromeClient.FileChooserParams?): Boolean {
                if (callback == null || params == null) return false
                return showFileChooser(callback, params)
            }
        }
        uiView.settings.allowFileAccess = false
        uiView.settings.allowUniversalAccessFromFileURLs = false
        uiView.addJavascriptInterface(CafeBridge(), "AndroidCafeBrowser")
        uiView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return true
                if (uri.scheme == "https" && uri.host == "appassets.androidplatform.net") return false
                if (uri.scheme == "tel") {
                    runCatching { startActivity(android.content.Intent(android.content.Intent.ACTION_DIAL, uri)) }
                }
                // The dashboard owns the JavaScript bridge; external pages must open only in browser tabs.
                return true
            }
            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                if (request?.isForMainFrame == true) BrowserDiagnostics.record(this@MainActivity, "dashboard", "webview-${error?.errorCode}", error?.description)
            }
            override fun onReceivedHttpError(view: WebView?, request: WebResourceRequest?, response: WebResourceResponse?) {
                if (request?.isForMainFrame == true) BrowserDiagnostics.record(this@MainActivity, "dashboard-http", "http-${response?.statusCode}", response?.reasonPhrase)
            }
            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val requestUrl = request?.url ?: return null
                return assetLoader.shouldInterceptRequest(requestUrl)
                    ?: super.shouldInterceptRequest(view, request)
            }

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
                    "showBrowser: (v,id) => Promise.resolve(AndroidCafeBrowser.showBrowser(v,id === undefined ? '' : String(id)))," +
                    "openPrivateBrowser: () => Promise.resolve(AndroidCafeBrowser.openPrivateBrowser())," +
                    "printPage: () => Promise.resolve(AndroidCafeBrowser.printPage())," +
                    "printDocument: () => Promise.resolve(AndroidCafeBrowser.printPage())," +
                    "clearSiteData: () => Promise.resolve(AndroidCafeBrowser.clearSiteData())," +
                    "readDiagnostics: () => Promise.resolve(AndroidCafeBrowser.readDiagnostics())," +
                    "clearDiagnostics: () => Promise.resolve(AndroidCafeBrowser.clearDiagnostics())," +
                    "listProfiles: () => Promise.resolve(JSON.parse(AndroidCafeBrowser.listProfiles()))," +
                    "readSecureProfileData: () => Promise.resolve(JSON.parse(AndroidCafeBrowser.readSecureProfileData()))," +
                    "writeSecureProfileData: (data) => Promise.resolve(AndroidCafeBrowser.writeSecureProfileData(JSON.stringify(data)))," +
                    "createProfile: (name) => { const p = JSON.parse(AndroidCafeBrowser.createProfile(String(name))); return Promise.resolve(p.error ? null : p); }," +
                    "switchProfile: (id) => { const p = JSON.parse(AndroidCafeBrowser.switchProfile(String(id))); return Promise.resolve(p.error ? null : p); }," +
                    "deleteProfile: (id) => { const p = JSON.parse(AndroidCafeBrowser.deleteProfile(String(id))); return Promise.resolve(p.error ? null : p); }," +
                    "listProfileTabs: (slot) => Promise.resolve(JSON.parse(AndroidCafeBrowser.listProfileTabs(Number(slot))))," +
                    "controlProfileTab: (slot,command,tabId,url) => Promise.resolve(AndroidCafeBrowser.controlProfileTab(Number(slot),String(command),Number(tabId || -1),String(url || '')))" +
                    "};", null
                )
            }
        }
        root.addView(uiView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal)
        progress.max = 100
        root.addView(progress, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 5))
        setContentView(root)
        uiView.loadUrl("https://appassets.androidplatform.net/assets/web/index.html")
    }

    private fun showFileChooser(callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
        fileChooserCallback?.onReceiveValue(null)
        fileChooserCallback = callback
        return try {
            startActivityForResult(params.createIntent(), fileChooserRequestCode)
            true
        } catch (_: Exception) {
            fileChooserCallback = null
            false
        }
    }

    @Deprecated("Deprecated in Android")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: android.content.Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == fileChooserRequestCode) {
            val result = if (resultCode == RESULT_OK) WebChromeClient.FileChooserParams.parseResult(resultCode, data) else null
            fileChooserCallback?.onReceiveValue(result)
            fileChooserCallback = null
        }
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

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        if (!sitePermissions.onRequestPermissionsResult(requestCode, grantResults)) super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    }

    private fun createBrowserTab(id: String): WebView {
        browserViews[id]?.let { return it }
        val view = createWebView()
        view.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(webView: WebView?, callback: ValueCallback<Array<Uri>>?, params: WebChromeClient.FileChooserParams?): Boolean {
                if (callback == null || params == null) return false
                return showFileChooser(callback, params)
            }
            override fun onPermissionRequest(request: android.webkit.PermissionRequest?) {
                sitePermissions.onPermissionRequest(request)
            }
            override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: android.webkit.GeolocationPermissions.Callback?) {
                sitePermissions.onGeolocationPrompt(origin, callback)
            }
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (activeTabId == id) {
                    progress.progress = newProgress
                    progress.visibility = if (newProgress >= 100) View.GONE else View.VISIBLE
                }
            }
        }
        view.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ -> startDownload(url, userAgent, contentDisposition, mimeType) }
        view.webViewClient = object : WebViewClient() {
            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                if (request?.isForMainFrame == true) BrowserDiagnostics.record(this@MainActivity, "browser-tab", "webview-${error?.errorCode}", error?.description)
            }
            override fun onReceivedHttpError(view: WebView?, request: WebResourceRequest?, response: WebResourceResponse?) {
                if (request?.isForMainFrame == true) BrowserDiagnostics.record(this@MainActivity, "browser-tab-http", "http-${response?.statusCode}", response?.reasonPhrase)
            }
            override fun onPageFinished(view: WebView?, url: String?) {
                if (!url.isNullOrBlank() && (url.startsWith("https://") || url.startsWith("http://"))) {
                    val title = view?.title ?: Uri.parse(url).host.orEmpty()
                    emitUiEvent("karsabt-history", JSONObject().put("url", url).put("title", title).put("visitedAt", java.time.Instant.now().toString()))
                }
            }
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

    private fun emitUiEvent(name: String, payload: JSONObject) {
        if (!::uiView.isInitialized) return
        val safeName = if (name == "karsabt-history" || name == "karsabt-download") name else return
        uiView.post {
            uiView.evaluateJavascript("window.dispatchEvent(new CustomEvent('$safeName',{detail:$payload}))", null)
        }
    }

    private fun startDownload(url: String, userAgent: String, contentDisposition: String?, mimeType: String?) {
        runCatching {
            val uri = Uri.parse(url)
            if (uri.scheme != "https" && uri.scheme != "http") return
            val filename = URLUtil.guessFileName(url, contentDisposition, mimeType)
            val request = DownloadManager.Request(uri)
                .setTitle(filename)
                .setDescription("دریافت توسط Karsabt Browser")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
            if (mimeType != null) request.setMimeType(mimeType)
            if (userAgent.isNotBlank()) request.addRequestHeader("User-Agent", userAgent)
            CookieManager.getInstance().getCookie(url)?.let { request.addRequestHeader("Cookie", it) }
            val id = downloadManager.enqueue(request)
            activeDownloads[id] = Triple(url, filename, java.time.Instant.now().toString())
            downloadSamples[id] = 0L to System.currentTimeMillis()
            downloadHandler.removeCallbacks(downloadPoller)
            downloadPoller.run()
        }
    }



    private fun activeSecureProfileId(): String =
        (profilePreferences().getString("active", "") ?: "").ifBlank { "default" }

    private fun secureProfileDataFile(): File? {
        val id = activeSecureProfileId()
        if (!id.matches(Regex("^(default|android-profile-[1-4])$"))) return null
        if (id != "default" && profileEntries().none { it.optString("id") == id }) return null
        val directory = File(filesDir, "secure-profile-data")
        if (!directory.exists() && !directory.mkdirs()) return null
        return File(directory, "$id.bin")
    }

    private fun secureProfileDataKey(): SecretKey {
        val alias = "karsabt_profile_data_aes_gcm_v1"
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(alias, null) as? SecretKey
        if (existing != null) return existing
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            ).setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return generator.generateKey()
    }

    private fun readSecureProfileDataJson(): String {
        val id = activeSecureProfileId()
        return try {
            val file = secureProfileDataFile() ?: return JSONObject().put("available", false).put("data", JSONObject.NULL).toString()
            if (!file.exists()) return JSONObject().put("available", true).put("backend", "AndroidKeyStore").put("data", JSONObject.NULL).toString()
            val envelope = JSONObject(file.readText(Charsets.UTF_8))
            if (envelope.optInt("version") !in 1..2) throw IllegalStateException("unsupported encrypted data version")
            val iv = Base64.decode(envelope.getString("iv"), Base64.NO_WRAP)
            val ciphertext = Base64.decode(envelope.getString("ciphertext"), Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, secureProfileDataKey(), GCMParameterSpec(128, iv))
            cipher.updateAAD(id.toByteArray(StandardCharsets.UTF_8))
            val plain = String(cipher.doFinal(ciphertext), Charsets.UTF_8)
            val data = JSONObject(plain)
            if (data.optJSONArray("customers") == null || data.optJSONArray("orders") == null) {
                throw IllegalStateException("invalid secure profile data")
            }
            JSONObject().put("available", true).put("backend", "AndroidKeyStore").put("data", data).toString()
        } catch (error: Exception) {
            BrowserDiagnostics.record(this, "secure-profile-data-read", error.javaClass.simpleName, error.message)
            JSONObject().put("available", true).put("backend", "AndroidKeyStore").put("data", JSONObject.NULL).put("error", "secure-data-read-failed").toString()
        }
    }

    private fun writeSecureProfileDataJson(raw: String): Boolean {
        return try {
            val file = secureProfileDataFile() ?: return false
            val data = JSONObject(raw)
            val customers = data.optJSONArray("customers") ?: return false
            val orders = data.optJSONArray("orders") ?: return false
            if (customers.length() > 5000 || orders.length() > 5000) return false
            for (key in listOf("groups", "notices", "history", "downloads")) {
                if (data.has(key) && data.optJSONArray(key) == null) return false
            }
            if (data.has("preferences") && data.optJSONObject("preferences") == null) return false
            val plain = JSONObject(data.toString()).put("version", 2).toString()
            if (plain.toByteArray(Charsets.UTF_8).size > 10 * 1024 * 1024) return false
            val id = activeSecureProfileId()
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, secureProfileDataKey())
            cipher.updateAAD(id.toByteArray(StandardCharsets.UTF_8))
            val ciphertext = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
            val envelope = JSONObject()
                .put("version", 2)
                .put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
                .put("ciphertext", Base64.encodeToString(ciphertext, Base64.NO_WRAP))
            val temporary = File(file.parentFile, file.name + ".tmp")
            temporary.writeText(envelope.toString(), Charsets.UTF_8)
            if (!temporary.renameTo(file)) {
                file.outputStream().use { output -> temporary.inputStream().use { input -> input.copyTo(output) } }
                temporary.delete()
            }
            true
        } catch (error: Exception) {
            BrowserDiagnostics.record(this, "secure-profile-data-write", error.javaClass.simpleName, error.message)
            false
        }
    }

    private fun profilePreferences() = getSharedPreferences("karsabt_profiles", MODE_PRIVATE)
    private fun profileEntries(): MutableList<JSONObject> {
        val raw = profilePreferences().getString("items", "[]") ?: "[]"
        val array = runCatching { org.json.JSONArray(raw) }.getOrElse { org.json.JSONArray() }
        return (0 until array.length()).mapNotNull { i -> runCatching { array.getJSONObject(i) }.getOrNull() }.toMutableList()
    }
    private fun profilesPayload(): JSONObject {
        val array = org.json.JSONArray()
        profileEntries().forEach { array.put(it) }
        return JSONObject().put("activeProfileId", profilePreferences().getString("active", "") ?: "").put("profiles", array)
    }
    private fun saveProfileEntries(entries: List<JSONObject>) {
        val array = org.json.JSONArray()
        entries.forEach { array.put(it) }
        profilePreferences().edit().putString("items", array.toString()).apply()
    }
    private fun launchProfile(slot: Int) {
        val target = when (slot) {
            1 -> Profile1Activity::class.java
            2 -> Profile2Activity::class.java
            3 -> Profile3Activity::class.java
            4 -> Profile4Activity::class.java
            else -> return
        }
        startActivity(android.content.Intent(this, target))
    }

    private fun launchProfileCleanup(slot: Int) {
        val target = when (slot) {
            1 -> Profile1Activity::class.java
            2 -> Profile2Activity::class.java
            3 -> Profile3Activity::class.java
            4 -> Profile4Activity::class.java
            else -> return
        }
        val intent = android.content.Intent(this, target).setAction(IsolatedProfileActivity.ACTION_CLEAR_PROFILE)
        startActivity(intent)
    }

    inner class CafeBridge {

        @JavascriptInterface fun printPage(): Boolean {
            runOnUiThread {
                val view = activeTabId?.let { browserViews[it] } ?: return@runOnUiThread
                val printManager = getSystemService(PRINT_SERVICE) as PrintManager
                val adapter = view.createPrintDocumentAdapter("Karsabt Browser")
                printManager.print("Karsabt-${System.currentTimeMillis()}", adapter, PrintAttributes.Builder().build())
            }
            return true
        }

        @JavascriptInterface fun clearSiteData(): Boolean {
            runOnUiThread {
                browserViews.values.forEach { view ->
                    view.stopLoading()
                    view.clearHistory()
                    view.clearFormData()
                    view.clearCache(true)
                }
                WebStorage.getInstance().deleteAllData()
                runCatching {
                    val database = WebViewDatabase.getInstance(this@MainActivity)
                    database.clearFormData()
                    database.clearHttpAuthUsernamePassword()
                    database.clearUsernamePassword()
                }
                CookieManager.getInstance().removeAllCookies {
                    CookieManager.getInstance().flush()
                    val activeId = profilePreferences().getString("active", "").orEmpty()
                    val activeSlot = profileEntries().firstOrNull { it.optString("id") == activeId }?.optInt("slot", 0) ?: 0
                    if (activeSlot in 1..4) launchProfileCleanup(activeSlot)
                }
            }
            return true
        }

        @JavascriptInterface fun readSecureProfileData(): String = readSecureProfileDataJson()
        @JavascriptInterface fun writeSecureProfileData(raw: String): Boolean = writeSecureProfileDataJson(raw)

        @JavascriptInterface fun readDiagnostics(): String = BrowserDiagnostics.read(this@MainActivity)
        @JavascriptInterface fun clearDiagnostics(): Boolean = BrowserDiagnostics.clear(this@MainActivity)

        @JavascriptInterface fun listProfiles(): String = profilesPayload().toString()
        @JavascriptInterface fun createProfile(rawName: String): String {
            val name = rawName.trim().take(40)
            if (name.isBlank()) return JSONObject().put("error", "نام پروفایل الزامی است").toString()
            val entries = profileEntries()
            val used = entries.mapNotNull { it.optInt("slot", 0).takeIf { slot -> slot in 1..4 } }.toSet()
            val slot = (1..4).firstOrNull { it !in used }
                ?: return JSONObject().put("error", "حداکثر ۴ پروفایل مستقل در این نسخه پشتیبانی می‌شود").toString()
            val profile = JSONObject().put("id", "android-profile-$slot").put("name", name).put("slot", slot).put("createdAt", java.time.Instant.now().toString())
            entries.add(profile)
            saveProfileEntries(entries)
            if (profilePreferences().getString("active", "").isNullOrBlank()) profilePreferences().edit().putString("active", profile.getString("id")).apply()
            return profile.toString()
        }
        @JavascriptInterface fun switchProfile(id: String): String {
            val profile = profileEntries().firstOrNull { it.optString("id") == id }
                ?: return JSONObject().put("error", "پروفایل پیدا نشد").toString()
            val slot = profile.optInt("slot", 0)
            if (slot !in 1..4) return JSONObject().put("error", "شناسه پروفایل نامعتبر است").toString()
            profilePreferences().edit().putString("active", id).apply()
            runOnUiThread { launchProfile(slot) }
            return profilesPayload().toString()
        }

        @JavascriptInterface fun listProfileTabs(slot: Int): String {
            if (slot !in 1..4) return JSONObject().put("error", "invalid_slot").toString()
            val result = contentResolver.call(ProfileBridgeProvider.URI, ProfileBridgeProvider.METHOD_GET, null,
                android.os.Bundle().apply { putInt("slot", slot) })
            return result?.getString("snapshot") ?: JSONObject().put("slot", slot).put("tabs", org.json.JSONArray()).put("activeTabId", -1).toString()
        }

        @JavascriptInterface fun controlProfileTab(slot: Int, command: String, tabId: Int, rawUrl: String): Boolean {
            if (slot !in 1..4 || command !in setOf("new", "activate", "close", "navigate", "back", "forward", "reload")) return false
            if (profileEntries().none { it.optInt("slot", 0) == slot }) return false
            val safeUrl = if (rawUrl.isBlank()) "" else {
                val uri = runCatching { Uri.parse(rawUrl) }.getOrNull() ?: return false
                if ((uri.scheme != "https" && uri.scheme != "http") || uri.host.isNullOrBlank()) return false
                uri.toString()
            }
            runOnUiThread {
                val target = when (slot) {
                    1 -> Profile1Activity::class.java
                    2 -> Profile2Activity::class.java
                    3 -> Profile3Activity::class.java
                    else -> Profile4Activity::class.java
                }
                startActivity(android.content.Intent(this@MainActivity, target)
                    .setAction(IsolatedProfileActivity.ACTION_CONTROL_PROFILE)
                    .putExtra("command", command).putExtra("tabId", tabId).putExtra("url", safeUrl)
                    .addFlags(android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP))
            }
            return true
        }

        @JavascriptInterface fun deleteProfile(id: String): String {
            val entries = profileEntries()
            val profile = entries.firstOrNull { it.optString("id") == id }
                ?: return JSONObject().put("error", "پروفایل پیدا نشد").toString()
            val slot = profile.optInt("slot", 0)
            if (slot !in 1..4) return JSONObject().put("error", "شناسه پروفایل نامعتبر است").toString()
            entries.removeAll { it.optString("id") == id }
            runCatching { File(File(filesDir, "secure-profile-data"), "$id.bin").delete() }
            val oldActive = profilePreferences().getString("active", "") ?: ""
            val nextActive = if (oldActive == id) entries.firstOrNull()?.optString("id").orEmpty() else oldActive
            saveProfileEntries(entries)
            profilePreferences().edit().putString("active", nextActive).apply()
            runOnUiThread {
                launchProfileCleanup(slot)
                if (oldActive == id && nextActive.isNotBlank()) {
                    val next = entries.firstOrNull { it.optString("id") == nextActive }
                    if (next != null) launchProfile(next.optInt("slot", 0))
                }
            }
            return profilesPayload().toString()
        }

        @JavascriptInterface fun openPrivateBrowser(): Boolean {
            runOnUiThread { startActivity(android.content.Intent(this@MainActivity, PrivateBrowserActivity::class.java)) }
            return true
        }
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
        sitePermissions.cancelPending()
        if (::uiView.isInitialized) { uiView.stopLoading(); uiView.destroy() }
        browserViews.values.forEach { it.stopLoading(); it.destroy() }
        browserViews.clear()
        super.onDestroy()
    }
}
