# Install Android

Replaces rabbitOS on a Rabbit R1 with LineageOS 21 (Android 14). The procedure is recorded from two installs on two units. It is not verified on other units or firmware versions.

## Risks

| Risk | Detail |
|---|---|
| Data loss | The procedure erases the R1, including rabbitOS. |
| No official restore | Rabbit's published firmware ends at v0.8.293 (May 2025). A unit on rabbitOS 2.x cannot be restored from it. Mixing older boot images with a newer chain has caused boot loops. |
| Backup required | A full dump of the unit's own partitions is the only way back. Take it before any write, store it outside this repository, and never write another unit's dump. |
| Reduced protection | The bootloader stays unlocked and boot verification stays off. |
| Failure | A wrong step can leave the device unable to boot. Stop at every stop condition. Do not substitute other partitions, slots or older images. |

## Requirements

- USB data cable.
- `fastboot`, `curl`, `mke2fs` (from e2fsprogs), and r1metal installed as `r1` on `PATH` or at `~/r1`.
- `adb` for post-install setup.
- About 15 GB of free disk space.

## 1. Enable Developer Mode, Unlock, and Back Up

Ask the owner to use Rabbit's [OS3 companion site](https://www.rabbit.tech/support/article/unlock-bootloader-rabbit-r1)
for developer mode and bootloader unlock. The R1 must be linked, powered on, and online. In OS3, open
**Settings → R1**, request developer mode, review Rabbit's warranty warning, then use
**Device modification → Unlock**. Rabbit says enabling developer mode permanently voids the warranty
and that Rabbit Support will not assist with unlocking or third-party images.

Do not use r1_escape or mtkclient in this workflow. After the owner completes the site flow, use the
r1metal bootloader handoff and verify `fastboot getvar unlocked` reports `yes`. If it does not, stop
and return the R1 to rabbitOS; do not attempt a low-level unlock or edit security partitions.

Before any image write, require a verified same-unit raw backup and a known restore procedure. This
repository does not create or restore raw partition backups. Never substitute another unit's dump.

## One-Command Linux Installer

Start with the R1 booted into stock rabbitOS and connected over USB. From the repository root:

```bash
scripts/r1-muse install --stock-build '20260909.0/2.3.1(135282E)' --backup '/path/to/same-unit-r1OS-2.3.1-backup'
```

The Bash CLI checks the backup, prepares the pinned LineageOS image and BLE patch, detects the
USB port, and guides the Rabbit unlock and powered-off USB reconnect. It enters fastbootd and checks
for slot A, no pending OTA snapshots, and the tested partition sizes before asking you to type `INSTALL`.
It grows and flashes `system_a`, returns to bootloader Fastboot, verifies slot A again, and flashes
the checksum-checked `0x3` image to `vbmeta_a`. It erases and formats only userdata with Google's
paired Fastboot and Android `mke2fs`, then reboots. The host needs Bash, `adb`, `fastboot`, `curl`,
`unzip`, and the offline patcher's dependencies.

Finish Android setup, enable USB debugging, and authorize the computer. The CLI checks boot completion,
the pinned LineageOS build, and slot A. It sets display density to 200 dpi, checks the BLE privacy
property, and confirms the reported adapter address survives a Bluetooth restart. It then runs the
Muse app installer and offers optional USB token import. Press Enter at the token prompt to skip.
Phone pairing and the side-button key map are described in [Setup](setup.md).

If Android setup was interrupted, resume from the repository root:

```bash
scripts/r1-muse setup
```

The sequence booted on one R1 starting from the reported rabbitOS build above. Slot B installs,
stock restoration from the captured backup, and stability of the on-air BLE address remain
unverified. The CLI checks reported logical partition sizes against the tested layout. The
read-only preloader comparison of the full live allocation map was performed separately.

## Diagnose slot B

If fastbootd stays on B, the installer stops before the write prompt. Leave the R1 in fastbootd
and run `scripts/r1-muse inspect-slot`. It reads the slot, snapshot state, and partition sizes.
A pending snapshot, a zero-sized `system_b`, or an unknown layout blocks a B trial. The
diagnostic cannot measure free extents or group limits. Capture and inspect the live
`super` metadata separately before using this device for a B trial.

Record the same-unit backup and verify its checksums. The recovery path that booted on the test
R1 was r1metal stock restore with RabbitOS v0.8.293, followed by the OTA to 2.3.1. That restore
erases userdata. Direct restoration of the 2.3.1 backup remains unverified.

## Pinned Image Details

The installer uses LineageOS 21 (Android 14), build `lineage-21.0-20250621-UNOFFICIAL-arm64_bgN`.
This is the tested archive, not the newest build. Its recorded SHA-256 is
`2ad81102b6902737c182d791f0f88c0c1e31aa11e7f7d0c3e3864c49b04a4aa6`. Google GSI vbmeta is checked
against `f6da5489fd877cb69cf61fa721cfd6d77e530084aefe9b96664f818947ff61f6`. These hashes were recorded
during one install; they are not publisher signatures. The installer verifies both before writes.

## After First Boot

Wait for Android's setup. Join Wi-Fi. Then switch on Developer options (Settings > About > tap Build number
seven times) and USB debugging, plug in, and accept the prompt on the R1.

```sh
adb devices                                   # shows the R1 as "device"
adb shell getprop ro.build.version.release    # 14
adb shell wm size                             # 480x640
```

Continue with [Setup](setup.md).

## Recovery

- **dm-verity screen or power-off loop:** stop flashing. Re-read the unlock project's notes for your firmware.
  Flashing older boot or vbmeta images again is not a fix.
- **Cannot reach fastbootd:** a bootloader screen that says FASTBOOT is not fastbootd. `is-userspace` must say yes.
- **Nothing on USB:** try another cable and port, and close any browser tab that uses WebUSB.
- **Back to stock:** use only the verified same-unit restore procedure for the backup you made. This repository does not provide a raw-partition restore command.
