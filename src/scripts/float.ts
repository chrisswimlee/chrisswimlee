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
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GALAXY, SURFACE_MAP, galaxyFrame, planetShader, seeded, starField } from './sky-shaders';
import { mountWorldFinder } from './world-finder';

export type FloatAspect = {
  id: string;
  title: string;
  line: string;
  points: string[];
  links: { label: string; href: string }[];
  art?: { src: string; alt: string; mark?: boolean; tile?: boolean };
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
/** Hex colours are written for the screen; the lights work in linear light.
 *  Skipping this step renders every object paler than its hex. */
const linear = (hex: string) => new THREE.Color(hex).convertSRGBToLinear();
function mat(color: string, roughness = MATTE, metalness = SHEEN) {
  return new THREE.MeshStandardMaterial({
    color: linear(color),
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
    color: linear(color),
    roughness: MATTE,
    metalness: SHEEN,
    emissive: linear(color),
    emissiveIntensity: emit,
  });
  material.userData.baseEmit = emit;
  return material;
}

/** Every block has softened edges, so the sun draws a thin highlight along them. */
function box(w: number, h: number, d: number, color: string, roughness = 0.55, radius = 0.025): THREE.Mesh {
  const r = Math.min(radius, w * 0.49, h * 0.49, d * 0.49);
  return new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, r), mat(color, roughness));
}

function roundRect(w: number, h: number, r: number) {
  const x = w / 2;
  const y = h / 2;
  // Four corners only: each arc joins itself to the last with a straight edge.
  // Drawing those edges too doubles the points where they meet, and the bevel
  // then skips them, leaving the sides standing proud of the corners.
  const shape = new THREE.Shape();
  shape.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  shape.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  shape.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  shape.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return shape;
}

/** A flat outline given thickness and a small bevel, centred on its depth. */
function extrude(shape: THREE.Shape, depth: number, bevel: number) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, depth - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geometry.translate(0, 0, -Math.max(0.001, depth - bevel * 2) / 2);
  return geometry;
}

/** The body of a device: a plate whose corners are rounder than it is thick. */
function slab(w: number, h: number, d: number, radius: number, color: string) {
  return new THREE.Mesh(extrude(roundRect(w, h, radius), d, Math.min(0.014, d * 0.3)), mat(color));
}

function put(parent: THREE.Object3D, mesh: THREE.Object3D, x: number, y: number, z: number) {
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

const texCache = new Map<string, THREE.Texture>();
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

function uiPlane(tex: THREE.Texture | null, w: number, h: number, radius = 0) {
  if (!tex) return box(w, h, 0.01, '#111111');
  let geometry: THREE.BufferGeometry = new THREE.PlaneGeometry(w, h);
  if (radius > 0) {
    // Round the corners, and stretch the picture across the whole shape.
    geometry = new THREE.ShapeGeometry(roundRect(w, h, radius), 8);
    const at = geometry.attributes.position;
    const uv = geometry.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / w + 0.5, at.getY(i) / h + 0.5);
  }
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
}

/** One job per monitor. Big type and few rows: the screens are small even when the desk is open. */
function workDeskScreen(id: string) {
  return canvasTex(`desk:${id}`, 640, 400, (ctx, w, h) => {
    const sans = 'ui-sans-serif, system-ui, sans-serif';
    const pill = (x: number, y: number, pw: number, ph: number, r: number) => {
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, pw, ph, r);
      else ctx.rect(x, y, pw, ph);
      ctx.fill();
    };
    const bar = (title: string, note: string, tone: string) => {
      ctx.fillStyle = '#16213a';
      ctx.fillRect(0, 0, w, 64);
      ctx.fillStyle = '#dbe7fa';
      ctx.font = `600 30px ${sans}`;
      ctx.fillText(title, 22, 42);
      ctx.textAlign = 'right';
      ctx.fillStyle = tone;
      ctx.fillText(note, w - 22, 42);
      ctx.textAlign = 'left';
    };
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, w, h);
    if (id === 'goldman') {
      bar('Beneficiaries', '10,000+', '#e0b15c');
      for (let r = 0; r < 5; r++) {
        const y = 78 + r * 63;
        const signed = r !== 3;
        ctx.fillStyle = r % 2 ? '#121c30' : '#182440';
        pill(14, y, w - 28, 56, 8);
        ctx.fillStyle = '#8fb0d8';
        ctx.beginPath();
        ctx.arc(48, y + 28, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#4d6590';
        pill(80, y + 21, [210, 170, 232, 190, 150][r], 14, 7);
        ctx.fillStyle = signed ? '#7dcea0' : '#e0b15c';
        ctx.font = `600 27px ${sans}`;
        ctx.textAlign = 'right';
        ctx.fillText(signed ? 'signed' : 'review', w - 36, y + 38);
        ctx.textAlign = 'left';
      }
    } else if (id === 'onedave') {
      bar('Inventory', 'pipeline', '#7dcea0');
      for (let i = 0; i < 4; i++) {
        const x = 16 + (i % 2) * 308;
        const y = 80 + Math.floor(i / 2) * 156;
        const done = i % 3 === 0;
        ctx.fillStyle = '#14271c';
        pill(x, y, 300, 146, 12);
        ctx.fillStyle = '#d8f0de';
        ctx.font = `600 32px ${sans}`;
        ctx.fillText(`Valve ${120 + i}`, x + 22, y + 48);
        ctx.fillStyle = done ? '#7dcea0' : '#e0b15c';
        ctx.font = `500 26px ${sans}`;
        ctx.fillText(done ? 'in spec' : 'queued', x + 22, y + 86);
        ctx.fillStyle = '#2f5a40';
        pill(x + 22, y + 108, 256, 16, 8);
        ctx.fillStyle = done ? '#7dcea0' : '#e0b15c';
        pill(x + 22, y + 108, done ? 256 : 90 + i * 30, 16, 8);
      }
    } else {
      // The chart itself is the moving strip laid over the middle.
      bar('Kraken futures', '<100ms', '#e0b15c');
      ctx.fillStyle = '#7dcea0';
      ctx.beginPath();
      ctx.arc(34, h - 24, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `600 26px ${sans}`;
      ctx.fillText('Book live', 54, h - 15);
    }
  });
}

/** Connecting Captions on the laptop: the same lines as the demo on its page. */
const CAPTIONS: [string, string][] = [
  ['Good morning, everyone.', '여러분, 좋은 아침입니다.'],
  ['Today we’ll look at three ideas.', '오늘은 세 가지 아이디어를 살펴보겠습니다.'],
  ['Let’s start with the first one.', '첫 번째부터 시작하겠습니다.'],
];
function captionsTex(i: number) {
  return canvasTex(`captions:${i}`, 800, 480, (ctx, w, h) => {
    const [en, ko] = CAPTIONS[i];
    const sans = "ui-sans-serif, system-ui, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif";
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#16254a');
    sky.addColorStop(1, '#0a1022');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#7dcea0';
    ctx.beginPath();
    ctx.arc(52, 58, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b9c9ea';
    ctx.font = `500 30px ${sans}`;
    ctx.fillText('English → Korean', 78, 69);
    // Shrink to fit rather than wrap: one line each, as large as it goes.
    const line = (text: string, size: number, y: number, color: string, weight: number) => {
      ctx.font = `${weight} ${size}px ${sans}`;
      const fit = Math.min(1, (w - 88) / ctx.measureText(text).width);
      ctx.font = `${weight} ${Math.floor(size * fit)}px ${sans}`;
      ctx.fillStyle = color;
      ctx.fillText(text, 44, y);
    };
    line(en, 58, 268, '#ffffff', 500);
    line(ko, 68, 364, '#9fc0ff', 600);
    ctx.fillStyle = '#6b9fff';
    ctx.fillRect(44, 408, 96, 6);
  });
}

/** Height of the mic button on the phone's screen canvas (420 × 920). */
const MIC_Y = 610;
function phoneUiTex() {
  // Big type only: at galaxy size, anything under ~40px on this canvas is unreadable.
  return canvasTex('phone-ui', 420, 920, (ctx, w, h) => {
    ctx.fillStyle = '#10131c';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(145, 22, 130, 38, 19);
    else ctx.rect(145, 22, 130, 38);
    ctx.fill();
    ctx.fillStyle = '#d5d8e0';
    ctx.font = '600 25px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('9:41', 48, 50);
    ctx.fillStyle = '#9fb8ff';
    ctx.font = '600 25px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('PHONECODING', 36, 142);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 82px ui-serif, Georgia, serif';
    ctx.fillText('Studio', 32, 226);
    ctx.fillStyle = '#c9ccd6';
    ctx.font = '400 38px ui-sans-serif, system-ui, sans-serif';
    ['Speak a change.', 'It writes the', 'SwiftUI.'].forEach((line, i) => ctx.fillText(line, 36, 300 + i * 50));
    // Mic button
    ctx.fillStyle = '#6b9fff';
    ctx.beginPath();
    ctx.arc(w / 2, MIC_Y, 82, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0b1020';
    ctx.strokeStyle = '#0b1020';
    ctx.lineCap = 'round';
    ctx.lineWidth = 8;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(w / 2 - 17, MIC_Y - 48, 34, 58, 17);
    else ctx.rect(w / 2 - 17, MIC_Y - 48, 34, 58);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(w / 2, MIC_Y - 8, 31, 0, Math.PI);
    ctx.moveTo(w / 2, MIC_Y + 24);
    ctx.lineTo(w / 2, MIC_Y + 42);
    ctx.moveTo(w / 2 - 18, MIC_Y + 43);
    ctx.lineTo(w / 2 + 18, MIC_Y + 43);
    ctx.stroke();
    ctx.fillStyle = '#f4f0e8';
    ctx.font = '600 36px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Tap to talk', w / 2, 782);
    ctx.fillRect(w / 2 - 62, h - 26, 124, 8);
  });
}

function keyboardTex(key: string, rows: number, cols: number) {
  return canvasTex(`keys:${key}`, 640, 210, (ctx, w, h) => {
    ctx.fillStyle = '#171a22';
    ctx.fillRect(0, 0, w, h);
    const kw = (w - 24) / cols;
    const kh = (h - 24) / rows;
    ctx.fillStyle = '#3a4052';
    const cap = (c: number, r: number, span: number) => {
      ctx.beginPath();
      const at = [12 + c * kw + 3, 12 + r * kh + 3, kw * span - 6, kh - 6] as const;
      if (ctx.roundRect) ctx.roundRect(...at, 5);
      else ctx.rect(...at);
      ctx.fill();
    };
    const wide = 5;
    const from = Math.floor((cols - wide) / 2);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // The space bar takes the middle of the last row.
        if (r === rows - 1 && c >= from && c < from + wide) continue;
        cap(c, r, 1);
      }
    }
    cap(from, rows - 1, wide);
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
    ctx.font = '600 38px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('local-host.ai', w / 2, 330);
    ctx.fillStyle = '#9fc7ab';
    ctx.font = '500 23px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('Runs on this Mac. Nothing leaves.', w / 2, 368);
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
    ctx.font = '600 17px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('THE TRUSTEES OF', w / 2, 84);
    ctx.font = '700 38px ui-serif, Georgia, serif';
    ctx.fillText(school, w / 2, 134);
    ctx.font = 'italic 20px ui-serif, Georgia, serif';
    ctx.fillText('have conferred upon', w / 2, 182);
    ctx.font = '600 30px ui-serif, Georgia, serif';
    ctx.fillText('Chris SuYoung Lee', w / 2, 226);
    ctx.font = 'italic 20px ui-serif, Georgia, serif';
    ctx.fillText('the degree of', w / 2, 270);
    ctx.font = '600 27px ui-serif, Georgia, serif';
    ctx.fillText(honor, w / 2, 310);
    ctx.font = 'italic 20px ui-serif, Georgia, serif';
    ctx.fillText(field, w / 2, 342);
    ctx.font = '600 20px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(year, w / 2, 384);
    // Gold seal on two ribbon tails in the school's colour.
    ctx.fillStyle = ink;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(w / 2 + side * 2, 450);
      ctx.lineTo(w / 2 + side * 30, 450);
      ctx.lineTo(w / 2 + side * 38, 520);
      ctx.lineTo(w / 2 + side * 23, 508);
      ctx.lineTo(w / 2 + side * 10, 522);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#d9a441';
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const r = i % 2 ? 37 : 41;
      ctx.lineTo(w / 2 + Math.cos(a) * r, 446 + Math.sin(a) * r);
    }
    ctx.fill();
    ctx.strokeStyle = '#fbe6b4';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w / 2, 446, 27, 0, Math.PI * 2);
    ctx.stroke();
    ctx.textAlign = 'left';
  });
}

