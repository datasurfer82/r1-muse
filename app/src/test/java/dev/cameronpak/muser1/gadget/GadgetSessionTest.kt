package dev.cameronpak.muser1.gadget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Vectors from muse-gadget-sdk, protocols/test-vectors/mg-token-proof-v1.json ("basic"). */
class GadgetSessionTest {
    private fun hex(value: String) = value.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
    private fun text(value: ByteArray) = value.joinToString("") { "%02x".format(it) }

    @Test fun proofKeyMatchesTheVector() {
        assertEquals("7c9c28d12e5dc82cc662be493e7bed30e723ce4e10a46550980d707033eadcb0",
            text(GadgetSession.proofKey("mga_test_access_0123456789abcdef", "homelink-1a2b3c")))
    }

    @Test fun exchangeMatchesTheVector() {
        val sent = ArrayList<String>()
        val key = GadgetSession.proofKey("mga_test_access_0123456789abcdef", "homelink-1a2b3c")
        val session = GadgetSession({ key }, { 50 }, { _, bytes -> sent += text(bytes) }, nonce = { hex("f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff") })
        session.onControl(hex("2200000102030405060708090a0b0c0d0e0f"))
        assertEquals("2201f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff8f66c11f1890be851fd7195fa0283fc3f484df5d74a846136e2137ca49f6ee1d", sent.last())
        session.onControl(hex("22029eabb78d6e131853e6f6900270309def6a51a35f37bb24d96e70aaed0e5d6388"))
        assertEquals("220301", sent.last())
        assertTrue(session.proved)
    }

    @Test fun wrongConfirmDoesNotProve() {
        val sent = ArrayList<String>()
        val key = GadgetSession.proofKey("mga_test_access_0123456789abcdef", "homelink-1a2b3c")
        val session = GadgetSession({ key }, { 50 }, { _, bytes -> sent += text(bytes) })
        session.onControl(hex("2200000102030405060708090a0b0c0d0e0f"))
        session.onControl(hex("2202" + "00".repeat(32)))
        assertEquals("220300", sent.last())
        assertTrue(!session.proved)
    }

    @Test fun noKeyAnswersNotFound() {
        val sent = ArrayList<String>()
        GadgetSession({ null }, { 50 }, { _, bytes -> sent += text(bytes) }).onControl(hex("2200000102030405060708090a0b0c0d0e0f"))
        assertEquals("1922010500", sent.last())
    }

    /** From protocols/test-vectors/mg-session-seal-v1.json, every entry of "vectors". */
    @Test fun sealingMatchesTheVectors() {
        val file = java.io.File("src/test/resources/mg-session-seal-v1.json").readText()
        val vectors = org.json.JSONObject(file).getJSONArray("vectors")
        assertTrue(vectors.length() > 0)
        for (i in 0 until vectors.length()) {
            val v = vectors.getJSONObject(i)
            val keys = GadgetSession.sealKeys(hex(v.getString("K")), hex(v.getString("client_nonce")), hex(v.getString("device_nonce")), v.getString("node_id"))
            assertEquals(v.getString("enc_key"), text(keys.first)); assertEquals(v.getString("mac_key"), text(keys.second))
            val plain = v.getString("plaintext").toByteArray()
            val sealed = GadgetSession.seal(keys.first, keys.second, v.getInt("direction"), v.getInt("counter"), plain)
            assertEquals(v.getString("sealed"), text(sealed))
            assertEquals(v.getString("plaintext"), String(GadgetSession.unseal(keys.first, keys.second, v.getInt("direction"), v.getInt("counter"), sealed)!!))
        }
    }
}
