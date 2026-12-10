package dev.cameronpak.muser1

import android.content.Context
import dev.cameronpak.muser1.transport.MuseConnection
import kotlinx.coroutines.runBlocking
import java.io.File

/**
 * Local addition: the files of a Space (a small web app Muse built). A Space's published bundle sits in
 * the workspace under ts-spaces/<slug>/.space-build: index.html and whatever it refers to. Files are
 * fetched with the gadget's file call and kept, so a Space opens again without the network.
 */
internal object SpaceFiles {
    val slug = Regex("[a-z0-9][a-z0-9-]{0,63}")
    /** The live Muse link, set by the main screen. */
    @Volatile var link: (() -> MuseConnection?)? = null
    fun host(slug: String) = "$slug.space.invalid" // an address of its own per Space, so saved data stays apart
    fun dir(context: Context, slug: String) = File(File(context.filesDir, "spaces"), slug)
    private fun local(context: Context, slug: String, path: String): File? {
        if (!this.slug.matches(slug) || path.isBlank() || path.split('/').any { it.isBlank() || it == ".." || it == "." }) return null
        return File(dir(context, slug), path)
    }
    /** A file of the bundle: the kept copy, or with [refresh] a new one from the workspace when it can be had. Blocks. */
    fun read(context: Context, slug: String, path: String, refresh: Boolean = false): ByteArray? {
        val file = local(context, slug, path) ?: return null
        if (!refresh && file.length() > 0) return runCatching { file.readBytes() }.getOrNull()
        val fresh = link?.invoke()?.let { c -> runBlocking { runCatching { c.file("workspace/ts-spaces/$slug/.space-build/$path") }.getOrNull() } }
        if (fresh != null) { runCatching { file.parentFile?.mkdirs(); file.writeBytes(fresh) }; return fresh }
        return if (file.length() > 0) runCatching { file.readBytes() }.getOrNull() else null
    }
    /** Fetch the entry page; when it changed, drop the other kept files so they are fetched again. Blocks. */
    fun prepare(context: Context, slug: String): Boolean {
        val entry = local(context, slug, "index.html") ?: return false
        val old = if (entry.length() > 0) runCatching { entry.readBytes() }.getOrNull() else null
        val now = read(context, slug, "index.html", refresh = true) ?: return false
        if (old != null && !old.contentEquals(now)) dir(context, slug).listFiles()?.filter { it.name != "index.html" }?.forEach { it.deleteRecursively() }
        return true
    }
    fun forget(context: Context, slug: String) {
        if (!this.slug.matches(slug)) return
        runCatching { dir(context, slug).deleteRecursively(); File(File(context.filesDir, "spaces"), "$slug.html").delete() }
    }
    fun mime(path: String) = when (path.substringAfterLast('.', "").lowercase()) {
        "html", "htm" -> "text/html"; "js", "mjs" -> "text/javascript"; "css" -> "text/css"; "json", "map" -> "application/json"
        "svg" -> "image/svg+xml"; "png" -> "image/png"; "jpg", "jpeg" -> "image/jpeg"; "webp" -> "image/webp"; "gif" -> "image/gif"; "ico" -> "image/x-icon"
        "woff2" -> "font/woff2"; "woff" -> "font/woff"; "ttf" -> "font/ttf"; "otf" -> "font/otf"; "wasm" -> "application/wasm"
        "mp3" -> "audio/mpeg"; "wav" -> "audio/wav"; "ogg" -> "audio/ogg"; "m4a" -> "audio/mp4"; "mp4" -> "video/mp4"; "webm" -> "video/webm"
        "txt" -> "text/plain"; else -> "application/octet-stream"
    }
}
