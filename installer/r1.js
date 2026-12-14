// The Rabbit R1 in 3D, drawn from a model file, with a live screen.
// It can be turned by dragging; the wheel spins, the camera flips and the side button presses.
import * as THREE from 'three';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';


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
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'group');
  canvas.setAttribute('aria-label', 'Interactive Rabbit R1. Drag or use the arrow keys to turn it. Press Enter to restore its current view.');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .03).texture;
  scene.environmentIntensity = .7;
  const camera = new THREE.PerspectiveCamera(24, 1, 1, 100); camera.position.set(0, 0, 25);
  const key = new THREE.DirectionalLight(0xffffff, 1.25); key.position.set(-4, 7, 16); scene.add(key);
  const fill = new THREE.DirectionalLight(0xffe2cc, .3); fill.position.set(9, 2, 10); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xff8a3d, 1.2); rim.position.set(8, -4, -9); scene.add(rim);

  // The shape is "Rabbit R1 | AI" by ItsKevin (CC BY 4.0), converted by scripts/convert-r1-model.py. See model/CREDITS.md.
  const looks = {
    shell: new THREE.MeshPhysicalMaterial({ color: 0xff5a14, roughness: .42, clearcoat: .5, clearcoatRoughness: .3 }),
    gloss: new THREE.MeshPhysicalMaterial({ color: 0xff5410, roughness: .16, clearcoat: 1, clearcoatRoughness: .06 }),
    bezel: new THREE.MeshPhysicalMaterial({ color: 0x07080a, roughness: .12, clearcoat: 1, clearcoatRoughness: .05 }),
    black: new THREE.MeshPhysicalMaterial({ color: 0x08090b, roughness: .25, clearcoat: .8 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x8d9096, roughness: .3, metalness: .9 }),
    button: new THREE.MeshPhysicalMaterial({ color: 0xf1ede6, roughness: .35, clearcoat: .5 }),
    clear: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .05, transparent: true, opacity: .04, clearcoat: 1, depthWrite: false }),
  };
  for (const look of Object.values(looks)) look.side = THREE.DoubleSide;
  const model = new THREE.Group(); scene.add(model);
  const rig = new THREE.Group(); rig.scale.setScalar(.1); rig.position.set(.086, -.021, 0); model.add(rig); // the file is in millimetres
  const parts = {};

  const art = Object.assign(document.createElement('canvas'), { width: 420, height: 616 });
  const picture = new THREE.CanvasTexture(art); picture.colorSpace = THREE.SRGBColorSpace; picture.anisotropy = 8;

  // Parts that move turn about their own centres.
  const pivots = { wheel: 7.97, eye: 30.713 };
  const corners = [];
  const ready = Promise.all([fetch('model/r1.json').then(reply => reply.json()), fetch('model/r1.mesh').then(reply => reply.arrayBuffer())]).then(([list, data]) => {
    const bounds = new THREE.Box3();
    for (const part of list.parts) {
      const geometry = new THREE.BufferGeometry();
      const normalsAt = part.at + Math.ceil(part.points * 6 / 4) * 4, cornersAt = normalsAt + part.points * 4;
      geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(new Int16Array(data, part.at, part.points * 3), v => v / 32767 * list.range), 3));
      geometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Int8Array(data, normalsAt, part.points * 4), 4), 3, 0, true));
      geometry.setIndex(new THREE.BufferAttribute(part.wide ? new Uint32Array(data, cornersAt, part.corners) : new Uint16Array(data, cornersAt, part.corners), 1));
      geometry.computeBoundingBox();
      bounds.union(geometry.boundingBox);
      const mesh = new THREE.Mesh(geometry, looks[part.material]);
      if (!part.group) { rig.add(mesh); continue; }
      if (!parts[part.group]) { parts[part.group] = new THREE.Group(); parts[part.group].position.y = pivots[part.group] || 0; rig.add(parts[part.group]); }
      mesh.position.y = -(pivots[part.group] || 0); parts[part.group].add(mesh);
    }
    // The lit display, just in front of the model's glass.
    const [x0, y0] = list.screen.min, [x1, y1] = list.screen.max;
    const display = panel(x1 - x0, y1 - y0, 3.2, new THREE.MeshPhysicalMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: picture, roughness: .2, clearcoat: 1, clearcoatRoughness: .05 }));
    display.position.set((x0 + x1) / 2, (y0 + y1) / 2, 7.1); rig.add(display);
    rig.updateMatrix();
    bounds.applyMatrix4(rig.matrix);
    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) corners.push(new THREE.Vector3(x, y, z));
      }
    }
  });

  // What the screen shows.
  let shown = { left: 'R1', right: '', big: '', word: '', foot: '', percent: 0, look: '', view: 'idle' };
  function paint(time = 0) {
    if (reducedMotion.matches) time = 0;
    const pen = art.getContext('2d'), w = art.width, h = art.height, mono = '700 19px ui-monospace, Menlo, Consolas, monospace';
    const back = pen.createRadialGradient(w * .3, 0, 10, w * .3, 0, h); back.addColorStop(0, '#34373f'); back.addColorStop(.45, '#17191e'); back.addColorStop(1, '#0b0c0f');
    pen.fillStyle = back; pen.fillRect(0, 0, w, h);
    pen.fillStyle = '#d6d8df'; pen.font = mono; pen.textBaseline = 'middle';
    pen.textAlign = 'left'; pen.fillText(shown.left, 30, 44); pen.textAlign = 'right'; pen.fillText(shown.right, w - 30, 44);
    if (shown.look === 'muse') return muse(pen, w, h);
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

  /** A Muse on the screen: a real avatar clip, shown the way the app shows it (full height, sides cropped). */
  const clip = Object.assign(document.createElement('video'), { src: 'avatar-idle.mp4', muted: true, loop: true, playsInline: true, preload: 'auto' });
  function muse(pen, w, h) {
    if (reducedMotion.matches) {
      if (!clip.paused) clip.pause();
    } else if (clip.paused) clip.play().catch(() => {});
    if (clip.readyState >= 2) {
      const wide = clip.videoHeight * w / h;
      pen.drawImage(clip, (clip.videoWidth - wide) / 2, 0, wide, clip.videoHeight, 0, 0, w, h);
    }
    if (shown.foot === 'PAIR WITH MUSE') {
      pen.fillStyle = '#0b0c0fd9'; pen.fillRect(0, h - 76, w, 76);
      pen.textAlign = 'center'; pen.fillStyle = '#fff'; pen.fillText(shown.foot, w / 2, h - 38);
    }
    picture.needsUpdate = true;
  }

  // Turning.
  const pose = { yaw: -.3, pitch: .1, wantYaw: -.3, wantPitch: .1, drag: null, moved: 0, idleAt: 0, spin: 0, wantSpin: 0, flip: 0, wantFlip: 0, press: 0, pttAt: null };
  const views = { idle: [-.32, .1], connect: [.58, .08], usb: [1.2, 0], front: [-.11, .04] };
  const pointAt = view => {
    const [yaw, pitch] = views[view];
    pose.wantYaw = Math.round((pose.yaw - yaw) / (Math.PI * 2)) * Math.PI * 2 + yaw;
    pose.wantPitch = pitch;
  };
  const clampPitch = pitch => Math.max(-1.2, Math.min(1.2, pitch));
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
      pose.wantYaw = pose.drag.yaw + dx * .012; pose.wantPitch = clampPitch(pose.drag.pitch + dy * .01);
    } else canvas.style.cursor = hit(event) ? 'pointer' : 'grab';
  };
  canvas.onpointerup = event => {
    if (pose.moved < 5) { const part = hit(event); if (part === 'eye') pose.wantFlip += Math.PI; if (part === 'ptt') pose.press = 1; if (part === 'wheel') pose.wantSpin += .9; }
    pose.drag = null;
  };
  canvas.onlostpointercapture = () => { pose.drag = null; };
  canvas.onkeydown = event => {
    switch (event.key) {
      case 'ArrowLeft': pose.wantYaw -= .25; break;
      case 'ArrowRight': pose.wantYaw += .25; break;
      case 'ArrowUp': pose.wantPitch = clampPitch(pose.wantPitch - .2); break;
      case 'ArrowDown': pose.wantPitch = clampPitch(pose.wantPitch + .2); break;
      case 'Enter': pointAt(shown.view); break;
      default: return;
    }
    event.preventDefault();
    pose.idleAt = performance.now() + 3500;
  };
  canvas.addEventListener('wheel', event => {
    if (immersive && document.activeElement !== canvas) return;
    event.preventDefault();
    pose.wantSpin += event.deltaY * .012;
    pose.idleAt = performance.now() + 3500;
  }, { passive: false });

  let immersive = false, width = 0, height = 0;
  const rotated = new THREE.Vector3();
  const halfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * .94;
  function frame(time) {
    requestAnimationFrame(frame);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!canvas.isConnected || !w || !h) return;
    const pixelRatio = Math.min(devicePixelRatio, 2);
    if (w !== width || h !== height || pixelRatio !== renderer.getPixelRatio()) {
      width = w; height = h;
      if (pixelRatio !== renderer.getPixelRatio()) renderer.setPixelRatio(pixelRatio);
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
    if (shown.view === 'idle' && !reducedMotion.matches && !pose.drag && time > pose.idleAt) { const near = Math.round(pose.wantYaw / (Math.PI * 2)) * Math.PI * 2; pose.wantYaw = near - .32 + Math.sin(time / 2600) * .22; pose.wantPitch = .1 + Math.sin(time / 3400) * .05; }
    const ease = reducedMotion.matches ? 1 : .1;
    pose.yaw += (pose.wantYaw - pose.yaw) * ease; pose.pitch += (pose.wantPitch - pose.pitch) * ease;
    model.rotation.set(pose.pitch, pose.yaw, 0);
    // Keep the rotated bounds inside the perspective frustum, including on narrow screens.
    camera.position.z = immersive ? 22 : 25;
    for (const corner of corners) {
      rotated.copy(corner).applyQuaternion(model.quaternion);
      const fit = Math.max(Math.abs(rotated.x) / (halfFov * camera.aspect), Math.abs(rotated.y) / halfFov);
      camera.position.z = Math.max(camera.position.z, rotated.z + fit);
    }
    pose.spin += (pose.wantSpin - pose.spin) * (reducedMotion.matches ? 1 : .15); if (parts.wheel) parts.wheel.rotation.x = pose.spin;
    pose.flip += (pose.wantFlip - pose.flip) * (reducedMotion.matches ? 1 : .09); if (parts.eye) parts.eye.rotation.x = -pose.flip;
    if (parts.ptt) parts.ptt.position.x = -pose.press * 1.2;
    pose.press *= reducedMotion.matches ? 0 : .9;
    if (shown.look === 'dash' || shown.look === 'busy' || shown.look === 'muse') paint(time);
    renderer.render(scene, camera);
  }
  paint(); requestAnimationFrame(frame);

  return {
    canvas,
    ready,
    show(next, installationView) {
      const newView = next.view !== shown.view || next.left !== shown.left || installationView !== immersive;
      immersive = installationView;
      shown = { ...shown, ...next };
      if (newView) pointAt(shown.view);
      if (shown.look !== 'muse') clip.pause();
      paint(performance.now());
    },
  };
}
