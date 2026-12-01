package ir.cafebrowser.app

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Bundle
import org.json.JSONObject

class ProfileBridgeProvider : ContentProvider() {
    companion object {
        const val AUTHORITY = "ir.cafebrowser.app.profilebridge"
        val URI: Uri = Uri.parse("content://$AUTHORITY")
        const val METHOD_PUBLISH = "publishTabs"
        const val METHOD_GET = "getTabs"
        const val METHOD_CLEAR = "clearTabs"
        private const val PREFS = "karsabt_profile_bridge"
    }
    override fun onCreate(): Boolean = true
    override fun call(method: String, arg: String?, extras: Bundle?): Bundle {
        val slot = extras?.getInt("slot", 0) ?: 0
        if (slot !in 1..4) return Bundle().apply { putString("error", "invalid_slot") }
        val preferences = requireNotNull(context).getSharedPreferences(PREFS, 0)
        val key = "profile_$slot"
        return when (method) {
            METHOD_PUBLISH -> {
                val snapshot = JSONObject().put("slot", slot)
                    .put("tabs", org.json.JSONArray(extras?.getString("tabs") ?: "[]"))
                    .put("activeTabId", extras?.getInt("activeTabId", -1) ?: -1)
                    .put("updatedAt", System.currentTimeMillis())
                preferences.edit().putString(key, snapshot.toString()).commit()
                Bundle().apply { putBoolean("ok", true) }
            }
            METHOD_GET -> {
                val raw = preferences.getString(key, null)
                    ?: JSONObject().put("slot", slot).put("tabs", org.json.JSONArray()).put("activeTabId", -1).toString()
                Bundle().apply { putString("snapshot", raw) }
            }
            METHOD_CLEAR -> {
                preferences.edit().remove(key).commit()
                Bundle().apply { putBoolean("ok", true) }
            }
            else -> Bundle().apply { putString("error", "unknown_method") }
        }
    }
    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = throw UnsupportedOperationException("Use ContentResolver.call")
    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = throw UnsupportedOperationException("Use ContentResolver.call")
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = throw UnsupportedOperationException("Use ContentResolver.call")
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = throw UnsupportedOperationException("Use ContentResolver.call")
}