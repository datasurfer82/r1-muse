package dev.cameronpak.muser1

import org.junit.Assert.*
import org.junit.Test

class Mp3FramesTest {
    // MPEG2 Layer III, 32 kbps, 24 kHz, mono: 96 bytes a frame.
    private fun frame() = ByteArray(96).also {
        it[0] = 0xff.toByte(); it[1] = 0xf3.toByte(); it[2] = 0x44; it[3] = 0xc0.toByte()
    }

    @Test fun skipsTagAndJoinsSplitFrames() {
        val splitter = Mp3Frames()
        val data = "ID3junk".toByteArray() + frame() + frame()
        assertTrue(splitter.add(data.copyOfRange(0, 50)).isEmpty())
        val frames = splitter.add(data.copyOfRange(50, data.size - 10))
        assertEquals(1, frames.size)
        assertEquals(96, frames[0].data.size)
        assertEquals(24000, frames[0].sampleRate)
        assertEquals(1, frames[0].channels)
        assertEquals(1, splitter.add(data.copyOfRange(data.size - 10, data.size)).size)
    }

    @Test fun badHeaderResyncs() {
        val bad = byteArrayOf(0xff.toByte(), 0xe3.toByte(), 0, 0)
        assertEquals(1, Mp3Frames().add(bad + frame()).size)
    }
}
