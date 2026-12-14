// The Rabbit R1 in 3D, built from simple shapes to its real proportions.
// It can be turned by dragging; the wheel spins, the camera flips and the side button presses.
import * as THREE from 'three';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';

const SIZE = 7.8, DEPTH = 1.3, FRONT = DEPTH / 2; // centimetres

function roundedRect(width, height, radius) {
  const x = -width / 2, y = -height / 2, shape = new THREE.Shape();
  shape.moveTo(x + radius, y); shape.lineTo(x + width - radius, y); shape.absarc(x + width - radius, y + radius, radius, -Math.PI / 2, 0);
  shape.lineTo(x + width, y + height - radius); shape.absarc(x + width - radius, y + height - radius, radius, 0, Math.PI / 2);
  shape.lineTo(x + radius, y + height); shape.absarc(x + radius, y + height - radius, radius, Math.PI / 2, Math.PI);
  shape.lineTo(x, y + radius); shape.absarc(x + radius, y + radius, radius, Math.PI, Math.PI * 1.5);
  return shape;
}

/** A flat rounded rectangle whose texture fills it edge to edge. */
function panel(width, height, radius, material) {
  const geometry = new THREE.ShapeGeometry(roundedRect(width, height, radius), 16);
  const uv = geometry.attributes.uv, at = geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, at.getX(i) / width + .5, at.getY(i) / height + .5);
  return new THREE.Mesh(geometry, material);
}

/** A rounded slab: a rounded rectangle with thickness and softened edges. */
function slab(width, height, depth, radius, bevel, material) {
  const geometry = new THREE.ExtrudeGeometry(roundedRect(width - bevel * 2, height - bevel * 2, Math.max(.01, radius - bevel)),
    { depth: depth - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 8, curveSegments: 24 });
  geometry.translate(0, 0, -(depth - bevel * 2) / 2);
  return new THREE.Mesh(geometry, material);
}

