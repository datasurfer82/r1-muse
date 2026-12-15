// MediaTek preloader serial handshake. This module never sends firmware commands.
export const FILTER = { usbVendorId: 0x0e8d, usbProductId: 0x2000 };
const ready = new TextEncoder().encode('READY');
const fastboot = new TextEncoder().encode('FASTBOOT');

export async function catchPreloader(port, { signal, timeout = 4000, log = () => {} } = {}) {
  const controller = new AbortController();
  const stop = () => controller.abort(signal?.reason || new Error('Cancelled'));
  if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(() => controller.abort(new Error('Timed out waiting for READY')), timeout);
  let reader, writer, opened = false;
  const bounded = promise => new Promise((resolve, reject) => {
    const abort = () => reject(controller.signal.reason);
    if (controller.signal.aborted) return abort();
    controller.signal.addEventListener('abort', abort, { once: true });
    promise.then(value => { controller.signal.removeEventListener('abort', abort); resolve(value); },
      error => { controller.signal.removeEventListener('abort', abort); reject(error); });
  });
  try {
    // If open completes after cancellation, close it instead of leaking the port.
    const opening = port.open({ baudRate: 115200 });
    opening.then(() => { if (controller.signal.aborted) port.close().catch(() => {}); }, () => {});
    await bounded(opening); opened = true;
    log('Preloader serial port opened at 115200; waiting for READY.');
    reader = port.readable.getReader();
    let matched = 0;
    for (;;) {
      const { value, done } = await bounded(reader.read());
      if (done) throw new Error('Preloader disconnected before READY');
      for (const byte of value) {
        matched = byte === ready[matched] ? matched + 1 : (byte === ready[0] ? 1 : 0);
        if (matched === ready.length) break;
      }
      if (matched === ready.length) break;
    }
    log('Received READY; sending FASTBOOT.');
    writer = port.writable.getWriter();
    await bounded(writer.write(fastboot));
    log('FASTBOOT sent; releasing preloader port.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
    if (reader) { try { await reader.cancel(); } catch (_) {} reader.releaseLock(); }
    if (writer) { try { writer.releaseLock(); } catch (_) {} }
    if (opened) { try { await port.close(); } catch (_) {} }
  }
}
