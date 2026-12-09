# Protocol provenance

The protobuf-wire envelope, Noise transport framing, and Muse session behavior
were ported from Meta's Muse Gadget SDK at commit
`7e7123e2815d3e7e3c0f2ca330f576290ae6a6a9`:

- `linux/src/musegadget/noise/{_proto,envelope,framing,transport,noise_xx}.py`
- `linux/src/musegadget/muse_api.py`
- `esp32/components/muse/muse_chat_session.cpp`
- `esp32/components/muse/muse_chat_priv.h`
- `esp32/components/muse/muse_chat_link.c` (voice-note transcription from history)

The live call code was ported from the same SDK at commit
`1ed2f5a` (2026-12-04):

| File here | Ported from |
|---|---|
| `VoiceLink.kt` | `linux/src/musegadget/voice_call.py`, `video_call.py` |
| `CallJoin.kt` | `linux/src/musegadget/rtc/join.py` |
| `CallMedia.kt` | `linux/src/musegadget/rtc/stun.py`, `srtp.py`, `rtp.py`, `media.py` |

`SrtpTest.kt` checks the encryption port against outputs of the SDK's `srtp.py` on fixed inputs.

The phone link was written from the same SDK at commit `e1daf8d6` (2026-12-08):

| File here | Source |
|---|---|
| `gadget/GadgetSession.kt` | Written from the protocol description in `protocols/mgcommands.h` and `protocols/README.md`. Sealing follows `protocols/test-vectors/mg_session_seal_ref.py`. The tunnel (session state, data, credit) follows `protocols/test-vectors/mg_session_ref.py`. |
| `pairing/PairingServer.kt` (gadget setup, advertising) | `protocols/README.md` (Gadget setup v2), `portable/mg_link_setup/INTEGRATION.md`, `zephyr/src/mg_setup.c` |
| `com/musegadgets/lc3/` | Copied unchanged from `android/lc3-kotlin` (a Kotlin translation of Google's liblc3; see the `NOTICE` beside it). |
| `app/src/test/resources/mg-session-seal-v1.json` | Copied from `protocols/test-vectors/`. |

`GadgetSessionTest.kt` checks the token proof and the sealing against the SDK's test vectors.

Those portions are licensed under Apache License 2.0. See
`LICENSE-APACHE-2.0.txt`.
