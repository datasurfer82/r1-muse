package dev.cameronpak.muser1.transport

import org.json.JSONArray
import org.json.JSONObject
import java.net.URI

/**
 * Spaces in a chat. Older builds arrived as a space_build_completed widget carrying a slug. Newer ones
 * are web-artifact cards whose fallback is just a markdown link to agent.meta.ai/space/<slug>, so the
 * slug has to come out of the link.
 */
internal object SpaceRef {
    val slug = Regex("[a-z0-9][a-z0-9-]{0,63}")
    private val link = Regex("""(?:\[([^\]\n]{1,80})]\()?(https://[^\s"')\]>]+)""")

    fun fromUrl(url: String): String? = runCatching {
        val uri = URI(url)
        val host = uri.host?.lowercase() ?: return null
        if (uri.scheme != "https" || !(host == "agent.meta.ai" || host == "muse.ai" || host.endsWith(".muse.ai"))) return null
        val parts = uri.path.split('/').filter { it.isNotBlank() }
        if (parts.size < 2 || parts[0] !in setOf("space", "spaces")) return null
        parts[1].lowercase().takeIf { slug.matches(it) }
    }.getOrNull()

    fun fromText(text: String): List<Pair<String, String>> = link.findAll(text).mapNotNull { m ->
        fromUrl(m.groupValues[2].trimEnd('.', ','))?.let { it to m.groupValues[1].trim().ifBlank { pretty(it) } }
    }.distinctBy { it.first }.toList()

    fun pretty(slug: String) = slug.split('-').joinToString(" ") { it.replaceFirstChar { c -> c.uppercase() } }

    fun fromWidget(widget: JSONObject): List<Pair<String, String>> {
        val data = node(widget.opt("data"))
        if (data?.optString("construction_status") == "failed") return emptyList()
        val found = LinkedHashMap<String, String>()
        val kind = widget.optString("kind")
        if (kind == "space_build_completed" || "artifact" in kind) {
            val s = clean(data?.optString("space_slug")).ifBlank { clean(data?.optString("slug")) }
            if (slug.matches(s)) found[s] = clean(data?.optString("display_name")).ifBlank { clean(data?.optString("name")) }.ifBlank { pretty(s) }
        }
        for ((s, name) in from(widget)) if (s !in found || found[s] == pretty(s)) found[s] = name
        return found.toList()
    }

    fun from(value: Any?, depth: Int = 0): List<Pair<String, String>> {
        if (depth > 8) return emptyList()
        return when (value) {
            is JSONObject -> value.keys().asSequence().flatMap { from(value.opt(it), depth + 1) }.distinctBy { it.first }.toList()
            is JSONArray -> (0 until value.length()).flatMap { from(value.opt(it), depth + 1) }.distinctBy { it.first }
            is String -> {
                val direct = fromText(value)
                if (direct.isNotEmpty() || !value.trimStart().startsWith("{")) direct
                else runCatching { JSONObject(value) }.getOrNull()?.let { from(it, depth + 1) } ?: direct
            }
            else -> emptyList()
        }
    }

    private fun clean(text: String?) = text.orEmpty().replace(Regex("[\\u2066-\\u2069]"), "").let { if (it == "null") "" else it }.trim()
    fun node(value: Any?): JSONObject? = when (value) {
        is JSONObject -> value
        is String -> runCatching { JSONObject(value) }.getOrNull()
        else -> null
    }
}
