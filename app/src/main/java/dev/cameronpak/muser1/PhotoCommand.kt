package dev.cameronpak.muser1

/** A photo the owner plainly asked this device to take. */
internal data class PhotoCommand(val front: Boolean) {
    companion object {
        private val ASK = Regex(
            """\b(take|snap|capture|shoot)\b[^?.!]{0,24}\b(photo|picture|pic|selfie|shot)\b|\bselfie\b|\bwhat (do you|can you) see\b|\bwhat am i looking at\b|\blook at this\b""",
            RegexOption.IGNORE_CASE,
        )
        private val FRONT = Regex("""\b(selfie|front camera|photo of me|picture of me)\b""", RegexOption.IGNORE_CASE)

        fun parse(text: String): PhotoCommand? =
            if (ASK.containsMatchIn(text)) PhotoCommand(FRONT.containsMatchIn(text)) else null
    }
}

internal object GadgetCommands {
    val cards = setOf("display.show_weather", "display.show_score", "display.show_card")
    fun needsExactAlarm(command: String) = command == "clock.set_timer" || command == "clock.set_alarm"
}
