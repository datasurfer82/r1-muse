package dev.cameronpak.muser1.transport

import dev.cameronpak.muser1.ConversationTurn
import org.json.JSONArray
import org.json.JSONObject

/** Stored chat rows -> turns, as Hanabi's Muse bridge reads them: rows may nest the message under payload. */
internal object SideChats {
    val id = Regex("[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
    fun turns(rows: JSONArray, session: String): List<ConversationTurn> {
        data class Row(val role: String, val text: String, val id: String, val seq: Long)
        val held = (0 until rows.length()).mapNotNull { i ->
            val row = rows.optJSONObject(i) ?: return@mapNotNull null
            val p = row.optJSONObject("payload") ?: JSONObject()
            fun s(k: String) = row.optString(k).ifBlank { p.optString(k) }
            if (s("session_id").isNotBlank() && session.isNotBlank() && s("session_id") != session) return@mapNotNull null
            val role = when (s("event_name").ifBlank { s("event") }) { "message.user" -> "user"; "message.assistant", "delta.message_done" -> "assistant"; "" -> s("role"); else -> return@mapNotNull null }
            if (role !in setOf("user", "assistant")) return@mapNotNull null
            if ((row.has("display_text_ready") && !row.optBoolean("display_text_ready", true)) || (p.has("display_text_ready") && !p.optBoolean("display_text_ready", true))) return@mapNotNull null
            var text = text(p).ifBlank { text(row) }
            if (role == "user") text = text.substringBefore("\n[file:").trim().takeUnless { it == "[Voice note]" } ?: ""
            text = text.replace(Regex("[\u2066-\u2069]"), "").trim()
            val widgets = row.optJSONArray("widgets") ?: p.optJSONArray("widgets")
            if (text.isBlank() && widgets != null) text = (0 until widgets.length()).joinToString("\n") { widgets.optJSONObject(it)?.optString("fallback_text").orEmpty() }.trim()
            if (text.isBlank()) null else Row(role, text, s("message_id").ifBlank { s("id") }, row.optLong("seq", p.optLong("seq")))
        }.sortedBy { it.seq }.distinctBy { it.id.ifBlank { "${it.seq}/${it.role}/${it.text}" } }
        val out = mutableListOf<ConversationTurn>()
        for (row in held) {
            if (row.role == "user") out += ConversationTurn(row.text, linkedMapOf())
            else {
                if (out.isEmpty()) out += ConversationTurn(null, linkedMapOf())
                out.last().replies[row.id.ifBlank { "s${row.seq}" }] = row.text }
        }
        return out
    }
    private fun text(o: JSONObject): String {
        o.optString("text").takeIf { it.isNotBlank() }?.let { return it }
        o.optString("display_text").takeIf { it.isNotBlank() }?.let { return it }
        for (key in listOf("segments", "transcript")) o.optJSONArray(key)?.let { a ->
            val parts = (0 until a.length()).mapNotNull { i ->
                val seg = a.optJSONObject(i) ?: return@mapNotNull null
                seg.optString("text").takeIf { it.isNotBlank() } ?: seg.optJSONArray("blocks")?.let { b ->
                    (0 until b.length()).joinToString("") { val x = b.optJSONObject(it); if (x?.optString("type") == "text") x.optString("text") else "" }.takeIf { it.isNotBlank() } }
            }
            if (parts.isNotEmpty()) return parts.joinToString("\n\n")
        }
        return o.optString("fallback_text")
    }
}
