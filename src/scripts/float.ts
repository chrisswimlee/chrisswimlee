/**
 * The Galaxy — the Developer's World, floating free.
 *
 * The name sits in the middle of a galaxy. Each world is a different
 * object — a desk, a laptop, a chalkboard, a phone, a small agent, two
 * diplomas, a rank gem, a trophy — drifting around the name. Not on
 * orbit rings, not eight copies of the same picture frame.
 *
 * Click a world and it comes forward: the object holds on the left,
 * the panel opens on the right (a bottom sheet on phones). The other
 * worlds line up beside it like a carousel: the one before and the one
 * after peek in at the sides, the rest wait out of frame. Hover lifts a
 * station. The galaxy turns on its own. On a computer, a sideways swipe
 * or drag spins it. With a world open, a swipe on any screen steps to
 * the next card, and past a world's last card into the next world.
 * On a phone grid, a swipe opens the first (or last) world.
 */
import * as THREE from 'three';

export type FloatAspect = {
  id: string;
  title: string;
  line: string;
  points: string[];
  links: { label: string; href: string }[];
  art?: { src: string; alt: string; mark?: boolean };
};

export type FloatWorld = {
  id: string;
  name: string;
  rail: string;
  kicker: string;
  when: string;
  place: string;
  summary: string;
  accent: string;
  position: [number, number];
  scale: number;
  aspects: FloatAspect[];
};

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);

// One art direction: every object is the same soft matte, lit by the same sun.
// Callers may ask for something rougher, never glossier or more metallic.
const MATTE = 0.74;
const SHEEN = 0.04;
function mat(color: string, roughness = MATTE, metalness = SHEEN) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: Math.max(roughness, MATTE),
    metalness: Math.min(metalness, SHEEN),
  });
}

/** The same soft shadow sits under every object, so they read as one set. */
let shadowTex: THREE.Texture | null = null;
function groundShadow(group: THREE.Object3D) {
  if (!shadowTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.18)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    shadowTex = new THREE.CanvasTexture(c);
  }
  const bounds = new THREE.Box3().setFromObject(group);
  const size = bounds.getSize(new THREE.Vector3());
  const centre = bounds.getCenter(new THREE.Vector3());
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.5, fog: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(Math.max(size.x, 0.6) * 1.25, Math.max(size.z, 0.5) * 1.7, 1);
  shadow.position.set(centre.x, bounds.min.y - 0.1, centre.z);
  shadow.renderOrder = -1;
  shadow.userData.shadow = true;
  shadow.visible = document.documentElement.dataset.theme === 'light';
  group.add(shadow);
}

function glow(color: string, emit = 0.55) {
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: MATTE,
    metalness: SHEEN,
    emissive: color,
    emissiveIntensity: emit,
  });
  material.userData.baseEmit = emit;
  return material;
}

function box(w: number, h: number, d: number, color: string, roughness = 0.55): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, roughness));
}

function put(parent: THREE.Object3D, mesh: THREE.Object3D, x: number, y: number, z: number) {
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

const texCache = new Map<string, THREE.Texture>();
const loader = new THREE.TextureLoader();

// Photos arrive after the scene is up. Until then a photo plane shows a dark
// screen, then brightens into the picture instead of popping in.
const texWaiters = new Map<THREE.Texture, (() => void)[]>();
const PHOTO_WAIT = 0x1c2029;
const PHOTO_FADE_MS = 650;

function photoTexture(src: string) {
  const hit = texCache.get(src);
  if (hit) return hit;
  const tex = loader.load(src, (loaded) => {
    loaded.userData.ready = true;
    for (const show of texWaiters.get(loaded) ?? []) show();
    texWaiters.delete(loaded);
  });
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.encoding = THREE.sRGBEncoding;
  tex.anisotropy = 8;
  texCache.set(src, tex);
  return tex;
}

function fadeInPhoto(mat: THREE.MeshBasicMaterial, tex: THREE.Texture) {
  if (tex.userData.ready) {
    mat.map = tex;
    return;
  }
  // No map yet: an unloaded texture samples black whatever the colour.
  mat.color.setHex(PHOTO_WAIT);
  const show = () => {
    mat.map = tex;
    mat.needsUpdate = true;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      mat.color.setHex(0xffffff);
      return;
    }
    const from = new THREE.Color(PHOTO_WAIT);
    const to = new THREE.Color(0xffffff);
    const start = performance.now();
    const step = (now: number) => {
      const u = Math.min(1, (now - start) / PHOTO_FADE_MS);
      mat.color.copy(from).lerp(to, 1 - (1 - u) ** 3);
      if (u < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const waiting = texWaiters.get(tex);
  if (waiting) waiting.push(show);
  else texWaiters.set(tex, [show]);
}

function photo(src: string, w: number, h: number) {
  const mat = new THREE.MeshBasicMaterial({ toneMapped: false });
  fadeInPhoto(mat, photoTexture(src));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.name = 'face';
  return mesh;
}

function artOf(world: FloatWorld, i = 0) {
  return world.aspects[i]?.art ?? world.aspects[0]?.art;
}

function canvasTex(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const hit = texCache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.encoding = THREE.sRGBEncoding;
  tex.anisotropy = 8;
  texCache.set(key, tex);
  return tex;
}

function uiPlane(tex: THREE.Texture | null, w: number, h: number) {
  if (!tex) return box(w, h, 0.01, '#111');
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
}

function workDeskScreen(id: string) {
  return canvasTex(`desk:${id}`, 640, 400, (ctx, w, h) => {
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#121b2e';
    ctx.fillRect(0, 0, w, 36);
    ctx.fillStyle = '#8fb0d8';
    ctx.font = '600 16px ui-sans-serif, system-ui, sans-serif';
    if (id === 'goldman') {
      ctx.fillText('GS  ·  Beneficiary  ·  10,248 accounts', 16, 24);
      ctx.fillStyle = '#1a2740';
      ctx.fillRect(16, 52, w - 32, h - 68);
      ['Account', 'Owner', 'Status', 'Path'].forEach((col, i) => {
        ctx.fillStyle = '#6d8aaf';
        ctx.fillText(col, 32 + i * 150, 76);
      });
      for (let r = 0; r < 8; r++) {
        ctx.fillStyle = r % 2 ? '#152033' : '#18263c';
        ctx.fillRect(16, 88 + r * 34, w - 32, 34);
        ctx.fillStyle = '#d5e4f6';
        ctx.fillText(`10${240 + r}`, 32, 110 + r * 34);
        ctx.fillStyle = r < 6 ? '#7dcea0' : '#e0b15c';
        ctx.fillText(r < 6 ? 'signed' : 'review', 332, 110 + r * 34);
      }
    } else if (id === 'onedave') {
      ctx.fillText('Curtis  ·  Inventory pipeline', 16, 24);
      for (let i = 0; i < 6; i++) {
        const x = 16 + (i % 3) * 200;
        const y = 56 + Math.floor(i / 3) * 160;
        ctx.fillStyle = '#162418';
        ctx.fillRect(x, y, 188, 144);
        ctx.strokeStyle = '#3e9a62';
        ctx.strokeRect(x, y, 188, 144);
        ctx.fillStyle = '#cfe8d4';
        ctx.fillText(`VALVE  ${120 + i}`, x + 14, y + 32);
        ctx.fillStyle = i % 2 ? '#7dcea0' : '#e0b15c';
        ctx.fillText(i % 2 ? 'in spec' : 'queued', x + 14, y + 60);
        ctx.fillStyle = '#6a8f74';
        ctx.fillRect(x + 14, y + 88, 160, 8);
        ctx.fillStyle = '#7dcea0';
        ctx.fillRect(x + 14, y + 88, 40 + i * 18, 8);
      }
    } else {
      ctx.fillText('STEALTH  ·  Kraken futures  ·  <100ms', 16, 24);
      ctx.strokeStyle = '#24344f';
      for (let x = 40; x < w; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 48);
        ctx.lineTo(x, h - 16);
        ctx.stroke();
      }
      ctx.strokeStyle = '#e0b15c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      let y = 220;
      ctx.moveTo(24, y);
      for (let x = 24; x < w - 16; x += 18) {
        y += Math.sin(x * 0.04) * 18 + (x % 54 === 0 ? -22 : 10);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.strokeStyle = '#6b9fff';
      ctx.beginPath();
      y = 260;
      ctx.moveTo(24, y);
      for (let x = 24; x < w - 16; x += 18) {
        y += Math.cos(x * 0.03) * 12;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.fillStyle = '#7dcea0';
      ctx.fillText('BOOK  live', 16, h - 18);
    }
  });
}

function phoneUiTex() {
  // Big type only: at galaxy size, anything under ~40px on this canvas is unreadable.
  return canvasTex('phone-ui', 420, 860, (ctx, w, h) => {
    ctx.fillStyle = '#0c0c0e';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1a1a1e';
    ctx.beginPath();
    ctx.roundRect?.(140, 18, 140, 30, 15);
    if (!ctx.roundRect) ctx.fillRect(140, 18, 140, 30);
    else ctx.fill();
    ctx.fillStyle = '#8a8a92';
    ctx.font = '600 20px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('9:41', 28, 42);
    ctx.fillStyle = '#9fb8ff';
    ctx.font = '600 22px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('PHONECODING', 32, 132);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 64px ui-serif, Georgia, serif';
    ctx.fillText('Studio', 32, 206);
    ctx.fillStyle = '#c9c6be';
    ctx.font = '400 30px ui-sans-serif, system-ui, sans-serif';
    ['Speak a change.', 'It writes the', 'SwiftUI.'].forEach((line, i) => ctx.fillText(line, 32, 290 + i * 42));
    // Mic button
    ctx.fillStyle = '#6b9fff';
    ctx.beginPath();
    ctx.arc(w / 2, 560, 74, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0c0c0e';
    ctx.beginPath();
    ctx.roundRect?.(w / 2 - 18, 518, 36, 62, 18);
    if (!ctx.roundRect) ctx.fillRect(w / 2 - 18, 518, 36, 62);
    else ctx.fill();
    ctx.fillRect(w / 2 - 3, 580, 6, 18);
    ctx.fillRect(w / 2 - 22, 596, 44, 6);
    ctx.fillStyle = '#f4f0e8';
    ctx.font = '600 30px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Tap to talk', w / 2, 700);
    ctx.fillRect(w / 2 - 50, h - 30, 100, 7);
  });
}

function keyboardTex(key: string, rows: number, cols: number, pad: boolean) {
  return canvasTex(`keys:${key}`, 640, pad ? 400 : 200, (ctx, w, h) => {
    ctx.fillStyle = '#1b1c22';
    ctx.fillRect(0, 0, w, h);
    const top = 18;
    const keysH = pad ? h * 0.52 : h - 36;
    const kw = (w - 40) / cols;
    const kh = keysH / rows;
    ctx.fillStyle = '#2c2e37';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.beginPath();
        ctx.roundRect?.(20 + c * kw + 2, top + r * kh + 2, kw - 4, kh - 4, 4);
        if (!ctx.roundRect) ctx.fillRect(20 + c * kw + 2, top + r * kh + 2, kw - 4, kh - 4);
        else ctx.fill();
      }
    }
    // Space bar
    ctx.fillStyle = '#34363f';
    ctx.fillRect(20 + kw * (cols * 0.3), top + keysH - kh + 2, kw * cols * 0.4, kh - 4);
    if (pad) {
      ctx.fillStyle = '#25262d';
      ctx.fillRect(w * 0.32, top + keysH + 22, w * 0.36, h - keysH - 58);
    }
  });
}

/** local-host.ai: the robot's face, shown on the Mac's screen. */
function localhostScreenTex() {
  return canvasTex('localhost-face', 640, 400, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#16261c');
    g.addColorStop(1, '#0c150f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Face: two eyes and a small smile.
    ctx.fillStyle = '#c8f5d4';
    for (const x of [w / 2 - 90, w / 2 + 90]) {
      ctx.beginPath();
      ctx.roundRect?.(x - 34, 110, 68, 92, 30);
      if (!ctx.roundRect) ctx.fillRect(x - 34, 110, 68, 92);
      else ctx.fill();
    }
    ctx.strokeStyle = '#c8f5d4';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(w / 2, 222, 46, 0.2 * Math.PI, 0.8 * Math.PI);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e8f3ea';
    ctx.font = '600 30px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('local-host.ai', w / 2, 330);
    ctx.fillStyle = '#8fb59a';
    ctx.font = '500 18px ui-monospace, monospace';
    ctx.fillText('runs on this Mac  ·  nothing leaves', w / 2, 364);
  });
}

function diplomaTex(school: string, honor: string, field: string, year: string, ink: string) {
  return canvasTex(`diploma:${school}`, 420, 560, (ctx, w, h) => {
    ctx.fillStyle = '#f3ead4';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 8;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 28, w - 56, h - 56);
    ctx.fillStyle = ink;
    ctx.font = '600 13px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('THE TRUSTEES OF', w / 2, 78);
    ctx.font = '600 26px ui-serif, Georgia, serif';
    ctx.fillText(school, w / 2, 128);
    ctx.font = 'italic 16px ui-serif, Georgia, serif';
    ctx.fillText('have conferred upon', w / 2, 188);
    ctx.font = '600 22px ui-serif, Georgia, serif';
    ctx.fillText('Chris SuYoung Lee', w / 2, 232);
    ctx.font = 'italic 15px ui-serif, Georgia, serif';
    ctx.fillText('the degree of', w / 2, 278);
    ctx.font = '600 18px ui-serif, Georgia, serif';
    ctx.fillText(honor, w / 2, 318);
    ctx.font = 'italic 16px ui-serif, Georgia, serif';
    ctx.fillText(field, w / 2, 350);
    ctx.font = '600 16px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(year, w / 2, 410);
    ctx.beginPath();
    ctx.arc(w / 2, 478, 28, 0, Math.PI * 2);
    ctx.fillStyle = '#e0b15c';
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'left';
  });
}

function chalkTex() {
  return canvasTex('hait-board', 640, 400, (ctx, w, h) => {
    ctx.fillStyle = '#1d3a2c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    for (let y = 48; y < h; y += 36) {
      ctx.beginPath();
      ctx.moveTo(16, y);
      ctx.lineTo(w - 16, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#f4f0e0';
    ctx.font = '600 18px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('HAIT  ·  Chiang Rai', 28, 40);
    ctx.font = 'italic 42px ui-serif, Georgia, serif';
    ctx.fillText('Introduction to AI', 28, 120);
    ctx.font = '400 18px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = '#d8c48a';
    ['1.  What a model is', '2.  Data that stays local', '3.  Agents in the lab', 'First cohort  ·  2026'].forEach((line, i) => {
      ctx.fillText(line, 36, 190 + i * 42);
    });
  });
}

function bob(group: THREE.Group, ...nodes: THREE.Object3D[]) {
  for (const node of nodes) {
    node.userData.baseY = node.position.y;
    node.userData.baseX = node.position.x;
    node.userData.baseZ = node.position.z;
  }
  group.userData.sats = nodes;
}

function finish(group: THREE.Group, restY: number, glows: THREE.Material[] = [], restZ = 0) {
  group.userData.restY = restY;
  group.userData.restZ = restZ;
  group.userData.glows = glows;
  return group;
}

function monitor(world: FloatWorld, index: number, w: number, h: number) {
  const s = world.scale;
  const screen = new THREE.Group();
  put(screen, box(w + 0.08 * s, h + 0.08 * s, 0.07 * s, '#141820', 0.4), 0, 0, -0.02);
  const id = world.aspects[index]?.id ?? 'stealth';
  put(screen, uiPlane(workDeskScreen(id), w, h), 0, 0, 0.02);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, 0.03 * s, 0.02 * s), glow(world.accent, 0.7));
  put(screen, strip, 0, -h * 0.5 - 0.04 * s, 0.02);
  return screen;
}

