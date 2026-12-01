package ir.cafebrowser.app

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.pm.PackageManager
import android.net.Uri
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import androidx.core.content.ContextCompat

/** Native, session-only consent for explicitly supported HTTPS site permissions. */
class SitePermissionController(private val activity: Activity) {
    companion object {
        private const val WEB_PERMISSION_REQUEST = 7132
        private const val GEO_PERMISSION_REQUEST = 7133
    }

    private data class PendingWeb(val request: PermissionRequest, val resources: Array<String>, val permissions: Array<String>)
    private var pendingWeb: PendingWeb? = null
    private var pendingGeo: Pair<String, GeolocationPermissions.Callback>? = null

    fun onPermissionRequest(request: PermissionRequest?) {
        if (request == null) return
        val origin = safeHttpsOrigin(request.origin) ?: run { runCatching { request.deny() }; return }
        if (pendingWeb != null || pendingGeo != null) { runCatching { request.deny() }; return }
        val requested = request.resources.toSet()
        val supported = setOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE, PermissionRequest.RESOURCE_AUDIO_CAPTURE)
        if (requested.isEmpty() || !supported.containsAll(requested)) { runCatching { request.deny() }; return }
        val permissions = buildList {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE in requested) add(Manifest.permission.CAMERA)
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE in requested) add(Manifest.permission.RECORD_AUDIO)
        }.toTypedArray()
        val resources = requested.toTypedArray()
        val host = Uri.parse(origin).host ?: "این وب‌سایت"
        AlertDialog.Builder(activity)
            .setTitle("درخواست دسترسی وب‌سایت")
            .setMessage("$host درخواست دسترسی به ${permissionLabels(resources)} دارد. فقط در صورت اعتماد اجازه دهید.")
            .setNegativeButton("رد کردن") { _, _ -> runCatching { request.deny() } }
            .setPositiveButton("اجازه دادن") { _, _ ->
                pendingWeb = PendingWeb(request, resources, permissions)
                continueWebPermission()
            }
            .setOnCancelListener { runCatching { request.deny() } }
            .show()
    }

    fun onGeolocationPrompt(origin: String?, callback: GeolocationPermissions.Callback?) {
        if (callback == null) return
        val safeOrigin = origin?.let { safeHttpsOrigin(Uri.parse(it)) }
        if (safeOrigin == null || pendingWeb != null || pendingGeo != null) {
            callback.invoke(origin, false, false); return
        }
        val host = Uri.parse(safeOrigin).host ?: "این وب‌سایت"
        AlertDialog.Builder(activity)
            .setTitle("درخواست موقعیت مکانی")
            .setMessage("$host درخواست دسترسی به موقعیت مکانی دستگاه را دارد. موقعیت فقط پس از اجازه شما در اختیار سایت قرار می‌گیرد.")
            .setNegativeButton("رد کردن") { _, _ -> callback.invoke(safeOrigin, false, false) }
            .setPositiveButton("اجازه دادن") { _, _ ->
                pendingGeo = safeOrigin to callback
                continueGeoPermission()
            }
            .setOnCancelListener { callback.invoke(safeOrigin, false, false) }
            .show()
    }

    private fun continueWebPermission() {
        val pending = pendingWeb ?: return
        val missing = pending.permissions.filter {
            ContextCompat.checkSelfPermission(activity, it) != PackageManager.PERMISSION_GRANTED
        }.toTypedArray()
        if (missing.isEmpty()) {
            pendingWeb = null
            runCatching { pending.request.grant(pending.resources) }
        } else activity.requestPermissions(missing, WEB_PERMISSION_REQUEST)
    }

    private fun continueGeoPermission() {
        val pending = pendingGeo ?: return
        val required = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        if (required.any { ContextCompat.checkSelfPermission(activity, it) == PackageManager.PERMISSION_GRANTED }) {
            pendingGeo = null
            runCatching { pending.second.invoke(pending.first, true, false) }
        } else activity.requestPermissions(required, GEO_PERMISSION_REQUEST)
    }

    fun onRequestPermissionsResult(requestCode: Int, grantResults: IntArray): Boolean {
        when (requestCode) {
            WEB_PERMISSION_REQUEST -> {
                val pending = pendingWeb ?: return true
                val granted = grantResults.isNotEmpty() && pending.permissions.all {
                    ContextCompat.checkSelfPermission(activity, it) == PackageManager.PERMISSION_GRANTED
                }
                pendingWeb = null
                if (granted) runCatching { pending.request.grant(pending.resources) }
                else runCatching { pending.request.deny() }
                return true
            }
            GEO_PERMISSION_REQUEST -> {
                val pending = pendingGeo ?: return true
                val granted = grantResults.isNotEmpty() &&
                    (ContextCompat.checkSelfPermission(activity, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                     ContextCompat.checkSelfPermission(activity, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED)
                pendingGeo = null
                runCatching { pending.second.invoke(pending.first, granted, false) }
                return true
            }
        }
        return false
    }

    fun cancelPending() {
        pendingWeb?.let { runCatching { it.request.deny() } }; pendingWeb = null
        pendingGeo?.let { runCatching { it.second.invoke(it.first, false, false) } }; pendingGeo = null
    }

    private fun safeHttpsOrigin(uri: Uri): String? {
        if (!uri.scheme.equals("https", true) || uri.host.isNullOrBlank() || uri.userInfo != null || uri.port !in -1..65535) return null
        return Uri.Builder().scheme("https").encodedAuthority(uri.encodedAuthority).build().toString()
    }

    private fun permissionLabels(resources: Array<String>): String = resources.mapNotNull {
        when (it) {
            PermissionRequest.RESOURCE_VIDEO_CAPTURE -> "دوربین"
            PermissionRequest.RESOURCE_AUDIO_CAPTURE -> "میکروفون"
            else -> null
        }
    }.joinToString(" و ")
}