function chalkTex() {
  return canvasTex('hait-board', 800, 478, (ctx, w, h) => {
    ctx.fillStyle = '#1f4433';
    ctx.fillRect(0, 0, w, h);
    // Old chalk, wiped but not washed.
    for (const [x, y, r] of [[180, 330, 210], [560, 120, 240], [640, 400, 160]]) {
      const dust = ctx.createRadialGradient(x, y, 0, x, y, r);
      dust.addColorStop(0, 'rgba(255,255,255,0.05)');
      dust.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = dust;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.fillStyle = '#d8c48a';
    ctx.font = '600 28px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('HAIT · Chiang Rai', 40, 62);
    ctx.fillStyle = '#f7f3e6';
    ctx.font = 'italic 66px ui-serif, Georgia, serif';
    ctx.fillText('Introduction to AI', 38, 142);
    ctx.font = '400 32px ui-sans-serif, system-ui, sans-serif';
    ['1. What a model is', '2. Data that stays local', '3. Agents in the lab'].forEach((line, i) => {
      ctx.fillText(line, 42, 222 + i * 50);
    });
    // A small network, sketched beside the list.
    const layers = [[250, 318], [216, 284, 352], [284]].map((ys, i) => ys.map((y) => [540 + i * 90, y] as const));
    ctx.strokeStyle = 'rgba(247,243,230,0.6)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 2; i++) {
      for (const [x1, y1] of layers[i]) {
        for (const [x2, y2] of layers[i + 1]) {
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
      }
    }
    layers.forEach((nodes, i) => {
      for (const [x, y] of nodes) {
        ctx.beginPath();
        ctx.arc(x, y, 15, 0, Math.PI * 2);
        ctx.fillStyle = ['#8fd0b0', '#f7f3e6', '#e9c46a'][i];
        ctx.fill();
      }
    });
  });
}

/** Loose things drift on their own. Anything attached to something else must not. */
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

/** A small loop of its own, run every frame. `active` is true while the
 *  world is pointed at or open, so the details play up when you look. */
type Animate = (t: number, dt: number, active: boolean) => void;
function animate(group: THREE.Object3D, fn: Animate) {
  const prev = group.userData.animate as Animate | undefined;
  group.userData.animate = prev ? ((t, dt, active) => (prev(t, dt, active), fn(t, dt, active))) as Animate : fn;
}

/** The trading chart as its own strip. Each line repeats exactly once across
 *  the width, so scrolling it wraps with no seam. */
function tickerTex() {
  const tex = canvasTex('ticker', 512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#24344f';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();
    }
    const wave = (x: number, terms: [number, number, number][]) =>
      terms.reduce((y, [k, a, p]) => y + a * Math.sin((Math.PI * 2 * k * x) / w + p), 0);
    const line = (color: string, width: number, base: number, terms: [number, number, number][]) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let x = -4; x <= w + 4; x += 4) {
        const y = base + wave(x, terms);
        if (x === -4) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    line('#6b9fff', 2, 170, [[3, 16, 0.4], [7, 7, 1.9]]);
    line('#e0b15c', 2.5, 118, [[2, 38, 0], [5, 16, 1], [11, 7, 2], [23, 3, 0.5]]);
  });
  if (tex) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.needsUpdate = true;
  }
  return tex;
}

function monitor(world: FloatWorld, index: number, w: number, h: number) {
  const s = world.scale;
  const screen = new THREE.Group();
  put(screen, slab(w + 0.07 * s, h + 0.07 * s, 0.07 * s, 0.045 * s, '#66718a'), 0, 0, -0.02);
  const id = world.aspects[index]?.id ?? 'stealth';
  put(screen, uiPlane(workDeskScreen(id), w, h, 0.02 * s), 0, 0, 0.02);
  if (id === 'stealth') {
    // The price lines run across the screen, faster while you look at the desk.
    const tex = tickerTex();
    if (tex) {
      // Between the title bar (64px) and the status line (48px) of the 400px screen.
      put(screen, uiPlane(tex, w, (288 / 400) * h), 0, -0.02 * h, 0.024);
      let speed = 0.012;
      animate(screen, (_t, dt, active) => {
        speed += ((active ? 0.11 : 0.012) - speed) * Math.min(1, dt * 4);
        tex.offset.x = (tex.offset.x + speed * dt) % 1;
      });
    }
  }
  return screen;
}

/** Jobs: a three-screen desk. Each monitor is a different job. */
function buildWork(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale;
  const metal = '#66718a';
  put(group, box(2.55 * s, 0.09 * s, 1.05 * s, '#3f4f78', 0.5, 0.04), 0, -0.62 * s, 0.12);
  put(group, box(1.1 * s, 0.035 * s, 0.38 * s, metal, 0.45, 0.015), 0, -0.56 * s, 0.38);
  const keys = uiPlane(keyboardTex('desk', 5, 14), 1.05 * s, 0.33 * s, 0.015 * s);
  keys.rotation.x = -Math.PI / 2;
  put(group, keys, 0, -0.541 * s, 0.38);
  const mouse = new THREE.Mesh(new THREE.SphereGeometry(0.07 * s, 18, 12), mat('#a4aec4', 0.4));
  mouse.scale.set(0.8, 0.45, 1.2);
  put(group, mouse, 0.72 * s, -0.56 * s, 0.4);
  // The one warm thing on a blue desk.
  const mug = new THREE.Group();
  put(mug, new THREE.Mesh(new THREE.CylinderGeometry(0.065 * s, 0.058 * s, 0.14 * s, 20), mat('#c98722')), 0, 0, 0);
  put(mug, new THREE.Mesh(new THREE.CylinderGeometry(0.054 * s, 0.054 * s, 0.004 * s, 20), mat('#3a2012')), 0, 0.07 * s, 0);
  put(mug, new THREE.Mesh(new THREE.TorusGeometry(0.04 * s, 0.012 * s, 8, 18), mat('#c98722')), -0.072 * s, 0, 0);
  put(group, mug, -0.86 * s, -0.505 * s, 0.4);
  ;[
    [-0.82 * s, 0.22, 0],
    [0, 0, 1],
    [0.82 * s, -0.22, 2],
  ].forEach(([x, yaw, idx]) => {
    const nest = new THREE.Group();
    nest.rotation.y = yaw;
    // Slim pole on a flat foot, like a real monitor arm.
    put(nest, new THREE.Mesh(new THREE.CylinderGeometry(0.024 * s, 0.024 * s, 0.4 * s, 12), mat(metal)), 0, -0.3 * s, -0.04);
    put(nest, box(0.28 * s, 0.025 * s, 0.18 * s, metal, 0.35, 0.01), 0, -0.485 * s, -0.04);
    const screen = monitor(world, idx, 0.74 * s, 0.4625 * s);
    put(nest, screen, 0, 0.12 * s, 0);
    const tick = screen.userData.animate as Animate | undefined;
    if (tick) animate(group, tick);
    put(group, nest, x, -0.08 * s, -0.12);
  });
  return finish(group, 0.04);
}

/** How far the laptop's lid leans back from upright. */
const LID_OPEN = -0.3;

/** Software: an open laptop running Connecting Captions. */
function buildProjects(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale;
  const alu = '#747d90';
  // Tipped toward you, so the keyboard shows and the base never turns into a line.
  const tilt = new THREE.Group();
  tilt.rotation.x = 0.2;
  put(group, tilt, 0, 0, 0);
  const baseY = -0.44 * s;
  put(tilt, box(1.58 * s, 0.07 * s, 1.04 * s, alu, 0.35, 0.03), 0, baseY, 0.18 * s);
  const top = baseY + 0.036 * s;
  const keys = uiPlane(keyboardTex('laptop', 5, 13), 1.36 * s, 0.46 * s, 0.03 * s);
  keys.rotation.x = -Math.PI / 2;
  put(tilt, keys, 0, top + 0.002, 0.04 * s);
  put(tilt, box(0.5 * s, 0.008 * s, 0.3 * s, '#5d6679', 0.5, 0.003), 0, top, 0.47 * s);
  const lid = new THREE.Group();
  lid.rotation.x = LID_OPEN;
  put(lid, slab(1.58 * s, 1.02 * s, 0.05 * s, 0.06 * s, alu), 0, 0.52 * s, 0);
  put(lid, slab(1.5 * s, 0.94 * s, 0.012 * s, 0.04 * s, '#0b0e16'), 0, 0.52 * s, 0.026 * s);
  const screen = uiPlane(captionsTex(0), 1.44 * s, 0.864 * s, 0.025 * s);
  put(lid, screen, 0, 0.52 * s, 0.035 * s);
  put(tilt, lid, 0, top, -0.31 * s);
  const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.026 * s, 0.026 * s, 1.3 * s, 12), mat('#4a5061'));
  hinge.rotation.z = Math.PI / 2;
  put(tilt, hinge, 0, top, -0.31 * s);
  // The talk goes on: a new caption every few seconds, sooner while you look.
  const face = screen.material as THREE.MeshBasicMaterial;
  let shown = 0;
  let held = 0;
  animate(group, (_t, dt, active) => {
    held += dt * (active ? 1.6 : 1);
    if (held < 5) return;
    held = 0;
    shown = (shown + 1) % CAPTIONS.length;
    face.map = captionsTex(shown) ?? face.map;
  });
  group.userData.lid = lid;
  return finish(group, 0.22);
}

