/**
 * The sky behind the inner pages. It paints once per size or theme change:
 * the Milky Way and the horizon in WebGL, the stars in 2D, both at full
 * resolution. Then the GPU context is dropped, and scrolling only slides the
 * finished layers in CSS. Nothing runs while you read.
 */
import { GALAXY, dot, galaxyFrame, planetShader, seeded, starField, type Vec3 } from './sky-shaders';

const VERT = `attribute vec2 aPos; varying vec2 vUv; void main(){ vUv = aPos * .5 + .5; gl_Position = vec4(aPos, 0., 1.); }`;

const DEEP = /* glsl */ `
${GALAXY}
uniform vec2 uTan;
uniform float uDay;
uniform float uLevel;
varying vec2 vUv;
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * uTan;
  vec3 c = milkyWay(normalize(vec3(p, -1.0))) * uLevel;
  // Roll the highlights off, so body text always clears the band behind it.
  float lum = dot(c, vec3(0.3, 0.5, 0.2));
  c *= 0.13 * (1.0 - exp(-lum / 0.13)) / max(lum, 1e-4);
  c = min(c, 0.2);
  float dither = (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0;
  vec4 night = vec4(c + dither, max(c.r, max(c.g, c.b)));
  // A printed star chart: the band is a pale blue wash on paper.
  float wash = 0.15 * (1.0 - exp(-lum * 8.0));
  gl_FragColor = mix(night, vec4(vec3(0.54, 0.67, 0.92) * wash, wash) + dither, uDay);
}
`;

const GROUND = planetShader(false).replace('varying vec2 vDisc;', 'uniform vec4 uView; varying vec2 vUv;\n#define vDisc (uView.xy + vUv * uView.zw)');

type Uniforms = Record<string, number | number[]>;

function painter() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
  if (!gl) return null;
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const build = (frag: string) => {
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'sky shader');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    return program;
  };
  return {
    /** Draws a full-frame shader and copies the result into a page canvas. */
    paint(target: HTMLCanvasElement, width: number, height: number, frag: string, uniforms: Uniforms) {
      canvas.width = target.width = Math.max(1, Math.round(width));
      canvas.height = target.height = Math.max(1, Math.round(height));
      const program = build(frag);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);
      const at = gl.getAttribLocation(program, 'aPos');
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
      for (const [name, value] of Object.entries(uniforms)) {
        const loc = gl.getUniformLocation(program, name);
        if (typeof value === 'number') gl.uniform1f(loc, value);
        else if (value.length === 2) gl.uniform2fv(loc, value);
        else if (value.length === 3) gl.uniform3fv(loc, value);
        else if (value.length === 4) gl.uniform4fv(loc, value);
        else gl.uniformMatrix3fv(loc, false, value);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      target.getContext('2d')?.drawImage(canvas, 0, 0);
    },
    free: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
}

/** One picture, one short-lived GPU context. Without WebGL the stars still draw. */
function paintOnce(...args: Parameters<NonNullable<ReturnType<typeof painter>>['paint']>) {
  const gl = painter();
  if (!gl) return;
  try {
    gl.paint(...args);
  } catch (err) {
    console.warn(err);
  }
  gl.free();
}

const idle = (run: () => void) => {
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 400 });
  else setTimeout(run, 30);
};

