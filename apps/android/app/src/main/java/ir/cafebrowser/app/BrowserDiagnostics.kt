package ir.cafebrowser.app

import android.content.Context
import java.io.File
import java.time.Instant

object BrowserDiagnostics {
    private const val FILE_NAME = "karsabt-browser-errors.log"
    private const val MAX_BYTES = 256 * 1024

    @Synchronized
    fun read(context: Context): String {
        return runCatching {
            val file = File(context.filesDir, FILE_NAME)
            if (!file.exists()) "" else file.readLines().takeLast(200).joinToString("\n")
        }.getOrDefault("")
    }

    @Synchronized
    fun clear(context: Context): Boolean {
        return runCatching {
            val file = File(context.filesDir, FILE_NAME)
            if (file.exists()) file.writeText("")
            true
        }.getOrDefault(false)
    }

    @Synchronized
    fun record(context: Context, source: String, code: String, description: CharSequence? = null) {
        runCatching {
            val file = File(context.filesDir, FILE_NAME)
            if (file.exists() && file.length() > MAX_BYTES) file.writeText("")
            val safeDescription = description?.toString()
                ?.replace(Regex("https?://\\S+"), "[url]")
                ?.take(300)
                .orEmpty()
            val safeSource = source.filter { it.isLetterOrDigit() || it == '-' || it == '_' }.take(40)
            file.appendText("[${Instant.now()}] [$safeSource] [${code.take(80)}] $safeDescription\n")
        }
    }
}