/** HAIT: a chalkboard, with books, chalk and an apple on its tray. */
function buildHait(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale;
  const wood = '#6d4826';
  put(group, box(1.92 * s, 1.22 * s, 0.08 * s, wood, 0.65, 0.03), 0, 0.16 * s, 0);
  put(group, uiPlane(chalkTex(), 1.74 * s, 1.04 * s, 0.015 * s), 0, 0.16 * s, 0.042 * s);
  const trayTop = -0.45 * s;
  put(group, box(1.98 * s, 0.06 * s, 0.36 * s, wood, 0.6, 0.025), 0, trayTop - 0.03 * s, 0.15 * s);
  // Books stacked on the tray, each turned a little.
  let y = trayTop;
  ;[
    ['#9c3226', 0.085, 0.52, 0.05],
    ['#2a5690', 0.07, 0.47, -0.07],
    ['#c98a1e', 0.06, 0.42, 0.1],
  ].forEach(([color, thick, wide, turn]) => {
    const h = (thick as number) * s;
    const w = (wide as number) * s;
    const book = new THREE.Group();
    put(book, box(w, h, 0.25 * s, color as string, 0.65, 0.012), 0, 0, 0);
    // Spines face out, each with a pale title and two bands.
    put(book, box(w * 0.4, h * 0.3, 0.006 * s, '#f1ead8', 0.8, 0.002), 0, 0, 0.124 * s);
    for (const at of [-0.38, 0.38]) put(book, box(0.014 * s, h * 0.98, 0.006 * s, '#f1ead8', 0.8, 0.002), at * w, 0, 0.124 * s);
    book.rotation.y = turn as number;
    put(group, book, -0.58 * s, y + h / 2, 0.17 * s);
    y += h;
  });
  ;[
    ['#f7f3e6', 0.02, 0.24, 0.25],
    ['#e9c46a', 0.2, 0.2, -0.3],
  ].forEach(([color, x, z, turn]) => {
    const chalk = new THREE.Mesh(new THREE.CylinderGeometry(0.017 * s, 0.017 * s, 0.15 * s, 10), mat(color as string));
    chalk.rotation.set(Math.PI / 2, 0, Math.PI / 2 + (turn as number));
    put(group, chalk, (x as number) * s, trayTop + 0.017 * s, (z as number) * s);
  });
  const apple = new THREE.Group();
  // Two overlapping lobes and a dimple read as an apple; one ball reads as a ball.
  const skin = mat('#b81d1f');
  for (const side of [-1, 1]) {
    const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.088 * s, 20, 16), skin);
    lobe.scale.set(0.95, 1, 1.02);
    put(apple, lobe, side * 0.022 * s, 0, 0);
  }
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008 * s, 0.01 * s, 0.07 * s, 8), mat('#5a3a22'));
  stem.rotation.z = -0.2;
  put(apple, stem, 0.004 * s, 0.105 * s, 0);
  const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.045 * s, 14, 10), mat('#358048'));
  leaf.scale.set(1, 0.22, 0.5);
  leaf.rotation.z = 0.45;
  put(apple, leaf, 0.052 * s, 0.128 * s, 0);
  put(group, apple, 0.7 * s, trayTop + 0.088 * s, 0.19 * s);
  return finish(group, 0.08);
}

/** local-host: a small iMac whose screen is the robot's face. It stays on the machine. */
function buildLocalhost(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale * 1.05;
  const alu = mat('#8a93a5');
  // Foot and stand
  put(group, box(0.44 * s, 0.03 * s, 0.3 * s, '#8a93a5', 0.4, 0.014), 0, -0.55 * s, -0.02);
  const stand = box(0.2 * s, 0.24 * s, 0.03 * s, '#8a93a5', 0.4, 0.01);
  stand.rotation.x = -0.14;
  put(group, stand, 0, -0.44 * s, -0.08);
  // One rounded shell in a painted green, with a paler chin, black glass and the face.
  put(group, slab(1.08 * s, 0.92 * s, 0.09 * s, 0.075 * s, '#448a63'), 0, 0.05 * s, -0.045 * s);
  put(group, slab(0.99 * s, 0.6 * s, 0.014 * s, 0.045 * s, '#0a0f0c'), 0, 0.17 * s, 0.002 * s);
  put(group, uiPlane(localhostScreenTex(), 0.95 * s, 0.56 * s, 0.03 * s), 0, 0.17 * s, 0.0115 * s);
  // Speaker slots on the chin
  for (let i = 0; i < 6; i++) {
    put(group, box(0.014 * s, 0.07 * s, 0.01 * s, '#1f4a34', 0.7, 0.004), (0.3 + i * 0.032) * s, -0.29 * s, 0.001 * s);
  }
  // Eyes glow on top of the screen so they can pulse.
  const eyeMat = glow('#c8f5d4', 1.1);
  const eyeL = new THREE.Mesh(new THREE.CircleGeometry(0.035 * s, 16), eyeMat);
  const eyeR = new THREE.Mesh(new THREE.CircleGeometry(0.035 * s, 16), eyeMat);
  put(group, eyeL, -0.135 * s, 0.25 * s, 0.0155 * s);
  put(group, eyeR, 0.135 * s, 0.25 * s, 0.0155 * s);
  // Blinks every few seconds, and more often while you look at it. A lid the
  // colour of the screen covers each drawn eye; the glowing pupil squeezes to a slit.
  const lidMat = new THREE.MeshBasicMaterial({ color: linear('#121f17'), toneMapped: false });
  const lids = [-0.135, 0.135].map((x) => {
    const lid = new THREE.Mesh(new THREE.PlaneGeometry(0.112 * s, 0.138 * s), lidMat);
    put(group, lid, x * s, 0.2316 * s, 0.0135 * s);
    lid.visible = false;
    return lid;
  });
  const eyeY = 0.25 * s;
  const lidY = 0.2316 * s;
  let blinkAt = -1;
  let nextBlink = 0;
  animate(group, (t, _dt, active) => {
    if (!nextBlink) nextBlink = t + 1.5 + Math.random() * 2;
    if (blinkAt < 0 && t >= nextBlink) blinkAt = t;
    // Looking at it shortens a long wait.
    if (active && blinkAt < 0 && nextBlink - t > 2.4) nextBlink = t + 0.35;
    let c = 0;
    if (blinkAt >= 0) {
      const u = (t - blinkAt) / 0.2;
      if (u >= 1) {
        blinkAt = -1;
        nextBlink = t + (active ? 1.6 + Math.random() * 1.2 : 4 + Math.random() * 3);
      } else c = Math.sin(Math.PI * u);
    }
    for (const lid of lids) {
      lid.visible = c > 0.02;
      lid.scale.y = Math.max(0.001, c);
    }
    for (const eye of [eyeL, eyeR]) {
      eye.scale.y = 1 - 0.85 * c;
      eye.position.y = eyeY + (lidY - eyeY) * c;
    }
  });
  // The antenna stays: it's the robot's signature. It is planted in the shell
  // and sways from its foot, so it never comes loose.
  const antenna = new THREE.Group();
  put(antenna, new THREE.Mesh(new THREE.CylinderGeometry(0.03 * s, 0.036 * s, 0.03 * s, 14), alu), 0, 0.01 * s, 0);
  put(antenna, new THREE.Mesh(new THREE.CylinderGeometry(0.012 * s, 0.014 * s, 0.2 * s, 10), alu), 0, 0.11 * s, 0);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.046 * s, 18, 14), glow('#e9b44c', 0.55));
  put(antenna, tip, 0, 0.235 * s, 0);
  put(group, antenna, 0.34 * s, 0.505 * s, -0.045 * s);
  let lively = 0;
  animate(group, (t, dt, active) => {
    lively += ((active ? 1 : 0) - lively) * Math.min(1, dt * 4);
    antenna.rotation.z = Math.sin(t * (1.5 + lively * 0.1)) * (0.05 + 0.07 * lively);
  });
  // Power light on the chin
  const power = new THREE.Mesh(new THREE.CircleGeometry(0.016 * s, 14), glow('#f0c45e', 0.9));
  put(group, power, -0.4 * s, -0.29 * s, 0.003 * s);
  return finish(group, 0.2, [eyeMat, tip.material as THREE.Material, power.material as THREE.Material]);
}

/** PhoneCoding: an iPhone running Studio. */
function buildPhone(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale * 1.12;
  const metal = '#5f6779';
  put(group, slab(0.78 * s, 1.62 * s, 0.11 * s, 0.13 * s, metal), 0, 0, 0);
  put(group, slab(0.735 * s, 1.575 * s, 0.016 * s, 0.11 * s, '#05070c'), 0, 0, 0.052 * s);
  // The screen canvas is 420 × 920; the camera cutout and home bar are part of it.
  const w = 0.69 * s;
  const h = w * (920 / 420);
  put(group, uiPlane(phoneUiTex(), w, h, 0.09 * s), 0, 0, 0.0615 * s);
  // Side buttons, set into the frame.
  ;[
    [-1, 0.46, 0.07],
    [-1, 0.32, 0.12],
    [-1, 0.16, 0.12],
    [1, 0.26, 0.18],
  ].forEach(([side, y, tall]) => put(group, box(0.03 * s, tall * s, 0.045 * s, metal, 0.4, 0.01), side * 0.387 * s, y * s, 0));
  // Point at it and Studio starts listening: rings pulse out of the mic button.
  const ringFrom = linear('#6b9fff');
  const ringTo = linear('#10131c');
  const rings = [0, 0.5].map((phase) => {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.134 * s, 0.147 * s, 48),
      new THREE.MeshBasicMaterial({ color: ringFrom.clone(), toneMapped: false }),
    );
    put(group, ring, 0, (0.5 - MIC_Y / 920) * h, 0.0635 * s);
    ring.visible = false;
    ring.userData.phase = phase;
    return ring;
  });
  let listen = 0;
  animate(group, (t, dt, active) => {
    listen += ((active ? 1 : 0) - listen) * Math.min(1, dt * 5);
    for (const ring of rings) {
      const u = (t * 0.85 + (ring.userData.phase as number)) % 1;
      ring.visible = listen > 0.02;
      ring.scale.setScalar(1 + 0.6 * u);
      (ring.material as THREE.MeshBasicMaterial).color.copy(ringFrom).lerp(ringTo, 1 - (1 - u) * listen);
    }
  });
  return finish(group, -0.28, [], 0.1);
}

function bronze(hex: string, rough = 0.4) {
  return mat(hex, rough, 0.48);
}

function trophyPlaqueTex() {
  return canvasTex('d22-plaque', 560, 240, (ctx, w, h) => {
    ctx.fillStyle = '#14110c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#a98650';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f0dca8';
    ctx.font = '700 62px ui-serif, Georgia, serif';
    ctx.fillText('STARCRAFT', w / 2, 84, w - 60);
    ctx.fillStyle = '#d4b46a';
    ctx.font = '600 34px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('World Champion 1999', w / 2, 136, w - 60);
    ctx.fillStyle = '#f0dca8';
    ctx.font = '700 50px ui-serif, Georgia, serif';
    ctx.fillText('D22-SOSO', w / 2, 196, w - 60);
  });
}