export function mountSky(root: HTMLElement, ground: HTMLElement | null) {
  const deep = root.querySelector<HTMLCanvasElement>('[data-sky-deep]')!;
  const near = root.querySelector<HTMLCanvasElement>('[data-sky-stars]')!;
  const earth = ground?.querySelector('canvas') ?? null;

  // Each page faces its own way, always the same way.
  const path = location.pathname;
  let seed = 7;
  for (let i = 0; i < path.length; i++) seed = Math.imul(seed ^ path.charCodeAt(i), 16777619) >>> 0;
  const turn = seeded(seed);
  const side = turn() < 0.5 ? -1 : 1;
  const frame = galaxyFrame(side * (0.35 + turn() * 0.4), 0.12 + turn() * 0.22, side * (0.5 + turn() * 0.35));
  const spin = turn() * 6.28;

  const isDay = () => (document.documentElement.dataset.theme === 'light' ? 1 : 0);
  const pixels = () => Math.min(devicePixelRatio || 1, 2);

  // The horizon waits until the reader is a screen or so away from it.
  let groundNear = false;
  const paintGround = () => {
    if (!earth || !ground || !groundNear) return;
    const w = ground.clientWidth;
    const h = ground.clientHeight;
    if (!w || !h) return;
    // Low over the limb: the disc is far wider than the page.
    const radius = Math.max(w * 0.95, 620);
    const peak = h * 0.62;
    const scale = Math.min(pixels(), 1.5);
    paintOnce(earth, w * scale, h * scale, GROUND, {
      uView: [(-w * 0.6) / radius, (radius - peak) / radius, w / radius, h / radius],
      uSun: norm3([0.3, 0.34, -0.9]),
      uSpin: spin,
      uTilt: 0.4,
      uPixel: 0.75 / (radius * scale),
      uGlow: (h - peak) / radius,
      uLevel: 1,
      uDay: isDay(),
      // Not the body's colour: that is still fading when the theme has just changed.
      uSky: rgbOf(getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()),
    });
    ground.classList.add('is-painted');
  };

  const paintSky = () => {
    const width = deep.clientWidth;
    const height = deep.clientHeight;
    if (!width || !height) return;
    const day = isDay();
    const ratio = pixels();
    const tanY = Math.tan(0.46);
    const tanX = (tanY * width) / height;
    paintOnce(deep, width, height, DEEP, { uGalaxy: frame.flat(), uTan: [tanX, tanY], uDay: day, uLevel: 0.62 });

    near.width = Math.round(near.clientWidth * ratio);
    near.height = Math.round(near.clientHeight * ratio);
    const ctx = near.getContext('2d');
    if (!ctx) return;
    const spanX = Math.atan(tanX) * 1.04;
    const spanY = Math.atan(tanY * Math.hypot(1, tanX * 0.5)) * 1.04;
    const count = Math.round(Math.min(2600, (width * height) / 620));
    const cx = near.width / 2;
    const cy = near.height / 2;
    const px = cx / tanX;
    const py = cy / tanY;
    // Behind the words a bright star reads as stray punctuation, so the glow keeps to the margins.
    const text = document.querySelector('main.wrap, main .wrap');
    const column = ((text?.clientWidth ?? width) / 2 + 12) * ratio;
    for (const { dir, flux, rgb } of starField(count, spanX, spanY, frame, seeded(seed + 1))) {
      const x = cx + (dir[0] / -dir[2]) * px;
      const y = cy - (dir[1] / -dir[2]) * py;
      // Faint stars fade; bright ones grow. No twinkle: there is no air up here.
      const radius = Math.min(1.5, 0.42 + flux ** 0.5 * 0.13) * ratio;
      const hushed = Math.abs(x - cx) < column;
      const alpha = Math.min(day ? (hushed ? 0.22 : 0.36) : hushed ? 0.34 : 0.92, (day ? 0.09 : 0.15) * flux ** 0.62);
      const [r, g, b] = day ? [0.16, 0.24, 0.38] : rgb;
      const tone = `${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)}`;
      if (flux > 14 && !day && !hushed) {
        const halo = ctx.createRadialGradient(x, y, 0, x, y, radius * 6);
        halo.addColorStop(0, `rgba(${tone},0.34)`);
        halo.addColorStop(0.35, `rgba(${tone},0.07)`);
        halo.addColorStop(1, `rgba(${tone},0)`);
        ctx.fillStyle = halo;
        ctx.fillRect(x - radius * 6, y - radius * 6, radius * 12, radius * 12);
      }
      ctx.fillStyle = `rgba(${tone},${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, 6.2832);
      ctx.fill();
    }
    root.classList.add('is-painted');
  };
  const paint = () => {
    paintSky();
    idle(paintGround);
  };

  let queued = 0;
  let painted = { width: 0, height: 0 };
  const measure = () => ({ width: deep.clientWidth, height: deep.clientHeight });
  const repaint = () => {
    window.clearTimeout(queued);
    queued = window.setTimeout(() => {
      // Phone toolbars change the height as you scroll; that is not a new sky.
      const size = measure();
      if (size.width === painted.width && Math.abs(size.height - painted.height) < 160) return;
      painted = size;
      paint();
    }, 180);
  };
  idle(() => {
    painted = measure();
    paintSky();
  });
  if (ground) {
    const watch = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      watch.disconnect();
      groundNear = true;
      idle(paintGround);
    }, { rootMargin: '120% 0px' });
    watch.observe(ground);
  }
  addEventListener('resize', repaint, { passive: true });
  document.documentElement.addEventListener('themechange', () => requestAnimationFrame(paint));
}

const norm3 = (v: Vec3): Vec3 => {
  const l = Math.sqrt(dot(v, v));
  return [v[0] / l, v[1] / l, v[2] / l];
};
/** Any CSS colour as 0–1 RGB. A canvas hands solid colours back as #rrggbb. */
const rgbOf = (css: string) => {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return [0, 0, 0];
  ctx.fillStyle = css;
  return [1, 3, 5].map((at) => parseInt(String(ctx.fillStyle).slice(at, at + 2), 16) / 255);
};