export function createR1() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = .92;
  const canvas = renderer.domElement; canvas.className = 'r1-view ready';
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .03).texture;
  scene.environmentIntensity = .5;
  const camera = new THREE.PerspectiveCamera(24, 1, 1, 100); camera.position.set(0, 0, 23.5);
  const key = new THREE.DirectionalLight(0xffffff, 1.15); key.position.set(-7, 10, 14); scene.add(key);
  const fill = new THREE.DirectionalLight(0xffe2cc, .3); fill.position.set(9, 2, 10); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xff8a3d, 1.2); rim.position.set(8, -4, -9); scene.add(rim);

  const shell = new THREE.MeshPhysicalMaterial({ color: 0xff4a00, roughness: .38, clearcoat: .55, clearcoatRoughness: .25 });
  const gloss = new THREE.MeshPhysicalMaterial({ color: 0xff5000, roughness: .16, clearcoat: 1, clearcoatRoughness: .06 });
  const well = new THREE.MeshStandardMaterial({ color: 0x1d0703, roughness: .9 });
  const model = new THREE.Group(); scene.add(model);
  const parts = {};

  const art = Object.assign(document.createElement('canvas'), { width: 420, height: 600 });
  const picture = new THREE.CanvasTexture(art); picture.colorSpace = THREE.SRGBColorSpace; picture.anisotropy = 8;

  model.add(slab(SIZE, SIZE, DEPTH, 1.05, .24, shell));
  const put = (mesh, x, y, z) => { mesh.position.set(x, y, z); model.add(mesh); return mesh; };

  // Glass: a black rim with the lit display inside it.
  put(panel(4.86, 6.86, .62, new THREE.MeshPhysicalMaterial({ color: 0x030304, roughness: .1, clearcoat: 1, clearcoatRoughness: .04 })), -1.17, 0, FRONT + .004);
  put(panel(4.66, 6.66, .54, new THREE.MeshPhysicalMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: picture, roughness: .18, clearcoat: 1, clearcoatRoughness: .04 })), -1.17, 0, FRONT + .008);

  // Camera: a red housing with a barrel that turns over.
  const bayX = 2.55;
  put(slab(2.02, 2.02, .12, .52, .05, new THREE.MeshPhysicalMaterial({ color: 0xc81e05, roughness: .3, clearcoat: .8, clearcoatRoughness: .2 })), bayX, 2.42, FRONT);
  put(panel(1.42, 1.42, .3, well), bayX, 2.42, FRONT + .064);
  parts.eye = new THREE.Group(); put(parts.eye, bayX, 2.42, FRONT - .32);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.62, .62, 1.3, 48), new THREE.MeshPhysicalMaterial({ color: 0xe22d06, roughness: .2, clearcoat: 1, clearcoatRoughness: .08 }));
  barrel.rotation.z = Math.PI / 2; parts.eye.add(barrel);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(.33, .33, .1, 40), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: .35, metalness: .7 }));
  ring.rotation.x = Math.PI / 2; ring.position.z = .59; parts.eye.add(ring);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(.25, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x05070c, roughness: .04, clearcoat: 1, metalness: .4 }));
  lens.rotation.x = Math.PI / 2; lens.scale.y = .4; lens.position.z = .63; parts.eye.add(lens);

  // Scroll wheel, in its slot.
  put(panel(1.8, 1.98, .36, well), bayX, -.12, FRONT + .004);
  const grip = Object.assign(document.createElement('canvas'), { width: 256, height: 4 });
  const ink = grip.getContext('2d'); ink.fillStyle = '#fff'; ink.fillRect(0, 0, 256, 4); ink.fillStyle = '#e4e4e4'; for (let i = 0; i < 256; i += 8) ink.fillRect(i, 0, 1.5, 4);
  const lines = new THREE.CanvasTexture(grip); lines.wrapS = THREE.RepeatWrapping; lines.colorSpace = THREE.SRGBColorSpace;
  const outline = [[0, -.8], [.7, -.8], [.86, -.66], [.86, .66], [.7, .8], [0, .8]].map(([r, y]) => new THREE.Vector2(r, y));
  parts.wheel = new THREE.Mesh(new THREE.LatheGeometry(outline, 64), gloss.clone()); parts.wheel.material.map = lines;
  parts.wheel.geometry.rotateZ(Math.PI / 2); put(parts.wheel, bayX, -.12, FRONT - .5);

  // Side button, speaker slots and the USB-C port.
  parts.ptt = put(new THREE.Mesh(new RoundedBoxGeometry(.2, 1.5, .5, 4, .09), new THREE.MeshPhysicalMaterial({ color: 0xff7d42, roughness: .3, clearcoat: .6 })), SIZE / 2 + .02, -.12, 0);
  const dark = new THREE.MeshStandardMaterial({ color: 0x250a03, roughness: .8 });
  put(new THREE.Mesh(new RoundedBoxGeometry(.05, .95, .26, 3, .02), dark), -SIZE / 2 + .01, 1.7, 0);
  put(new THREE.Mesh(new RoundedBoxGeometry(.05, 1.25, .34, 3, .02), new THREE.MeshPhysicalMaterial({ color: 0xe54c10, roughness: .4 })), -SIZE / 2 + .005, .15, 0);
  put(new THREE.Mesh(new RoundedBoxGeometry(.92, .05, .32, 3, .02), new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: .4, metalness: .8 })), -1.1, -SIZE / 2 + .01, 0);

  // What the screen shows.
  let shown = { left: 'R1', right: '', big: '', word: '', foot: '', percent: 0, look: '' };
  function paint(time = 0) {
    const pen = art.getContext('2d'), w = art.width, h = art.height, mono = '700 19px ui-monospace, Menlo, Consolas, monospace';
    const back = pen.createRadialGradient(w * .3, 0, 10, w * .3, 0, h); back.addColorStop(0, '#34373f'); back.addColorStop(.45, '#17191e'); back.addColorStop(1, '#0b0c0f');
    pen.fillStyle = back; pen.fillRect(0, 0, w, h);
    pen.fillStyle = '#d6d8df'; pen.font = mono; pen.textBaseline = 'middle';
    pen.textAlign = 'left'; pen.fillText(shown.left, 30, 44); pen.textAlign = 'right'; pen.fillText(shown.right, w - 30, 44);
    const cx = w / 2, cy = 240, r = 72, ok = shown.look === 'ok';
    pen.lineWidth = 6; pen.lineCap = 'round';
    if (shown.look === 'dash') { pen.setLineDash([9, 9]); pen.lineWidth = 3; pen.strokeStyle = '#ff6a1a'; pen.lineDashOffset = -time / 90; pen.beginPath(); pen.arc(cx, cy, r, 0, 7); pen.stroke(); pen.setLineDash([]); }
    else {
      pen.strokeStyle = ok ? '#2fd49a' : '#2a2d36'; pen.beginPath(); pen.arc(cx, cy, r, 0, 7); pen.stroke();
      if (!ok) { const from = -Math.PI / 2 + (shown.look === 'busy' && !shown.percent ? time / 400 : 0), sweep = shown.percent ? shown.percent / 100 * Math.PI * 2 : 1.2;
        pen.strokeStyle = '#ff6a1a'; pen.shadowColor = '#ff6a1a'; pen.shadowBlur = 16; pen.beginPath(); pen.arc(cx, cy, r, from, from + sweep); pen.stroke(); pen.shadowBlur = 0; }
    }
    pen.textAlign = 'center'; pen.fillStyle = ok ? '#2fd49a' : '#ff8a3d'; pen.font = '800 ' + (shown.big.length > 3 ? 26 : shown.big.length > 1 ? 32 : 44) + 'px system-ui, sans-serif'; pen.fillText(shown.big, cx, cy + 2);
    pen.fillStyle = '#fff'; pen.font = '700 30px system-ui, sans-serif'; pen.fillText(shown.word, cx, cy + 122, w - 40);
    pen.fillStyle = shown.look === 'busy' ? '#f5b13d' : '#c9ccd6'; pen.font = mono; pen.fillText(shown.foot, cx, h - 46);
    picture.needsUpdate = true;
  }

  // Turning.
  const pose = { yaw: -.3, pitch: .1, wantYaw: -.3, wantPitch: .1, drag: null, moved: 0, idleAt: 0, spin: 0, wantSpin: 0, flip: 0, wantFlip: 0, press: 0, pttAt: null };
  const ray = new THREE.Raycaster(), point = new THREE.Vector2();
  const hit = event => {
    const box = canvas.getBoundingClientRect(), targets = Object.values(parts);
    if (!targets.length) return null;
    point.set((event.clientX - box.left) / box.width * 2 - 1, -(event.clientY - box.top) / box.height * 2 + 1);
    ray.setFromCamera(point, camera);
    const found = ray.intersectObjects(targets, true)[0]?.object;
    for (const name of Object.keys(parts)) { let node = found; while (node) { if (node === parts[name]) return name; node = node.parent; } }
    return null;
  };
  canvas.onpointerdown = event => { pose.drag = { x: event.clientX, y: event.clientY, yaw: pose.wantYaw, pitch: pose.wantPitch }; pose.moved = 0; canvas.setPointerCapture(event.pointerId); };
  canvas.onpointermove = event => {
    pose.idleAt = performance.now() + 3500;
    if (pose.drag) {
      const dx = event.clientX - pose.drag.x, dy = event.clientY - pose.drag.y; pose.moved = Math.max(pose.moved, Math.hypot(dx, dy));
      pose.wantYaw = pose.drag.yaw + dx * .012; pose.wantPitch = Math.max(-1.2, Math.min(1.2, pose.drag.pitch + dy * .01));
    } else canvas.style.cursor = hit(event) ? 'pointer' : 'grab';
  };
  canvas.onpointerup = event => {
    if (pose.moved < 5) { const part = hit(event); if (part === 'eye') pose.wantFlip += Math.PI; if (part === 'ptt') pose.press = 1; if (part === 'wheel') pose.wantSpin += .9; }
    pose.drag = null;
  };
  canvas.addEventListener('wheel', event => { event.preventDefault(); pose.wantSpin += event.deltaY * .012; pose.idleAt = performance.now() + 3500; }, { passive: false });

  function frame(time) {
    requestAnimationFrame(frame);
    if (!canvas.isConnected || !canvas.clientWidth) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
    if (!pose.drag && time > pose.idleAt) { const near = Math.round(pose.wantYaw / (Math.PI * 2)) * Math.PI * 2; pose.wantYaw = near - .32 + Math.sin(time / 2600) * .22; pose.wantPitch = .1 + Math.sin(time / 3400) * .05; }
    pose.yaw += (pose.wantYaw - pose.yaw) * .1; pose.pitch += (pose.wantPitch - pose.pitch) * .1;
    model.rotation.set(pose.pitch, pose.yaw, 0);
    if (shown.look === 'busy') pose.wantSpin += .02;
    pose.spin += (pose.wantSpin - pose.spin) * .15; if (parts.wheel) parts.wheel.rotation.x = pose.spin;
    pose.flip += (pose.wantFlip - pose.flip) * .09; if (parts.eye) parts.eye.rotation.x = -pose.flip;
    pose.press *= .9; parts.ptt.position.x = SIZE / 2 + .02 - pose.press * .09;
    if (shown.look === 'dash' || shown.look === 'busy') paint(time);
    renderer.render(scene, camera);
  }
  paint(); requestAnimationFrame(frame);

  return { canvas, show(next) { shown = { ...shown, ...next }; paint(performance.now()); } };
}