function buildMarine(s: number) {
  // Rounded armour: big shoulder pads, a domed helmet and a rifle read as a
  // marine at a glance, where all-box shapes read as a toy robot.
  const marine = new THREE.Group();
  const armor = '#573b1d';
  const dark = '#2b1b0b';
  const lite = '#7d5a2c';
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
  put(marine, box(0.12 * s, 0.09 * s, 0.04 * s, lite, 0.3, 0.014), 0, 0.4 * s, 0.1 * s);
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
  const rifle = box(0.04 * s, 0.045 * s, 0.3 * s, dark, 0.4, 0.014);
  rifle.rotation.x = 0.25;
  put(marine, rifle, 0.2 * s, 0.31 * s, 0.17 * s);
  const helm = ball(0.09 * s, armor);
  helm.scale.set(1, 0.95, 1.05);
  put(marine, helm, 0, 0.59 * s, 0.02 * s);
  // One band wrapped round the front of the helmet; a flat bar sinks in and leaves two eyes.
  const band = new THREE.SphereGeometry(0.093 * s, 20, 6, Math.PI / 2 - 0.95, 1.9, Math.PI * 0.42, Math.PI * 0.17);
  const visor = new THREE.Mesh(band, glow('#d99a3a', 0.35));
  visor.scale.copy(helm.scale);
  put(marine, visor, 0, 0.59 * s, 0.02 * s);
  marine.userData.visor = visor.material;
  return marine;
}

/** A straight column with grooves cut into it. */
function flutedColumn(r: number, h: number) {
  const flutes = 14;
  const geometry = new THREE.CylinderGeometry(r, r, h, flutes * 8, 1, true);
  const at = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i);
    const z = at.getZ(i);
    const groove = 1 - 0.1 * Math.abs(Math.sin((Math.atan2(x, z) * flutes) / 2)) ** 0.8;
    at.setX(i, x * groove);
    at.setZ(i, z * groove);
  }
  geometry.computeVertexNormals();
  // The first and last column of points meet at the front; turn that seam to the back.
  geometry.rotateY(Math.PI);
  return geometry;
}

/** A square block whose top and bottom differ in width, for flared mouldings. */
function flare(top: number, bottom: number, h: number, color: string) {
  const geometry = new THREE.CylinderGeometry(top / Math.SQRT2, bottom / Math.SQRT2, h, 4, 1).toNonIndexed();
  geometry.rotateY(Math.PI / 4);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, mat(color));
}

/** D22 archive: the 1999 StarCraft trophy, after the photo on the archive's front page.
 *  A marine on a scrolled capital, a thick fluted column, and a plaque on a flared base. */
function buildArchive(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale;
  const armor = '#4a3219';
  const dark = '#24170a';
  const lite = '#6b4c26';
  // From the floor up. `y` is the top of what has been placed so far.
  let y = -0.94 * s;
  const stack = (part: THREE.Mesh, h: number) => {
    put(group, part, 0, y + (h * s) / 2, 0);
    y += h * s;
  };
  stack(box(0.92 * s, 0.06 * s, 0.92 * s, lite, 0.4, 0.014), 0.06);
  stack(flare(0.74 * s, 0.88 * s, 0.14 * s, armor), 0.14);
  stack(box(0.78 * s, 0.035 * s, 0.78 * s, lite, 0.4, 0.012), 0.035);
  const plaqueY = y + 0.15 * s;
  stack(box(0.72 * s, 0.3 * s, 0.72 * s, dark, 0.4, 0.014), 0.3);
  put(group, uiPlane(trophyPlaqueTex(), 0.63 * s, 0.27 * s), 0, plaqueY, 0.362 * s);
  stack(box(0.79 * s, 0.05 * s, 0.79 * s, lite, 0.4, 0.014), 0.05);
  stack(new THREE.Mesh(new THREE.CylinderGeometry(0.285 * s, 0.33 * s, 0.05 * s, 40), mat(armor)), 0.05);
  stack(new THREE.Mesh(flutedColumn(0.265 * s, 0.42 * s), mat(armor)), 0.42);
  // Capital: a slab resting on two rolls whose scrolled ends face front.
  const rollY = y + 0.012 * s;
  for (const side of [-1, 1]) {
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.075 * s, 0.075 * s, 0.72 * s, 24), mat(armor));
    roll.rotation.x = Math.PI / 2;
    put(group, roll, side * 0.325 * s, rollY, 0);
    put(group, new THREE.Mesh(new THREE.TorusGeometry(0.052 * s, 0.012 * s, 8, 24), mat(lite)), side * 0.325 * s, rollY, 0.36 * s);
    put(group, new THREE.Mesh(new THREE.SphereGeometry(0.022 * s, 12, 10), mat(lite)), side * 0.325 * s, rollY, 0.362 * s);
  }
  put(group, box(0.62 * s, 0.1 * s, 0.66 * s, armor, 0.4, 0.02), 0, y + 0.03 * s, 0);
  y += 0.075 * s;
  stack(box(0.84 * s, 0.055 * s, 0.76 * s, lite, 0.4, 0.02), 0.055);
  const marine = buildMarine(s);
  marine.scale.setScalar(1.12);
  put(group, marine, 0, y - 0.004 * s, 0);
  const visor = marine.userData.visor as THREE.Material | undefined;
  return finish(group, 0.28, visor ? [visor] : []);
}

/** Study: the two diplomas. */
function buildStudy(world: FloatWorld) {
  const group = new THREE.Group();
  const s = world.scale;
  const trine = diplomaFrame(
    diplomaTex('Trine University', 'Master of Science', 'Information Studies', 'May 2026', '#1a365d'),
    0.78 * s,
    1.04 * s,
    '#5e3f22',
  );
  trine.rotation.y = -0.34;
  trine.rotation.z = -0.04;
  put(group, trine, -0.46 * s, 0.04 * s, 0);
  const trinity = diplomaFrame(
    diplomaTex('Trinity College', 'Bachelor of Science', 'Computer Science and Mathematics', 'May 2020', '#4a1c24'),
    0.78 * s,
    1.04 * s,
    '#4a2e1a',
  );
  trinity.rotation.y = 0.34;
  trinity.rotation.z = 0.04;
  put(group, trinity, 0.46 * s, 0.04 * s, 0);
  bob(group, trine, trinity);
  return finish(group, 0.12);
}

function diplomaFrame(tex: THREE.Texture | null, w: number, h: number, wood: string) {
  const frame = new THREE.Group();
  put(frame, box(w + 0.12, h + 0.12, 0.07, wood, 0.6, 0.025), 0, 0, 0);
  put(frame, box(w + 0.03, h + 0.03, 0.02, '#d9a441', 0.35, 0.006), 0, 0, 0.029);
  put(frame, uiPlane(tex, w, h), 0, 0, 0.041);
  return frame;
}

/** The Legend badge's corners on its 246 × 278 art, clockwise from the top. */
const BADGE = { w: 246, h: 278, corners: [[123.3, 10], [241, 75], [241, 211], [123.3, 277], [5.5, 211], [5.5, 75]] };

/** Play: the Rank 1 Legend badge from the game, on a solid bronze hexagon. */
function buildPlay(world: FloatWorld) {
  const group = new THREE.Group();
  const unit = (world.scale * 1.44) / BADGE.h;
  const shape = new THREE.Shape(
    BADGE.corners.map(([x, y]) => new THREE.Vector2((x - BADGE.w / 2) * unit, (BADGE.h / 2 - y) * unit)),
  );
  const depth = 26 * unit;
  put(group, new THREE.Mesh(extrude(shape, depth, 3 * unit), mat('#5a3414')), 0, 0, 0);
  const geometry = new THREE.ShapeGeometry(shape);
  const at = geometry.attributes.position;
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    uv.setXY(i, at.getX(i) / unit / BADGE.w + 0.5, at.getY(i) / unit / BADGE.h + 0.5);
  }
  // Bronze until the art arrives: a texture that hasn't loaded draws black.
  const front = new THREE.MeshBasicMaterial({ color: linear('#8a5220'), toneMapped: false });
  new THREE.TextureLoader().load('/play/legend-rank1.webp', (art) => {
    art.encoding = THREE.sRGBEncoding;
    art.anisotropy = 8;
    front.map = art;
    front.color.set(0xffffff);
    front.needsUpdate = true;
  });
  const face = new THREE.Mesh(geometry, front);
  face.scale.setScalar(0.985);
  put(group, face, 0, 0, depth / 2 + 0.002);
  return finish(group, 0.1);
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
  put(tilt, box(2.0 * s, 1.26 * s, 0.05 * s, '#1f6248', 0.7, 0.02), 0, 0, -0.04 * s);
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
  put(pencil, new THREE.Mesh(new THREE.CylinderGeometry(0.034 * s, 0.034 * s, 0.9 * s, 6), mat('#d99514', 0.6)), 0, 0, 0);
  // Cones point up; the sharpened end is at the bottom, so both are turned over.
  const wood = new THREE.Mesh(new THREE.ConeGeometry(0.034 * s, 0.13 * s, 12), mat('#ecd3a6', 0.7));
  const lead = new THREE.Mesh(new THREE.ConeGeometry(0.0135 * s, 0.048 * s, 12), mat('#23262e', 0.6));
  wood.rotation.x = lead.rotation.x = Math.PI;
  put(pencil, wood, 0, -0.515 * s, 0);
  put(pencil, lead, 0, -0.558 * s, 0);
  put(pencil, new THREE.Mesh(new THREE.CylinderGeometry(0.036 * s, 0.036 * s, 0.07 * s, 12), mat('#b9bec6', 0.4, 0.4)), 0, 0.48 * s, 0);
  const eraser = new THREE.Mesh(new THREE.CylinderGeometry(0.033 * s, 0.033 * s, 0.06 * s, 12), mat('#e07b80', 0.7));
  put(pencil, eraser, 0, 0.545 * s, 0);
  pencil.rotation.z = 1.35;
  pencil.rotation.x = 0.2;
  put(group, pencil, 0.55 * s, -0.5 * s, 0.38 * s);
  // The video call, floating up behind the notebook's left corner: it's online.
  const call = new THREE.Group();
  put(call, slab(0.98 * s, 0.64 * s, 0.05 * s, 0.04 * s, '#66718a'), 0, 0, -0.03 * s);
  put(call, uiPlane(callTex(world.accent), 0.92 * s, 0.575 * s, 0.025 * s), 0, 0, 0);
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.018 * s, 12), glow(world.accent, 1.1));
  put(call, lamp, 0, 0.3 * s, 0.002 * s);
  call.rotation.set(0.04, 0.22, -0.04);
  put(group, call, -1.02 * s, 0.4 * s, -0.3 * s);
  bob(group, call);
  return finish(group, 0.12, [lamp.material as THREE.Material]);
}

