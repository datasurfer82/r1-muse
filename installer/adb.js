// adb over WebUSB: the part of the protocol that setting up Muse needs.
// One stream at a time. Works with an R1 whose system does not ask for a debugging key (CipherOS 6).

export const FILTER = { classCode: 0xff, subclassCode: 0x42, protocolCode: 0x01 };
const CNXN = 0x4e584e43, AUTH = 0x48545541, OPEN = 0x4e45504f, OKAY = 0x59414b4f, CLSE = 0x45534c43, WRTE = 0x45545257;
const VERSION = 0x01000001, CHUNK = 64 * 1024;
const text = new TextDecoder();
const bytes = new TextEncoder();

export class AdbError extends Error {}

export class Adb {
  constructor(device) { this.device = device; this.last = 0; this.max = 4096; }

  /** Asks the person to pick the device. Must run from a click. */
  static async request() {
    const link = new Adb(await navigator.usb.requestDevice({ filters: [FILTER] }));
    await link.open();
    return link;
  }

  /** A device the person already allowed, if one is attached and running Android now. */
  static async known() {
    for (const device of await navigator.usb.getDevices()) {
      const link = new Adb(device);
      try { await link.open(); return link; } catch (error) { if (error.busy) throw error; }
    }
    return null;
  }

  async open() {
    const d = this.device;
    await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    for (const face of d.configuration.interfaces) {
      const alt = face.alternates.find(a => a.interfaceClass === FILTER.classCode &&
        a.interfaceSubclass === FILTER.subclassCode && a.interfaceProtocol === FILTER.protocolCode);
      if (!alt) continue;
      try { await d.claimInterface(face.interfaceNumber); } catch (_) {
        await this.close();
        throw Object.assign(new AdbError('Another program on this computer is holding the R1. Quit it (for adb: adb kill-server) and try again.'), { busy: true });
      }
      this.in = alt.endpoints.find(e => e.direction === 'in' && e.type === 'bulk').endpointNumber;
      this.out = alt.endpoints.find(e => e.direction === 'out' && e.type === 'bulk').endpointNumber;
      await this.send(CNXN, VERSION, 1024 * 1024, bytes.encode('host::\0'));
      for (;;) {
        const got = await Promise.race([this.receive(), new Promise(done => setTimeout(() => done(null), 5000))]);
        if (!got) { await this.close(); throw new AdbError('The R1 did not answer.'); }
        if (got.command === AUTH) { await this.close(); throw new AdbError('This R1 asks for a debugging key, which this page cannot give.'); }
        if (got.command === CNXN) { this.max = Math.min(got.second, CHUNK); return; }
      }
    }
    await d.close();
    throw new AdbError('This device is not running Android with USB debugging.');
  }

  async close() { try { await this.device.close(); } catch (_) { /* already gone */ } }

  async send(command, first, second, payload = new Uint8Array(0)) {
    const head = new DataView(new ArrayBuffer(24));
    let sum = 0;
    for (const byte of payload) sum = (sum + byte) >>> 0;
    [command, first, second, payload.length, sum, (command ^ 0xffffffff) >>> 0].forEach((value, i) => head.setUint32(i * 4, value, true));
    await this.device.transferOut(this.out, head.buffer);
    if (payload.length) await this.device.transferOut(this.out, payload);
  }

  async receive() {
    const head = (await this.device.transferIn(this.in, 24)).data;
    if (head.byteLength !== 24) throw new AdbError('The R1 sent a broken reply.');
    const size = head.getUint32(12, true), data = new Uint8Array(size);
    for (let have = 0; have < size;) {
      const part = (await this.device.transferIn(this.in, size - have)).data;
      data.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), have);
      have += part.byteLength;
    }
    return { command: head.getUint32(0, true), first: head.getUint32(4, true), second: head.getUint32(8, true), data };
  }

  /** Runs one service, sends it the input if there is any, and returns all it printed. */
  async run(service, input = null, progress = () => {}) {
    const local = ++this.last, printed = [];
    let remote = 0, closed = false;
    const until = async wanted => {
      while (!closed) {
        const got = await this.receive();
        if (got.second !== local) continue;
        if (got.command === OKAY) { remote = got.first; if (wanted === OKAY) return; }
        else if (got.command === WRTE) { printed.push(got.data); await this.send(OKAY, local, got.first); }
        else if (got.command === CLSE) { closed = true; if (remote) await this.send(CLSE, local, remote); }
      }
    };
    await this.send(OPEN, local, 0, bytes.encode(service + '\0'));
    await until(OKAY);
    if (closed && !remote) throw new AdbError('The R1 refused: ' + service.split(' ')[0]);
    if (input) {
      const blob = input instanceof Blob ? input : new Blob([input]);
      for (let at = 0; at < blob.size && !closed; at += this.max) {
        await this.send(WRTE, local, remote, new Uint8Array(await blob.slice(at, at + this.max).arrayBuffer()));
        await until(OKAY);
        progress(Math.min(1, (at + this.max) / blob.size));
      }
    }
    await until(CLSE);
    return text.decode(await new Blob(printed).arrayBuffer());
  }

  async shell(command) { return (await this.run('shell:' + command)).replace(/\r/g, '').trim(); }

  /** Installs an APK, keeping the app's data if it is already there. */
  async install(apk, progress) {
    const said = (await this.run('exec:cmd package install -r -S ' + apk.size, apk, progress)).trim();
    if (!said.startsWith('Success')) throw new AdbError('Install failed: ' + (said || 'no reply'));
  }

  /** Restarts the device into its bootloader (fastboot). The link ends here. */
  async bootloader() { try { await this.run('reboot:bootloader'); } catch (_) { /* the device left */ } await this.close(); }
}
