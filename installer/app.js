import { catchPreloader, FILTER as PRELOADER } from './preloader.js';
import { Fastboot, FILTER as IN_FASTBOOT } from './fastboot.js';
import { Adb, FILTER as IN_ANDROID } from './adb.js';
import { entries, preparePatchedImages, sha256 } from './files.js';
import { createR1 } from './r1.js';

const $ = id => document.getElementById(id);
const recipe = await (await fetch('recipe.json')).json();
$('version').textContent = 'Installer ' + recipe.installer + ' · Muse app ' + recipe.app;
const state = { link: null, demo: false, files: null, checks: {}, step: 'connect' };
const patchSwitches = { keyMaps: 'patch-switch', stableBle: 'ble-patch-switch' };
const wait = ms => new Promise(done => setTimeout(done, ms));

/** When the computer will not hand the R1 to the browser, says what to do on this system. */
function blocked(error) {
  if (!/SecurityError|NetworkError|InvalidStateError/.test(error.name) && !/access denied|claim|open/i.test(error.message)) return error.message;
  const system = navigator.userAgentData?.platform || navigator.platform || '';
  if (/win/i.test(system)) return 'Windows has no driver that lets Chrome reach the R1 in this mode. Install the Google USB Driver, or give the R1 the WinUSB driver with Zadig, then unplug, plug in and try again. Details are on the Recovery page.';
  if (/linux/i.test(system)) return 'Linux is not letting Chrome reach the R1. Add a udev rule for USB vendor 0e8d (the android-udev-rules package has one), then unplug, plug in and try again. Details are on the Recovery page.';
  return 'Another program on this computer is holding the R1. Quit Android tools (for adb: adb kill-server), then try again.';
}

// Every line goes to the Logs page and the installation activity panel.
const lines = [];
function log(kind, message) {
  const line = new Date().toTimeString().slice(0, 8) + '  ' + kind.padEnd(5) + ' ' + message;
  lines.push(line);
  $('log').textContent = lines.join('\n');
  $('tail').textContent = lines.slice(-40).join('\n');
  $('tail').scrollTop = 1e6;
  $('lines').textContent = lines.length;
}

function toast(text) {
  $('toast').lastElementChild.textContent = text; $('toast').hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => $('toast').hidden = true, 3500);
}

/** The connection status travels with the model. */
function pill(kind, text, top = text) {
  const status = $('pill');
  const label = document.body.dataset.page === 'install' ? text : top;
  status.className = 'pill ' + kind;
  if (status.lastElementChild.textContent !== label) status.lastElementChild.textContent = label;
  status.dataset.label = text;
  status.dataset.shortLabel = top;
}

// The 3D R1 mirrors what the real one is doing.
let r1 = null;
try {
  r1 = createR1();
  $('scene').prepend(r1.canvas);
  r1.ready.catch(error => {
    r1.canvas.hidden = true;
    $('model-fallback').hidden = false;
    console.warn('No R1 model:', error);
  });
} catch (error) { $('model-fallback').hidden = false; console.warn('No 3D view:', error); }
const standby = { left: 'R1', right: 'USB-C', big: '↑', word: 'Waiting for link', foot: 'STANDBY', percent: 0, look: 'dash', view: 'connect' };
const preview = { left: 'MUSE', right: '● LIVE', big: '', word: '', foot: 'HOLD TO TALK', look: 'muse', view: 'idle', percent: 0 };
let screen = standby;
function renderFace() {
  const page = document.body.dataset.page;
  r1?.show(page === 'home' && state.step === 'connect' ? preview : screen, page === 'install');
}

function face({ left, right = '', big, word, foot, percent = 0, look = '', view = 'front' }) {
  screen = { left, right, big, word, foot, percent, look, view };
  renderFace();
}

