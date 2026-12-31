package dev.cameronpak.muser1.transport

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SpaceRefTest {
    @Test fun webArtifactLink() {
        val w = JSONObject().put("kind", "web_artifact_build_completed").put("fallback_text", "[Plant Diary](https://agent.meta.ai/space/plant-diary)")
        assertEquals(listOf("plant-diary" to "Plant Diary"), SpaceRef.fromWidget(w))
    }
    @Test fun oldWidget() {
        val w = JSONObject().put("kind", "space_build_completed").put("data", JSONObject().put("space_slug", "meal-plan").put("display_name", "Meals").toString())
        assertEquals(listOf("meal-plan" to "Meals"), SpaceRef.fromWidget(w))
    }
    @Test fun otherHostsStayWebLinks() {
        assertNull(SpaceRef.fromUrl("https://example.com/space/plant-diary"))
        assertNull(SpaceRef.fromUrl("https://agent.meta.ai/chat/x"))
        assertEquals("plant-diary", SpaceRef.fromUrl("https://agent.meta.ai/space/plant-diary?x=1"))
    }
}