/** Jobs: a three-screen desk. Each monitor is a different job. */
function buildWork(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale;
  put(group, box(2.55 * s, 0.09 * s, 1.05 * s, '#1a2230', 0.5), 0, -0.62 * s, 0.12);
  const keys = uiPlane(keyboardTex('desk', 5, 14, false), 1.05 * s, 0.32 * s);
  keys.rotation.x = -Math.PI / 2;
  put(group, box(1.1 * s, 0.03 * s, 0.36 * s, '#2a3140', 0.45), 0, -0.56 * s, 0.38);
  put(group, keys, 0, -0.543 * s, 0.38);
  const mouse = new THREE.Mesh(new THREE.SphereGeometry(0.07 * s, 16, 10), mat('#2a3140', 0.4));
  mouse.scale.set(0.8, 0.35, 1.2);
  put(group, mouse, 0.72 * s, -0.56 * s, 0.4);
  const stands: THREE.Object3D[] = [];
  ;[
    [-0.82 * s, 0.22, 0],
    [0, 0, 1],
    [0.82 * s, -0.22, 2],
  ].forEach(([x, yaw, idx]) => {
    const nest = new THREE.Group();
    nest.rotation.y = yaw;
    // Slim pole on a flat foot, like a real monitor arm.
    put(nest, new THREE.Mesh(new THREE.CylinderGeometry(0.022 * s, 0.022 * s, 0.4 * s, 10), mat('#3a4558', 0.35, 0.5)), 0, -0.3 * s, -0.04);
    put(nest, box(0.26 * s, 0.02 * s, 0.16 * s, '#3a4558', 0.35), 0, -0.5 * s, -0.04);
    put(nest, monitor(world, idx, 0.72 * s, 0.46 * s), 0, 0.12 * s, 0);
    put(group, nest, x, -0.08 * s, -0.12);
    stands.push(nest);
  });
  bob(group, ...stands);
  return finish(group, 0.04);
}

/** Software: an open laptop showing the Connecting Captions site. */
function buildProjects(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale;
  const base = box(1.55 * s, 0.07 * s, 1.05 * s, '#1c1c22', 0.35);
  base.rotation.x = 0.08;
  put(group, base, 0, -0.42 * s, 0.22);
  const deck = uiPlane(keyboardTex('laptop', 5, 13, true), 1.42 * s, 0.92 * s);
  deck.rotation.x = -Math.PI / 2 + 0.08;
  put(group, deck, 0, -0.38 * s, 0.24);
  const lid = new THREE.Group();
  lid.rotation.x = -0.55;
  put(lid, box(1.55 * s, 0.96 * s, 0.07 * s, '#16161c', 0.32), 0, 0.48 * s, 0);
  const src = artOf(world, 0)?.src;
  if (src) put(lid, photo(src, 1.38 * s, 0.82 * s), 0, 0.48 * s, 0.045);
  put(group, lid, 0, -0.38 * s, -0.28);
  const hinge = box(1.42 * s, 0.04 * s, 0.06 * s, '#2a2a33', 0.4);
  put(group, hinge, 0, -0.38 * s, -0.22);
  bob(group);
  group.userData.lid = lid;
  return finish(group, 0.22);
}

/** HAIT: a chalkboard, a stack of books, an apple. */
function buildHait(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale;
  put(group, box(1.92 * s, 1.22 * s, 0.08 * s, '#5a3a22', 0.65), 0, 0.16 * s, 0);
  put(group, uiPlane(chalkTex(), 1.74 * s, 1.04 * s), 0, 0.16 * s, 0.05);
  put(group, box(1.92 * s, 0.06 * s, 0.18 * s, '#4a301c', 0.6), 0, -0.48 * s, 0.06);
  put(group, box(0.16 * s, 0.03 * s, 0.03 * s, '#f4f0e0', 0.4), -0.52 * s, -0.44 * s, 0.14);
  put(group, box(0.1 * s, 0.03 * s, 0.03 * s, '#e8dcc0', 0.4), -0.32 * s, -0.44 * s, 0.14);
  const eraser = box(0.22 * s, 0.05 * s, 0.1 * s, '#3a322e', 0.7);
  put(group, eraser, 0.48 * s, -0.44 * s, 0.12);
  ;['#6b3a32', '#2c3a4a', '#c4b8a4'].forEach((color, i) => {
    const book = box(0.46 * s, 0.09 * s, 0.32 * s, color, 0.65);
    book.rotation.y = -0.12 + i * 0.04;
    put(group, book, -0.42 * s, -0.58 * s + i * 0.1 * s, 0.28);
  });
  const apple = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: '#a3141a', roughness: MATTE, metalness: SHEEN, emissive: '#3a0406', emissiveIntensity: 0.3 });
  const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.09 * s, 20, 14), skin);
  fruit.scale.set(1.05, 0.92, 1.05);
  put(apple, fruit, 0, 0, 0);
  put(apple, box(0.025 * s, 0.08 * s, 0.025 * s, '#3a2418', 0.5), 0, 0.1 * s, 0);
  const leaf = box(0.1 * s, 0.03 * s, 0.06 * s, '#3e9a62', 0.5);
  leaf.rotation.z = 0.4;
  put(apple, leaf, 0.06 * s, 0.14 * s, 0);
  // Sits on the chalk tray (top at -0.45s) instead of floating in front of it.
  put(group, apple, 0.7 * s, -0.37 * s, 0.08);
  bob(group, eraser);
  return finish(group, 0.08);
}

/** local-host: a small iMac whose screen is the robot's face. It stays on the machine. */
function buildLocalhost(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale * 1.05;
  const alu = mat('#c9ccd2', 0.32, 0.55);
  const shell = mat('#7fb08e', 0.45, 0.2);
  // Foot and stand
  put(group, new THREE.Mesh(new THREE.BoxGeometry(0.42 * s, 0.025 * s, 0.3 * s), alu), 0, -0.47 * s, -0.02);
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.2 * s, 0.32 * s, 0.03 * s), alu);
  stand.rotation.x = -0.14;
  put(group, stand, 0, -0.32 * s, -0.08);
  // Body: coloured back, aluminium chin, black bezel, screen
  put(group, new THREE.Mesh(new THREE.BoxGeometry(1.06 * s, 0.78 * s, 0.05 * s), shell), 0, 0.12 * s, -0.03);
  put(group, new THREE.Mesh(new THREE.BoxGeometry(1.06 * s, 0.14 * s, 0.055 * s), mat('#9cc7a9', 0.4, 0.25)), 0, -0.33 * s, -0.03);
  put(group, box(1.0 * s, 0.6 * s, 0.01 * s, '#0a0d0b', 0.3), 0, 0.17 * s, 0.0);
  put(group, uiPlane(localhostScreenTex(), 0.96 * s, 0.56 * s), 0, 0.17 * s, 0.008);
  // Eyes glow on top of the screen so they can pulse.
  const eyeMat = glow('#c8f5d4', 1.1);
  const eyeL = new THREE.Mesh(new THREE.CircleGeometry(0.035 * s, 16), eyeMat);
  const eyeR = new THREE.Mesh(new THREE.CircleGeometry(0.035 * s, 16), eyeMat);
  put(group, eyeL, -0.135 * s, 0.25 * s, 0.012);
  put(group, eyeR, 0.135 * s, 0.25 * s, 0.012);
  // The antenna stays: it's the robot's signature.
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.012 * s, 0.012 * s, 0.2 * s, 8), alu);
  put(group, antenna, 0.34 * s, 0.6 * s, -0.03);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.04 * s, 12, 10), glow(world.accent, 1));
  put(group, tip, 0.34 * s, 0.72 * s, -0.03);
  // Power light on the chin
  const power = new THREE.Mesh(new THREE.CircleGeometry(0.014 * s, 10), glow('#d4b46a', 0.9));
  put(group, power, 0, -0.33 * s, 0.0);
  bob(group, antenna, tip);
  return finish(group, 0.2, [eyeMat, tip.material as THREE.Material, power.material as THREE.Material]);
}

/** PhoneCoding: an iPhone running Studio. */
function buildPhone(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale * 1.12;
  put(group, box(0.78 * s, 1.62 * s, 0.12 * s, '#1c1c1e', 0.22), 0, 0, 0);
  put(group, box(0.72 * s, 1.54 * s, 0.02 * s, '#0a0a0c', 0.3), 0, 0, 0.055);
  put(group, uiPlane(phoneUiTex(), 0.66 * s, 1.42 * s), 0, 0, 0.07);
  put(group, box(0.24 * s, 0.07 * s, 0.03 * s, '#050506', 0.2), 0, 0.64 * s, 0.075);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.22 * s, 0.03 * s, 0.02 * s), glow('#f4f0e8', 0.45));
  put(group, bar, 0, -0.66 * s, 0.075);
  put(group, box(0.025 * s, 0.12 * s, 0.04 * s, '#2a2a2e', 0.3), -0.405 * s, 0.32 * s, 0);
  put(group, box(0.025 * s, 0.08 * s, 0.04 * s, '#2a2a2e', 0.3), -0.405 * s, 0.16 * s, 0);
  put(group, box(0.025 * s, 0.05 * s, 0.03 * s, '#2a2a2e', 0.3), -0.405 * s, 0.46 * s, 0);
  put(group, box(0.025 * s, 0.16 * s, 0.04 * s, '#2a2a2e', 0.3), 0.405 * s, 0.24 * s, 0);
  const mic = new THREE.Mesh(new THREE.BoxGeometry(0.07 * s, 0.035 * s, 0.02 * s), glow(world.accent, 0.7));
  put(group, mic, 0.18 * s, 0.7 * s, 0.08);
  bob(group, mic);
  return finish(group, -0.28, [bar.material as THREE.Material, mic.material as THREE.Material], 0.1);
}

function bronze(hex: string, rough = 0.4) {
  return mat(hex, rough, 0.48);
}

function trophyPlaqueTex() {
  return canvasTex('d22-plaque', 512, 280, (ctx, w, h) => {
    ctx.fillStyle = '#14110c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c9a36a';
    ctx.lineWidth = 10;
    ctx.strokeRect(12, 12, w - 24, h - 24);
    ctx.lineWidth = 2;
    ctx.strokeRect(22, 22, w - 44, h - 44);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e8d09a';
    ctx.font = '700 36px ui-serif, Georgia, serif';
    ctx.fillText('STARCRAFT', w / 2, 78);
    ctx.font = '600 18px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = '#c4a06a';
    ctx.fillText('BROOD WAR  ·  WORLD CHAMPIONSHIP', w / 2, 118);
    ctx.font = '700 42px ui-serif, Georgia, serif';
    ctx.fillStyle = '#f0dca8';
    ctx.fillText('D22-SOSO', w / 2, 178);
    ctx.font = '600 28px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = '#d4b46a';
    ctx.fillText('1999', w / 2, 228);
  });
}

function buildMarine(s: number) {
  // Rounded armour: big shoulder pads, a domed helmet and a rifle read as a
  // marine at a glance, where all-box shapes read as a toy robot.
  const marine = new THREE.Group();
  const armor = '#8a5a30';
  const dark = '#4a2c14';
  const lite = '#c4924e';
  const cyl = (top: number, bottom: number, h: number, color: string) =>
    new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, h, 14), bronze(color, 0.36));
  const ball = (r: number, color: string) => new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), bronze(color, 0.34));
  put(marine, cyl(0.05 * s, 0.06 * s, 0.05 * s, dark), -0.07 * s, 0.03 * s, 0.02 * s);
  put(marine, cyl(0.05 * s, 0.06 * s, 0.05 * s, dark), 0.07 * s, 0.03 * s, 0.02 * s);
  put(marine, cyl(0.04 * s, 0.048 * s, 0.17 * s, armor), -0.065 * s, 0.14 * s, 0);
  put(marine, cyl(0.04 * s, 0.048 * s, 0.17 * s, armor), 0.065 * s, 0.14 * s, 0);
  const hips = ball(0.09 * s, dark);
  hips.scale.y = 0.62;
  put(marine, hips, 0, 0.24 * s, 0);
  put(marine, cyl(0.11 * s, 0.125 * s, 0.21 * s, armor), 0, 0.39 * s, 0);
  put(marine, new THREE.Mesh(new THREE.BoxGeometry(0.12 * s, 0.09 * s, 0.04 * s), bronze(lite, 0.3)), 0, 0.4 * s, 0.1 * s);
  // Oversized shoulder pads
  for (const x of [-0.17, 0.17]) {
    const pad = ball(0.085 * s, lite);
    pad.scale.set(1.1, 0.8, 1.05);
    put(marine, pad, x * s, 0.5 * s, 0);
  }
  put(marine, cyl(0.03 * s, 0.036 * s, 0.16 * s, armor), -0.18 * s, 0.36 * s, 0.03 * s);
  const gunArm = cyl(0.032 * s, 0.036 * s, 0.14 * s, armor);
  gunArm.rotation.z = -0.55;
  put(marine, gunArm, 0.19 * s, 0.4 * s, 0.05 * s);
  const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.04 * s, 0.045 * s, 0.3 * s), bronze(dark, 0.4));
  rifle.rotation.x = 0.25;
  put(marine, rifle, 0.2 * s, 0.31 * s, 0.17 * s);
  const helm = ball(0.09 * s, armor);
  helm.scale.set(1, 0.95, 1.05);
  put(marine, helm, 0, 0.59 * s, 0.02 * s);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.11 * s, 0.03 * s, 0.02 * s), glow('#1a1208', 0.15));
  put(marine, visor, 0, 0.58 * s, 0.1 * s);
  marine.userData.visor = visor.material;
  return marine;
}

/** D22 archive: the Brood War championship trophy. */
function buildArchive(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale * 0.96;
  const armor = '#7a4e28';
  const dark = '#4a2c14';
  const lite = '#9a6434';

  put(group, new THREE.Mesh(new THREE.BoxGeometry(0.76 * s, 0.1 * s, 0.76 * s), bronze(dark, 0.45)), 0, -0.92 * s, 0);
  put(group, new THREE.Mesh(new THREE.BoxGeometry(0.64 * s, 0.24 * s, 0.64 * s), bronze(armor, 0.38)), 0, -0.75 * s, 0);
  put(group, new THREE.Mesh(new THREE.BoxGeometry(0.72 * s, 0.06 * s, 0.72 * s), bronze(lite, 0.34)), 0, -0.6 * s, 0);
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
    put(group, new THREE.Mesh(new THREE.BoxGeometry(0.09 * s, 0.12 * s, 0.09 * s), bronze(lite, 0.32)), x * 0.31 * s, -0.56 * s, z * 0.31 * s);
  }

  const plaque = trophyPlaqueTex();
  const plate = uiPlane(plaque, 0.5 * s, 0.28 * s);
  put(group, plate, 0, -0.75 * s, 0.335 * s);
  put(group, box(0.54 * s, 0.32 * s, 0.03 * s, '#1a1610', 0.5), 0, -0.75 * s, 0.315 * s);

  const colH = 0.88 * s;
  const colR = 0.13 * s;
  const colY = -0.12 * s;
  put(group, new THREE.Mesh(new THREE.CylinderGeometry(colR, colR * 1.08, colH, 20), bronze(armor, 0.36)), 0, colY, 0);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const flute = new THREE.Mesh(new THREE.BoxGeometry(0.032 * s, colH * 0.88, 0.02 * s), bronze(dark, 0.5));
    put(group, flute, Math.sin(a) * colR * 0.97, colY, Math.cos(a) * colR * 0.97);
    flute.rotation.y = a;
  }
  put(group, new THREE.Mesh(new THREE.CylinderGeometry(colR * 1.22, colR * 1.14, 0.07 * s, 16), bronze(lite, 0.32)), 0, colY - colH * 0.48, 0);
  put(group, new THREE.Mesh(new THREE.CylinderGeometry(colR * 1.16, colR * 1.28, 0.08 * s, 16), bronze(lite, 0.32)), 0, colY + colH * 0.48, 0);

  put(group, new THREE.Mesh(new THREE.BoxGeometry(0.56 * s, 0.08 * s, 0.56 * s), bronze(armor, 0.34)), 0, 0.38 * s, 0);
  put(group, new THREE.Mesh(new THREE.BoxGeometry(0.42 * s, 0.05 * s, 0.42 * s), bronze(lite, 0.3)), 0, 0.45 * s, 0);

  const marine = buildMarine(s);
  marine.scale.setScalar(0.85);
  put(group, marine, 0, 0.48 * s, 0);
  bob(group, marine);
  const visor = marine.userData.visor as THREE.Material | undefined;
  return finish(group, 0.32, visor ? [visor] : []);
}

/** Study: the two diplomas. */
function buildStudy(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale;
  const trine = diplomaFrame(
    diplomaTex('Trine University', 'Master of Science', 'Information Studies', 'May 2026', '#1a365d'),
    0.78 * s,
    1.04 * s,
    '#5a3a22',
  );
  trine.rotation.y = -0.34;
  trine.rotation.z = -0.04;
  put(group, trine, -0.46 * s, 0.04 * s, 0);
  const trinity = diplomaFrame(
    diplomaTex('Trinity College', 'Bachelor of Science', 'Computer Science and Mathematics', 'May 2020', '#4a1c24'),
    0.78 * s,
    1.04 * s,
    '#3a2418',
  );
  trinity.rotation.y = 0.34;
  trinity.rotation.z = 0.04;
  put(group, trinity, 0.46 * s, 0.04 * s, 0);
  bob(group, trine, trinity);
  return finish(group, 0.12);
}

