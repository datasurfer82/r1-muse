# Web installer preloader validation

The catcher is separate from the installation engine. It uses Web Serial for the MT6765's serial preloader (0e8d:2000, 115200), then releases that port before using the existing WebUSB fastboot transport. The protocol is the independently implemented READY / FASTBOOT byte exchange specified for this change; no reference implementation code is copied. The published Rabbit flasher describes selecting the short-lived MT65** Preloader, but its JavaScript source and license could not be retrieved for inspection in this environment. The r1_escape repository does not display a license; the rabbit_r1_boot_notes repository declares MIT. Neither repository's code was reused. The choice of Web Serial is based on the serial protocol and host VCOM driver, and still requires hardware validation; the official flasher's implementation has not been verified.

Run mocked tests with `node --test installer/tests/*.test.mjs`. Serve the installer over HTTPS or localhost in a desktop Chromium browser. Do not record device serial numbers, credentials, or personal content in logs or test reports.

## Manual hardware procedure

Use a backed-up R1, a direct USB data cable, and a host with serial and WebUSB access. Do not start installation or unlock, erase, flash, change slots, or enter fastbootd during these checks. Test on Windows, Linux, macOS and ChromeOS where available, recording browser version, OS, driver and permissions without identifying the device. Windows may need a MediaTek VCOM driver for preloader and a separate WinUSB fastboot driver; Linux may require serial-group and USB/udev permissions; macOS and ChromeOS depend on host driver support. Close other programs using the port.

1. With an R1 already displaying FASTBOOT, select Connect R1; verify bootloader connection and existing product, unlock, slot and archive preflight checks. Stop before installation.
2. Disconnect and power off the R1. Select Catch preloader, connect the cable, and quickly select MT65** Preloader in the serial chooser. Confirm the log shows READY, FASTBOOT, port release, and bootloader fastboot confirmation. If the fastboot USB device is not previously permitted, choose it with the separate button. Verify preflight still runs.
3. Repeat with prior serial permission; test cancellation both in the browser chooser (dismiss it) and while waiting, a missed window, unplugging during the handshake, and a manual retry from a powered-off device. Confirm errors are visible, no automatic retries occur, and the manual fastboot method remains usable.
4. Check an unavailable driver or denied permission produces actionable feedback; verify fastboot and serial use distinct permissions. Confirm no device is left claimed after failure. Confirm no flash, erase, slot change, unlock or fastbootd command occurs in these tests.
5. If a dm-verity error or bootloop occurs, stop; do not repeatedly attempt fastbootd. Save a sanitized log and consult [r1metal](https://github.com/nesdeq/r1metal-rabbit-r1) recovery guidance.

The browser chooser itself is controlled by Chromium and cannot be closed by the page; dismiss it to complete cancellation. A first-time chooser must be answered within the preloader's roughly 1.5-second enumeration window.
