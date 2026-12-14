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
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1;
  const canvas = renderer.domElement; canvas.className = 'r1-view ready';
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .03).texture;
  scene.environmentIntensity = .7;
  const camera = new THREE.PerspectiveCamera(24, 1, 1, 100); camera.position.set(0, 0, 23.5);
  const key = new THREE.DirectionalLight(0xffffff, 1.25); key.position.set(-4, 7, 16); scene.add(key);
  const fill = new THREE.DirectionalLight(0xffe2cc, .3); fill.position.set(9, 2, 10); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xff8a3d, 1.2); rim.position.set(8, -4, -9); scene.add(rim);

  const shell = new THREE.MeshPhysicalMaterial({ color: 0xff8526, roughness: .5, clearcoat: .3, clearcoatRoughness: .4 });
  const gloss = new THREE.MeshPhysicalMaterial({ color: 0xff7d28, roughness: .12, clearcoat: 1, clearcoatRoughness: .04 });
  const redder = new THREE.MeshPhysicalMaterial({ color: 0xea4a10, roughness: .42, clearcoat: .4, clearcoatRoughness: .3 });
  const well = new THREE.MeshStandardMaterial({ color: 0x1a0a04, roughness: .9 });
  const model = new THREE.Group(); scene.add(model);
  const parts = {};

  const art = Object.assign(document.createElement('canvas'), { width: 420, height: 560 });
  const picture = new THREE.CanvasTexture(art); picture.colorSpace = THREE.SRGBColorSpace; picture.anisotropy = 8;

  model.add(slab(SIZE, SIZE, DEPTH, .95, .22, shell));
  const put = (mesh, x, y, z) => { mesh.position.set(x, y, z); model.add(mesh); return mesh; };

  // Glass: a wide black bezel with the lit display inside it.
  put(panel(5.3, 6.9, .62, new THREE.MeshPhysicalMaterial({ color: 0x08090b, roughness: .14, clearcoat: 1, clearcoatRoughness: .05 })), -.98, .02, FRONT + .004);
  put(panel(4.86, 6.46, .44, new THREE.MeshPhysicalMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: picture, roughness: .2, clearcoat: 1, clearcoatRoughness: .05 })), -.98, .02, FRONT + .008);

  // Camera: a darker housing in the corner, with a barrel that turns over.
  const column = 2.8, eyeY = 2.82;
  put(slab(1.72, 1.72, .1, .42, .04, redder), column, eyeY, FRONT);
  put(panel(1.3, 1.3, .26, well), column, eyeY, FRONT + .054);
  parts.eye = new THREE.Group(); put(parts.eye, column, eyeY, FRONT - .3);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.56, .56, 1.2, 48), new THREE.MeshPhysicalMaterial({ color: 0xe5440e, roughness: .22, clearcoat: 1, clearcoatRoughness: .08 }));
  barrel.rotation.z = Math.PI / 2; parts.eye.add(barrel);
  const block = new THREE.Mesh(new RoundedBoxGeometry(1.2, .9, .3, 4, .08), new THREE.MeshPhysicalMaterial({ color: 0xe5440e, roughness: .3, clearcoat: .7 }));
  block.position.set(0, -.1, .36); parts.eye.add(block);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(.27, .27, .08, 40), new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: .3, metalness: .8 }));
  ring.rotation.x = Math.PI / 2; ring.position.set(0, -.06, .53); parts.eye.add(ring);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(.19, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x04060a, roughness: .04, clearcoat: 1, metalness: .4 }));
  lens.rotation.x = Math.PI / 2; lens.scale.y = .4; lens.position.set(0, -.06, .57); parts.eye.add(lens);

  // Scroll wheel: a glossy roller in a dark slot.
  const wheelY = .72;
  put(panel(1.62, 1.66, .26, well), column - .02, wheelY, FRONT + .008);
  const outline = [[0, -.76], [.6, -.76], [.74, -.62], [.74, .62], [.6, .76], [0, .76]].map(([r, y]) => new THREE.Vector2(r, y));
  parts.wheel = new THREE.Mesh(new THREE.LatheGeometry(outline, 64), gloss);
  parts.wheel.geometry.rotateZ(Math.PI / 2); put(parts.wheel, column - .02, wheelY, FRONT - .42);
  const mark = new THREE.Mesh(new THREE.BoxGeometry(1.2, .03, .03), new THREE.MeshStandardMaterial({ color: 0xd9601a, roughness: .5 }));
  mark.position.z = .74; parts.wheel.add(mark); // one faint line, so a turn of the wheel can be seen

  // Side button (round, pale), speaker slot, card tray and the USB-C port.
  parts.ptt = new THREE.Mesh(new THREE.CylinderGeometry(.21, .21, .3, 32), new THREE.MeshPhysicalMaterial({ color: 0xf3efe8, roughness: .35, clearcoat: .5 }));
  parts.ptt.rotation.z = Math.PI / 2; put(parts.ptt, SIZE / 2 + .04, wheelY, 0);
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a1206, roughness: .8 });
  put(new THREE.Mesh(new RoundedBoxGeometry(.05, .95, .26, 3, .02), dark), -SIZE / 2 + .01, 1.7, 0);
  put(new THREE.Mesh(new RoundedBoxGeometry(.05, 1.25, .34, 3, .02), new THREE.MeshPhysicalMaterial({ color: 0xee7a22, roughness: .5 })), -SIZE / 2 + .005, .15, 0);
  put(new THREE.Mesh(new RoundedBoxGeometry(.92, .05, .32, 3, .02), new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: .4, metalness: .8 })), -1.1, -SIZE / 2 + .01, 0);

  // What the screen shows.
  let shown = { left: 'R1', right: '', big: '', word: '', foot: '', percent: 0, look: '' };
  function paint(time = 0) {
    const pen = art.getContext('2d'), w = art.width, h = art.height, mono = '700 19px ui-monospace, Menlo, Consolas, monospace';
    const back = pen.createRadialGradient(w * .3, 0, 10, w * .3, 0, h); back.addColorStop(0, '#34373f'); back.addColorStop(.45, '#17191e'); back.addColorStop(1, '#0b0c0f');
    pen.fillStyle = back; pen.fillRect(0, 0, w, h);
    pen.fillStyle = '#d6d8df'; pen.font = mono; pen.textBaseline = 'middle';
    pen.textAlign = 'left'; pen.fillText(shown.left, 30, 44); pen.textAlign = 'right'; pen.fillText(shown.right, w - 30, 44);
    if (shown.look === 'muse') return muse(pen, w, h, time, mono);
    const cx = w / 2, cy = 230, r = 72, ok = shown.look === 'ok';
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

  /** A Muse on the screen: a small round character that breathes, blinks and looks about. Drawn here, not a Muse asset. */
  function muse(pen, w, h, time, mono) {
    const glow = pen.createRadialGradient(w / 2, h * .62, 20, w / 2, h * .62, h * .6); glow.addColorStop(0, '#3a2a55'); glow.addColorStop(1, 'rgba(20,16,32,0)');
    pen.fillStyle = glow; pen.fillRect(0, 0, w, h);
    const breath = Math.sin(time / 900), cx = w / 2, base = h + 12, tall = 372 + breath * 6, wide = 258 - breath * 4, top = base - tall;
    const fur = pen.createRadialGradient(cx - 50, top + 90, 20, cx, top + 170, 260); fur.addColorStop(0, '#fffaf0'); fur.addColorStop(.6, '#efe3cf'); fur.addColorStop(1, '#c9b89c');
    pen.fillStyle = fur; pen.beginPath();
    pen.moveTo(cx - wide / 2, base); pen.bezierCurveTo(cx - wide / 2 - 26, top + 90, cx - wide / 2 + 30, top, cx, top);
    pen.bezierCurveTo(cx + wide / 2 - 30, top, cx + wide / 2 + 26, top + 90, cx + wide / 2, base); pen.closePath(); pen.fill();
    const look = Math.sin(time / 2300) * 7, eyeY = top + 128, blink = time % 4200 < 130 ? .12 : 1;
    pen.fillStyle = 'rgba(255,150,150,.42)';
    for (const side of [-1, 1]) { pen.beginPath(); pen.ellipse(cx + side * 74 + look * .4, eyeY + 34, 22, 13, 0, 0, 7); pen.fill(); }
    for (const side of [-1, 1]) {
      pen.fillStyle = '#15131a'; pen.beginPath(); pen.ellipse(cx + side * 46 + look, eyeY, 14, 15 * blink, 0, 0, 7); pen.fill();
      if (blink === 1) { pen.fillStyle = '#fff'; pen.beginPath(); pen.arc(cx + side * 46 + look - 4, eyeY - 5, 4.5, 0, 7); pen.fill(); }
    }
    pen.strokeStyle = '#15131a'; pen.lineWidth = 5; pen.lineCap = 'round'; pen.beginPath(); pen.arc(cx + look, eyeY + 22, 20, .25 * Math.PI, .75 * Math.PI); pen.stroke();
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
    pose.press *= .9; parts.ptt.position.x = SIZE / 2 + .04 - pose.press * .1;
    if (shown.look === 'dash' || shown.look === 'busy' || shown.look === 'muse') paint(time);
    renderer.render(scene, camera);
  }
  paint(); requestAnimationFrame(frame);

  return { canvas, show(next) { shown = { ...shown, ...next }; paint(performance.now()); } };
}
