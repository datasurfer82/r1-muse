package dev.cameronpak.muser1.transport

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Test

class SideChatsTest {
    @Test fun rows() {
        val turns = SideChats.turns(JSONArray("""[
          {"seq":2,"payload":{"event_name":"message.assistant","message_id":"a","session_id":"s","segments":[{"blocks":[{"type":"text","text":"hi "},{"type":"text","text":"there"}]}]}},
          {"seq":1,"payload":{"event_name":"message.user","message_id":"u","session_id":"s","display_text":"hello\n[file:x]"}},
          {"seq":3,"payload":{"event_name":"message.user","message_id":"z","session_id":"other","display_text":"nope"}}
        ]"""), "s")
        assertEquals(1, turns.size); assertEquals("hello", turns[0].user); assertEquals("hi there", turns[0].answer)
    }
}
