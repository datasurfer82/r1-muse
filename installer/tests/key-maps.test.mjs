import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { patchImage, preparePatchedImages } from '../files.js';

const recipe = JSON.parse(await readFile(new URL('../recipe.json', import.meta.url), 'utf8'));

test('the recipe patches PTT and both wheel directions without shifting any other bytes', async () => {
  const system = recipe.steps.find(step => step.file === 'system.img');
  const product = recipe.steps.find(step => step.file === 'product.img');
  assert.equal(system.partition, 'system_{slot}');
  assert.equal(product.partition, 'product_{slot}');
  const cases = [
    [system, 'key 116   POWER\n', 'key 116 PAIRING\n'],
    [product, 'key 108   VOLUME_DOWN\nkey 103   VOLUME_UP\n', 'key 108     DPAD_DOWN\nkey 103     DPAD_UP\n'],
  ];
  for (const [step, original, expected] of cases) {
    const image = new Blob(['before', original, 'after']);
    const keys = step.patches.keyMaps;
    const patches = keys.map(patch => ({ ...patch, offset: patch.offset - keys[0].offset + 6 }));
    const output = await patchImage(image, patches, step.file);
    assert.equal(output.size, image.size);
    assert.equal(await output.text(), 'before' + expected + 'after');
    assert.equal(await image.text(), 'before' + original + 'after');
  }
});

test('the stable BLE patch and key maps can be selected independently or together', async () => {
  const step = recipe.steps.find(step => step.file === 'system.img');
  const [ptt] = step.patches.keyMaps, [ble] = step.patches.stableBle;
  const system = {
    ...step,
    patches: { keyMaps: [{ ...ptt, offset: 0 }], stableBle: [{ ...ble, offset: ptt.from.length }] },
  };
  const original = new Blob([ptt.from, ble.from]);
  const load = () => original;
  const noPatches = await preparePatchedImages([system], [], load);
  assert.equal(noPatches.size, 0);
  const keysOnly = await preparePatchedImages([system], ['keyMaps'], load);
  assert.equal(await keysOnly.get('system.img').text(), ptt.to + ble.from);
  const bleOnly = await preparePatchedImages([system], ['stableBle'], load);
  assert.equal(await bleOnly.get('system.img').text(), ptt.from + ble.to);
  const both = await preparePatchedImages([system], ['keyMaps', 'stableBle'], load);
  assert.equal(await both.get('system.img').text(), ptt.to + ble.to);
  assert.equal(both.get('system.img').size, original.size);
  assert.match(ble.to, /^bluetooth\.core\.gap\.le\.privacy\.enabled=false$/m);
  const mismatched = () => new Blob([ptt.from, ble.from.replace('#', 'x')]);
  await assert.rejects(preparePatchedImages([system], ['stableBle'], mismatched), /patch source bytes differ/);
  await preparePatchedImages([system], ['keyMaps'], mismatched);
});

test('a mismatch in the second wheel line fails the whole image', async () => {
  const image = new Blob(['abcd']);
  const patches = [{ offset: 0, from: 'ab', to: '12' }, { offset: 2, from: 'CE', to: '34' }];
  await assert.rejects(patchImage(image, patches, 'product.img'), /product\.img: patch source bytes differ at byte 2/);
  assert.equal(await image.text(), 'abcd');
});

test('patches reject overlap, out-of-bounds offsets, and byte length changes', async () => {
  const image = new Blob(['abc']);
  const overlapping = [{ offset: 0, from: 'ab', to: '12' }, { offset: 1, from: 'bc', to: '34' }];
  await assert.rejects(patchImage(image, overlapping, 'system.img'), /invalid patch/);
  await assert.rejects(patchImage(image, [{ offset: 2, from: 'bc', to: '34' }], 'system.img'), /invalid patch/);
  await assert.rejects(patchImage(image, [{ offset: 0, from: 'a', to: 'é' }], 'system.img'), /invalid patch/);
});