function diplomaFrame(tex: THREE.Texture | null, w: number, h: number, wood: string) {
  const frame = new THREE.Group();
  put(frame, box(w + 0.1, h + 0.1, 0.06, wood, 0.6), 0, 0, 0);
  put(frame, box(w + 0.04, h + 0.04, 0.02, '#e0b15c', 0.35), 0, 0, 0.025);
  put(frame, uiPlane(tex, w, h), 0, 0, 0.045);
  return frame;
}

function hexVerts(cx: number, cy: number, r: number) {
  const verts: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    verts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return verts;
}

function hexPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  const verts = hexVerts(cx, cy, r);
  ctx.beginPath();
  verts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.closePath();
  return verts;
}

function paintLegendGem(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2;
  const cy = h / 2;
  const r = w * 0.4;
  const halo = ctx.createRadialGradient(cx, cy, r * 0.5, cx, cy, r * 1.2);
  halo.addColorStop(0, 'rgba(255, 196, 72, 0.55)');
  halo.addColorStop(0.62, 'rgba(232, 168, 48, 0.18)');
  halo.addColorStop(1, 'rgba(232, 168, 48, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.2, 0, Math.PI * 2);
  ctx.fill();

  const verts = hexPath(ctx, cx, cy, r);
  ctx.save();
  ctx.clip();
  const v = (i: number) => verts[i];
  const facet = (a: number, b: number, inner: string, outer: string, hx: number, hy: number) => {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(v(a)[0], v(a)[1]);
    ctx.lineTo(v(b)[0], v(b)[1]);
    ctx.closePath();
    const g = ctx.createLinearGradient(cx, cy, cx + hx * r, cy + hy * r);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fill();
  };
  facet(0, 1, '#e8b44a', '#f4e4b0', 0.45, -0.7);
  facet(1, 2, '#d49228', '#c07820', 0.8, 0.12);
  facet(2, 3, '#c07818', '#a85c14', 0.28, 0.82);
  facet(3, 4, '#8a4010', '#6a2c0c', -0.22, 0.78);
  facet(4, 5, '#a84814', '#7a3010', -0.78, 0.08);
  facet(5, 0, '#c87828', '#dca040', -0.38, -0.68);
  ctx.strokeStyle = 'rgba(48, 22, 6, 0.38)';
  ctx.lineWidth = r * 0.016;
  ctx.beginPath();
  ctx.moveTo(v(5)[0], v(5)[1]);
  ctx.lineTo(v(2)[0], v(2)[1]);
  ctx.moveTo(v(1)[0], v(1)[1]);
  ctx.lineTo(v(4)[0], v(4)[1]);
  ctx.stroke();
  ctx.restore();

  hexPath(ctx, cx, cy, r);
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 2.4;
  ctx.strokeStyle = '#3a220c';
  ctx.lineWidth = r * 0.09;
  ctx.stroke();
  ctx.strokeStyle = '#c9a050';
  ctx.lineWidth = r * 0.026;
  ctx.stroke();

  ctx.font = `700 ${Math.round(r * 1.08)}px Georgia, 'Palatino Linotype', Palatino, ui-serif, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#2a1608';
  ctx.lineWidth = r * 0.055;
  ctx.strokeText('1', cx, cy + r * 0.04);
  ctx.fillStyle = '#f3ead4';
  ctx.fillText('1', cx, cy + r * 0.04);
}

function punchLegendPhoto(ctx: CanvasRenderingContext2D, img: HTMLImageElement, size: number) {
  ctx.clearRect(0, 0, size, size);
  const scale = Math.min(size / img.width, size / img.height) * 0.96;
  const dw = img.width * scale;
  const dh = img.height * scale;
  ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
  const shot = ctx.getImageData(0, 0, size, size);
  const px = shot.data;
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.4;
  const sqrt3 = Math.sqrt(3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const nx = (x - cx) / r;
      const ny = (y - cy) / r;
      const hex = Math.max((Math.abs(nx) * 2) / sqrt3, Math.abs(nx) / sqrt3 + Math.abs(ny));
      let keep = 1;
      if (hex > 1.16) keep = 0;
      else if (hex > 1) keep = 1 - (hex - 1) / 0.16;
      const lum = (px[i] + px[i + 1] + px[i + 2]) / 3;
      if (hex > 1 && lum > 210) keep *= Math.max(0, (230 - lum) / 20);
      px[i + 3] = Math.round(px[i + 3] * keep);
    }
  }
  ctx.putImageData(shot, 0, 0);
}

function legendGemTex() {
  const key = 'legend-1';
  const hit = texCache.get(key);
  if (hit) return hit;
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  paintLegendGem(ctx, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.encoding = THREE.sRGBEncoding;
  tex.anisotropy = 8;
  texCache.set(key, tex);
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    punchLegendPhoto(ctx, img, size);
    tex.needsUpdate = true;
  };
  img.src = '/play/legend-rank1.png';
  return tex;
}

/** Play: the Rank 1 Legend gem. */
function buildPlay(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale * 1.22;
  const tex = legendGemTex();
  const faceMat = new THREE.MeshBasicMaterial({
    map: tex ?? undefined,
    color: tex ? 0xffffff : 0xe8b44a,
    transparent: true,
    alphaTest: 0.12,
    depthWrite: true,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  faceMat.userData.keepTransparent = true;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.22 * s, 1.22 * s), faceMat);
  put(group, face, 0, 0, 0);
  group.frustumCulled = false;
  face.frustumCulled = false;
  group.userData.span = 1.22 * s;
  group.userData.faceCam = true;
  bob(group, face);
  return finish(group, 0, []);
}

function notebookTex() {
  return canvasTex('tutoring-notebook', 768, 480, (ctx, w, h) => {
    const half = w / 2;
    ctx.fillStyle = '#f6f2e8';
    ctx.fillRect(0, 0, w, h);
    // Left page: graph paper and a parabola.
    ctx.strokeStyle = 'rgba(80,120,160,0.18)';
    ctx.lineWidth = 1;
    for (let x = 24; x < half - 16; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 20);
      ctx.lineTo(x, h - 20);
      ctx.stroke();
    }
    for (let y = 20; y < h - 16; y += 24) {
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.lineTo(half - 20, y);
      ctx.stroke();
    }
    const ox = half / 2;
    const oy = h * 0.72;
    ctx.strokeStyle = '#3a4558';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(28, oy);
    ctx.lineTo(half - 28, oy);
    ctx.moveTo(ox, 28);
    ctx.lineTo(ox, h - 28);
    ctx.stroke();
    ctx.strokeStyle = '#2f8a66';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let px = -150; px <= 150; px += 4) {
      const y = oy - (px * px) / 70;
      if (px === -150) ctx.moveTo(ox + px, y);
      else ctx.lineTo(ox + px, y);
    }
    ctx.stroke();
    ctx.fillStyle = '#1f2a3a';
    ctx.font = 'italic 32px ui-serif, Georgia, serif';
    ctx.fillText('y = x²', ox + 34, 76);
    ctx.font = 'italic 24px ui-serif, Georgia, serif';
    ctx.fillText('dy/dx = 2x', 36, h - 40);
    // Spine.
    const spine = ctx.createLinearGradient(half - 22, 0, half + 22, 0);
    spine.addColorStop(0, 'rgba(0,0,0,0)');
    spine.addColorStop(0.5, 'rgba(0,0,0,0.22)');
    spine.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = spine;
    ctx.fillRect(half - 22, 0, 44, h);
    // Right page: ruled lines and a short Python loop.
    ctx.strokeStyle = 'rgba(80,120,160,0.22)';
    for (let y = 64; y < h - 16; y += 34) {
      ctx.beginPath();
      ctx.moveTo(half + 24, y);
      ctx.lineTo(w - 24, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(200,80,80,0.35)';
    ctx.beginPath();
    ctx.moveTo(half + 58, 20);
    ctx.lineTo(half + 58, h - 20);
    ctx.stroke();
    ctx.font = '600 22px ui-monospace, SFMono-Regular, Menlo, monospace';
    const code: [string, string][] = [
      ['#7a5aa8', 'def area(xs):'],
      ['#1f2a3a', '  total = 0'],
      ['#7a5aa8', '  for x in xs:'],
      ['#1f2a3a', '    total += x * x'],
      ['#7a5aa8', '  return total'],
      ['#2f8a66', '# AP CSA · Python'],
    ];
    code.forEach(([color, line], i) => {
      ctx.fillStyle = color;
      ctx.fillText(line, half + 70, 58 + i * 34);
    });
  });
}

function callTex(accent: string) {
  return canvasTex(`tutoring-call:${accent}`, 480, 300, (ctx, w, h) => {
    ctx.fillStyle = '#0f141c';
    ctx.fillRect(0, 0, w, h);
    // Two video tiles side by side: tutor and student.
    const tile = (x: number, skin: string, shirt: string, tint: string) => {
      const tw = w / 2 - 18;
      const th = h - 70;
      ctx.fillStyle = tint;
      ctx.fillRect(x, 14, tw, th);
      ctx.fillStyle = shirt;
      ctx.beginPath();
      ctx.ellipse(x + tw / 2, 14 + th + 10, tw * 0.34, th * 0.36, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.arc(x + tw / 2, 14 + th * 0.42, th * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1b1b1b';
      ctx.beginPath();
      ctx.arc(x + tw / 2, 14 + th * 0.36, th * 0.2, Math.PI, 0);
      ctx.fill();
    };
    tile(12, '#d9b08c', '#22324a', '#2a3648');
    tile(w / 2 + 6, '#c99a74', accent, '#33404f');
    // Call bar: mic, camera, and a live dot in the accent colour.
    ctx.fillStyle = '#1a212c';
    ctx.fillRect(0, h - 46, w, 46);
    ctx.fillStyle = '#e8edf3';
    [w / 2 - 40, w / 2].forEach((cx) => {
      ctx.beginPath();
      ctx.arc(cx, h - 23, 11, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = '#d9534f';
    ctx.beginPath();
    ctx.arc(w / 2 + 40, h - 23, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(26, h - 23, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '600 16px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('LIVE', 40, h - 17);
  });
}

/** Tutoring: an open notebook (math on the left page, code on the right) and the video call it happens over. */
function buildTutoring(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale * 1.05;
  const tilt = new THREE.Group();
  tilt.rotation.x = -0.32;
  // Cover, then the pages on top of it.
  put(tilt, box(2.0 * s, 1.26 * s, 0.05 * s, '#2a5a48', 0.7), 0, 0, -0.04 * s);
  put(tilt, box(1.92 * s, 1.18 * s, 0.03 * s, '#ece6d8', 0.8), 0, 0, 0);
  put(tilt, uiPlane(notebookTex(), 1.9 * s, 1.16 * s), 0, 0, 0.017 * s);
  // Spiral rings down the spine.
  const ringMat = mat('#9aa3b0', 0.4, 0.4);
  for (let i = 0; i < 8; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.035 * s, 0.008 * s, 6, 14), ringMat);
    ring.rotation.y = Math.PI / 2;
    put(tilt, ring, 0, (-0.5 + i / 7) * 1.0 * s, 0.03 * s);
  }
  put(group, tilt, 0, -0.1 * s, 0);
  // Pencil lying across the right page.
  const pencil = new THREE.Group();
  put(pencil, new THREE.Mesh(new THREE.CylinderGeometry(0.03 * s, 0.03 * s, 0.9 * s, 6), mat('#e2b34a', 0.6)), 0, 0, 0);
  put(pencil, new THREE.Mesh(new THREE.ConeGeometry(0.03 * s, 0.1 * s, 6), mat('#e8d4b0', 0.7)), 0, -0.5 * s, 0);
  put(pencil, new THREE.Mesh(new THREE.ConeGeometry(0.01 * s, 0.035 * s, 6), mat('#2a2a2a', 0.6)), 0, -0.56 * s, 0);
  put(pencil, new THREE.Mesh(new THREE.CylinderGeometry(0.032 * s, 0.032 * s, 0.07 * s, 8), mat('#b9bec6', 0.4, 0.4)), 0, 0.48 * s, 0);
  const eraser = new THREE.Mesh(new THREE.CylinderGeometry(0.03 * s, 0.03 * s, 0.06 * s, 8), mat('#d77a7a', 0.7));
  put(pencil, eraser, 0, 0.545 * s, 0);
  pencil.rotation.z = 1.35;
  pencil.rotation.x = 0.2;
  put(group, pencil, 0.55 * s, -0.5 * s, 0.38 * s);
  // The video call, floating up behind the notebook's left corner: it's online.
  const call = new THREE.Group();
  put(call, box(0.98 * s, 0.64 * s, 0.05 * s, '#141820', 0.4), 0, 0, -0.03 * s);
  put(call, uiPlane(callTex(world.accent), 0.92 * s, 0.575 * s), 0, 0, 0);
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.018 * s, 12), glow(world.accent, 1.1));
  put(call, lamp, 0, 0.3 * s, 0.002 * s);
  call.rotation.set(0.04, 0.22, -0.04);
  put(group, call, -1.02 * s, 0.4 * s, -0.3 * s);
  bob(group, pencil, call);
  return finish(group, 0.12, [lamp.material as THREE.Material]);
}

function contractTex() {
  return canvasTex('contract-sow', 400, 520, (ctx, w, h) => {
    ctx.fillStyle = '#fbf8f1';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1f2a3a';
    ctx.font = '700 26px ui-serif, Georgia, serif';
    ctx.fillText('Statement of Work', 30, 56);
    ctx.font = '600 15px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = '#8a6a4a';
    ctx.fillText('FIXED PRICE · REMOTE', 30, 84);
    ctx.fillStyle = '#c9bfae';
    for (let i = 0; i < 9; i++) {
      const y = 118 + i * 30;
      ctx.fillRect(30, y, i % 3 === 2 ? 210 : w - 60, 7);
    }
    ctx.fillStyle = '#1f2a3a';
    ctx.font = '600 16px ui-sans-serif, system-ui, sans-serif';
    ['Scope', 'Audit', 'Build', 'Launch'].forEach((step, i) => {
      ctx.fillText(`${i + 1}. ${step}`, 30 + (i % 2) * 170, 400 + Math.floor(i / 2) * 26);
    });
    ctx.strokeStyle = '#3a4558';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(30, h - 44);
    ctx.lineTo(w - 30, h - 44);
    ctx.stroke();
    ctx.strokeStyle = '#2c4a8a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(44, h - 54);
    ctx.bezierCurveTo(70, h - 92, 90, h - 30, 116, h - 66);
    ctx.bezierCurveTo(134, h - 88, 150, h - 46, 176, h - 60);
    ctx.bezierCurveTo(196, h - 70, 214, h - 52, 236, h - 58);
    ctx.stroke();
  });
}

/** Contract work: a briefcase with a signed statement of work leaning on it. */
function buildContract(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale * 1.05;
  const leather = mat('#3e2616', 0.7);
  const trim = mat('#24150c', 0.7);
  const brass = mat('#c9a25a', 0.4, 0.5);
  const caseGroup = new THREE.Group();
  put(caseGroup, new THREE.Mesh(new THREE.BoxGeometry(1.5 * s, 1.0 * s, 0.4 * s), leather), 0, 0, 0);
  put(caseGroup, new THREE.Mesh(new THREE.BoxGeometry(1.52 * s, 0.05 * s, 0.42 * s), trim), 0, 0.22 * s, 0);
  put(caseGroup, new THREE.Mesh(new THREE.BoxGeometry(1.52 * s, 0.05 * s, 0.42 * s), trim), 0, -0.48 * s, 0);
  // Handle.
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.18 * s, 0.035 * s, 8, 20, Math.PI), trim);
  put(caseGroup, handle, 0, 0.5 * s, 0);
  ;[-0.18, 0.18].forEach((x) => put(caseGroup, box(0.06 * s, 0.05 * s, 0.1 * s, '#c9a25a', 0.4), x * s, 0.52 * s, 0));
  // Clasps.
  const clasps: THREE.Mesh[] = [];
  ;[-0.45, 0.45].forEach((x) => {
    const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.16 * s, 0.12 * s, 0.03 * s), brass);
    put(caseGroup, clasp, x * s, 0.22 * s, 0.215 * s);
    clasps.push(clasp);
  });
  caseGroup.rotation.y = -0.28;
  put(group, caseGroup, -0.18 * s, -0.08 * s, -0.1 * s);
  // The signed contract, standing in front at an angle.
  const doc = new THREE.Group();
  put(doc, box(0.74 * s, 0.96 * s, 0.01 * s, '#e8e2d4', 0.8), 0, 0, -0.008 * s);
  put(doc, uiPlane(contractTex(), 0.72 * s, 0.94 * s), 0, 0, 0);
  doc.rotation.set(-0.08, 0.32, 0.06);
  put(group, doc, 0.6 * s, -0.12 * s, 0.32 * s);
  // A pen with a lit cap in the accent colour.
  const pen = new THREE.Group();
  put(pen, new THREE.Mesh(new THREE.CylinderGeometry(0.022 * s, 0.022 * s, 0.6 * s, 10), mat('#1c1c22', 0.4)), 0, 0, 0);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.025 * s, 0.025 * s, 0.14 * s, 10), glow(world.accent, 0.7));
  put(pen, cap, 0, 0.3 * s, 0);
  pen.rotation.z = -0.9;
  put(group, pen, 0.05 * s, -0.55 * s, 0.5 * s);
  bob(group, doc, pen);
  return finish(group, 0.12, [cap.material as THREE.Material]);
}

function buildWorld(world: FloatWorld) {
  switch (world.id) {
    case 'tutoring':
      return buildTutoring(world);
    case 'contract':
      return buildContract(world);
    case 'work':
      return buildWork(world);
    case 'projects':
      return buildProjects(world);
    case 'hait':
      return buildHait(world);
    case 'localhost':
      return buildLocalhost(world);
    case 'phonecoding':
      return buildPhone(world);
    case 'd22soso':
      return buildArchive(world);
    case 'study':
      return buildStudy(world);
    case 'play':
      return buildPlay(world);
    default:
      return buildArchive(world);
  }
}

type Floater = {
  id: string;
  group: THREE.Group;
  anchor: THREE.Vector3;
  home: THREE.Vector3;
  /** Where this world sits while another one is open: its slot on the carousel line. */
  ring: THREE.Vector3;
  /** Carousel slot relative to the open world: 0 is open, ±1 peek in at the sides. */
  rel: number;
  /** Visibility, eased every frame, and the value last written to the materials. */
  fade: number;
  shown: number;
  /** Out-of-year dimming toward the sky, 0 to DIM_OFF. Shared with this world's shaders. */
  dim: { value: number };
  phase: number;
  span: number;
  homeScale: number;
  /** Desktop resting place and size; phones recompute home/homeScale on resize. */
  deskHome: THREE.Vector3;
  deskScale: number;
  label: [number, number];
  deskLabel: [number, number];
  /** Mesh top and bottom at scale 1, so the name sits above the object. */
  crownLocal: number;
  footLocal: number;
  /** Half the mesh width at scale 1, so other names can steer round it. */
  halfWLocal: number;
  world: FloatWorld;
  mats: { mat: THREE.Material; base: number }[];
  /** Soft light behind the object. Managed apart from `mats`: it never writes depth. */
  halo: THREE.SpriteMaterial | null;
  /** Place on the desktop orbit: resting angle, and how wide and deep its ring is. */
  slot: number;
  ringX: number;
  ringZ: number;
};

const spanBox = new THREE.Box3();
const spanSize = new THREE.Vector3();
function objectSpan(group: THREE.Object3D) {
  const preset = group.userData.span;
  if (typeof preset === 'number' && Number.isFinite(preset) && preset > 0) return preset;
  spanBox.setFromObject(group);
  spanBox.getSize(spanSize);
  const size = Math.max(spanSize.x, spanSize.y, spanSize.z);
  return Number.isFinite(size) && size > 0.05 ? Math.max(size, 0.8) : 0.8;
}

// Worlds outside the chosen year dim toward the sky colour but stay solid.
// See-through objects showed their own back parts and flickered where they
// crossed while the orbit turned; solid ones let the depth buffer sort them.
const dimColor = { value: new THREE.Color() };
const DIM_OFF = 0.86;

function makeDimmable(mats: Floater['mats'], dim: { value: number }) {
  for (const { mat } of mats) {
    if (mat.userData.dimmable) continue;
    mat.userData.dimmable = true;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uDim = dim;
      shader.uniforms.uDimColor = dimColor;
      shader.fragmentShader =
        'uniform float uDim;\nuniform vec3 uDimColor;\n' +
        shader.fragmentShader.replace(
          '#include <fog_fragment>',
          '#include <fog_fragment>\n\tgl_FragColor.rgb = mix( gl_FragColor.rgb, uDimColor, uDim );',
        );
    };
  }
}

function collectMats(group: THREE.Object3D): Floater['mats'] {
  const seen = new Map<THREE.Material, number>();
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!seen.has(material)) seen.set(material, material.opacity);
    }
  });
  return [...seen].map(([mat, base]) => ({ mat, base }));
}

export function mountFloat(root: HTMLElement, worlds: FloatWorld[]) {
  const view = root.querySelector<HTMLCanvasElement>('[data-world-canvas]');
  const labelHost = root.querySelector<HTMLElement>('[data-world-labels]');
  const panel = root.querySelector<HTMLElement>('[data-world-panel]');
  const panelBody = root.querySelector<HTMLElement>('[data-world-panel-body]');
  const rail = root.querySelector<HTMLElement>('[data-world-rail]');
  const intro = root.querySelector<HTMLElement>('[data-world-intro]');
  const status = root.querySelector<HTMLElement>('[data-world-status]');
  if (!view || !labelHost || !panel || !panelBody || !rail || !status) throw new Error('World markup missing');
  const viewEl = view;
  const panelEl = panel;
  const panelBodyEl = panelBody;
  const railEl = rail;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ac = new AbortController();
  const { signal } = ac;
  // Phones: high-DPR screens don't need MSAA, and 30fps is plenty for slow drift.
  // While something is actually moving (the intro, opening or closing a world, a
  // touch) phones render at full rate, then drop back to 30fps once it settles.
  const lowPower = matchMedia('(pointer: coarse)').matches || innerWidth < 800;
  const maxRatio = lowPower ? 1.5 : 2;
  const idleGap = lowPower ? 30 : 12;
  const busyGap = 12;
  let busyUntil = 0;
  const wake = (ms = 1400) => {
    busyUntil = Math.max(busyUntil, performance.now() + ms);
  };
  // Resolution steps down on phones that can't keep up, instead of stuttering.
  let ratio = Math.min(devicePixelRatio || 1, maxRatio);
  const renderer = new THREE.WebGLRenderer({
    canvas: view,
    antialias: !(lowPower && devicePixelRatio >= 2),
    powerPreference: lowPower ? 'low-power' : 'default',
  });
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 140);
  camera.position.set(0, 0, 9.5);

  // Theme-aware material registries, filled as the galaxy is built.
  const starMats: { mat: THREE.PointsMaterial; dark: number; light: number }[] = [];
  const nebulaMats: THREE.MeshBasicMaterial[] = [];
  const ambient = new THREE.AmbientLight(0x8fa3c4, 0.8);
  const sun = new THREE.DirectionalLight(0xfff1d8, 1.5);
  sun.position.set(6, 10, 8);
  const fill = new THREE.DirectionalLight(0x7aa2ff, 0.45);
  fill.position.set(-6, 4, 4);
  const rim = new THREE.PointLight(0xe0b15c, 0.55, 18, 2);
  rim.position.set(0, 0.4, 3.4);
  // The name is the sun of this system: a warm light at the centre, so each
  // object is lit on the side that faces it as the orbit turns.
  const core = new THREE.PointLight(0xffd7a0, 1, 16, 1.5);
  core.position.set(0, 0, 0.4);
  scene.add(ambient, sun, fill, rim, core);
  let isLight = false;

  const applyTheme = () => {
    const light = document.documentElement.dataset.theme === 'light';
    isLight = light;
    // The sky follows the visitor's clock: warm at dawn and dusk, clear by day, deep at night.
    const hour = new Date().getHours();
    const part = hour >= 5 && hour < 8 ? 'dawn' : hour >= 8 && hour < 17 ? 'day' : hour >= 17 && hour < 20 ? 'dusk' : 'night';
    const skies = {
      dawn: { light: 0xe6e3e4, dark: 0x0b0810, sun: 0xffd9b0 },
      day: { light: 0xdfe4ee, dark: 0x050915, sun: 0xfff1d8 },
      dusk: { light: 0xe2e1ea, dark: 0x0c0712, sun: 0xffcf9e },
      night: { light: 0xd9deea, dark: 0x04060d, sun: 0xe6ecff },
    }[part];
    root.dataset.sky = part;
    sun.color.setHex(skies.sun);
    const bg = new THREE.Color(light ? skies.light : skies.dark);
    // Soft ground shadows only read against the pale sky.
    scene.traverse((obj) => {
      if (obj.userData.shadow) obj.visible = light;
    });
    scene.background = bg;
    scene.fog = new THREE.Fog(bg, 14, 34);
    dimColor.value.copy(bg);
    // Stars and nebulae are tuned per theme; the dark station frames read
    // as cards against the pale sky, so only the sky elements change.
    for (const star of starMats) star.mat.color.setHex(light ? star.light : star.dark);
    for (const wash of nebulaMats) wash.opacity = light ? 0.35 : 1;
    renderer.toneMappingExposure = light ? 0.92 : 1.1;
    ambient.intensity = light ? 1.05 : 0.8;
    sun.intensity = light ? 1.15 : 1.5;
    fill.intensity = light ? 0.3 : 0.45;
    rim.intensity = light ? 0.28 : 0.55;
    core.intensity = light ? 0.3 : 1;
  };
  applyTheme();
  document.documentElement.addEventListener('themechange', applyTheme, { signal });

  const galaxy = new THREE.Group();
  galaxy.rotation.order = 'YXZ';
  scene.add(galaxy);
  // Stars and nebulae live in their own group so the sky can rush past the
  // camera when a world opens, and fly in on arrival, for the cost of one transform.
  const sky = new THREE.Group();
  galaxy.add(sky);

  // Starfields: square points in a big box of space. Nebula washes off-axis.
  const laneDepth = 70;
  for (const [count, color, lightColor, size] of [
    [900, 0xb9c7e6, 0x54678f, 1.6],
    [260, 0xf0d7a0, 0x8a6a1f, 2.6],
  ] as const) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 70;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 40;
      pos[i * 3 + 2] = 8 - Math.random() * laneDepth;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pointsMat = new THREE.PointsMaterial({ color, size, sizeAttenuation: false, fog: false });
    starMats.push({ mat: pointsMat, dark: color, light: lightColor });
    sky.add(new THREE.Points(geo, pointsMat));
  }
  const nebulaTex = (rgb: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 128);
    grad.addColorStop(0, rgb);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(canvas);
  };
  for (const [rgb, x, y, z, s] of [
    ['rgba(70,100,190,0.5)', -18, 8, -22, 38],
    ['rgba(190,140,60,0.3)', 17, -5, -30, 32],
    ['rgba(50,150,130,0.26)', 4, 11, -38, 34],
  ] as const) {
    const tex = nebulaTex(rgb);
    if (!tex) continue;
    const washMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
    nebulaMats.push(washMat);
    const wash = new THREE.Mesh(new THREE.PlaneGeometry(s, s * 0.7), washMat);
    wash.position.set(x, y, z);
    sky.add(wash);
  }
  applyTheme();

  const depth: Record<string, number> = {
    work: -0.15,
    hait: -0.35,
    localhost: -0.05,
    projects: -0.45,
    phonecoding: 0.15,
    d22soso: -0.2,
    study: -0.35,
    play: 0.05,
    tutoring: -0.3,
    contract: -0.25,
  };
  const nudge: Record<string, [number, number]> = {
    work: [0, -0.06],
    projects: [0.35, 0.35],
    hait: [0.45, 0.16],
    localhost: [-0.28, 0.38],
    phonecoding: [-1.3, -0.3],
    d22soso: [0.05, 0.14],
    study: [0.05, 0.02],
    play: [0.05, 0.48],
    tutoring: [0, 0],
    contract: [0, 0],
  };
  const homeFit: Record<string, number> = {
    work: 0.84,
    projects: 0.8,
    hait: 0.82,
    localhost: 1,
    phonecoding: 0.74,
    d22soso: 0.78,
    study: 0.9,
    play: 0.8,
    tutoring: 0.74,
    contract: 0.74,
  };
  const floaters: Floater[] = [];
  worlds.forEach((world, i) => {
    const group = buildWorld(world);
    const homeScale = homeFit[world.id] ?? 1;
    const span = objectSpan(group);
    group.updateMatrixWorld(true);
    // Measure the mesh itself; the ground shadow is wider and lower than it.
    const bounds = new THREE.Box3().setFromObject(group);
    const crownLocal = Number.isFinite(bounds.max.y) ? bounds.max.y : 0.55;
    const footLocal = Number.isFinite(bounds.min.y) ? bounds.min.y : -0.55;
    const halfWLocal = Number.isFinite(bounds.max.x) ? Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x), 0.2) : 0.6;
    groundShadow(group);
    const deskLabel: [number, number] = [0, crownLocal * homeScale + 0.08];
    group.scale.setScalar(homeScale);
    const [nx, ny] = nudge[world.id] ?? [0, 0];
    const anchor = new THREE.Vector3(world.position[0] + nx, world.position[1] + ny, depth[world.id] ?? 0);
    group.position.copy(anchor);
    group.traverse((obj) => (obj.userData.floaterId = world.id));
    galaxy.add(group);
    group.updateMatrixWorld(true);
    const mats = collectMats(group);
    const dim = { value: 0 };
    makeDimmable(mats, dim);
    floaters.push({
      id: world.id,
      group,
      anchor,
      home: anchor.clone(),
      ring: anchor.clone(),
      rel: 0,
      fade: 1,
      shown: 1,
      dim,
      phase: i * 1.37,
      span,
      homeScale,
      deskHome: anchor.clone(),
      deskScale: homeScale,
      world,
      label: deskLabel,
      deskLabel,
      crownLocal,
      footLocal,
      halfWLocal,
      mats,
      halo: null,
      slot: 0,
      ringX: 1,
      ringZ: 2,
    });
  });

  // Glow: an additive halo behind each object in its own colour, and one
  // behind the name. Pale skies wash additive light out, so they stay dark-only.
  const haloTex = nebulaTex('rgba(255,255,255,0.6)');
  const haloOf = (color: THREE.ColorRepresentation) => {
    const mat = new THREE.SpriteMaterial({
      map: haloTex,
      color,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      fog: false,
      opacity: 0,
    });
    const sprite = new THREE.Sprite(mat);
    // Light is not a click target.
    sprite.raycast = () => {};
    sprite.renderOrder = -1;
    return { mat, sprite };
  };
  if (haloTex) {
    for (const floater of floaters) {
      const { mat, sprite } = haloOf(floater.world.accent);
      sprite.scale.setScalar(floater.span * 2.3);
      sprite.position.set(0, (floater.crownLocal + floater.footLocal) / 2, -0.4);
      floater.group.add(sprite);
      floater.halo = mat;
    }
  }
  const sunGlow = haloTex ? haloOf(0xe0b15c) : null;
  if (sunGlow) {
    sunGlow.sprite.scale.set(9, 6.4, 1);
    sunGlow.sprite.position.set(0, 0.1, -1.4);
    galaxy.add(sunGlow.sprite);
  }

  // Orbit slots: the designed arrangement keeps its clockwise order, evenly
  // spaced, on two rings that alternate so neighbours sit at different depths.
  [...floaters]
    .sort((a, b) => Math.atan2(a.deskHome.y, a.deskHome.x) - Math.atan2(b.deskHome.y, b.deskHome.x))
    .forEach((floater, i, all) => {
      floater.slot = -Math.PI + ((i + 0.5) / all.length) * Math.PI * 2;
      floater.ringX = i % 2 ? 0.8 : 1;
      floater.ringZ = i % 2 ? 1.5 : 2.1;
    });

  const labels = new Map<string, HTMLButtonElement>();
  for (const floater of floaters) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'world-label';
    button.dataset.go = floater.id;
    button.innerHTML = `<small>${esc(floater.world.kicker)}</small><strong>${esc(floater.world.name)}</strong>`;
    labelHost.append(button);
    labels.set(floater.id, button);
  }

  railEl.innerHTML = worlds
    .map((w) => `<button type="button" data-go="${esc(w.id)}"><small>${esc(w.when)}</small>${esc(w.rail)}</button>`)
    .join('');

  const years = worlds.flatMap((w) => (w.when.match(/\d{4}/g) ?? []).map(Number));
  const firstYear = Math.min(...years, new Date().getFullYear());
  const yearsEl = document.createElement('div');
  yearsEl.className = 'world-years';
  const latestYear = new Date().getFullYear();
  yearsEl.innerHTML = `
    <span class="world-years-kicker">Years</span>
    <label class="visually-hidden" for="world-year">Drag through the years</label>
    <input id="world-year" type="range" min="${firstYear}" max="${latestYear}" step="1" value="${latestYear}" />
    <output for="world-year" data-year-out>${latestYear}</output>
    <button type="button" data-year-all hidden>All years</button>`;
  // One bottom bar: the year scrubber leads the rail instead of floating above it.
  railEl.prepend(yearsEl);
  const yearInput = yearsEl.querySelector<HTMLInputElement>('input')!;
  const yearOut = yearsEl.querySelector<HTMLOutputElement>('[data-year-out]')!;
  const yearAll = yearsEl.querySelector<HTMLButtonElement>('[data-year-all]')!;

  let focusId: string | null = null;
  let hoverId: string | null = null;
  // Year scrubber: worlds outside the chosen year fade back.
  let yearFilter: number | null = null;
  // Opening a write-up pushes the camera in before the page changes.
  let dive = 0;
  const thisYear = new Date().getFullYear();
  const activeIn = (when: string, year: number) => {
    const nums = (when.match(/\d{4}/g) ?? []).map(Number);
    if (!nums.length) return true;
    if (when.includes('·')) return nums.includes(year);
    const end = /present/i.test(when) ? thisYear : nums[nums.length - 1];
    return year >= nums[0] && year <= end;
  };
  let aspectIndex = 0;
  let targetYaw = 0;
  let targetPitch = 0;
  let yaw = 0;
  let pitch = 0;
  let targetDist = 9.5;
  let running = true;
  // Desktop only: the galaxy leans a little toward the cursor.
  const finePointer = !lowPower && matchMedia('(pointer: fine)').matches;
  let lean = { x: 0, y: 0 };
  if (finePointer && !reduced) {
    addEventListener('pointermove', (e) => {
      lean = { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 };
    }, { passive: true, signal });
    document.documentElement.addEventListener('pointerleave', () => (lean = { x: 0, y: 0 }), { signal });
  }
  // Sideways drag or trackpad swipe spins the orbit. It keeps a slow turn of
  // its own and carries the momentum of a throw. A grid (short or narrow
  // windows) leans with the swipe, and a committed swipe opens the first or
  // last world. With a world open, the swipe drags the carousel and, if you
  // commit, steps to the next card.
  // `?orbit=` sets the starting angle in dev and in debug builds, for screenshots.
  let orbit = import.meta.env.DEV || import.meta.env.PUBLIC_GALAXY_DEBUG ? Number(new URLSearchParams(location.search).get('orbit')) || 0 : 0;
  let orbitVel = 0;
  let orbitDir = 1;
  const orbitIdle = 0.000012;
  // Wheel speed per pixel of scroll: one mouse notch (~100px) carries about one world over.
  const wheelSpinRate = 0.000006;
  // Until then a wheel spin coasts out even with the pointer resting on a world.
  let wheelUntil = 0;
  // `axis` locks a touch to sideways or up-and-down once it has moved, so
  // scrolling the sheet never drags the carousel.
  let drag: { x: number; at: number; moved: number; vel: number; touch: boolean; axis: 'x' | 'y' | null } | null = null;
  let dragged = false;
  let suppressClick = false;
  let swipe = 0;
  let gestureFrames = 0;
  let peek = 0;
  let peekHold = 0;
  let stepLock = 0;
  let gestureTarget: Element | null = null;
  const parked = new Set<string>();
  let orbitGeo: { cx: number; cy: number; rx: number; ry: number; unit: number } | null = null;
  // Opening a world swings it round to face you, with a small overshoot.
  const swings = new Map<string, { at: number; from: number }>();
  const swingMs = 1250;
  const backOut = (u: number) => {
    const c = 1.5;
    return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2;
  };
  // Panel exit plays before it hides.
  let panelHideTimer = 0;

  const say = (text: string) => {
    status.textContent = '';
    requestAnimationFrame(() => (status.textContent = text));
  };

  panelEl.tabIndex = -1;
  let returnFocus: HTMLElement | null = null;

  // Worlds outside the chosen year, and worlds off the carousel, fade in the
  // frame loop (see `fadeTarget`). This only marks their names and wakes it.
  function applyDim() {
    for (const floater of floaters) {
      labels.get(floater.id)?.classList.toggle('is-off', isYearOff(floater));
    }
    wake(700);
  }

  function isYearOff(floater: Floater) {
    return focusId === null && yearFilter !== null && !activeIn(floater.world.when, yearFilter);
  }

  function fadeTarget(floater: Floater) {
    if (focusId) {
      if (floater.id === focusId) return 1;
      return Math.abs(floater.rel) === 1 ? (sheetMode() ? 0.55 : 0.5) : 0;
    }
    return 1;
  }

  function applyFade(floater: Floater) {
    if (Math.abs(floater.fade - floater.shown) < 0.004) return;
    floater.shown = floater.fade;
    for (const { mat, base } of floater.mats) {
      mat.opacity = base * floater.fade;
      mat.transparent = Boolean(mat.userData.keepTransparent) || mat.opacity < 0.99;
      mat.depthWrite = floater.fade > 0.9;
    }
    floater.group.visible = floater.fade > 0.01;
  }

  function setYear(year: number | null) {
    yearFilter = year;
    const on = year === null ? [] : worlds.filter((w) => activeIn(w.when, year));
    // The number matches the thumb. "All" only appears once a year is actually chosen.
    yearOut.textContent = String(year ?? yearInput.value);
    yearAll.hidden = year === null;
    root.classList.toggle('is-year', year !== null);
    railEl.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((button) => {
      button.classList.toggle('is-year-on', year !== null && on.some((w) => w.id === button.dataset.go));
    });
    applyDim();
    wake();
    if (year !== null) say(`${year}: ${on.map((w) => w.rail).join(', ') || 'nothing yet'}.`);
  }
  yearInput.addEventListener('input', () => setYear(Number(yearInput.value)), { signal });
  yearAll.addEventListener('click', () => {
    yearInput.value = String(thisYear);
    setYear(null);
  }, { signal });

  function renderPanel(world: FloatWorld, index: number, dir = 0) {
    const aspect = world.aspects[index] ?? world.aspects[0];
    if (!aspect) return;
    aspectIndex = world.aspects.indexOf(aspect);
    // Replacing the panel body destroys the clicked control; remember it
    // so stepping with the keyboard keeps focus on the same control.
    const activeEl = document.activeElement as HTMLElement | null;
    const activeStep = activeEl && panelBodyEl.contains(activeEl) ? activeEl.dataset.step : undefined;
    const activeClose = Boolean(activeEl && panelBodyEl.contains(activeEl) && activeEl.closest('[data-close-panel]'));
    const ext = (href: string) => /^https?:\/\//.test(href);
    // An aspect with a write-up: its picture and title carry into that page (see refresh.css).
    const story = aspect.links.find((link) => link.href.startsWith('/work/'))?.href ?? '';
    const art = aspect.art ? `<img src="${esc(aspect.art.src)}" alt="${esc(aspect.art.alt)}" loading="lazy" decoding="async" />` : '';
    const storyArt = Boolean(story && aspect.art && !aspect.art.mark);
    const title = story ? `<a href="${esc(story)}">${esc(aspect.title)}</a>` : esc(aspect.title);
    // Prev and Next walk every card in one loop. At either end of a world they
    // name the world they cross into, so the step is never a surprise.
    const at = floaters.findIndex((item) => item.world.id === world.id);
    const count = floaters.length;
    const before = floaters[(at - 1 + count) % count]?.world;
    const after = floaters[(at + 1) % count]?.world;
    // The full name, so it matches the label on the world peeking in at that side.
    const prevLabel = aspectIndex === 0 && before ? `◀ ${esc(before.name)}` : '◀ Prev';
    const nextLabel = aspectIndex === world.aspects.length - 1 && after ? `${esc(after.name)} ▶` : 'Next ▶';
    const counter = world.aspects.length > 1 ? `${aspectIndex + 1} / ${world.aspects.length}` : '';
    panelBodyEl.innerHTML = `
      <button type="button" class="world-close" data-close-panel aria-label="Back to the galaxy"><span aria-hidden="true">×</span></button>
      <p class="world-kicker">${esc(world.kicker)} · ${esc(world.when)}</p>
      <h2 id="world-panel-title"><span${story ? ' class="is-story-title"' : ''}>${title}</span></h2>
      <p class="world-meta">${esc(world.place)}</p>
      ${art ? `<figure class="world-art${storyArt ? ' is-story-art' : ''}${aspect.art?.mark ? ' is-mark' : ''}">${storyArt ? `<a href="${esc(story)}" aria-label="Read more about ${esc(aspect.title)}">${art}</a>` : art}</figure>` : ''}
      <p class="world-line">${esc(aspect.line)}</p>
      ${aspect.points.filter((point) => point !== aspect.line).length ? `<ul>${aspect.points.filter((point) => point !== aspect.line).slice(0, 3).map((point) => `<li>${esc(point)}</li>`).join('')}</ul>` : ''}
      ${aspect.links.length ? `<p class="world-links">${aspect.links.map((link) => `<a href="${esc(link.href)}"${ext(link.href) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${esc(link.label)}</a>`).join('')}</p>` : ''}
      <p class="world-step"><button type="button" data-step="-1">${prevLabel}</button><span>${counter}</span><button type="button" data-step="1">${nextLabel}</button></p>`;
    // Stagger the panel's lines in; stepping slides them in from the side you stepped toward.
    panelBodyEl.dataset.dir = dir > 0 ? 'next' : dir < 0 ? 'prev' : '';
    [...panelBodyEl.children].forEach((child, i) => (child as HTMLElement).style.setProperty('--i', String(i)));
    window.clearTimeout(panelHideTimer);
    panelEl.classList.remove('is-leaving');
    panelEl.hidden = false;
    panelEl.setAttribute('aria-labelledby', 'world-panel-title');
    railEl.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((button) => {
      if (button.dataset.go === world.id) {
        button.setAttribute('aria-current', 'true');
        // Keep the open world's tab in view on a rail that scrolls sideways.
        if (railEl.scrollWidth > railEl.clientWidth + 2) {
          const left = button.offsetLeft - (railEl.clientWidth - button.offsetWidth) / 2;
          railEl.scrollTo({ left: Math.max(0, left), behavior: reduced ? 'auto' : 'smooth' });
        }
      } else button.removeAttribute('aria-current');
    });
    say(`${aspect.title}. ${aspect.line}`);
    // Next used to leave the new entry scrolled to the old one's position,
    // and focusing the step button pulled the title back off screen.
    const pinTop = () => {
      panelEl.scrollTop = 0;
    };
    pinTop();
    if (activeStep) panelBodyEl.querySelector<HTMLElement>(`[data-step="${activeStep}"]`)?.focus({ preventScroll: true });
    else if (activeClose) panelBodyEl.querySelector<HTMLElement>('[data-close-panel]')?.focus({ preventScroll: true });
    pinTop();
    requestAnimationFrame(pinTop);
  }

  function focus(id: string, aspectId?: string, push = true, swingFrom?: number, dir = 0) {
    const floater = floaters.find((item) => item.id === id);
    if (!floater) return;
    keepPeek();
    if (!focusId) {
      // Opening from the galaxy: worlds that end up off the carousel shrink and
      // fade where they are, instead of streaking across the screen to their slots.
      parked.clear();
      for (const item of floaters) if (item.id !== id) parked.add(item.id);
    }
    if (focusId !== id && document.activeElement instanceof HTMLElement && !panelEl.contains(document.activeElement)) {
      returnFocus = document.activeElement;
    }
    if (focusId !== id && !reduced) {
      // Turn in from the side it was sitting on, or from the swipe that called it here.
      swings.set(id, { at: performance.now(), from: swingFrom ?? (floater.home.x < 0 ? -0.95 : 0.95) });
    }
    focusId = id;
    hoverId = null;
    if (yearFilter !== null) setYear(null);
    wake(swingMs + 200);
    targetYaw = 0;
    targetPitch = 0;
    const index = Math.max(
      0,
      floater.world.aspects.findIndex((aspect) => aspect.id === (aspectId ?? floater.world.aspects[0]?.id)),
    );
    renderPanel(floater.world, index, dir);
    applyDim();
    root.classList.add('is-in');
    intro?.toggleAttribute('inert', true);
    // Prev/Next re-render the card and keep focus on the same button; don't steal it.
    if (!panelEl.contains(document.activeElement)) panelEl.focus({ preventScroll: true });
    const hash = `#${floater.world.aspects[aspectIndex]?.id ?? id}`;
    if (push && location.hash !== hash) history.pushState({ float: id }, '', hash);
    else if (!push && location.hash !== hash) history.replaceState({ float: id }, '', hash);
  }

  // A drag that commits hands its offset to the worlds' resting spots, so the
  // carousel carries on from where the finger let go instead of jumping back.
  function keepPeek() {
    if (peek && focusId) {
      const slideX = (peek / Math.max(root.clientWidth, 1)) * stageFrustum().w;
      for (const item of floaters) item.anchor.x += slideX;
    }
    peek = 0;
    peekHold = 0;
  }

  // One loop through every card: each world's cards in rail order, then on to
  // the next world, wrapping round at the end. From the galaxy itself, the
  // first step opens the first world (or the last, going back).
  function step(dir: number) {
    const now = performance.now();
    if (now < stepLock) return;
    const count = floaters.length;
    if (!focusId) {
      const target = dir > 0 ? floaters[0] : floaters[count - 1];
      if (!target) return;
      const aspects = target.world.aspects;
      stepLock = now + 420;
      focus(target.id, (dir > 0 ? aspects[0] : aspects[aspects.length - 1])?.id, true, dir > 0 ? 0.85 : -0.85, dir);
      wake(swingMs);
      return;
    }
    const at = floaters.findIndex((item) => item.id === focusId);
    const current = floaters[at];
    if (!current) return;
    const nextAspect = aspectIndex + dir;
    if (nextAspect >= 0 && nextAspect < current.world.aspects.length) {
      // Same world, next card: the card slides across and the object turns to meet it.
      stepLock = now + 340;
      keepPeek();
      renderPanel(current.world, nextAspect, dir);
      history.replaceState({ float: focusId }, '', `#${current.world.aspects[nextAspect]?.id ?? current.id}`);
      if (!reduced) swings.set(current.id, { at: now, from: dir > 0 ? 0.55 : -0.55 });
      wake(900);
      return;
    }
    const target = floaters[(at + dir + count) % count];
    if (!target || target.id === focusId) return;
    const aspects = target.world.aspects;
    stepLock = now + 420;
    focus(target.id, (dir > 0 ? aspects[0] : aspects[aspects.length - 1])?.id, false, dir > 0 ? 0.85 : -0.85, dir);
    wake(swingMs);
  }

  function unfocus(push = true) {
    const wasFocused = focusId !== null || !panelEl.hidden;
    keepPeek();
    focusId = null;
    parked.clear();
    // Worlds waiting out of frame reappear in their own spots rather than
    // flying in from the edges of the carousel.
    for (const floater of floaters) {
      if (floater.fade > 0.05) continue;
      floater.anchor.copy(floater.home);
      floater.group.scale.setScalar(floater.homeScale * 0.7);
    }
    wake();
    window.clearTimeout(panelHideTimer);
    if (reduced || panelEl.hidden) panelEl.hidden = true;
    else {
      panelEl.classList.add('is-leaving');
      panelHideTimer = window.setTimeout(() => {
        panelEl.classList.remove('is-leaving');
        if (!focusId) panelEl.hidden = true;
      }, 240);
    }
    root.classList.remove('is-in');
    intro?.toggleAttribute('inert', false);
    applyDim();
    railEl.querySelectorAll('[aria-current]').forEach((el) => el.removeAttribute('aria-current'));
    if (push && location.hash) history.pushState({ float: null }, '', location.pathname + location.search);
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
    if (wasFocused) say('The galaxy.');
  }

  root.addEventListener('click', (e) => {
    if (suppressClick || dragged) {
      suppressClick = false;
      dragged = false;
      return;
    }
    const el = e.target as Element;
    if (el.closest('[data-close-panel]')) return unfocus();
    const stepButton = el.closest<HTMLElement>('[data-step]');
    if (stepButton && focusId) {
      // Steps keep the deep link on the card on screen without a history entry each.
      step(Number(stepButton.dataset.step) || 1);
      return;
    }
    const more = el.closest<HTMLAnchorElement>('[data-world-panel] a[href^="/work/"]');
    const plain = e instanceof MouseEvent && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
    if (more && plain && !reduced && !dive) {
      // Push in toward the object, then let the page transition carry its picture across.
      e.preventDefault();
      dive = 3.2;
      wake(600);
      window.setTimeout(() => (location.href = more.href), 240);
      return;
    }
    const go = el.closest<HTMLElement>('[data-go]');
    if (go?.dataset.go) openWorld(go.dataset.go);
  }, { signal });
  // Coming back from the write-up (bfcache) restores the normal distance.
  addEventListener('pageshow', () => (dive = 0), { signal });

  // --- Click to inspect, hover to lift -----------------------------------
  const raycaster = new THREE.Raycaster();
  const stage = new THREE.Vector3();
  const scaleTo = new THREE.Vector3();
  const look = new THREE.Vector3();
  const lookTo = new THREE.Vector3();
  let press: { x: number; y: number; at: number } | null = null;

  function pick(clientX: number, clientY: number) {
    const rect = viewEl.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(floaters.filter((item) => item.group.visible).map((item) => item.group), true)[0];
    const id = hit?.object.userData.floaterId as string | undefined;
    return id ? (floaters.find((item) => item.id === id) ?? null) : null;
  }

  // Desk framing pulls the camera back on short screens. Phone grids ignore it.
  let deskMode = true;
  let restDist = 10.5;
  let restLookY = 0;
  let chrome = { top: 76, bottom: 130 };

  function phoneLandscape(width: number, height: number) {
    return height <= 520 && width > height;
  }

  // Short laptop windows (matches the CSS that parks the intro under the nav):
  // the orbit can't fit between the intro and the rail, so the worlds line up
  // in two rows instead of shrinking into the middle.
  function shortDesk(width: number, height: number) {
    return width >= 900 && height > 520 && height <= 760;
  }

  // Tallest name card, so layouts can leave room for it above each object.
  function labelRoom() {
    let h = 0;
    for (const button of labels.values()) h = Math.max(h, button.offsetHeight);
    return h || 48;
  }

  function visibleBox(el: HTMLElement | null) {
    if (!el) return null;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return null;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    return rect;
  }

  function idleDist() {
    if (deskMode) return restDist;
    return camera.aspect < 1 ? Math.min(17, (10.5 / Math.max(camera.aspect, 0.55)) * 0.82) : 10.5;
  }

  // The card sits on the right above 800px. Only a narrower window turns it
  // into a bottom sheet. Aspect ratio is the wrong test: a tall window is
  // portrait and still has the side card.
  function sheetMode() {
    return root.clientWidth <= 800;
  }

  function inspectDist() {
    // Opening a world pushes the camera in: a little on a desktop, more on a
    // phone, where one object fills the strip above the sheet.
    return sheetMode() ? 7.4 : idleDist() * 0.88;
  }

  function panelFrac() {
    if (sheetMode()) return 0;
    return Math.min(400, root.clientWidth * 0.42) / Math.max(root.clientWidth, 1);
  }

  function stageFrustum() {
    const sheet = sheetMode();
    const vFov = (camera.fov * Math.PI) / 180;
    const objectZ = sheet ? 0.85 : 1.2;
    const zFromCam = inspectDist() - objectZ;
    const h = 2 * Math.tan(vFov / 2) * zFromCam;
    const w = h * camera.aspect;
    return { sheet, objectZ, h, w, panel: panelFrac() };
  }

  // The bottom sheet covers most of a phone. The object has to sit in the
  // strip between the nav and the sheet, not at a fixed height behind it.
  function sheetGap() {
    const height = root.clientHeight || 1;
    const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-offset')) || 68;
    const top = nav + 8;
    const panel = visibleBox(panelEl);
    const rootTop = root.getBoundingClientRect().top;
    const bottom = Math.max(top + 48, panel ? panel.top - rootTop - 8 : height * 0.4);
    const mid = top + (bottom - top) / 2;
    return { ndcY: 1 - (2 * mid) / height, frac: (bottom - top) / height };
  }

  function stagePos() {
    const { sheet, objectZ, h, w, panel } = stageFrustum();
    // These coordinates land on screen only while the camera looks at the origin.
    // Side card: the middle of the open band. Bottom sheet: the middle of the strip above it.
    const gap = sheet ? sheetGap() : null;
    const ndcX = sheet ? 0 : -panel;
    const ndcY = gap ? gap.ndcY : 0.04;
    stage.set(ndcX * (w / 2), ndcY * (h / 2), objectZ);
    return stage;
  }

  // The open band, in world units at the open object's depth: half its width
  // and its height. Measured once per frame (`measureBand`), since the sheet
  // edge costs a layout read.
  let band = { sheet: false, half: 3, tall: 4 };
  function measureBand() {
    const { sheet, h, w, panel } = stageFrustum();
    const gap = sheet ? sheetGap() : null;
    band = {
      sheet,
      half: sheet ? w / 2 : (w * (1 - panel)) / 2,
      tall: gap ? h * gap.frac : h * 0.62,
    };
  }

  // Size on screen at scale 1. Width also allows for depth, since the object turns.
  const sizeOf = (floater: Floater) => ({
    wide: Math.max(0.2, floater.halfWLocal * 2, floater.span * 0.8),
    tall: Math.max(0.2, floater.crownLocal - floater.footLocal),
  });

  function inspectScale(floater: Floater) {
    const { sheet, half, tall } = band;
    const size = sizeOf(floater);
    // Phones: most of the strip's width. Desktop: half the band, so the
    // neighbours have room at either side.
    const maxW = half * 2 * (sheet ? 0.58 : 0.5);
    const maxH = tall * (sheet ? 0.8 : 0.84);
    return Math.min(sheet ? 1.6 : 2.1, maxW / size.wide, maxH / size.tall);
  }

  function nearScale(floater: Floater) {
    const { sheet, half, tall } = band;
    const size = sizeOf(floater);
    // Phones: centred on the screen edge, so about a sixth of the width peeks in.
    const maxW = half * (sheet ? 0.62 : 0.34);
    return Math.min(inspectScale(floater) * 0.6, maxW / size.wide, (tall * 0.46) / size.tall);
  }

  // While a world is open the others line up beside it like a carousel, in
  // rail order and wrapping round: the one before and after peek in at the
  // sides, smaller, further back, and dimmer; the rest wait out of frame on
  // the same line, so a step slides everything along by one.
  function placeCarousel(held: THREE.Vector3) {
    const at = floaters.findIndex((item) => item.id === focusId);
    if (at < 0) return;
    const count = floaters.length;
    const gap = band.sheet ? band.half : band.half * 0.8;
    for (let i = 0; i < count; i++) {
      const floater = floaters[i];
      let rel = (((i - at) % count) + count) % count;
      if (rel > count / 2) rel -= count;
      floater.rel = rel;
      const scale = rel === 0 ? inspectScale(floater) : nearScale(floater);
      // Centre each object on the line, whatever its own origin.
      const mid = ((floater.crownLocal + floater.footLocal) / 2) * scale;
      floater.ring.set(held.x + rel * gap, held.y - mid, held.z - (rel ? 0.7 : 0));
    }
  }

  function wheelPx(delta: number, mode: number) {
    if (mode === 1) return delta * 16;
    if (mode === 2) return delta * (root.clientHeight || 800);
    return delta;
  }

  // `dx` is finger travel in pixels, rightward positive — the same sign as a drag.
  function spinByFinger(dx: number, dt: number) {
    wake(1100);
    if (deskMode && orbitGeo) {
      const turn = Math.max(-0.8, Math.min(0.8, dx / orbitGeo.rx));
      orbit += turn;
      if (!reduced) {
        const v = turn / Math.max(dt, 8);
        orbitVel = Math.max(-0.004, Math.min(0.004, v));
        if (Math.abs(v) > orbitIdle) orbitDir = Math.sign(v) || orbitDir;
      }
      gestureFrames = 18;
      return;
    }
    swipe = Math.max(-0.62, Math.min(0.62, swipe + dx * 0.0024));
    gestureFrames = 18;
  }

  // A wheel adds speed rather than jumping the orbit, so it coasts out like a throw.
  // Scrolling down turns the front of the ring to the left, like "next".
  function wheelSpin(dy: number) {
    if (reduced) {
      spinByFinger(-dy, 16);
      return;
    }
    wake(1400);
    wheelUntil = performance.now() + 900;
    const push = Math.max(-0.0009, Math.min(0.0009, -dy * wheelSpinRate));
    orbitVel = Math.max(-0.004, Math.min(0.004, orbitVel + push));
    if (Math.abs(orbitVel) > orbitIdle) orbitDir = Math.sign(orbitVel);
  }

  function fromGalaxy(target: EventTarget | null) {
    if (!(target instanceof Element)) return false;
    if (target.closest('[data-world-panel], [data-world-rail], a, input, textarea, select')) return false;
    return true;
  }

  // A finger can also swipe the open card itself. A mouse drag there selects text instead.
  function fromCard(e: PointerEvent) {
    if (e.pointerType === 'mouse' || !focusId) return false;
    const target = e.target instanceof Element ? e.target : null;
    return Boolean(target?.closest('[data-world-panel]') && !target.closest('input, textarea, select'));
  }

  // Phones and the narrow layout: no grab cursor, and the grid in place of the orbit.
  function onPhone() {
    return matchMedia('(pointer: coarse)').matches || root.clientWidth <= 800;
  }

  // Tapping a name, a rail tab, or a neighbour's object. With a world already
  // open, the carousel slides toward it and the history entry is replaced.
  function openWorld(id: string) {
    const floater = floaters.find((item) => item.id === id);
    if (!floater) return;
    if (!focusId || floater.id === focusId) {
      focus(id);
      return;
    }
    const dir = floater.rel < 0 ? -1 : 1;
    focus(id, undefined, false, dir > 0 ? 0.85 : -0.85, dir);
    wake(swingMs);
  }

  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (!fromCard(e) && !fromGalaxy(e.target)) return;
    dragged = false;
    suppressClick = false;
    gestureTarget = e.target instanceof Element ? e.target : null;
    const now = performance.now();
    press = { x: e.clientX, y: e.clientY, at: now };
    const touch = e.pointerType !== 'mouse';
    drag = { x: e.clientX, at: now, moved: 0, vel: 0, touch, axis: null };
    if (!touch && e.target === view) {
      e.preventDefault();
      try {
        view.setPointerCapture(e.pointerId);
      } catch {
        // The pointer can already be gone. Moves still bubble while it stays on the page.
      }
    }
    wake(900);
  }, { signal });

  root.addEventListener('pointermove', (e) => {
    if (!drag || !press) return;
    const now = performance.now();
    const dx = e.clientX - drag.x;
    const dt = Math.max(1, now - drag.at);
    drag.moved += Math.abs(dx);
    drag.x = e.clientX;
    drag.at = now;
    // A touch decides once whether it is a sideways swipe or a scroll.
    if (drag.touch && !drag.axis) {
      const tx = Math.abs(e.clientX - press.x);
      const ty = Math.abs(e.clientY - press.y);
      if (Math.max(tx, ty) < 8) return;
      drag.axis = tx > ty ? 'x' : 'y';
    }
    if (drag.axis === 'y' || drag.moved < 5) return;
    hoverId = null;
    if (!drag.touch) view.style.cursor = 'grabbing';
    wake(900);
    if (focusId) {
      // The whole carousel follows the finger, so the neighbour slides into view.
      const reach = Math.max(150, root.clientWidth * 0.6);
      peek = Math.max(-reach, Math.min(reach, e.clientX - press.x));
      peekHold = now + 80;
      return;
    }
    if (deskMode && orbitGeo) {
      const turn = dx / orbitGeo.rx;
      orbit += turn;
      drag.vel = drag.vel * 0.6 + (turn / dt) * 0.4;
      return;
    }
    swipe = Math.max(-0.5, Math.min(0.5, swipe + dx * 0.0016));
  }, { signal });

  const endDrag = () => {
    if (!drag) return;
    if (drag.moved >= 5 && !focusId && deskMode) {
      // A pointer that rested before letting go throws nothing.
      const thrown = performance.now() - drag.at < 90 && !reduced ? drag.vel : 0;
      orbitVel = Math.max(-0.004, Math.min(0.004, thrown));
      if (Math.abs(thrown) > orbitIdle) orbitDir = Math.sign(thrown);
    }
    if (drag.moved >= 5 && !drag.touch) view.style.cursor = focusId ? 'pointer' : 'grab';
    drag = null;
  };
  root.addEventListener('pointerup', (e) => {
    const movedDrag = drag?.moved ?? 0;
    const axis = drag?.axis ?? null;
    const touch = drag?.touch ?? false;
    endDrag();
    if (!press) return;
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    const moved = Math.hypot(dx, dy);
    const quick = performance.now() - press.at < 300;
    press = null;
    const go = gestureTarget?.closest<HTMLElement>('[data-go]');
    const label = go?.dataset.go && !go.closest('[data-world-panel], [data-world-rail]') ? go.dataset.go : null;
    // A drag does not always produce a click. Drop the swallow on the next turn
    // so it only catches the click from this gesture, not the one after it.
    const swallow = () => {
      setTimeout(() => {
        dragged = false;
        suppressClick = false;
      }, 0);
    };
    if (moved > 10) {
      // A shaky tap on a name should still open it. A real swipe should not.
      if (label && moved < 28) {
        suppressClick = true;
        swallow();
        gestureTarget = null;
        peekHold = 0;
        openWorld(label);
        return;
      }
      dragged = true;
      swallow();
      gestureTarget = null;
      // Far enough, or a quick flick, and mostly sideways: step. The orbit
      // (a desktop with nothing open) spins instead, and was turned in the move.
      const sideways = axis !== 'y' && Math.abs(dx) > Math.abs(dy) * 1.2;
      const far = Math.abs(dx) > (touch ? 48 : 64) || (quick && Math.abs(dx) > 28);
      if (sideways && far && movedDrag >= 5 && (focusId || !deskMode)) step(dx < 0 ? 1 : -1);
      else peekHold = 0;
      return;
    }
    peekHold = 0;
    gestureTarget = null;
    if (go?.dataset.go && !go.closest('[data-world-panel], [data-world-rail]')) {
      suppressClick = true;
      swallow();
      openWorld(go.dataset.go);
      return;
    }
    if (e.target instanceof Element && e.target.closest('button, a, input, textarea, select, [data-world-panel], [data-world-rail]')) return;
    const floater = pick(e.clientX, e.clientY);
    if (floater) openWorld(floater.id);
    else if (focusId) unfocus();
  }, { signal });
  root.addEventListener('pointercancel', () => {
    endDrag();
    press = null;
    gestureTarget = null;
    peekHold = 0;
  }, { signal });

  // A trackpad swipe is a wheel, not a drag. Horizontal deltas follow the fingers
  // (natural scrolling: fingers right → negative deltaX → the scene turns right).
  root.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('input, textarea, select, [data-world-rail]')) return;
    const dx = wheelPx(e.deltaX, e.deltaMode);
    const dy = wheelPx(e.deltaY, e.deltaMode);
    const onPanel = Boolean(target?.closest('[data-world-panel]'));
    if (onPanel && Math.abs(dy) >= Math.abs(dx)) return;
    // The homepage doesn't scroll, so an up-and-down wheel (a mouse, or two
    // fingers on a trackpad) spins the orbit instead of doing nothing.
    if (!focusId && deskMode && orbitGeo && Math.abs(dy) >= 0.8 && Math.abs(dy) > Math.abs(dx)) {
      e.preventDefault();
      wheelSpin(dy);
      return;
    }
    if (Math.abs(dx) < 0.8 || Math.abs(dx) <= Math.abs(dy)) return;
    e.preventDefault();
    const fingerX = -dx;
    const now = performance.now();
    if (focusId) {
      if (now < stepLock) return;
      peek = Math.max(-150, Math.min(150, peek + fingerX));
      peekHold = now + 120;
      wake(700);
      if (Math.abs(peek) > 110) step(peek < 0 ? 1 : -1);
      return;
    }
    // A trackpad flick is a burst of small deltas; give it a little more travel than a 1:1 drag.
    spinByFinger(fingerX * 1.35, 16);
  }, { passive: false, signal });

  let lastHoverAt = 0;
  view.addEventListener('pointermove', (e) => {
    const now = performance.now();
    if (now - lastHoverAt < 80) return;
    lastHoverAt = now;
    if (focusId) {
      view.style.cursor = 'pointer';
      hoverId = null;
      return;
    }
    if (drag && drag.moved >= 5) return;
    const floater = pick(e.clientX, e.clientY);
    hoverId = floater?.id ?? null;
    view.style.cursor = floater ? 'pointer' : onPhone() ? 'default' : 'grab';
  }, { signal });

  view.addEventListener('pointerleave', () => {
    if (drag) return;
    hoverId = null;
    view.style.cursor = onPhone() ? 'default' : 'grab';
  }, { signal });

  // Pointing at a name lifts its world too, so the two read as one thing.
  for (const [id, button] of labels) {
    button.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse' && !focusId) hoverId = id;
    }, { signal });
    button.addEventListener('pointerleave', () => {
      if (hoverId === id) hoverId = null;
    }, { signal });
  }

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as Element | null;
    const typing = Boolean(target?.closest('input, textarea, select, [contenteditable="true"]'));
    if (e.key === 'Escape' && focusId && !typing) return unfocus();
    if (e.key === 'Escape' && yearFilter !== null) return setYear(null);
    if (typing) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (!focusId) {
      // Nothing open: the arrows turn the orbit.
      if (!deskMode || target?.closest('a, button')) return;
      e.preventDefault();
      orbitDir = e.key === 'ArrowRight' ? 1 : -1;
      orbitVel = reduced ? 0 : orbitDir * 0.0016;
      if (reduced) orbit += orbitDir * (Math.PI / 4);
      return;
    }
    // A world is open: the arrows step through the cards, like a swipe.
    e.preventDefault();
    step(e.key === 'ArrowRight' ? 1 : -1);
  }, { signal });
  addEventListener('hashchange', () => {
    const id = decodeURIComponent(location.hash.replace(/^#/, ''));
    // Back (or Forward) to a hashless URL closes the world; the URL has
    // already changed, so unfocus must not push another history entry.
    if (!id) return unfocus(false);
    const byAspect = worlds.find((world) => world.aspects.some((aspect) => aspect.id === id));
    if (byAspect) focus(byAspect.id, id, false);
    else if (worlds.some((world) => world.id === id)) focus(id, undefined, false);
  }, { signal });
  addEventListener('world:home', () => unfocus(), { signal });

  // Portrait phones and iPads: a grid under the intro. Landscape phones are
  // short enough that the desktop orbit drops names onto the portrait, so
  // they get a 4-column grid in the band under the compact header instead.
  const phoneOrder = ['work', 'tutoring', 'contract', 'localhost', 'projects', 'hait', 'phonecoding', 'study', 'd22soso', 'play'];
  function layoutHomes(width: number, height: number) {
    const land = phoneLandscape(width, height);
    const short = shortDesk(width, height);
    deskMode = !land && !short && camera.aspect >= 1;
    if (deskMode) {
      for (const floater of floaters) {
        floater.home.copy(floater.deskHome);
        floater.homeScale = floater.deskScale;
        floater.label = floater.deskLabel;
      }
      return;
    }
    const cols = land || short ? 4 : 3;
    const rootTop = root.getBoundingClientRect().top;
    const introBottom = intro ? intro.getBoundingClientRect().bottom - rootTop : height * 0.34;
    // The grid stops at whichever piece of bottom chrome sits highest.
    let floor = height - 24;
    for (const sel of ['.world-rail', '.world-years', '.world-intro-hint']) {
      const box = visibleBox(root.querySelector<HTMLElement>(sel));
      if (box) floor = Math.min(floor, box.top - rootTop);
    }
    const top = introBottom + 8;
    const bottom = Math.max(top + 96, floor - 6);
    const rows = Math.ceil(phoneOrder.length / cols);
    const rowH = (bottom - top) / rows;
    const vFov = (camera.fov * Math.PI) / 180;
    const dist = idleDist();
    const z = 0;
    const halfH = Math.tan(vFov / 2) * (dist - z);
    const halfW = halfH * camera.aspect;
    const unit = (2 * halfH) / height;
    const room = labelRoom();
    // Wide windows keep the grid to a readable measure instead of spreading it edge to edge.
    const gridW = Math.min(width, 1240);
    const gridLeft = (width - gridW) / 2;
    phoneOrder.forEach((id, i) => {
      const floater = floaters.find((item) => item.id === id);
      if (!floater) return;
      const row = Math.floor(i / cols);
      const inRow = Math.min(cols, phoneOrder.length - row * cols);
      const col = i % cols;
      const px = gridLeft + gridW * ((col + 0.5 + (cols - inRow) / 2) / cols);
      // Each cell holds the name card, then the object under it, centred as a pair.
      const tall = Math.max(0.2, floater.crownLocal - floater.footLocal);
      const fitH = Math.max(24, rowH - room - 12) * unit;
      const fitW = (gridW / cols) * 0.6 * unit;
      floater.homeScale = Math.min(floater.deskScale, fitH / tall, fitW / (floater.halfWLocal * 2));
      const objPx = (tall * floater.homeScale) / unit;
      const crownPx = top + rowH * row + (rowH - (room + 4 + objPx)) / 2 + room + 4;
      const crownWorld = (1 - (crownPx / height) * 2) * halfH;
      floater.home.set(((px / width) * 2 - 1) * halfW, crownWorld - floater.crownLocal * floater.homeScale, z);
      floater.label = [0, floater.crownLocal * floater.homeScale + 3 * unit];
    });
  }

  // Short laptop screens: keep the designed arrangement, but pull back and
  // look up until the lowest object clears the rail and the year slider.
  function measureChrome() {
    const rootRect = root.getBoundingClientRect();
    const height = root.clientHeight || 1;
    const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-offset')) || 0;
    let top = nav + 8;
    let bottom = 16;
    for (const sel of ['.world-rail', '.world-years']) {
      const rect = visibleBox(root.querySelector<HTMLElement>(sel));
      if (!rect) continue;
      bottom = Math.max(bottom, rootRect.bottom - rect.top);
    }
    // When the intro sits in the top band (short laptops, phones), the
    // objects have to clear it. A centred intro is part of the composition.
    const introBox = visibleBox(intro);
    if (introBox) {
      const introBottom = introBox.bottom - rootRect.top;
      if (introBottom < height * 0.48) top = Math.max(top, introBottom + 16);
    }
    chrome = { top, bottom: bottom + 8 };
  }

  // Desktop orbit, laid out in pixels: one ellipse through the middle of the
  // band above the intro and the band below it, as wide as the window allows.
  // Objects grow to fill those bands, so taller windows get larger worlds.
  const orbitDist = 10.5;
  function layoutOrbit() {
    root.classList.toggle('is-orbit', deskMode);
    if (!deskMode) {
      orbitGeo = null;
      return;
    }
    measureChrome();
    const width = root.clientWidth || 1;
    const height = root.clientHeight || 1;
    const rootTop = root.getBoundingClientRect().top;
    const vFov = (camera.fov * Math.PI) / 180;
    const unit = (2 * Math.tan(vFov / 2) * orbitDist) / height;
    const room = labelRoom();
    const topLimit = chrome.top + room + 6;
    const bottomLimit = height - chrome.bottom;
    // The intro is hidden while a world is open; keep the last measured orbit then.
    const introBox = focusId ? null : visibleBox(intro);
    if (!introBox && orbitGeo) return;
    const introTop = (introBox ? introBox.top - rootTop : height * 0.34) - 14;
    const introBottom = (introBox ? introBox.bottom - rootTop : height * 0.66) + 14;
    const topBand = Math.max(70, introTop - topLimit);
    const bottomBand = Math.max(70, bottomLimit - introBottom);
    // Sit toward the outer edge of each band: off the top and bottom of the
    // turn the ellipse dips back toward the intro's corners.
    const topMid = introTop - topBand * 0.58;
    const bottomMid = introBottom + bottomBand * 0.56;
    let widest = 0;
    for (const floater of floaters) {
      const tall = Math.max(0.2, floater.crownLocal - floater.footLocal);
      const wide = Math.max(0.2, floater.halfWLocal * 2);
      // Far at the top of the turn, near at the bottom: perspective shrinks and grows them.
      const far = orbitDist / (orbitDist + floater.ringZ);
      const near = orbitDist / (orbitDist - floater.ringZ);
      floater.homeScale = Math.min(
        floater.deskScale * 1.5,
        (topBand * 0.76 * unit) / (tall * far),
        (bottomBand * 0.74 * unit) / (tall * near),
        (Math.min(300, width * 0.2) * unit) / wide,
      );
      floater.label = [0, floater.crownLocal * floater.homeScale + 0.08];
      widest = Math.max(widest, (floater.halfWLocal * floater.homeScale) / unit);
    }
    // The widest world still clears the window edge at the side of the turn.
    const rx = Math.max(220, Math.min(width * 0.37, width / 2 - widest - 28));
    orbitGeo = { cx: width / 2, cy: (topMid + bottomMid) / 2, rx, ry: (bottomMid - topMid) / 2, unit };
  }

  function placeOrbit() {
    if (!deskMode || !orbitGeo) return;
    const { cx, cy, rx, ry, unit } = orbitGeo;
    const width = root.clientWidth || 1;
    const height = root.clientHeight || 1;
    for (const floater of floaters) {
      const a = floater.slot + orbit;
      const sin = Math.sin(a);
      const px = cx + rx * floater.ringX * Math.cos(a);
      const py = cy - ry * sin;
      const z = -floater.ringZ * sin;
      // Scale x and y with depth so the object still lands on the ellipse on screen.
      const f = (orbitDist - z) / orbitDist;
      const mid = ((floater.crownLocal + floater.footLocal) / 2) * floater.homeScale;
      floater.home.set((px - width / 2) * unit * f, ((height / 2 - py) * unit - mid) * f, z);
    }
  }

  function fitDeskFrame() {
    // The orbit is fitted in pixels at the landing distance, and grids place
    // themselves, so the camera always rests at the same spot.
    restDist = orbitDist;
    restLookY = 0;
    measureChrome();
  }

  // Labels must never sit on the name, photo, or hiring button.
  let keepouts: DOMRect[] = [];
  let keepoutAt = 0;
  const labelSize = new Map<string, { w: number; h: number }>();
  function refreshKeepouts(now: number) {
    if (now - keepoutAt < 500) return;
    keepoutAt = now;
    measureChrome();
    const rootRect = root.getBoundingClientRect();
    const blocks = [
      // The intro fades once a world is open, so it is no longer something to dodge.
      ...(focusId ? [] : [...root.querySelectorAll<HTMLElement>('.world-intro > *')]),
      ...root.querySelectorAll<HTMLElement>('.world-rail, .world-years, .world-intro-hint'),
      ...(focusId ? [panelEl] : []),
    ];
    keepouts = blocks
      .filter((el) => visibleBox(el))
      .map((el) => el.getBoundingClientRect())
      .map((r) => new DOMRect(r.left - rootRect.left - 6, r.top - rootRect.top - 6, r.width + 12, r.height + 12));
    labelSize.clear();
    // The intro settles after the entrance, and fonts can move it: refit the orbit to it.
    layoutOrbit();
  }
  function resize() {
    const width = root.clientWidth || 1;
    const height = root.clientHeight || 1;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    layoutHomes(width, height);
    fitDeskFrame();
    layoutOrbit();
    placeOrbit();
    targetDist = focusId ? inspectDist() : idleDist();
    keepoutAt = 0;
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(root);
  resize();
  document.fonts?.ready.then(() => {
    if (running) resize();
  });

  const hashId = decodeURIComponent(location.hash.replace(/^#/, ''));
  const startWorld = worlds.find((world) => world.id === hashId || world.aspects.some((aspect) => aspect.id === hashId));
  if (startWorld) focus(startWorld.id, hashId);

  let skipEnter = reduced || Boolean(startWorld);
  const born = performance.now();
  const enterAt = new Map(
    ['work', 'tutoring', 'contract', 'hait', 'localhost', 'projects', 'phonecoding', 'study', 'd22soso', 'play'].map((id, index) => [id, index]),
  );
  const settled = new Set<string>();
  function arrive(now: number, index: number) {
    if (skipEnter || focusId) return 1;
    const u = Math.min(1, Math.max(0, (now - born - 120 - index * 70) / 880));
    return 1 - (1 - u) ** 3;
  }
  if (!skipEnter) {
    camera.position.z = 13.6;
    sky.position.z = -9;
    yaw = -0.46;
    for (const floater of floaters) {
      floater.group.scale.setScalar(floater.homeScale * 0.62);
      floater.group.position.set(floater.home.x * 1.46, floater.home.y * 1.46 - 0.15, floater.home.z - 2.1);
      floater.anchor.copy(floater.group.position);
      for (const { mat } of floater.mats) {
        mat.opacity = 0;
        mat.transparent = true;
        mat.depthWrite = false;
      }
    }
  }

  const projected = new THREE.Vector3();
  // Where each name last sat (0 above, 1 right, 2 left, 3 below), so it holds
  // its place while the objects drift instead of hopping between sides.
  const labelSlot = new Map<string, number>();
  const overlapArea = (a: DOMRect, b: DOMRect) =>
    Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  function placeLabels() {
    const width = root.clientWidth;
    const height = root.clientHeight;
    const now = performance.now();
    refreshKeepouts(now);
    const toPx = (x: number, y: number, z: number) => {
      projected.set(x, y, z);
      galaxy.localToWorld(projected);
      projected.project(camera);
      return { x: (projected.x * 0.5 + 0.5) * width, y: (-projected.y * 0.5 + 0.5) * height, z: projected.z };
    };
    // Pass 1: where every object is on screen. Names avoid these as well as each other.
    const boxes = new Map<string, { cx: number; top: number; bottom: number; half: number; rect: DOMRect }>();
    for (const floater of floaters) {
      if (!floater.group.visible) continue;
      // Grids pin names to the resting spot, not the drifting object, so each row
      // stays level. The carousel moves, so its names follow the object.
      const at = deskMode || focusId ? floater.group.position : floater.anchor;
      // The live scale, so a world that has stepped forward is a real keep-out.
      const scale = Math.max(floater.group.scale.x, 0.001);
      const crown = toPx(at.x, at.y + floater.crownLocal * scale, at.z);
      if (crown.z > 1) continue;
      const foot = toPx(at.x, at.y + floater.footLocal * scale, at.z);
      const side = toPx(at.x + floater.halfWLocal * scale, at.y, at.z);
      const half = Math.abs(side.x - crown.x);
      const top = Math.min(crown.y, foot.y);
      const bottom = Math.max(crown.y, foot.y);
      boxes.set(floater.id, { cx: crown.x, top, bottom, half, rect: new DOMRect(crown.x - half, top, half * 2, bottom - top) });
    }
    // Grids already start under the intro, which is a keep-out of its own.
    const minTop = deskMode ? chrome.top : 0;
    const maxBottom = height - chrome.bottom;
    const placed: DOMRect[] = [];
    for (const floater of floaters) {
      const button = labels.get(floater.id);
      if (!button) continue;
      // The open panel names the world you picked. Only the two neighbours
      // peeking in at the sides keep their names, so you can see what is next.
      if (focusId && (focusId === floater.id || Math.abs(floater.rel) !== 1 || floater.fade < 0.3)) {
        button.hidden = true;
        continue;
      }
      const box = boxes.get(floater.id);
      if (!box) {
        button.hidden = true;
        continue;
      }
      button.hidden = false;
      const k = arrive(now, enterAt.get(floater.id) ?? 0);
      let size = labelSize.get(floater.id);
      if (!size || !size.w) {
        size = { w: button.offsetWidth, h: button.offsetHeight };
        labelSize.set(floater.id, size);
      }
      const { w, h } = size;
      const gap = focusId ? 14 : 4;
      const midY = (box.top + box.bottom) / 2;
      const hero = focusId ? boxes.get(focusId) : undefined;
      const heroRect = hero
        ? new DOMRect(hero.rect.x - 14, hero.rect.y - 14, hero.rect.width + 28, hero.rect.height + 28)
        : null;
      // Candidate spots as [bottom-centre x, bottom y]: above the crown first,
      // then either side, then underneath. While a world is open, one more
      // spot sits on the far side of this object, away from the selection.
      const spots: [number, number][] = [
        [box.cx, box.top - gap],
        [box.cx + box.half + gap + w / 2, midY + h / 2],
        [box.cx - box.half - gap - w / 2, midY + h / 2],
        [box.cx, box.bottom + gap + h],
      ];
      if (hero) {
        const dx = box.cx - hero.cx;
        const dy = midY - (hero.top + hero.bottom) / 2;
        const len = Math.hypot(dx, dy) || 1;
        const reach = Math.hypot(box.half, (box.bottom - box.top) / 2) + Math.max(w, h) * 0.45 + gap;
        spots.push([box.cx + (dx / len) * reach, midY + (dy / len) * reach + h / 2]);
      }
      const cost = ([x, y]: [number, number]) => {
        const rect = new DOMRect(x - w / 2, y - h, w, h);
        let sum = 0;
        if (rect.left < 4) sum += (4 - rect.left) * h;
        if (rect.right > width - 4) sum += (rect.right - width + 4) * h;
        if (rect.top < minTop) sum += (minTop - rect.top) * w;
        if (rect.bottom > maxBottom) sum += (rect.bottom - maxBottom) * w;
        // The name, photo, and hire button are off limits even when a side slot
        // overlaps another object a little.
        for (const keep of keepouts) sum += overlapArea(rect, keep) * 40;
        for (const other of placed) sum += overlapArea(rect, other) * 4;
        for (const [id, item] of boxes) if (id !== floater.id) sum += overlapArea(rect, item.rect) * (id === focusId ? 80 : 1);
        if (heroRect) sum += overlapArea(rect, heroRect) * 80;
        sum += overlapArea(rect, box.rect) * 12;
        if (hero) {
          const hy = (hero.top + hero.bottom) / 2;
          sum -= Math.hypot(x - hero.cx, y - h / 2 - hy) * 0.45;
        }
        return sum;
      };
      // Above the object whenever that is free; otherwise stay on the side it was on.
      const last = labelSlot.get(floater.id) ?? 0;
      const order = [0, last, 1, 2, 3, 4].filter((slot, i, all) => all.indexOf(slot) === i && slot < spots.length);
      let best = order[0];
      let bestCost = Infinity;
      for (const slot of order) {
        const c = cost(spots[slot]);
        if (c < bestCost - 0.5) {
          best = slot;
          bestCost = c;
        }
        if (c === 0) break;
      }
      labelSlot.set(floater.id, best);
      let [x, y] = spots[best];
      // Whatever was chosen, the card stays on screen and off the intro.
      x = Math.min(width - w / 2 - 4, Math.max(w / 2 + 4, x));
      y = Math.min(height - 4, Math.max(h + 4, y));
      let rect = new DOMRect(x - w / 2, y - h, w, h);
      for (const keep of keepouts) {
        const ox = Math.min(rect.right, keep.right) - Math.max(rect.left, keep.left);
        const oy = Math.min(rect.bottom, keep.bottom) - Math.max(rect.top, keep.top);
        if (ox <= 0 || oy <= 0) continue;
        const above = keep.top - 6;
        if (above - h >= minTop) y = above;
        else x = x < keep.left + keep.width / 2 ? keep.left - w / 2 - 8 : keep.right + w / 2 + 8;
        x = Math.min(width - w / 2 - 4, Math.max(w / 2 + 4, x));
        y = Math.min(height - 4, Math.max(h + 4, y));
        rect = new DOMRect(x - w / 2, y - h, w, h);
      }
      placed.push(rect);
      button.style.opacity = k < 1 ? String(Math.max(0, (k - 0.45) / 0.55)) : '';
      button.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      button.classList.toggle('is-on', focusId === floater.id);
      button.classList.toggle('is-hover', hoverId === floater.id);
    }
  }

  // Easing factors were tuned per 60fps frame. Scale them by the real frame
  // time so motion keeps the same speed at 30, 60, or 120fps and on uneven frames.
  let prevFrame = 0;
  let dtk = 1;
  const ease = (a: number) => (reduced ? 1 : 1 - (1 - a) ** dtk);

  function frame(now: number) {
    if (!running) return;
    dtk = prevFrame ? Math.min(6, Math.max(0.25, (now - prevFrame) / 16.667)) : 1;
    prevFrame = now;
    const t = now * 0.001;
    if (!focusId && !reduced) {
      targetYaw = Math.sin(t * 0.07) * 0.16 + lean.x * 0.075;
      targetPitch = Math.sin(t * 0.05) * 0.05 + lean.y * 0.045;
    } else {
      targetYaw = 0;
      targetPitch = 0;
    }
    const introK = skipEnter || focusId ? 1 : arrive(now, 0);
    const gesturing = gestureFrames > 0;
    if (gestureFrames > 0) gestureFrames -= 1;
    if (deskMode) {
      const driving = (drag && drag.moved >= 5) || gesturing;
      if (!driving) {
        const settled = skipEnter || now - born > 2200;
        const wheeling = now < wheelUntil;
        const idle = !focusId && (!hoverId || wheeling) && !reduced && settled ? orbitIdle * orbitDir : 0;
        const dt = Math.min(64, dtk * 16.667);
        // A throw coasts down to the slow idle turn; pointing at a world or opening one stops it.
        orbitVel += (idle - orbitVel) * (1 - Math.exp(-dt / (idle ? 900 : 260)));
        orbit += orbitVel * dt;
      }
      placeOrbit();
    }
    const drivingGrid = !deskMode && !focusId && ((drag && drag.moved >= 5) || gesturing);
    if (!drivingGrid) swipe += (0 - swipe) * ease(0.14);
    if (sunGlow) {
      const want = isLight ? 0 : (focusId ? 0.12 : 0.42) * introK;
      sunGlow.mat.opacity += (want - sunGlow.mat.opacity) * ease(0.08);
    }
    targetDist = (focusId ? inspectDist() : idleDist()) + (focusId ? 0 : (1 - introK) * 2.8) - dive;
    yaw += (targetYaw - yaw) * ease(focusId ? 0.14 : 0.06);
    pitch += (targetPitch - pitch) * ease(focusId ? 0.14 : 0.06);
    rim.intensity += (((document.documentElement.dataset.theme === 'light' ? 0.28 : 0.55) * (focusId ? 1.35 : 1)) - rim.intensity) * ease(0.08);
    galaxy.rotation.y = yaw + (deskMode || focusId ? 0 : swipe);
    galaxy.rotation.x = pitch;
    const spinV = drag && drag.moved >= 5 && deskMode && !focusId ? drag.vel : orbitVel;
    const bankTarget = deskMode && !focusId && !reduced ? Math.max(-0.1, Math.min(0.1, spinV * 42)) : 0;
    galaxy.rotation.z += (bankTarget - galaxy.rotation.z) * ease(0.18);
    camera.position.z += (targetDist - camera.position.z) * ease(0.08);
    // The sky flies in on arrival and rushes past a little when a world opens.
    const skyZ = focusId ? 2.6 : -(1 - introK) * 9;
    sky.position.z += (skyZ - sky.position.z) * ease(0.05);
    if (!reduced) sky.rotation.z = Math.sin(t * 0.021) * 0.05;
    const held = focusId ? stagePos() : null;
    if (held) {
      measureBand();
      placeCarousel(held);
    }
    // stagePos is the on-screen place while the camera looks at the origin.
    // An extra look offset used to pull the desk back under the side card.
    if (held) lookTo.set(0, 0, 0);
    else lookTo.set(0, deskMode ? restLookY : 0, 0);
    look.lerp(lookTo, ease(0.12));
    camera.lookAt(look);
    if (!focusId) peek = 0;
    else if (now > peekHold) {
      peek += (0 - peek) * ease(0.22);
      if (Math.abs(peek) < 0.5) peek = 0;
    }
    const slideX = focusId && peek ? (peek / Math.max(root.clientWidth, 1)) * stageFrustum().w : 0;

    for (const floater of floaters) {
      const k = skipEnter || focusId ? 1 : arrive(now, enterAt.get(floater.id) ?? 0);
      const inspecting = focusId === floater.id;
      const hovering = hoverId === floater.id && !focusId;
      if (!focusId && k < 1) {
        const spread = 1 + (1 - k) * 0.46;
        floater.group.position.set(
          floater.home.x * spread,
          floater.home.y * spread - (1 - k) * 0.15,
          floater.home.z - (1 - k) * 2.1,
        );
        floater.anchor.copy(floater.group.position);
        for (const { mat, base } of floater.mats) {
          mat.opacity = base * k;
          mat.transparent = true;
          mat.depthWrite = false;
        }
      } else {
        if (!settled.has(floater.id)) {
          settled.add(floater.id);
          if (!focusId) {
            for (const { mat, base } of floater.mats) {
              mat.opacity = base;
              mat.transparent = Boolean(mat.userData.keepTransparent) || base < 0.99;
              mat.depthWrite = true;
            }
          }
        }
        floater.fade += (fadeTarget(floater) - floater.fade) * ease(0.12);
        if (floater.fade < 0.004) floater.fade = 0;
        else if (floater.fade > 0.996) floater.fade = 1;
        applyFade(floater);
        const dimTo = isYearOff(floater) ? DIM_OFF : 0;
        floater.dim.value += (dimTo - floater.dim.value) * ease(0.12);
        if (Math.abs(dimTo - floater.dim.value) < 0.004) floater.dim.value = dimTo;
        // Off the carousel and fully faded: jump straight to its slot (wrapping
        // round included), so it slides in from the right side when its turn comes.
        const waiting = Boolean(held) && Math.abs(floater.rel) > 1;
        const hidden = waiting && floater.fade === 0;
        if (parked.has(floater.id) && (!waiting || hidden)) parked.delete(floater.id);
        const dest = held ? (parked.has(floater.id) ? floater.anchor : floater.ring) : floater.home;
        if (hidden) floater.anchor.copy(dest);
        else floater.anchor.lerp(dest, ease(focusId ? 0.12 : 0.09));
        const drift = reduced || inspecting ? 0 : focusId ? 0.08 : hovering ? 0.35 : 1;
        const fx = Math.sin(t * 0.4 + floater.phase) * 0.16 * drift;
        const fy = Math.cos(t * 0.33 + floater.phase * 1.3) * 0.13 * drift + (hovering ? 0.14 : 0);
        // A drag moves the whole carousel with the finger; the phone grid leans with it.
        const nudge = focusId ? slideX : !deskMode ? swipe * 3.4 : 0;
        floater.group.position.set(floater.anchor.x + fx + nudge, floater.anchor.y + fy, floater.anchor.z);
      }
      const drift = reduced || inspecting || k < 1 ? 0 : focusId ? 0.08 : hovering ? 0.35 : 1;
      let wantScale = floater.homeScale;
      if (inspecting) wantScale = inspectScale(floater);
      else if (focusId) {
        wantScale = parked.has(floater.id)
          ? floater.homeScale * 0.7
          : nearScale(floater) * (Math.abs(floater.rel) === 1 ? 1 : 0.8);
      } else if (hovering) wantScale = floater.homeScale * 1.06;
      if (!focusId) wantScale *= 0.62 + 0.38 * k;
      scaleTo.setScalar(wantScale);
      if (focusId && Math.abs(floater.rel) > 1 && floater.fade === 0) floater.group.scale.copy(scaleTo);
      else floater.group.scale.lerp(scaleTo, ease(k < 1 ? 0.22 : 0.14));
      let swing = 0;
      const sw = swings.get(floater.id);
      if (sw) {
        const u = (now - sw.at) / swingMs;
        if (u >= 1) swings.delete(floater.id);
        else swing = sw.from * (1 - backOut(Math.max(0, u)));
      }
      const restY = (floater.group.userData.restY as number | undefined) ?? 0;
      const restZ = (floater.group.userData.restZ as number | undefined) ?? 0;
      if (inspecting && floater.group.userData.faceCam) {
        const dx = camera.position.x - floater.group.position.x;
        const dz = camera.position.z - floater.group.position.z;
        floater.group.rotation.y = Math.atan2(dx, dz) + swing;
        floater.group.rotation.z = 0;
      } else if (inspecting) {
        floater.group.rotation.y = restY + Math.sin(t * 0.45) * 0.07 + swing;
        floater.group.rotation.z = restZ;
      } else {
        floater.group.rotation.y = restY + Math.sin(t * 0.25 + floater.phase) * 0.08 * drift + (1 - k) * 0.4 + swing;
        floater.group.rotation.z = restZ + Math.sin(t * 0.2 + floater.phase) * 0.03 * drift;
      }
      if (floater.halo) {
        const off = yearFilter !== null && !activeIn(floater.world.when, yearFilter);
        const level = inspecting ? 0.55 : focusId ? 0.3 * floater.fade : off ? 0.03 : hovering ? 0.8 : 0.42;
        const want = isLight ? 0 : level * k;
        floater.halo.opacity += (want - floater.halo.opacity) * ease(0.1);
      }
      const sats = floater.group.userData.sats as THREE.Object3D[] | undefined;
      sats?.forEach((sat, i) => {
        sat.position.y = (sat.userData.baseY as number) + Math.sin(t * 0.8 + floater.phase + i * 2) * 0.06 * drift;
      });
      const glows = floater.group.userData.glows as THREE.MeshStandardMaterial[] | undefined;
      glows?.forEach((material, i) => {
        const base = (material.userData.baseEmit as number) ?? 0.55;
        const lift = hovering ? 1.35 : inspecting ? 1.15 : 1;
        material.emissiveIntensity = base * lift * (0.72 + 0.28 * Math.sin(t * 2.1 + floater.phase + i) * (drift || 1));
      });
      const cards = floater.group.userData.cards as THREE.Object3D[] | undefined;
      cards?.forEach((card, i) => {
        const base = (card.userData.baseZ as number) ?? 0;
        card.rotation.z = base + Math.sin(t * 0.9 + i) * 0.05 * drift;
      });
      const lid = floater.group.userData.lid as THREE.Object3D | undefined;
      if (lid) lid.rotation.x = -0.55 + Math.sin(t * 0.5 + floater.phase) * 0.04 * drift;
    }
    galaxy.updateMatrixWorld(true);
    placeLabels();
    renderer.render(scene, camera);
  }
  let lastFrame = 0;
  let lastRaf = 0;
  let slow = 0;
  let stepAt = 0;
  function adapt(now: number, interval: number, gap: number) {
    if (!lowPower || ratio <= 1 || interval > 400 || now - born < 2500) return;
    slow = slow * 0.92 + (interval > Math.max(gap, 16.7) * 1.7 ? 0.08 : 0);
    if (slow < 0.5 || now - stepAt < 3000) return;
    stepAt = now;
    slow = 0;
    ratio = Math.max(1, ratio - 0.25);
    renderer.setPixelRatio(ratio);
    renderer.setSize(root.clientWidth || 1, root.clientHeight || 1, false);
  }
  function tick(now: number) {
    if (!running || document.hidden) return;
    if (!root.classList.contains('is-ready') && (skipEnter || now - born > 90)) root.classList.add('is-ready');
    const busy = now < busyUntil || (!skipEnter && now - born < 2200);
    const gap = busy ? busyGap : idleGap;
    // A couple of ms of slack so vsync jitter doesn't drop every other frame.
    if (now - lastFrame < gap - 3) return;
    const interval = now - lastFrame;
    lastFrame = now;
    try {
      frame(now);
    } catch (err) {
      console.error(err);
    }
    adapt(now, interval, gap);
  }
  function loop(now: number) {
    lastRaf = now;
    tick(now);
    if (running) rafId = requestAnimationFrame(loop);
  }
  // The aside starts hidden in markup. Do not force it closed here —
  // a hash on load has already opened a world via `focus()`.
  let rafId = requestAnimationFrame(loop);
  // Fallback only for when requestAnimationFrame stalls (some embedded or
  // throttled views). Rendering from a timer alongside rAF draws off-vsync and stutters.
  const pulse = window.setInterval(() => {
    const now = performance.now();
    if (now - lastRaf > 250) tick(now);
  }, 100);
  const teardown = () => {
    if (!running) return;
    running = false;
    cancelAnimationFrame(rafId);
    window.clearInterval(pulse);
    resizeObserver.disconnect();
    ac.abort();
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) {
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const withMap = material as THREE.MeshBasicMaterial;
          if (withMap.map) withMap.map.dispose();
          material.dispose();
        }
      }
    });
    for (const tex of texCache.values()) tex.dispose();
    texCache.clear();
    renderer.dispose();
  };
  addEventListener('beforeunload', teardown, { once: true });
}