function contractTex() {
  return canvasTex('contract-sow', 400, 520, (ctx, w, h) => {
    ctx.fillStyle = '#fbf8f1';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1f2a3a';
    ctx.font = '700 38px ui-serif, Georgia, serif';
    ctx.fillText('Statement of Work', 30, 60, w - 60);
    ctx.font = '600 18px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = '#8a6a4a';
    ctx.fillText('FIXED PRICE · REMOTE', 30, 92);
    ctx.fillStyle = '#c9bfae';
    for (let i = 0; i < 6; i++) {
      const y = 120 + i * 32;
      ctx.fillRect(30, y, i % 3 === 2 ? 210 : w - 60, 9);
    }
    ctx.fillStyle = '#1f2a3a';
    ctx.font = '600 21px ui-sans-serif, system-ui, sans-serif';
    ['Scope', 'Audit', 'Build', 'Launch'].forEach((step, i) => {
      ctx.fillText(`${i + 1}. ${step}`, 30 + (i % 2) * 170, 340 + Math.floor(i / 2) * 34);
    });
    ctx.strokeStyle = '#3a4558';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(30, h - 44);
    ctx.lineTo(w - 30, h - 44);
    ctx.stroke();
    ctx.strokeStyle = '#2c4a8a';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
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
  const leather = '#5e341c';
  const trim = '#371c0e';
  const brass = '#b98228';
  const caseGroup = new THREE.Group();
  put(caseGroup, box(1.5 * s, 1.0 * s, 0.4 * s, leather, 0.7, 0.07), 0, 0, 0);
  put(caseGroup, box(1.515 * s, 0.045 * s, 0.415 * s, trim, 0.7, 0.02), 0, 0.2 * s, 0);
  // Handle: a leather grip held by two brass mounts.
  const grip = new THREE.TorusGeometry(0.19 * s, 0.036 * s, 12, 28, Math.PI);
  put(caseGroup, new THREE.Mesh(grip, mat(trim)), 0, 0.51 * s, 0);
  ;[-0.19, 0.19].forEach((x) => put(caseGroup, box(0.1 * s, 0.05 * s, 0.12 * s, brass, 0.4, 0.014), x * s, 0.51 * s, 0));
  // Clasps
  ;[-0.45, 0.45].forEach((x) => {
    put(caseGroup, box(0.16 * s, 0.15 * s, 0.035 * s, brass, 0.4, 0.014), x * s, 0.2 * s, 0.212 * s);
    put(caseGroup, box(0.035 * s, 0.06 * s, 0.02 * s, trim, 0.4, 0.008), x * s, 0.185 * s, 0.23 * s);
  });
  caseGroup.rotation.y = -0.28;
  put(group, caseGroup, -0.18 * s, -0.08 * s, -0.1 * s);
  // The signed contract, standing in front at an angle.
  const doc = new THREE.Group();
  put(doc, box(0.74 * s, 0.96 * s, 0.01 * s, '#e8e2d4', 0.8), 0, 0, -0.008 * s);
  put(doc, uiPlane(contractTex(), 0.72 * s, 0.94 * s), 0, 0, 0);
  doc.rotation.set(-0.08, 0.32, 0.06);
  put(group, doc, 0.6 * s, -0.12 * s, 0.32 * s);
  // The pen has just finished the signature: nib on the line, barrel clear of the text.
  // It belongs to the page, so the two drift together.
  const pen = new THREE.Group();
  const nib = new THREE.Mesh(new THREE.ConeGeometry(0.022 * s, 0.075 * s, 12), mat(brass));
  nib.rotation.x = Math.PI;
  put(pen, nib, 0, 0.0375 * s, 0);
  put(pen, new THREE.Mesh(new THREE.CylinderGeometry(0.03 * s, 0.022 * s, 0.24 * s, 14), mat('#27407c')), 0, 0.195 * s, 0);
  put(pen, new THREE.Mesh(new THREE.CylinderGeometry(0.033 * s, 0.033 * s, 0.025 * s, 14), mat(brass)), 0, 0.325 * s, 0);
  put(pen, new THREE.Mesh(new THREE.CylinderGeometry(0.028 * s, 0.032 * s, 0.26 * s, 14), mat('#27407c')), 0, 0.465 * s, 0);
  put(pen, new THREE.Mesh(new THREE.SphereGeometry(0.028 * s, 14, 10), mat(brass)), 0, 0.595 * s, 0);
  pen.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.8, 0.3, 0.52).normalize());
  // Where the signature ends on the 400 × 520 page.
  put(doc, pen, (244 / 400 - 0.5) * 0.72 * s, (0.5 - 462 / 520) * 0.94 * s, 0.004 * s);
  bob(group, doc);
  return finish(group, 0.12);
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
  /** Where the world was placed by hand. It decides the order round the desktop orbit. */
  deskHome: THREE.Vector3;
  label: [number, number];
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
const FAR_DIM = 0.24;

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
  const motion = root.querySelector<HTMLButtonElement>('[data-motion]');
  const hint = root.querySelector<HTMLElement>('.world-intro-hint');
  const peekInfo = root.querySelector<HTMLElement>('[data-world-peek]');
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
  // Freeze ambient time only. Drag, selection and navigation still work when paused.
  let paused = reduced;
  let sceneTime = 0;
  motion?.addEventListener('click', () => {
    paused = !paused;
    motion.title = paused ? 'Resume motion' : 'Pause motion';
    motion.setAttribute('aria-label', motion.title);
    motion.classList.toggle('is-paused', paused);
    orbitVel = 0;
    wake();
  }, { signal });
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
  const skyDay = { value: 0 };
  const skyColor = { value: new THREE.Color() };
  let starMat: THREE.ShaderMaterial | null = null;
  const ambient = new THREE.AmbientLight(0x8fa3c4, 0.6);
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
      dawn: { light: 0xe6e3e4, dark: 0x060409, sun: 0xffd9b0 },
      day: { light: 0xdfe4ee, dark: 0x02040a, sun: 0xfff1d8 },
      dusk: { light: 0xe2e1ea, dark: 0x06030a, sun: 0xffcf9e },
      night: { light: 0xd9deea, dark: 0x020308, sun: 0xe6ecff },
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
    // In the light theme the same sky is printed as a star chart: ink on paper.
    skyDay.value = light ? 1 : 0;
    skyColor.value.copy(bg);
    if (starMat) {
      starMat.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
      starMat.needsUpdate = true;
    }
    renderer.toneMappingExposure = light ? 0.92 : 1.1;
    // One hard sun and little fill: nothing scatters light out here.
    ambient.intensity = light ? 1.05 : 0.6;
    sun.intensity = light ? 1.15 : 1.75;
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

  // The sky, from far to near: the Milky Way on a dome, stars at real depths so
  // they slide past each other, then a planet. See sky-shaders.ts.
  const skyRandom = seeded(20);
  const galaxyAxes = lowPower ? galaxyFrame(0.2, -0.02, 0.95) : galaxyFrame(0.34, 0.2, 0.52);
  const skySpan = { x: lowPower ? 0.85 : 1.25, y: 0.8 };
  // Software renderers draw the noise on the CPU; give them a smaller map.
  const gpuInfo = renderer.getContext().getExtension('WEBGL_debug_renderer_info');
  const gpuName = gpuInfo ? String(renderer.getContext().getParameter(gpuInfo.UNMASKED_RENDERER_WEBGL)) : '';
  const mapScale = /swiftshader|llvmpipe|software/i.test(gpuName) ? 0.25 : lowPower ? 0.5 : 1;

  // Heavy noise is drawn into a texture once, a strip per frame, then only read.
  const bakes: { target: THREE.WebGLRenderTarget; material: THREE.ShaderMaterial; strip: number; done: { value: number } }[] = [];
  const bakeCamera = new THREE.Camera();
  const bakeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  bakeQuad.frustumCulled = false;
  const bakeScene = new THREE.Scene();
  bakeScene.add(bakeQuad);
  const bakeStrips = 6;
  const bake = (width: number, height: number, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => {
    const target = new THREE.WebGLRenderTarget(Math.round(width * mapScale), Math.round(height * mapScale), { depthBuffer: false });
    const material = new THREE.ShaderMaterial({
      uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader,
    });
    const done = { value: 0 };
    bakes.push({ target, material, strip: 0, done });
    return { map: { value: target.texture }, done };
  };
  function bakeNext() {
    const job = bakes.find((item) => item.strip < bakeStrips);
    if (!job) return;
    const { target, material } = job;
    const top = Math.floor((target.height * job.strip) / bakeStrips);
    target.scissor.set(0, top, target.width, Math.floor((target.height * (job.strip + 1)) / bakeStrips) - top);
    target.scissorTest = true;
    bakeQuad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(bakeScene, bakeCamera);
    renderer.setRenderTarget(null);
    job.strip += 1;
    if (job.strip === bakeStrips) material.dispose();
  }
  // The baked maps live only on the GPU, so a lost context takes them with it. Draw them again.
  viewEl.addEventListener('webglcontextrestored', () => {
    for (const job of bakes) {
      job.strip = 0;
      job.done.value = 0;
    }
  }, { signal });

  const skyMap = bake(2048 * (skySpan.x / 1.25), 1310, `${GALAXY}
    uniform vec2 uSpan;
    varying vec2 vUv;
    void main() {
      vec2 a = (vUv * 2.0 - 1.0) * uSpan;
      vec3 c = milkyWay(vec3(sin(a.x) * cos(a.y), sin(a.y), -cos(a.x) * cos(a.y)));
      // Square root keeps the near-black steps fine enough not to band.
      gl_FragColor = vec4(sqrt(clamp(c * 0.7, 0.0, 1.0)), 1.0);
    }`, {
    uGalaxy: { value: new THREE.Matrix3().fromArray(galaxyAxes.flat()) },
    uSpan: { value: new THREE.Vector2(skySpan.x, skySpan.y) },
  });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(100, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uMap: skyMap.map,
        uReady: skyMap.done,
        uLevel: { value: lowPower ? 0.75 : 1 },
        uSpan: { value: new THREE.Vector2(skySpan.x, skySpan.y) },
        uDay: skyDay,
        uSky: skyColor,
      },
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform sampler2D uMap; uniform float uReady; uniform float uLevel; uniform vec2 uSpan; uniform float uDay; uniform vec3 uSky;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec2 at = vec2(atan(d.x, -d.z), asin(d.y)) / uSpan;
          vec3 c = texture2D(uMap, at * 0.5 + 0.5).rgb;
          c = c * c * uLevel * uReady * step(abs(at.x), 1.0) * step(abs(at.y), 1.0);
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
          float wash = 0.26 * (1.0 - exp(-dot(c, vec3(0.3, 0.5, 0.2)) * 4.0));
          gl_FragColor = vec4(mix(uSky + c, mix(uSky, vec3(0.54, 0.67, 0.92), wash), uDay) + grain / 255.0, 1.0);
        }`,
    }),
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  sky.add(dome);

  {
    const field = starField(lowPower ? 2600 : 7000, skySpan.x, skySpan.y * 0.8, galaxyAxes, skyRandom);
    const pos = new Float32Array(field.length * 3);
    const tint = new Float32Array(field.length * 3);
    const flux = new Float32Array(field.length);
    field.forEach((star, i) => {
      // Bright stars tend to be the near ones, so they drift furthest.
      const reach = star.flux > 6 ? 30 + skyRandom() * 40 : 45 + skyRandom() * 50;
      for (let k = 0; k < 3; k++) {
        pos[i * 3 + k] = star.dir[k] * reach + (k === 2 ? 9.5 : 0);
        tint[i * 3 + k] = star.rgb[k];
      }
      flux[i] = star.flux;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
    geo.setAttribute('aFlux', new THREE.BufferAttribute(flux, 1));
    starMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uRatio: { value: ratio }, uDay: skyDay },
      vertexShader: `
        attribute vec3 aTint; attribute float aFlux;
        uniform float uRatio; uniform float uDay;
        varying vec3 vTint; varying float vCore; varying float vHalf; varying float vHalo;
        void main() {
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          // Faint stars fade; bright ones grow a little and pick up a halo.
          vCore = min(1.5, 0.5 + sqrt(aFlux) * 0.13) * uRatio;
          vHalo = smoothstep(9.0, 45.0, aFlux) * (1.0 - uDay);
          vHalf = vCore * mix(2.2, 9.0, vHalo);
          gl_PointSize = vHalf * 2.0;
          float level = min(1.0, 0.16 * pow(aFlux, 0.66));
          vTint = mix(aTint * level, vec3(min(0.62, level * 0.8)), uDay);
        }`,
      fragmentShader: `
        uniform float uDay;
        varying vec3 vTint; varying float vCore; varying float vHalf; varying float vHalo;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0 * vHalf;
          float core = exp(-r * r / (vCore * vCore));
          float halo = vHalo * 0.20 * exp(-r / (vCore * 1.9)) * smoothstep(vHalf, vHalf * 0.5, r);
          float ink = smoothstep(vCore + 0.6, vCore - 0.6, r);
          gl_FragColor = mix(vec4(vTint * (core + halo), 1.0), vec4(0.17, 0.25, 0.40, vTint.r * ink), uDay);
        }`,
    });
    const points = new THREE.Points(geo, starMat);
    points.renderOrder = -6;
    points.frustumCulled = false;
    sky.add(points);
  }

  // A planet low in the frame, seen from its night side: city lights, and the
  // sun just past its edge, over by the name. It covers the stars behind it.
  const planetMap = bake(2048, 1024, SURFACE_MAP, {});
  planetMap.map.value.wrapS = THREE.RepeatWrapping;
  const planetMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uMap: planetMap.map,
      uSun: { value: new THREE.Vector3() },
      uSpin: { value: 0 },
      uTilt: { value: 0.41 },
      uPixel: { value: 0.003 },
      uGlow: { value: 0.3 },
      uLevel: { value: 0 },
      uDay: skyDay,
      uSky: skyColor,
    },
    vertexShader: 'varying vec2 vDisc; void main() { vDisc = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: planetShader(true),
  });
  const planet = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), planetMat);
  planet.renderOrder = -5;
  planet.frustumCulled = false;
  const planetZ = -14;
  const planetHome = new THREE.Vector3(0, 0, planetZ);
  scene.add(planet);
  /** Wide windows: a corner planet. Tall ones: its horizon, along the bottom. */
  function placePlanet(width: number, height: number) {
    const unit = (2 * Math.tan((camera.fov * Math.PI) / 360) * (idleDist() - planetZ)) / height;
    const wide = width > height;
    const radius = wide ? Math.min(height * 0.5, width * 0.34) : width * 1.15;
    const x = wide ? -width / 2 + radius * 0.10 : -width * 0.12;
    const y = wide ? -height / 2 - radius * 0.02 : -height / 2 - radius + Math.min(height * 0.17, 170);
    planetHome.set(x * unit, y * unit, planetZ);
    planet.scale.setScalar(radius * unit);
    planetMat.uniforms.uPixel.value = 0.8 / (radius * ratio);
    planetMat.uniforms.uSun.value.set(wide ? 0.55 : 0.3, wide ? 0.38 : 0.42, -0.8).normalize();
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
  // The hire case leads: its names are brighter.
  const leads = new Set(['work', 'projects', 'localhost']);
  const floaters: Floater[] = [];
  worlds.forEach((world, i) => {
    const group = buildWorld(world);
    const span = objectSpan(group);
    // Measure the mesh itself; the ground shadow is wider and lower than it.
    const bounds = new THREE.Box3().setFromObject(group);
    // Centre it on its own width, so the name above sits over the middle.
    const offCentre = (bounds.max.x + bounds.min.x) / 2;
    for (const part of group.children) part.position.x -= offCentre;
    bounds.translate(new THREE.Vector3(-offCentre, 0, 0));
    const crownLocal = Number.isFinite(bounds.max.y) ? bounds.max.y : 0.55;
    const footLocal = Number.isFinite(bounds.min.y) ? bounds.min.y : -0.55;
    const halfWLocal = Number.isFinite(bounds.max.x) ? Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x), 0.2) : 0.6;
    groundShadow(group);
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
      homeScale: 1,
      deskHome: anchor.clone(),
      world,
      label: [0, crownLocal + 0.08],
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
      sprite.scale.setScalar(floater.span * 2.5);
      // Far enough back that no turned part reaches through it: at -0.4 it cut
      // across the laptop's leaning screen and washed out half the text.
      sprite.position.set(0, (floater.crownLocal + floater.footLocal) / 2, -(floater.span * 0.5 + 0.4));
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
  const tabs = new Map<string, HTMLButtonElement>();
  for (const floater of floaters) {
    const world = floater.world;
    const button = document.createElement('button');
    const tab = document.createElement('button');
    for (const control of [button, tab]) {
      control.type = 'button';
      control.dataset.go = world.id;
      control.style.setProperty('--world-color', world.accent);
      control.setAttribute('aria-controls', 'world-panel');
    }
    button.className = leads.has(world.id) ? 'world-label is-lead' : 'world-label';
    button.innerHTML = `<small>${esc(world.kicker)}</small><strong>${esc(world.name)}</strong>`;
    labelHost.append(button);
    labels.set(world.id, button);
    tab.textContent = world.rail;
    railEl.append(tab);
    tabs.set(world.id, tab);
  }

  const years = worlds.flatMap((w) => (w.when.match(/\d{4}/g) ?? []).map(Number));
  const thisYear = new Date().getFullYear();
  const firstYear = Math.min(...years, thisYear);
  // A dedicated last stop makes both the current year and "All" selectable.
  const allYears = Math.max(...years, thisYear) + 1;
  const yearsEl = document.createElement('div');
  yearsEl.className = 'world-years';
  yearsEl.innerHTML = `
    <label for="world-year">Year</label>
    <input id="world-year" type="range" min="${firstYear}" max="${allYears}" value="${allYears}" aria-valuetext="All years" />
    <button type="button" data-year-all aria-label="Show all years" title="Show all years" disabled>All</button>`;
  // One bottom bar: the year scrubber leads the rail instead of floating above it.
  railEl.prepend(yearsEl);
  const yearInput = yearsEl.querySelector<HTMLInputElement>('input')!;
  const yearAll = yearsEl.querySelector<HTMLButtonElement>('[data-year-all]')!;

  let focusId: string | null = null;
  let hoverId: string | null = null;
  // Year scrubber: worlds outside the chosen year fade back.
  let yearFilter: number | null = null;
  // Opening a write-up pushes the camera in before the page changes.
  let dive = 0;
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
  // Work starts at the front, where the orbit is largest. `?orbit=` overrides it for screenshots.
  const orbitParam = new URLSearchParams(location.search).get('orbit');
  const workSlot = floaters.find((item) => item.id === 'work')?.slot ?? 0;
  let orbit = (import.meta.env.DEV || import.meta.env.PUBLIC_GALAXY_DEBUG) && orbitParam
    ? Number(orbitParam) || 0
    : -Math.PI / 2 - workSlot;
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
  const finder = mountWorldFinder(root, worlds, signal);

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
      mat.transparent = mat.opacity < 0.99;
      mat.depthWrite = floater.fade > 0.9;
    }
    floater.group.visible = floater.fade > 0.01;
  }

  function setYear(year: number | null) {
    yearFilter = year;
    const on = year === null ? [] : worlds.filter((w) => activeIn(w.when, year));
    yearInput.value = String(year ?? allYears);
    yearInput.setAttribute('aria-valuetext', year === null ? 'All years' : String(year));
    yearAll.textContent = year === null ? 'All' : `${year} ×`;
    yearAll.disabled = year === null;
    root.classList.toggle('is-year', year !== null);
    for (const [id, tab] of tabs) tab.classList.toggle('is-year-on', on.some((w) => w.id === id));
    applyDim();
    say(year === null ? 'All years.' : `${year}: ${on.map((w) => w.rail).join(', ') || 'nothing yet'}.`);
  }
  yearInput.addEventListener('input', () => {
    setYear(yearInput.valueAsNumber === allYears ? null : yearInput.valueAsNumber);
  }, { signal });
  yearAll.addEventListener('click', () => {
    setYear(null);
    yearInput.focus({ preventScroll: true });
  }, { signal });

  function renderPanel(world: FloatWorld, index: number, dir = 0) {
    const aspect = world.aspects[index] ?? world.aspects[0];
    if (!aspect) return;
    aspectIndex = world.aspects.indexOf(aspect);
    // Only the scrollable text changes. Keep the controls and their focus in place.
    const reading = panelBodyEl.contains(document.activeElement);
    const ext = (href: string) => /^https?:\/\//.test(href);
    // An aspect with a write-up: its picture and title carry into that page (see refresh.css).
    const story = aspect.links.find((link) => link.href.startsWith('/work/'))?.href ?? '';
    const art = aspect.art ? `<img src="${esc(aspect.art.src)}" alt="${esc(aspect.art.alt)}" loading="lazy" decoding="async" />` : '';
    const storyArt = Boolean(story && aspect.art && !aspect.art.mark);
    const title = story ? `<a href="${esc(story)}">${esc(aspect.title)}</a>` : esc(aspect.title);
    const points = aspect.points.filter((point) => point !== aspect.line);
    // Prev and Next walk every card in one loop. At either end of a world they
    // name the world they cross into, so the step is never a surprise.
    const at = floaters.findIndex((item) => item.world.id === world.id);
    const count = floaters.length;
    const before = floaters[(at - 1 + count) % count]?.world;
    const after = floaters[(at + 1) % count]?.world;
    panelEl.style.setProperty('--world-color', world.accent);
    panelEl.querySelector('[data-world-kicker]')!.textContent = `${world.name} · ${world.when}`;
    panelEl.querySelector('[data-step="-1"] span')!.textContent = aspectIndex === 0 ? before.name : 'Previous';
    panelEl.querySelector('[data-step="1"] span')!.textContent = aspectIndex === world.aspects.length - 1 ? after.name : 'Next';
    panelEl.querySelector('[data-counter]')!.textContent = world.aspects.length > 1 ? `${aspectIndex + 1} / ${world.aspects.length}` : '';
    panelBodyEl.innerHTML = `
      <h2 id="world-panel-title"><span${story ? ' class="is-story-title"' : ''}>${title}</span></h2>
      <p class="world-meta">${esc(world.place)}</p>
      ${art ? `<figure class="world-art${storyArt ? ' is-story-art' : ''}${aspect.art?.mark ? ' is-mark' : ''}${aspect.art?.tile ? ' is-tile' : ''}">${storyArt ? `<a href="${esc(story)}" aria-label="Read more about ${esc(aspect.title)}">${art}</a>` : art}</figure>` : ''}
      <p class="world-line">${esc(aspect.line)}</p>
      ${points.length ? `<ul>${points.map((point) => `<li>${esc(point)}</li>`).join('')}</ul>` : ''}
      ${aspect.links.length ? `<p class="world-links">${aspect.links.map((link) => `<a href="${esc(link.href)}"${ext(link.href) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${esc(link.label)}</a>`).join('')}</p>` : ''}`;
    // Stagger the panel's lines in; stepping slides them in from the side you stepped toward.
    panelBodyEl.dataset.dir = dir > 0 ? 'next' : dir < 0 ? 'prev' : '';
    [...panelBodyEl.children].forEach((child, i) => (child as HTMLElement).style.setProperty('--i', String(i)));
    window.clearTimeout(panelHideTimer);
    panelEl.classList.remove('is-leaving');
    panelEl.hidden = false;
    panelEl.setAttribute('aria-labelledby', 'world-panel-title');
    for (const [id, button] of tabs) {
      if (id === world.id) {
        button.setAttribute('aria-current', 'true');
        // Keep the open world's tab in view on a rail that scrolls sideways.
        if (railEl.scrollWidth > railEl.clientWidth + 2) {
          const left = button.offsetLeft - (railEl.clientWidth - button.offsetWidth) / 2;
          railEl.scrollTo({ left: Math.max(0, left), behavior: reduced ? 'auto' : 'smooth' });
        }
      } else button.removeAttribute('aria-current');
    }
    say(`${aspect.title}. ${aspect.line}`);
    panelBodyEl.scrollTop = 0;
    if (reading) panelBodyEl.focus({ preventScroll: true });
  }

  function focus(id: string, aspectId?: string, push = true, swingFrom?: number, dir = 0) {
    const floater = floaters.find((item) => item.id === id);
    if (!floater) return;
    learned();
    keepPeek();
    if (!focusId) {
      // Opening from the galaxy: worlds that end up off the carousel shrink and
      // fade where they are, instead of streaking across the screen to their slots.
      parked.clear();
      for (const item of floaters) if (item.id !== id) parked.add(item.id);
      const opener = document.activeElement;
      returnFocus = opener instanceof HTMLElement && opener !== document.body ? opener : labels.get(id) ?? null;
    }
    if (focusId !== id && !reduced) {
      // Turn in from the side it was sitting on, or from the swipe that called it here.
      swings.set(id, { at: performance.now(), from: swingFrom ?? (floater.home.x < 0 ? -0.95 : 0.95) });
    }
    focusId = id;
    preview(null);
    root.classList.add('is-in');
    intro?.toggleAttribute('inert', true);
    hint?.toggleAttribute('inert', true);
    panelEl.inert = false;
    wake(swingMs + 200);
    targetYaw = 0;
    targetPitch = 0;
    const index = Math.max(
      0,
      floater.world.aspects.findIndex((aspect) => aspect.id === (aspectId ?? floater.world.aspects[0]?.id)),
    );
    renderPanel(floater.world, index, dir);
    applyDim();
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
    root.classList.remove('is-in', 'is-deep');
    intro?.toggleAttribute('inert', false);
    hint?.toggleAttribute('inert', false);
    panelEl.inert = true;
    if (!deskMode) layoutHomes(root.clientWidth, root.clientHeight);
    if (yearFilter !== null && !visibleBox(yearsEl)) setYear(null);
    keepoutAt = 0;
    applyDim();
    railEl.querySelectorAll('[aria-current]').forEach((el) => el.removeAttribute('aria-current'));
    if (push && location.hash) history.pushState({ float: null }, '', location.pathname + location.search);
    // The originating label can still be hidden until the next rendered frame.
    if (returnFocus?.isConnected) {
      returnFocus.hidden = false;
      returnFocus.focus({ preventScroll: true });
    }
    returnFocus = null;
    if (wasFocused) say('The galaxy.');
  }

  root.addEventListener('click', (e) => {
    if (suppressClick || dragged) {
      e.preventDefault();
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
    return width > 800 && width >= height && height > 520 && height <= 760;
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

  // Match the bottom sheet breakpoint. A short landscape phone uses a side panel.
  function sheetMode() {
    return root.clientWidth <= 800 && !phoneLandscape(root.clientWidth, root.clientHeight);
  }

  function inspectDist() {
    // Opening a world pushes the camera in: a little on a desktop, more on a
    // phone, where one object fills the strip above the sheet.
    return sheetMode() ? 7.4 : idleDist() * 0.88;
  }

  function panelFrac() {
    if (sheetMode()) return 0;
    if (phoneLandscape(root.clientWidth, root.clientHeight)) return Math.max(300 / root.clientWidth, 0.52);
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
    // As on the homepage: the same area for every object, whatever its shape.
    const side = Math.sqrt(maxW * maxH) * (sheet ? 0.76 : 0.68);
    return Math.min(maxW / size.wide, maxH / size.tall, side / Math.sqrt(size.wide * size.tall));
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

  // The "scroll or drag to spin" hint has done its job once the visitor has
  // spun the galaxy or opened a world; it fades and stops being a keep-out.
  function learned() {
    root.classList.add('has-spun');
  }

  // `dx` is finger travel in pixels, rightward positive — the same sign as a drag.
  function spinByFinger(dx: number, dt: number) {
    learned();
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
    if (paused) {
      spinByFinger(-dy, 16);
      return;
    }
    learned();
    wake(1400);
    wheelUntil = performance.now() + 900;
    const push = Math.max(-0.0009, Math.min(0.0009, -dy * wheelSpinRate));
    orbitVel = Math.max(-0.004, Math.min(0.004, orbitVel + push));
    if (Math.abs(orbitVel) > orbitIdle) orbitDir = Math.sign(orbitVel);
  }

  function fromGalaxy(target: EventTarget | null) {
    if (!(target instanceof Element)) return false;
    if (target.closest('[data-world-panel], [data-world-rail], [data-motion], [data-find], a, input, textarea, select')) return false;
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
    learned();
    preview(null);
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
      const thrown = performance.now() - drag.at < 90 && !paused ? drag.vel : 0;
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

  // The canvas, floating names and dock are three ways to point to one world.
  function preview(id: string | null) {
    if (id === hoverId) return;
    if (hoverId) {
      tabs.get(hoverId)?.classList.remove('is-hover');
      labels.get(hoverId)?.classList.remove('is-hover');
    }
    hoverId = id;
    hint?.classList.toggle('has-preview', Boolean(id));
    if (id) {
      tabs.get(id)?.classList.add('is-hover');
      labels.get(id)?.classList.add('is-hover');
      const world = worlds.find((world) => world.id === id);
      if (peekInfo && world) {
        const titles = world.aspects.map((item) => item.title);
        const summary = titles.length === 1 ? world.summary : titles.slice(0, 2).join(' · ');
        peekInfo.style.setProperty('--world-color', world.accent);
        peekInfo.querySelector('strong')!.textContent = `${world.name} · ${world.when}`;
        peekInfo.querySelector('p')!.textContent = summary + (titles.length > 2 ? ` +${titles.length - 2}` : '');
      }
    }
    wake(500);
  }

  let lastHoverAt = 0;
  view.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || (drag && drag.moved >= 5)) return;
    const now = performance.now();
    if (now - lastHoverAt < 32) return;
    lastHoverAt = now;
    if (focusId) {
      view.style.cursor = 'pointer';
      preview(null);
      return;
    }
    const floater = pick(e.clientX, e.clientY);
    preview(floater?.id ?? null);
    view.style.cursor = floater ? 'pointer' : onPhone() || !deskMode ? 'default' : 'grab';
  }, { signal });

  view.addEventListener('pointerleave', () => {
    if (drag) return;
    preview(null);
    view.style.cursor = '';
  }, { signal });

  for (const [id, button] of [...labels, ...tabs]) {
    button.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'touch' && !focusId && !drag) preview(id);
    }, { signal });
    button.addEventListener('focus', () => {
      if (!focusId && button.matches(':focus-visible')) preview(id);
    }, { signal });
    const clear = () => {
      if (hoverId === id) preview(null);
    };
    button.addEventListener('pointerleave', clear, { signal });
    button.addEventListener('blur', clear, { signal });
  }

  addEventListener('keydown', (e) => {
    if (finder.open || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    const target = e.target as Element | null;
    const typing = Boolean(target?.closest('input, textarea, select, [contenteditable="true"]'));
    if (e.key === 'Escape' && focusId && !typing) return unfocus();
    if (e.key === 'Escape' && yearFilter !== null) return setYear(null);
    if (typing) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    if (target instanceof HTMLButtonElement && target.dataset.go && (!focusId || railEl.contains(target))) {
      const buttons = railEl.contains(target)
        ? [...tabs.values()]
        : deskMode ? [...labels.values()] : phoneOrder.map((id) => labels.get(id)!);
      const next = buttons[(buttons.indexOf(target) + dir + buttons.length) % buttons.length];
      e.preventDefault();
      next?.focus();
      if (!focusId && next?.dataset.go) preview(next.dataset.go);
      return;
    }
    if (!focusId) {
      // Nothing open: the arrows turn the orbit.
      if (!deskMode || target?.closest('a, button')) return;
      e.preventDefault();
      learned();
      orbitDir = dir;
      orbitVel = paused ? 0 : orbitDir * 0.0016;
      if (paused) orbit += orbitDir * (Math.PI / 4);
      return;
    }
    // A world is open: the arrows step through the cards, like a swipe.
    e.preventDefault();
    step(dir);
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
  // they get a 5-column grid in the band under the compact header instead.
  const gridOrder = ['work', 'tutoring', 'contract', 'localhost', 'projects', 'hait', 'phonecoding', 'study', 'd22soso', 'play'];
  const phoneOrder = [...gridOrder.filter((id) => labels.has(id)), ...[...labels.keys()].filter((id) => !gridOrder.includes(id))];
  const heightOf = (floater: Floater) => Math.max(0.2, floater.crownLocal - floater.footLocal);
  /** One rule for every object, so a phone and a desk carry the same weight: equal
   *  area on screen, inside a width and a height none may pass. Work leads, a size up. */
  function homeSize(floater: Floater, maxW: number, maxH: number) {
    const wide = Math.max(0.2, floater.halfWLocal * 2);
    const tall = heightOf(floater);
    const side = maxH * (floater.id === 'work' ? 1.3 : 1.05);
    return Math.min(maxW / wide, maxH / tall, side / Math.sqrt(wide * tall));
  }
  function layoutHomes(width: number, height: number) {
    const land = phoneLandscape(width, height);
    const short = shortDesk(width, height);
    deskMode = !land && !short && width > 800 && width > height;
    root.classList.toggle('is-orbit', deskMode);
    if (!focusId && yearFilter !== null && !visibleBox(yearsEl)) setYear(null);
    // The orbit places and sizes its own worlds, in layoutOrbit and placeOrbit.
    if (deskMode) return;
    // Spread the last four across two rows rather than leaving one isolated.
    const cols = land || short ? 5 : 3;
    const rootTop = root.getBoundingClientRect().top;
    const introBottom = intro ? intro.getBoundingClientRect().bottom - rootTop : height * 0.34;
    // The grid stops at whichever piece of bottom chrome sits highest.
    let floor = height - 24;
    for (const sel of ['.world-rail', '.world-years', '.world-intro-hint']) {
      const box = visibleBox(root.querySelector<HTMLElement>(sel));
      if (box) floor = Math.min(floor, box.top - rootTop);
    }
    const top = introBottom + Math.min(22, (floor - introBottom) * 0.04);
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
    const gap = Math.min(10, rowH * 0.08);
    // Wide windows keep the grid to a readable measure instead of spreading it edge to edge.
    const gridW = Math.min(width, 1240);
    const gridLeft = (width - gridW) / 2;
    phoneOrder.forEach((id, i) => {
      const floater = floaters.find((item) => item.id === id);
      if (!floater) return;
      const pairStart = phoneOrder.length - 4;
      const pair = cols === 3 && pairStart >= 0 && pairStart % 3 === 0 && i >= pairStart;
      const row = pair ? rows - 2 + Math.floor((i - pairStart) / 2) : Math.floor(i / cols);
      const inRow = pair ? 2 : Math.min(cols, phoneOrder.length - row * cols);
      const col = pair ? (i - pairStart) % 2 : i % cols;
      const px = gridLeft + gridW * ((col + 0.5 + (cols - inRow) / 2) / cols);
      const cellTop = top + rowH * row;
      const label = labels.get(id)!;
      label.style.setProperty('--grid-x', `${px}px`);
      label.style.setProperty('--grid-y', `${cellTop}px`);
      label.style.setProperty('--grid-w', `${gridW / cols}px`);
      label.style.setProperty('--grid-h', `${rowH}px`);
      // Align the names and centre each object in the space below its name.
      const tall = heightOf(floater);
      const fitH = Math.max(16, rowH - room - 1.5 * gap) * unit;
      const fitW = (gridW / cols) * 0.8 * unit;
      floater.homeScale = homeSize(floater, fitW, Math.min(fitH, 150 * unit));
      const objPx = (tall * floater.homeScale) / unit;
      // A little above centre, so an object reads with the name over it, not the one below.
      const crownPx = cellTop + room + (rowH - room - objPx) * 0.4;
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
  // Trace the same two ellipses as the objects, behind them in the scene.
  const tracks = [1, 0.8].map((radius) => {
    const curve = new THREE.EllipseCurve(0, 0, radius, 1, 0, 2 * Math.PI, false, 0);
    const geometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(180));
    const line = new THREE.LineLoop(geometry, new THREE.LineBasicMaterial({
      transparent: true, depthWrite: false, opacity: 0,
    }));
    scene.add(line);
    return line;
  });
  function layoutOrbit() {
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
    const bottomMid = introBottom + bottomBand * 0.53;
    let widest = 0;
    for (const floater of floaters) {
      // Far at the top of the turn, near at the bottom: perspective shrinks and grows them.
      const far = orbitDist / (orbitDist + floater.ringZ);
      const near = orbitDist / (orbitDist - floater.ringZ);
      // Narrow windows cap the height too, or the ring crowds the intro's buttons at its corners.
      const capH = Math.min((topBand * 0.72) / far, (bottomBand * 0.68) / near, width * 0.064, 160);
      const capW = Math.min(300, width * 0.16) / near;
      floater.homeScale = homeSize(floater, capW * unit, capH * unit);
      floater.label = [0, floater.crownLocal * floater.homeScale + 0.08];
      widest = Math.max(widest, (floater.halfWLocal * floater.homeScale) / unit);
    }
    // The widest world still clears the window edge at the side of the turn.
    const rx = Math.max(220, Math.min(width * 0.385, width / 2 - widest - 28));
    orbitGeo = { cx: width / 2, cy: (topMid + bottomMid) / 2, rx, ry: (bottomMid - topMid) / 2, unit };
    // Offset behind the farthest models and compensate for perspective.
    const trackUnit = unit * (orbitDist + 3) / orbitDist;
    for (const track of tracks) {
      track.position.set(0, (height / 2 - orbitGeo.cy) * trackUnit, -3);
      track.scale.set(rx * trackUnit, orbitGeo.ry * trackUnit, 1);
    }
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
      ...root.querySelectorAll<HTMLElement>('.world-rail, .world-years, .world-intro-hint > *'),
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
    if (starMat) starMat.uniforms.uRatio.value = ratio;
    layoutHomes(width, height);
    placePlanet(width, height);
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
    if (!focusId && !deskMode) {
      // Each grid cell is a single, stationary hit target, including the gaps
      // in a model. No raycasting or label collision search needed here.
      for (const [id, button] of labels) {
        const k = arrive(now, enterAt.get(id) ?? 0);
        button.hidden = false;
        button.style.opacity = k < 1 ? String(Math.max(0, (k - 0.45) / 0.55)) : '';
        button.style.transform = '';
      }
      return;
    }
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
      const at = floater.group.position;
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
        // Two names on top of each other can't be read at all, so that costs
        // far more than a name resting on the edge of another object.
        for (const other of placed) sum += overlapArea(rect, other) * 30;
        for (const [id, item] of boxes) if (id !== floater.id) sum += overlapArea(rect, item.rect) * (id === focusId ? 80 : 3);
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
      // Still stacked on a name placed earlier (the front of the ring is the
      // most crowded): slide this one clear, above or below, whichever is nearer.
      for (let pass = 0; pass < 3; pass += 1) {
        const other = placed.find((r) => overlapArea(rect, r) > 16);
        if (!other) break;
        const up = other.top - 4;
        const down = other.bottom + 4 + h;
        const upOk = up - h >= minTop && !keepouts.some((keep) => overlapArea(new DOMRect(x - w / 2, up - h, w, h), keep) > 0);
        const downOk = down <= maxBottom && !keepouts.some((keep) => overlapArea(new DOMRect(x - w / 2, down - h, w, h), keep) > 0);
        if (!upOk && !downOk) break;
        y = upOk && (!downOk || y - up <= down - y) ? up : down;
        rect = new DOMRect(x - w / 2, y - h, w, h);
      }
      placed.push(rect);
      button.style.opacity = k < 1 ? String(Math.max(0, (k - 0.45) / 0.55)) : '';
      button.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      button.classList.toggle('is-on', focusId === floater.id);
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
    if (!paused) sceneTime += dtk / 60;
    const t = sceneTime;
    if (!focusId && !paused && deskMode) {
      targetYaw = Math.sin(t * 0.07) * 0.16 + lean.x * 0.075;
      targetPitch = Math.sin(t * 0.05) * 0.05 + lean.y * 0.045;
    } else {
      targetYaw = 0;
      targetPitch = 0;
    }
    const introK = skipEnter || focusId ? 1 : arrive(now, 0);
    for (const track of tracks) {
      track.visible = deskMode && !focusId;
      track.material.color.setHex(isLight ? 0x344464 : 0xb4c8ff);
      track.material.opacity = introK * (isLight ? 0.18 : 0.14);
    }
    const gesturing = gestureFrames > 0;
    if (gestureFrames > 0) gestureFrames -= 1;
    if (deskMode) {
      const driving = (drag && drag.moved >= 5) || gesturing;
      if (!driving) {
        const settled = skipEnter || now - born > 2200;
        const wheeling = now < wheelUntil;
        const idle = !focusId && (!hoverId || wheeling) && !paused && settled ? orbitIdle * orbitDir : 0;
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
      const want = isLight ? 0 : (focusId ? 0.02 : 0.05) * introK;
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
    const sway = deskMode && !focusId && !paused && !(drag && drag.moved >= 5) ? 1 : 0;
    camera.position.x += (lean.x * 0.32 * sway - camera.position.x) * ease(0.05);
    camera.position.y += (-lean.y * 0.2 * sway - camera.position.y) * ease(0.05);
    // The sky flies in on arrival and rushes past a little when a world opens.
    const skyZ = focusId ? 2.6 : -(1 - introK) * 9;
    sky.position.z += (skyZ - sky.position.z) * ease(0.05);
    if (!reduced) sky.rotation.z = Math.sin(t * 0.021) * 0.05;
    bakeNext();
    for (const { strip, done } of bakes) {
      if (strip === bakeStrips) done.value += (1 - done.value) * ease(0.05);
    }
    // Nearer than the stars, so it shifts more slowly than they sweep by.
    planet.position.set(
      planetHome.x + yaw * 2.4 + (focusId ? -0.6 : 0),
      planetHome.y - pitch * 2 - (1 - introK) * 1.6,
      planetZ,
    );
    planetMat.uniforms.uSpin.value = 3.6 - t * 0.006;
    const planetLevel = planetMap.done.value * introK;
    planetMat.uniforms.uLevel.value += (planetLevel - planetMat.uniforms.uLevel.value) * ease(0.1);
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
              mat.transparent = base < 0.99;
              mat.depthWrite = true;
            }
          }
        }
        floater.fade += (fadeTarget(floater) - floater.fade) * ease(0.12);
        if (floater.fade < 0.004) floater.fade = 0;
        else if (floater.fade > 0.996) floater.fade = 1;
        applyFade(floater);
        // The back of the ring (the top of the ellipse) sinks a little into the
        // sky, so it reads as an orbit you look into, not a flat ring of items.
        const far = deskMode && !focusId && !reduced ? Math.max(0, Math.sin(floater.slot + orbit)) : 0;
        const dimTo = hovering ? 0 : isYearOff(floater) ? DIM_OFF : far * FAR_DIM + (hoverId ? 0.16 : 0);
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
        const drift = reduced || inspecting ? 0 : focusId || !deskMode ? 0.08 : hovering ? 0.35 : 1;
        const fx = Math.sin(t * 0.4 + floater.phase) * 0.16 * drift;
        const fy = Math.cos(t * 0.33 + floater.phase * 1.3) * 0.13 * drift;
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
      } else if (hovering && !reduced) wantScale = floater.homeScale * 1.06;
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
      if (inspecting) {
        floater.group.rotation.y = restY + Math.sin(t * 0.45) * 0.07 + swing;
        floater.group.rotation.z = restZ;
      } else {
        floater.group.rotation.y = restY + Math.sin(t * 0.25 + floater.phase) * 0.08 * drift + (1 - k) * 0.4 + swing;
        floater.group.rotation.z = restZ + Math.sin(t * 0.2 + floater.phase) * 0.03 * drift;
      }
      if (floater.halo) {
        const off = yearFilter !== null && !activeIn(floater.world.when, yearFilter);
        const level = inspecting ? 0.35 : focusId ? 0.2 * floater.fade : hovering ? 0.5 : off ? 0.02 : 0.07;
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
      if (lid) lid.rotation.x = LID_OPEN + Math.sin(t * 0.5 + floater.phase) * 0.04 * drift;
      const run = floater.group.userData.animate as Animate | undefined;
      if (run && !paused && floater.group.visible) run(t, Math.min(0.1, dtk / 60), hovering || inspecting);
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
    if (starMat) starMat.uniforms.uRatio.value = ratio;
  }
  function tick(now: number) {
    if (!running || document.hidden || finder.open) return;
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
    for (const { target } of bakes) target.dispose();
    for (const tex of texCache.values()) tex.dispose();
    texCache.clear();
    renderer.dispose();
  };
  addEventListener('beforeunload', teardown, { once: true });
}