function focusHeading(heading) {
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

function page(name, focus = false) {
  const previous = document.body.dataset.page;
  const installing = name === 'install';
  const canvas = r1?.canvas;
  const before = previous === 'home' && installing ? canvas?.getBoundingClientRect() : null;
  for (const button of document.querySelectorAll('nav button')) {
    const current = button.dataset.page === name;
    button.classList.toggle('on', current);
    if (current) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  document.querySelectorAll('.page').forEach(node => node.classList.toggle('on', node.id === name));
  if (installing && previous !== 'install') $('install-device').append($('device'));
  if (!installing && previous === 'install') {
    for (const animation of canvas?.getAnimations() ?? []) animation.cancel();
    document.querySelector('.brand').after($('device'));
  }
  document.body.dataset.page = name;
  renderFace();
  const status = $('pill');
  if (status.dataset.label) pill(status.classList[1], status.dataset.label, status.dataset.shortLabel);
  if (focus) {
    document.querySelector('main').scrollTop = 0;
    window.scrollTo(0, 0);
    focusHeading(installing ? $('stage').querySelector('.install-task > :not([hidden]) h2') : $(name).querySelector('h1'));
  }
  if (!before?.height || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // Keep the live model at its old size and position, then slide it into the new layout.
  const after = canvas.getBoundingClientRect();
  const x = before.left + before.width / 2 - after.left - after.width / 2;
  const y = Math.max(before.top, -before.height) + before.height / 2 - after.top - after.height / 2;
  canvas.animate([
    { transform: `translate(${x}px, ${y}px) scale(${before.height / after.height})` },
    { transform: 'none' },
  ], { duration: 680, easing: 'cubic-bezier(.22, 1, .36, 1)' });
}
for (const button of document.querySelectorAll('nav button')) button.onclick = () => page(button.dataset.page, true);
for (const button of document.querySelectorAll('[data-go]')) button.onclick = () => page(button.dataset.go, true);
$('begin').onclick = () => page('install', true);

function show(step) {
  state.step = step;
  const index = ['connect', 'check', 'run', 'muse', 'done'].indexOf(step);
  const focused = document.activeElement.closest('[data-install-step]');
  for (const panel of $('stage').querySelectorAll('[data-install-step]')) panel.hidden = panel.dataset.installStep !== step;
  for (const [i, item] of Array.from($('steps').children).entries()) {
    item.className = i < index ? 'past' : i === index ? 'now' : '';
    if (i === index) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  }
  if (focused?.hidden && document.body.dataset.page === 'install') {
    const heading = $('stage').querySelector('.install-task > :not([hidden]) h2');
    focusHeading(heading);
    heading.scrollIntoView({ block: 'nearest' });
  }
  $('badge').textContent = { connect: 'Idle', check: 'Checks', run: '0%', muse: 'Muse', done: 'Done' }[step];
}

$('save').onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain' }));
  link.download = 'r1-muse-install-log.txt'; link.click();
};

$('archive-link').textContent = recipe.archive.name;
$('archive-link').href = recipe.archive.page;
$('archive-facts').textContent = `${recipe.archive.name}\n${recipe.archive.size.toLocaleString('en')} bytes\nsha256 ${recipe.archive.sha256}`;
$('archive-facts').style.whiteSpace = 'pre-wrap';
if (!('usb' in navigator)) {
  $('connect').disabled = true;
  $('support').textContent = $('connect-note').textContent = 'This browser cannot reach USB devices, so it cannot install. Open this page in Chrome on a computer. Demo mode, under Settings, still works here.';
}

// What the simulator pretends the device answers.
const pretend = { product: 'k65v1_64_bsp', unlocked: 'yes', 'current-slot': 'a', 'is-userspace': 'no' };
const getvar = name => state.demo ? pretend[name] : state.link.getvar(name);

function simulate(on) {
  if (state.step === 'run') return;
  state.demo = on; $('demo-switch').checked = on;
  $('mode').textContent = on ? 'CipherOS 6 · Demo' : 'CipherOS 6';
  if (on) { log('INFO', 'Demo mode on: no device is touched.'); page('install', true); connected(); }
  else location.reload();
}
$('demo-switch').onchange = event => simulate(event.target.checked);

let catching = null;
$('catch').disabled = !navigator.serial || !navigator.usb;
if (!navigator.serial) $('catch-status').textContent = 'Web Serial is unavailable. Use manual fastboot entry and Connect R1.';
$('cancel-catch').onclick = () => { catching?.abort(new Error('Cancelled by user')); $('catch-status').textContent = 'Cancelled. If a browser chooser is open, dismiss it to finish.'; };
$('catch').onclick = async () => {
  if (catching) return;
  pill('wait', 'Waiting for the preloader');
  face({ left: 'R1', right: 'USB-C', big: '↑', word: 'Connect the USB cable', foot: 'PRELOADER', look: 'dash', view: 'usb' });
  const controller = catching = new AbortController();
  $('catch').disabled = true; $('cancel-catch').hidden = false; $('pick-fastboot').hidden = true;
  $('catch-status').textContent = 'Connect the powered-off R1 and quickly choose MT65** Preloader in the browser picker.';
  log('INFO', 'Waiting for the preloader serial port selection.');
  try {
    // The browser picker requires a user gesture and cannot be dismissed by the page.
    const port = await navigator.serial.requestPort({ filters: [PRELOADER] });
    if (controller.signal.aborted) throw controller.signal.reason;
    await catchPreloader(port, { signal: controller.signal, log: message => log('INFO', message) });
    pill('ok', 'Preloader caught · Waiting for fastboot');
    face({ left: 'R1', right: 'USB', big: '✓', word: 'Preloader caught', foot: 'WAITING FOR FASTBOOT', look: 'ok' });
    $('catch-status').textContent = 'Preloader released. Waiting for fastboot; if requested, choose the fastboot device.';
    log('INFO', 'Waiting for bootloader fastboot USB re-enumeration.');
    let picked = null;
    $('pick-fastboot').hidden = false;
    $('pick-fastboot').onclick = async () => {
      try { const selected = await Fastboot.request(message => log('R1', message)); if (catching === controller && !controller.signal.aborted) picked = selected; else await selected.close(); }
      catch (error) { log('ERR', 'Fastboot selection: ' + error.message); }
    };
    const end = Date.now() + 30000;
    while (Date.now() < end && !controller.signal.aborted) {
      const link = picked || await Fastboot.known(message => log('R1', message)); picked = null;
      if (link) {
        try {
          const mode = await Promise.race([link.getvar('is-userspace'), new Promise((_, reject) => setTimeout(() => reject(new Error('Fastboot confirmation timed out')), 3000))]);
          if (mode === 'no') {
            state.link = link; log('OK', 'Bootloader fastboot confirmed.');
            $('pick-fastboot').hidden = true; await connected(); return;
          }
          log('INFO', 'Fastboot interface found, but bootloader mode was not confirmed.');
        } catch (error) { log('ERR', 'Fastboot confirmation: ' + error.message); }
        await link.close();
      }
      await wait(500);
    }
    throw controller.signal.reason || new Error('Timed out waiting for bootloader fastboot. Choose Connect R1 if it appears later.');
  } catch (error) {
    log('ERR', 'Preloader catcher: ' + error.message);
    $('catch-status').textContent = error.name === 'NotFoundError' ? 'No preloader selected. Power off and retry, or use manual fastboot entry.' : blocked(error);
    if (state.step === 'connect' && $('on-android').hidden) {
      pill('wait', 'Waiting for Rabbit R1');
      screen = standby;
      renderFace();
    }
  } finally {
    catching = null; $('catch').disabled = false; $('cancel-catch').hidden = true; $('pick-fastboot').hidden = true;
  }
};

$('connect').onclick = async () => {
  try {
    // The R1 may be in fastboot or running Android. Either is offered, and the page says which it found.
    const device = await navigator.usb.requestDevice({ filters: [IN_FASTBOOT, IN_ANDROID] });
    $('connect-note').textContent = ''; $('on-android').hidden = true;
    const fast = new Fastboot(device, text => log('R1', text));
    if (await fast.open().then(() => true, () => false)) { state.link = fast; return await connected(); }
    const adb = new Adb(device); await adb.open();
    const version = await adb.shell('getprop ro.build.version.release');
    log('OK', 'R1 found running Android ' + version + '.');
    $('unit-state').textContent = 'ONLINE'; $('unit').textContent = 'Android ' + version + ' · not in fastboot';
    pill('ok', 'Rabbit R1 detected · running Android', 'Rabbit R1 · Android');
    face({ left: 'R1', right: 'USB', big: '✓', word: 'Android detected', foot: 'CONNECTED', look: 'ok' });
    $('on-android').hidden = false;
    $('to-fastboot-now').onclick = async () => {
      $('on-android').hidden = true; log('INFO', 'Restarting the R1 into fastboot.'); pill('busy', 'Restarting into fastboot', 'Restarting');
      rebooting('Entering fastboot');
      $('connect-note').before($('again'));
      $('again-hint').hidden = true;
      await adb.bootloader(); await reconnect('no'); await connected();
    };
    $('muse-now').onclick = async () => { $('on-android').hidden = true; await adb.close(); muse(); };
  } catch (error) { if (error.name === 'NotFoundError') return; log('ERR', error.message); $('connect-note').textContent = blocked(error); }
};

async function connected() {
  const product = await getvar('product'), slot = await getvar('current-slot');
  log('OK', 'Connected: ' + product);
  $('unit').textContent = 'Fastboot · slot ' + String(slot).toUpperCase();
  $('unit-state').textContent = 'ONLINE'; $('unit-state').className = 'on';
  pill('ok', 'Rabbit R1 detected · Ready to begin', 'Rabbit R1 · Fastboot');
  toast('Rabbit R1 connected');
  face({ left: 'R1', right: 'USB', big: '✓', word: 'Rabbit R1', foot: 'SLOT ' + String(slot).toUpperCase() + ' · READY', look: 'ok' });
  await wait(state.demo ? 900 : 300);
  show('check');
  await check();
}

function mark(key, label, ok, detail) {
  state.checks[key] = ok;
  let item = $('check-' + key);
  if (!item) { item = document.createElement('li'); item.id = 'check-' + key; $('checks').append(item); }
  item.className = ok === null ? '' : ok ? 'ok' : 'bad';
  const text = document.createElement('span'); text.append(label, Object.assign(document.createElement('small'), { textContent: detail }));
  item.replaceChildren(text, Object.assign(document.createElement('em'), { textContent: ok === null ? 'WAITING' : ok ? 'PASSED' : 'FAILED' }));
  ready();
}

async function check() {
  $('checks').innerHTML = ''; state.checks = {}; state.files = null; $('file-row').classList.toggle('done', state.demo);
  state.archiveSelection = null; state.patchPreparation = null; state.patchInputs = null;
  $('archive').value = '';
  $('start').disabled = true;
  pill('busy', 'Preflight verification', 'Preflight');
  face({ left: 'CHECK', right: 'CIPHER', big: 'SCAN', word: 'Verifying', foot: 'PREFLIGHT', look: 'busy' });
  const names = { product: 'Device is a Rabbit R1', unlocked: 'Bootloader unlocked' };
  for (const [name, wanted] of Object.entries(recipe.require)) {
    const got = await getvar(name);
    if (state.demo) await wait(350);
    mark(name, names[name] || name, got === wanted, name + ': ' + (got ?? 'no answer'));
  }
  // Either slot will do. The slot that gets installed is read again once the R1 is in fastbootd.
  state.slot = await getvar('current-slot');
  mark('slot', 'Active slot found', state.slot === 'a' || state.slot === 'b', 'slot ' + String(state.slot ?? 'unknown').toUpperCase() + ' now; the install follows the R1 if it changes');
  $('locked-help').hidden = state.checks.unlocked !== false;
  if (!state.archiveSelection) {
    mark('archive', 'CipherOS archive', state.demo ? true : null, state.demo ? 'simulated' : 'not chosen yet');
    await checkPatches();
  }
  if (!state.demo && !state.archiveSelection && !Object.values(state.checks).includes(false)) {
    pill('ok', 'Fastboot connected · Choose the CipherOS archive');
    face({ left: 'CHECK', right: 'CIPHER', big: '…', word: 'Choose the archive', foot: 'PREFLIGHT' });
  }
}
$('rerun').onclick = check;

$('archive').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  const selection = {};
  state.archiveSelection = selection;
  state.files = null; state.patchPreparation = null; state.patchInputs = null;
  $('file-row').classList.remove('done');
  mark('archive', 'CipherOS archive', null, 'checking 0%');
  checkPatches();
  pill('busy', 'Verifying the CipherOS archive');
  try {
    if (file.size !== recipe.archive.size) throw new Error('wrong size: not the expected archive');
    const sum = await sha256(file, done => {
      if (state.archiveSelection !== selection) throw new Error('Archive selection changed');
      mark('archive', 'CipherOS archive', null, 'checking ' + Math.round(done * 100) + '%');
      face({ left: 'CHECK', right: 'CIPHER', big: Math.round(done * 100) + '%', word: 'Verifying CipherOS', foot: 'PREFLIGHT', percent: done * 100, look: 'busy' });
    });
    if (sum !== recipe.archive.sha256) throw new Error('checksum differs');
    const files = await entries(file);
    if (state.archiveSelection !== selection) return;
    const missing = recipe.steps.filter(step => step.file && !files[step.file]).map(step => step.file);
    if (missing.length) throw new Error('missing ' + missing.join(', '));
    mark('archive', 'CipherOS archive', true, 'sha256 ' + sum.slice(0, 12) + '… matches');
    const archiveFocused = document.activeElement === event.target;
    $('file-row').classList.add('done');
    if (archiveFocused) $('backup').focus();
    log('OK', 'Archive checksum ' + sum.slice(0, 8) + '…' + sum.slice(-6));
    state.files = files;
    state.patchInputs = new Map();
    await checkPatches();
  } catch (error) {
    if (state.archiveSelection !== selection) return;
    mark('archive', 'CipherOS archive', false, error.message);
    log('ERR', 'Archive: ' + error.message);
  }
};

function selectedPatches() {
  return Object.keys(patchSwitches).filter(option => $(patchSwitches[option]).checked);
}

async function checkPatches() {
  const result = (ok, detail) => mark('patches', 'Firmware patches', ok, detail);
  const options = selectedPatches();
  if (!options.length) {
    state.patchPreparation = null;
    return result(true, 'all patches disabled in Settings');
  }
  if (state.demo) return result(true, 'simulated');
  if (!state.files) return result(null, 'waiting for the archive');
  const optionKey = options.join();
  if (state.patchPreparation?.optionKey !== optionKey) {
    const files = state.files, inputs = state.patchInputs;
    const images = preparePatchedImages(recipe.steps, options, name => {
      if (!inputs.has(name)) inputs.set(name, files[name]());
      return inputs.get(name);
    });
    state.patchPreparation = { optionKey, images };
  }
  const preparation = state.patchPreparation;
  result(null, 'checking the selected patches');
  try {
    const images = await preparation.images;
    if (state.patchPreparation === preparation) result(true, [...images.keys()].join(' and ') + ' verified');
  } catch (error) {
    if (state.patchPreparation === preparation) {
      result(false, error.message);
      log('ERR', error.message);
    }
  }
}

for (const id of Object.values(patchSwitches)) $(id).onchange = checkPatches;

function ready() {
  const passed = state.checks.archive === true && state.checks.patches === true &&
    Object.values(state.checks).every(value => value === true);
  $('start').disabled = !(passed && $('backup').checked && $('word').value.trim() === 'INSTALL');
  if (passed && state.step === 'check') {
    pill('ok', 'Preflight passed', 'Preflight passed');
    face({ left: 'CHECK', right: 'CIPHER', big: '✓', word: 'Ready to install', foot: 'PREFLIGHT', look: 'ok' });
  } else if (state.step === 'check' && Object.hasOwn(state.checks, 'archive') && Object.values(state.checks).includes(false)) {
    pill('bad', 'Review the preflight checks');
    face({ left: 'CHECK', big: '!', word: 'Check requirements', foot: 'PREFLIGHT' });
  }
}
$('backup').onchange = ready; $('word').oninput = ready;
$('back').onclick = () => location.reload();
$('restart').onclick = () => location.reload();

/** Waits for the R1 to come back after a restart. A new USB identity needs one click from the person. */
async function reconnect(userspace) {
  let picked = null; // the device the person chose; it is used as it is, never opened a second time
  for (let tries = 0; ; tries++) {
    await wait(2000);
    const link = picked || await Fastboot.known(text => log('R1', text));
    picked = null;
    if (link) {
      if (await link.getvar('is-userspace').catch(() => null) === userspace) { state.link = link; $('again').hidden = true; $('again-go').onclick = null; return; }
      await link.close();
    }
    if (tries === 12) { // about 25 seconds: an R1 that Chrome already knows comes back before this
      $('again').hidden = false;
      log('INFO', 'The R1 restarted. Chrome needs you to choose it again: use Choose the R1 in Chrome.');
      toast('Your turn: choose the R1 in Chrome again');
      $('again-go').onclick = async () => { try { picked = await Fastboot.request(text => log('R1', text)); } catch (_) { /* cancelled */ } };
    }
  }
}

const short = step => step.chip || (step.partition ? step.partition.replace('_{slot}', '') : step.op);

function rebooting(word) {
  face({ left: 'POWER', right: 'USB', big: '↻', word, foot: 'KEEP IT PLUGGED IN', look: 'busy' });
}

$('start').onclick = async () => {
  const files = state.files, options = selectedPatches(), preparation = state.patchPreparation;
  for (const id of Object.values(patchSwitches)) $(id).disabled = true;
  show('run');
  $('run-recovery').before($('again'));
  $('again-hint').hidden = false;
  const steps = recipe.steps, began = Date.now();
  const clock = setInterval(() => { $('clock').textContent = Math.round((Date.now() - began) / 1000) + 's elapsed'; }, 1000);
  $('chips').innerHTML = '';
  steps.forEach((step, i) => $('chips').append(Object.assign(document.createElement('li'), { id: 'chip-' + i, textContent: short(step) })));
  pill('busy', 'Installing CipherOS', 'Flashing CipherOS');
  log('INFO', 'The operator confirmed that the R1 will be erased.');
  const finished = [];
  try {
    let images = new Map();
    if (options.length && !state.demo) {
      if (preparation?.optionKey !== options.join()) throw new Error('Verify the firmware patches before starting the installation.');
      images = await preparation.images;
    }
    state.patchPreparation = null; state.patchInputs = null;
    for (const [i, step] of steps.entries()) {
      const named = step.partition?.replace('{slot}', state.slot ?? 'a');
      const title = step.say || (step.op === 'flash' ? 'Writing ' + named : step.op === 'erase' ? 'Erasing ' + named : 'Checking');
      $('chip-' + i).className = 'now'; $('run-title').textContent = title;
      const overall = fraction => {
        const percent = Math.round((i + fraction) / steps.length * 100);
        $('bar').value = percent; $('pct').textContent = $('badge').textContent = percent + '%';
        if (state.demo && (step.op === 'mode' || step.op === 'reboot')) {
          pill('busy', title, 'Restarting');
          rebooting(title);
        } else {
          pill('busy', 'Installing CipherOS', 'Installing CipherOS');
          face({ left: 'INSTALL', right: 'SLOT ' + String(state.slot).toUpperCase(), big: percent + '%', word: title, foot: 'DO NOT UNPLUG', percent, look: 'busy' });
        }
      };
      overall(0); log('INFO', title);
      if (state.demo) { for (let p = 0; p <= 1; p += .25) { overall(p); await wait(220); } }
      else await run(step, overall, files, images);
      finished.push(title); $('chip-' + i).className = 'past';
    }
    $('bar').value = 100; $('pct').textContent = '100%';
    state.systemInstalled = true;
    state.keyMapsInstalled = options.includes('keyMaps');
    state.stableBleInstalled = options.includes('stableBle');
    face({ left: 'CIPHER', right: '● LIVE', big: '✓', word: 'CipherOS installed', foot: 'STARTING', look: 'ok' });
    pill('ok', 'CipherOS 6 installed', 'Rabbit R1 · CipherOS');
    log('OK', 'Install finished.'); toast('CipherOS installed on Rabbit R1');
    clearInterval(clock);
    await muse();
  } catch (error) {
    log('ERR', error.message);
    log('ERR', 'Stopped. Finished before the error: ' + (finished.join('; ') || 'nothing') + '.');
    $('run-title').textContent = 'Stopped: ' + error.message;
    $('run-recovery').hidden = false;
    pill('bad', 'Stopped', 'Stopped');
    face({ left: 'STOP', big: '!', word: 'Stopped', foot: 'SEE THE LOG' });
  } finally { clearInterval(clock); }
};

async function run(step, progress, files, images) {
  step = { ...step, partition: step.partition?.replace('{slot}', state.slot), is: step.is?.replace('{slot}', state.slot) };
  const link = () => state.link;
  if (step.op === 'mode') {
    if (await link().getvar('is-userspace') === step.userspace) return;
    pill('busy', step.say, 'Restarting');
    rebooting(step.say);
    await link().reboot(step.userspace === 'yes' ? 'fastboot' : 'bootloader');
    await reconnect(step.userspace);
  } else if (step.op === 'slot') {
    // The R1's bootloader goes back to slot A whenever it restarts into fastbootd, so the slot is read here, after that restart.
    const now = await link().getvar('current-slot');
    if (now !== 'a' && now !== 'b') throw new Error('The R1 did not say which slot is active');
    if (now !== state.slot) log('INFO', 'The R1 moved to slot ' + now.toUpperCase() + ' when it restarted. Installing there.');
    state.slot = now;
  } else if (step.op === 'check') {
    const got = await link().getvar(step.var);
    if (got !== step.is) throw new Error(step.var + ' is ' + got + ', expected ' + step.is);
  } else if (step.op === 'wipe-super') {
    await link().wipeSuper(await files[step.file]());
  } else if (step.op === 'flash') {
    const image = images.get(step.file) ?? await files[step.file]();
    if (step.logical) await link().resize(step.partition, image);
    await link().flash(step.partition, image, progress);
    if (images.delete(step.file)) log('OK', 'Patched ' + step.file + ' written');
  } else if (step.op === 'erase') {
    await link().erase(step.partition);
  } else if (step.op === 'reboot') {
    pill('busy', step.say, 'Restarting');
    rebooting(step.say);
    await link().reboot();
  } else throw new Error('Unknown step: ' + step.op);
}

// Muse: once Android is up, the page does over adb what scripts/install.sh does from a terminal.
const PKG = 'dev.cameronpak.muser1';
const GRANTS = ['RECORD_AUDIO', 'CAMERA', 'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'POST_NOTIFICATIONS', 'BLUETOOTH_CONNECT', 'BLUETOOTH_SCAN', 'BLUETOOTH_ADVERTISE'];
function row(id, kind, detail) {
  const item = $(id); item.className = kind === 'now' ? '' : kind;
  item.querySelector('small').textContent = detail;
  item.querySelector('em').textContent = { ok: 'PASSED', bad: 'FAILED', now: 'WORKING' }[kind];
}

/** Waits for the R1 to show up running Android. Chrome needs one click for it. */
async function android() {
  let link = null;
  $('m-pick-go').onclick = async () => { try { link = await Adb.request(); } catch (error) { if (error.busy) $('m-note').textContent = error.message; } };
  for (let tries = 0; !link; tries++) {
    try { link = await Adb.known(); } catch (error) { if (!link) $('m-note').textContent = error.message; }
    if (link) break;
    if (tries === 2) { $('m-pick').hidden = false; toast('Your turn: choose the R1 in Chrome again'); }
    await wait(2000);
  }
  $('m-pick').hidden = true; $('m-note').textContent = '';
  return link;
}

function finish(auto) {
  $('done-auto').hidden = $('tag-muse').hidden = !auto; $('done-manual').hidden = auto;
  $('done-pairing-help').hidden = !auto;
  $('tag-system').hidden = !state.systemInstalled;
  $('tag-keys').hidden = !state.keyMapsInstalled;
  $('tag-stable-ble').hidden = !state.stableBleInstalled;
  $('reset-after-install').hidden = !state.systemInstalled;
  $('unit').textContent = auto ? 'Android · Muse installed' : 'Android · Set up Muse manually';
  $('done-title').textContent = auto ? 'Muse is on your R1' : state.systemInstalled ? 'CipherOS is on your R1' : 'Finish setting up Muse';
  $('done-sub').textContent = auto ? 'Last step: pair it with Muse on your phone.' : 'Continue with the manual setup steps below.';
  const result = auto ? 'Muse installed' : state.systemInstalled ? 'CipherOS installed' : 'Manual Muse setup';
  face(auto ? { left: 'MUSE', right: '', big: '', word: '', foot: 'PAIR WITH MUSE', look: 'muse' } : { left: 'R1', right: '', big: state.systemInstalled ? '✓' : '→', word: result, foot: 'SET UP MUSE', look: state.systemInstalled ? 'ok' : '' });
  pill(auto || state.systemInstalled ? 'ok' : 'wait', result);
  show('done');
}

async function muse() {
  show('muse');
  let skipped = false;
  $('m-skip').onclick = () => { skipped = true; finish(false); };
  pill('busy', 'Setting up Muse', 'Setting up Muse');
  const say = word => face({ left: 'MUSE', right: 'ADB', big: '…', word, foot: 'KEEP IT PLUGGED IN', look: 'busy' });
  try {
    if (state.demo) {
      for (const [id, detail, word] of [['m-link', 'Android 15', 'Starting Android'], ['m-app', 'Muse', 'Installing Muse'], ['m-wifi', 'online', 'Joining Wi-Fi'], ['m-token', 'stored', 'Setting up Muse']]) { say(word); row(id, 'now', 'working'); await wait(500); if (skipped) return; row(id, 'ok', detail); }
      return finish(true);
    }
    if (state.systemInstalled) {
      rebooting('Starting Android');
      pill('busy', 'Waiting for Android to start');
    } else say('Waiting for Android');
    row('m-link', 'now', 'waiting for the R1 to start');
    const adb = await android();
    if (skipped) return adb.close();
    while (await adb.shell('getprop sys.boot_completed') !== '1') await wait(2000);
    const screen = await adb.shell('wm size');
    if (!screen.includes('480x640')) throw new Error('That device is not an R1 (its screen is ' + screen + '). Nothing was installed.');
    row('m-link', 'ok', 'Android ' + await adb.shell('getprop ro.build.version.release'));
    log('OK', 'R1 reached over adb.');
    if (state.keyMapsInstalled) {
      const layout = '/product/usr/keylayout/och1970_holl_key.kl';
      const wheel = await adb.shell(`dumpsys input | grep -Fq 'KeyLayoutFile: ${layout}' && cat '${layout}'`).catch(() => '');
      const mapped = /^key +103 +DPAD_UP$/m.test(wheel) && /^key +108 +DPAD_DOWN$/m.test(wheel);
      log(mapped ? 'OK' : 'WARN', mapped ? 'Android loaded the DPAD wheel map.' : 'Could not verify the DPAD wheel map in Android.');
      if (skipped) return adb.close();
    }
    if (state.stableBleInstalled) {
      const privacy = await adb.shell('getprop bluetooth.core.gap.le.privacy.enabled').catch(() => '');
      const disabled = privacy === 'false';
      log(disabled ? 'OK' : 'WARN', disabled ? 'Android reports BLE address rotation disabled.' : 'Could not verify the stable BLE address setting in Android.');
      if (skipped) return adb.close();
    }
    pill('ok', 'Android connected · Setting up Muse', 'Setting up Muse');

    say('Installing Muse'); row('m-app', 'now', 'fetching the app');
    let apk = await fetch('muse.apk').then(reply => reply.ok ? reply.blob() : null).catch(() => null);
    if (apk && await apk.slice(0, 2).text() !== 'PK') apk = null;
    if (!apk) {
      $('m-apk').hidden = false;
      apk = await new Promise(done => { $('m-apk-in').onchange = event => event.target.files[0] && done(event.target.files[0]); });
      $('m-apk').hidden = true;
    }
    await adb.install(apk, part => row('m-app', 'now', Math.round(part * 100) + '% sent'));
    row('m-app', 'now', 'granting permissions');
    for (const grant of GRANTS) await adb.shell(`pm grant ${PKG} android.permission.${grant}`);
    await adb.shell(`cmd appops set ${PKG} SCHEDULE_EXACT_ALARM allow`);
    await adb.shell(`dumpsys deviceidle whitelist +${PKG}`);
    const service = `${PKG}/${PKG}.SideButtonService`, on = await adb.shell('settings get secure enabled_accessibility_services');
    if (!on.includes(service)) await adb.shell('settings put secure enabled_accessibility_services ' + (on && on !== 'null' ? on + ':' + service : service));
    await adb.shell('settings put secure accessibility_enabled 1');
    await adb.shell(`cmd notification allow_listener ${PKG}/${PKG}.MusicListener`);
    await adb.shell(`cmd package set-home-activity ${PKG}/.MainActivity`);
    await adb.shell('wm density 200');                   // the stock 320 draws everything oversized on this screen
    await adb.shell('locksettings set-disabled true');   // no swipe screen: a press wakes straight into Muse
    await adb.shell('input keyevent KEYCODE_WAKEUP'); await adb.shell('wm dismiss-keyguard'); // the first start leaves the swipe screen up, over Muse
    await adb.shell(`am start -n ${PKG}/.MainActivity`);
    const version = (await adb.shell(`dumpsys package ${PKG}`)).match(/versionName=(\S+)/);
    row('m-app', 'ok', 'Muse ' + (version ? version[1] : '') + ', set as the home screen');
    log('OK', 'Muse installed and set as the home screen.');

    say('Join Wi-Fi on the R1'); row('m-wifi', 'now', 'waiting for the R1 to join a network');
    const online = async () => (await adb.shell('cmd wifi status')).includes('Wifi is connected to');
    const quote = word => "'" + word.replace(/'/g, "'\\''") + "'";
    let join = null;
    $('m-wifi-ask').onsubmit = event => { event.preventDefault(); if ($('m-ssid').value.trim()) join = { name: $('m-ssid').value.trim(), pass: $('m-pass').value }; $('m-pass').value = ''; };
    for (let tries = 0; !await online(); tries++) {
      if (skipped) return adb.close();
      if (!tries) {
        await adb.shell('cmd wifi set-wifi-enabled enabled'); await adb.shell('cmd wifi start-scan'); await wait(3000);
        const names = new Set((await adb.shell('cmd wifi list-scan-results')).split('\n').map(line => (line.match(/^\s*\S+\s+\d+\s+-?\d+\s+\S+\s+(.*?)\s+\[/) || [])[1]).filter(Boolean));
        $('m-ssids').replaceChildren(...[...names].map(name => Object.assign(document.createElement('option'), { value: name })));
        $('m-wifi-ask').hidden = false; toast('Your turn: put the R1 on Wi-Fi');
      }
      if (join) {
        row('m-wifi', 'now', 'joining ' + join.name); $('m-note').textContent = '';
        await adb.shell('cmd wifi connect-network ' + quote(join.name) + (join.pass ? ' wpa2 ' + quote(join.pass) : ' open'));
        join = null;
        for (let checks = 0; checks < 8 && !await online(); checks++) await wait(2000);
        if (!await online()) { $('m-note').textContent = 'The R1 did not get on that network. Check the name and password, or join on the R1 itself.'; row('m-wifi', 'now', 'waiting for the R1 to join a network'); }
        continue;
      }
      await wait(2000);
    }
    $('m-wifi-ask').hidden = true; row('m-wifi', 'ok', 'online'); log('OK', 'R1 is on Wi-Fi.');

    say('SDK token'); row('m-token', 'now', 'waiting for a token');
    const stored = () => adb.shell(`run-as ${PKG} sh -c 'test ! -e files/pending-sdk-token && test -s no_backup/credentials.enc && echo yes'`);
    while (await stored() !== 'yes') {
      $('m-token-ask').hidden = false; toast('Your turn: paste a Muse SDK token');
      await new Promise(done => { $('m-token-ask').onsubmit = event => { event.preventDefault(); if ($('m-token-in').value.trim()) done(); }; });
      if (skipped) return adb.close();
      const token = new TextEncoder().encode($('m-token-in').value.trim());
      $('m-token-in').value = ''; $('m-note').textContent = ''; row('m-token', 'now', 'sending');
      await adb.run(`exec:run-as ${PKG} sh -c 'umask 077; mkdir -p files; head -c ${token.length} > files/pending-sdk-token'`, token);
      token.fill(0);
      await adb.shell('input keyevent KEYCODE_WAKEUP'); await adb.shell('wm dismiss-keyguard');
      await adb.shell('input keyevent KEYCODE_HOME'); await wait(1000);
      await adb.shell(`am start -n ${PKG}/.MainActivity`); await wait(3000);
      if (await stored() !== 'yes') { $('m-note').textContent = 'Muse on the R1 has not taken that token. Check it and send it again.'; row('m-token', 'now', 'waiting for a token'); }
    }
    $('m-token-ask').hidden = true; row('m-token', 'ok', 'stored on the R1'); log('OK', 'SDK token stored on the R1.');
    await adb.close();
    toast('Muse is set up. Pair it from your phone.');
    finish(true);
  } catch (error) {
    if (skipped) return;
    log('ERR', error.message); $('m-note').textContent = 'Stopped: ' + blocked(error);
    pill('bad', 'Stopped', 'Stopped'); face({ left: 'STOP', big: '!', word: 'Stopped', foot: 'SEE THE LOG' });
  }
}


show('connect');
page('home');
