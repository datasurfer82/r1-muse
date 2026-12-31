package dev.cameronpak.muser1

/** Splits a streamed MP3 into whole frames for MediaCodec, skipping any tag before the first. */
internal class Mp3Frames {
    data class Frame(val data: ByteArray, val sampleRate: Int, val channels: Int)

    private var pending = ByteArray(0)

    fun add(chunk: ByteArray): List<Frame> {
        pending += chunk
        val frames = mutableListOf<Frame>()
        var at = 0
        while (true) {
            while (at + 1 < pending.size &&
                !(pending[at] == 0xff.toByte() && pending[at + 1].toInt() and 0xe0 == 0xe0)
            ) at++
            if (at + 4 > pending.size) break
            val header = header(pending, at)
            if (header == null) {
                at++
                continue
            }
            if (at + header.bytes > pending.size) break
            frames += Frame(pending.copyOfRange(at, at + header.bytes), header.rate, header.channels)
            at += header.bytes
        }
        pending = pending.copyOfRange(at, pending.size)
        return frames
    }

    private data class Header(val bytes: Int, val rate: Int, val channels: Int)

    private fun header(data: ByteArray, at: Int): Header? {
        val b1 = data[at + 1].toInt() and 0xff
        val b2 = data[at + 2].toInt() and 0xff
        val b3 = data[at + 3].toInt() and 0xff
        val version = b1 shr 3 and 3
        if (version == 1 || b1 shr 1 and 3 != 1) return null // MPEG audio, Layer III
        val bitrateIndex = b2 shr 4
        val rateIndex = b2 shr 2 and 3
        if (bitrateIndex == 0 || bitrateIndex == 15 || rateIndex == 3) return null
        val v1 = version == 3
        val kbps = (if (v1) V1 else V2)[bitrateIndex - 1]
        val base = intArrayOf(44100, 48000, 32000)[rateIndex]
        val rate = when (version) {
            3 -> base
            2 -> base / 2
            else -> base / 4
        }
        val bytes = (if (v1) 144 else 72) * kbps * 1000 / rate + (b2 shr 1 and 1)
        return Header(bytes, rate, if (b3 shr 6 == 3) 1 else 2)
    }

    private companion object {
        val V1 = intArrayOf(32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)
        val V2 = intArrayOf(8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160)
    }
}
