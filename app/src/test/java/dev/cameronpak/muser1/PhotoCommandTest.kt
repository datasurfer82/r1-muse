package dev.cameronpak.muser1

import org.junit.Assert.*
import org.junit.Test

class PhotoCommandTest {
    @Test fun plainAsks() {
        assertEquals(PhotoCommand(false), PhotoCommand.parse("Can you take a photo?"))
        assertEquals(PhotoCommand(false), PhotoCommand.parse("What do you see?"))
        assertEquals(PhotoCommand(true), PhotoCommand.parse("Take a selfie"))
        assertNull(PhotoCommand.parse("I took a photo yesterday"))
        assertNull(PhotoCommand.parse("Show me a picture of Rome"))
    }

    @Test fun alarmPermissionOnlyGatesSettingAlarms() {
        assertTrue(GadgetCommands.needsExactAlarm("clock.set_timer"))
        assertTrue(GadgetCommands.needsExactAlarm("clock.set_alarm"))
        assertFalse(GadgetCommands.needsExactAlarm("camera.capture"))
        assertFalse(GadgetCommands.needsExactAlarm("clock.cancel_all"))
        assertFalse("display.show_animation" in GadgetCommands.cards)
    }
}
