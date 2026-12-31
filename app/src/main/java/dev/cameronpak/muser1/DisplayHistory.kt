package dev.cameronpak.muser1

import android.content.Context
import android.util.AtomicFile
import android.widget.Toast
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

internal data class ConversationTurn(
    var user: String? = null,
    val replies: LinkedHashMap<String, String> = linkedMapOf(),
    val translationTarget: String? = null,
) {
    val answer get() = replies.values.joinToString("\n\n")
}

internal fun encodeHistory(turns: List<ConversationTurn>): String = JSONArray().apply {
    turns.forEach { turn ->
        put(JSONObject().put("translation_target", turn.translationTarget ?: JSONObject.NULL).put("user", turn.user ?: JSONObject.NULL).put("replies", JSONArray().apply {
            turn.replies.forEach { (id, text) -> put(JSONObject().put("id", id).put("text", text)) }
        }))
    }
}.toString()

internal fun decodeHistory(text: String): List<ConversationTurn> {
    val rows = JSONArray(text)
    return (0 until rows.length()).map { index ->
        val row = rows.getJSONObject(index)
        ConversationTurn(if (row.isNull("user")) null else row.getString("user"), linkedMapOf<String, String>().apply {
            val replies = row.getJSONArray("replies")
            for (replyIndex in 0 until replies.length()) {
                val reply = replies.getJSONObject(replyIndex)
                put(reply.getString("id"), reply.getString("text"))
            }
        }, row.optString("translation_target").takeIf { it.isNotBlank() && it != "null" })
    }
}

/** Local text only, one file per chat (the main chat keeps its old file). App-lifetime writer orders clear after updates. */
internal class DisplayHistory(context: Context) {
    private val dir = context.noBackupFilesDir
    private val writes = Channel<Triple<String, File, String>>(Channel.UNLIMITED)
    private val lock = Any()
    private val latest = mutableMapOf<String, String>()
    @Volatile private var chat = ""

    fun use(session: String) { chat = session }
    private fun file(session: String) = if (session.isBlank()) File(dir, "display-history.json")
        else File(File(dir, "chats").apply { mkdirs() }, session.filter { it.isLetterOrDigit() || it in "._-" } + ".json")

    init {
        val app = context.applicationContext
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            for ((_, target, text) in writes) {
                val file = AtomicFile(target)
                try {
                    val output = file.startWrite()
                    try { output.write(text.toByteArray(Charsets.UTF_8)); file.finishWrite(output) } catch (error: Exception) { file.failWrite(output); throw error }
                } catch (_: Exception) {
                    withContext(Dispatchers.Main) { Toast.makeText(app, UiText.translate(app, "Couldn't save display history."), Toast.LENGTH_LONG).show() }
                }
            }
        }
    }

    suspend fun load(): List<ConversationTurn> = withContext(Dispatchers.IO) {
        synchronized(lock) {
            val session = chat; val file = file(session)
            val text = latest[session] ?: if (file.exists()) AtomicFile(file).readFully().toString(Charsets.UTF_8) else "[]"
            decodeHistory(text).also { latest[session] = text }
        }
    }

    fun save(turns: List<ConversationTurn>) {
        synchronized(lock) {
            val session = chat; val text = encodeHistory(turns); latest[session] = text
            check(writes.trySend(Triple(session, file(session), text)).isSuccess)
        }
    }

    /** A chat file placed by the importer while the app was running must be read from disk. */
    fun forget(session: String) { synchronized(lock) { latest.remove(session) } }
}
