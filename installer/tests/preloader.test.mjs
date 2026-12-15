import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catchPreloader } from '../preloader.js';

function port(chunks) {
  const events = [];
  const p = { events, async open(opts) { events.push(['open', opts]); }, async close() { events.push(['close']); },
    readable: { getReader() { return { async read() { const value = chunks.shift(); return value ? { value: new TextEncoder().encode(value) } : { done: true }; }, async cancel() {}, releaseLock() { events.push(['reader released']); } }; } },
    writable: { getWriter() { return { async write(value) { events.push(['write', [...value]]); }, releaseLock() { events.push(['writer released']); } }; } } };
  return p;
}
test('fragmented READY triggers exactly the raw command and releases the port', async () => {
  const p = port(['noiseRE', 'A', 'DY']); await catchPreloader(p);
  assert.deepEqual(p.events.find(e => e[0] === 'write')[1], [...new TextEncoder().encode('FASTBOOT')]);
  assert.deepEqual(p.events.at(-1), ['close']);
  assert.equal(p.events[0][1].baudRate, 115200);
});
test('disconnect before READY does not send a command', async () => {
  const p = port(['REA']); await assert.rejects(catchPreloader(p), /disconnected/);
  assert.equal(p.events.some(e => e[0] === 'write'), false); assert.deepEqual(p.events.at(-1), ['close']);
});
test('timeout cancels a pending read and closes', async () => {
  const p = port([]); p.readable.getReader = () => ({ read: () => new Promise(() => {}), async cancel() {}, releaseLock() {} });
  await assert.rejects(catchPreloader(p, { timeout: 10 }), /Timed out/); assert.deepEqual(p.events.at(-1), ['close']);
});
test('cancellation closes without writing', async () => {
  const p = port([]), controller = new AbortController();
  p.readable.getReader = () => ({ read: () => new Promise(() => {}), async cancel() {}, releaseLock() {} });
  const result = catchPreloader(p, { signal: controller.signal }); setTimeout(() => controller.abort(new Error('cancelled')), 5);
  await assert.rejects(result, /cancelled/); assert.equal(p.events.some(e => e[0] === 'write'), false); assert.deepEqual(p.events.at(-1), ['close']);
});
