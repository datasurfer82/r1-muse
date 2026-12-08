# Release Log

## 1.2.1 (2026-12-07)

- After an avatar change, the old avatar's clips no longer play beside the new picture. The app deletes them when the avatar changes and fetches the new ones again 10 minutes, one hour and six hours later.

Not tested: the avatar change fix has not run against a real avatar change.

## 1.2 (2026-12-07)

### Live Call (Experimental)

- A spoken conversation with Muse. Double press the side button to start. Press once, or tap **End**, to stop.
- Muse's live picture of the avatar is shown, and its mouth moves as it speaks.
- On a network that blocks the picture, the call continues as voice only.
- The avatar swells with Muse's voice, and the listening bars follow the microphone.

### New Things Muse Can Do on the R1

| Request | What happens |
|---|---|
| "Take a photo and tell me what you see" | Muse takes one photo. The camera opens on screen while it does. Refused while the device is locked. |
| "How much battery do you have?" | Muse reads the battery level and charging state. |
| "Show me a picture of ..." | Muse can show a picture from the web as well as one it made. |
| "Clear the screen" | Muse takes its picture away and the avatar returns. |

### Settings

| Setting | Use |
|---|---|
| **Agent > Live call** | Starts or ends a call. |
| **Agent > Ignored from Muse** | Lists what Muse sent that the app does not handle yet. |
| **More > Version** | Shows the version and whether a newer one is out. |

### Other Changes

- The app checks for a newer release once a day and says so. It does not install anything.
- The app connects only to the two servers the Muse gadget SDK lists.
- When the device is removed in the Muse app, the app deletes the pairing, history, avatar, pictures and unsent notes.
- A single press of the side button now waits 0.4 seconds before it turns the screen off, to tell it from a double press.
- Hotel pictures and web pictures are refused from addresses on the device or the home network.

### Not Tested

The four new requests in the table above have run on no device. The voice-only fallback has not run. Live calls
were tested on one R1 with one avatar. See [Known Limitations](docs/setup.md#known-limitations).

## 1.1 (2026-12-07)

- An avatar that Muse provides only with a light animation backdrop is shown in a cutout on black. It showed as a pale box in 1.0.
- **Settings > Appearance > Avatar shape** sets the cutout shape and how much of the backdrop is cut.
- `scripts/install.sh` installs the newest release first, so running it again is an update. It no longer needs a GitHub login.

## 1.0 (2026-12-05)

First public version.
