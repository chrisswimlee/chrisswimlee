/**
 * One sky for the whole site. The homepage galaxy (three.js) and the inner
 * pages (sky.ts, plain WebGL) read the same shaders and star catalogue, so
 * every page looks out at the same place from a different angle.
 *
 * Everything is procedural: no image downloads. The expensive noise is drawn
 * once into a texture or canvas, never per frame.
 */

export type Vec3 = [number, number, number];

const NOISE = /* glsl */ `
precision highp float;
#define TAU 6.2831853
float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 6; i++) {
    s += a * noise(p);
    p = p * 2.03 + vec3(11.3, 4.7, 7.1);
    a *= 0.5;
  }
  return s;
}
vec3 warp(vec3 p) {
  return vec3(fbm(p + 3.1), fbm(p + 17.4), fbm(p + 29.8)) - 0.5;
}
`;

/**
 * The Milky Way. `d` is a view direction; the columns of `uGalaxy` are the
 * direction of the core, the galactic north, and the direction along the band.
 */
export const GALAXY = /* glsl */ `
${NOISE}
uniform mat3 uGalaxy;
vec3 milkyWay(vec3 d) {
  vec3 g = d * uGalaxy;
  vec3 w = warp(g * 2.4);
  float lat = g.y + w.x * 0.15;
  float core = smoothstep(0.25, 1.0, g.x);
  float width = mix(0.085, 0.19, core);
  float band = exp(-lat * lat / (width * width));
  float haze = exp(-lat * lat / (width * width * 7.0));
  float cloud = fbm(g * 6.5 + w * 1.8);
  cloud = pow(cloud, 2.6) * 1.35;
  // Dust lies along the plane, splits the band down its middle and frays outward.
  float lane = fbm(g * vec3(5.0, 11.0, 5.0) + w * 3.2 + 7.0);
  float rift = smoothstep(0.40, 0.60, lane) * exp(-lat * lat / (width * width * 0.42));
  float wisps = smoothstep(0.50, 0.72, fbm(g * 9.0 + w * 4.0 + 40.0)) * band;
  // Old gold stars around the core, young blue ones out along the arms.
  float gold = smoothstep(0.84, 1.0, g.x + w.y * 0.16);
  vec3 tint = mix(vec3(0.36, 0.54, 1.0), vec3(1.0, 0.83, 0.62), gold);
  vec3 c = tint * (band * (0.05 + 2.6 * cloud) * mix(0.50, 1.0, gold) + haze * 0.035);
  // Dust takes the blue light first, so its edges go brown.
  c *= 1.0 - clamp(rift + wisps * 0.45, 0.0, 1.0) * vec3(0.80, 0.88, 0.94);
  // A few glowing hydrogen clouds along the plane.
  float knot = smoothstep(0.60, 0.80, fbm(g * 7.5 + 21.0)) * band * (1.0 - rift);
  c += vec3(0.85, 0.24, 0.34) * knot * 0.42;
  // Unresolved stars: fine grain that follows the light.
  float grain = noise(g * 330.0) * noise(g * 190.0 + 5.0);
  c *= 0.72 + 1.1 * grain;
  return c;
}
`;

/** The planet's surface at a point on the unit sphere: land relief, city light, cloud. */
const SURFACE = /* glsl */ `
float lamps(vec3 p, float keep, float tight) {
  vec3 i = floor(p), f = fract(p) - 0.5;
  vec3 o = vec3(hash(i), hash(i + 7.1), hash(i + 13.7)) - 0.5;
  float d = length(f - o * 0.55);
  return step(1.0 - keep, hash(i + 3.3)) * exp(-d * d * tight) * (0.35 + 0.65 * hash(i + 23.0));
}
vec3 surface(vec3 n, float fine) {
  vec3 w = warp(n * 1.6 + 2.0);
  float h = fbm(n * 1.9 + w * 1.5 + 4.0);
  float land = smoothstep(0.485, 0.505, h);
  float relief = fbm(n * 9.0 + w * 2.0);
  float coast = exp(-max(h - 0.495, 0.0) * 22.0);
  // People gather in regions and along coasts, then in towns, then along roads.
  float region = smoothstep(0.40, 0.66, fbm(n * 5.0 + 31.0));
  float people = land * region * (0.25 + 0.9 * coast);
  float road = pow(1.0 - abs(2.0 * noise(n * 26.0 + w * 9.0) - 1.0), 16.0)
    + pow(1.0 - abs(2.0 * noise(n * 41.0 + 9.0 + w * 7.0) - 1.0), 18.0);
  float city = people * (
    lamps(n * 24.0, 0.32, 26.0) * 0.9
    + lamps(n * 58.0 + 3.0, 0.42, 20.0) * 0.9
    + lamps(n * 125.0 + 8.0, 0.55, 14.0) * 0.8
    + lamps(n * fine, 0.5, 12.0) * 0.5
    + road * 0.30 * noise(n * 90.0)
  );
  float cloud = smoothstep(0.46, 0.78, fbm(n * vec3(2.6, 4.6, 2.6) + warp(n * 3.0 + 50.0) * 2.4 + 12.0));
  return vec3(land * (0.35 + 0.65 * relief), city, cloud);
}
`;

/** Bakes the surface to a longitude/latitude map, so a turning planet costs one texture read. */
export const SURFACE_MAP = /* glsl */ `
${NOISE}
${SURFACE}
varying vec2 vUv;
void main() {
  float lon = (vUv.x - 0.5) * TAU, lat = (vUv.y - 0.5) * TAU * 0.5;
  vec3 n = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
  gl_FragColor = vec4(surface(n, 160.0), 1.0);
}
`;

/**
 * A planet seen from its night side: city lights, a thin sunlit crescent, and
 * the blue line of the atmosphere. Drawn on a flat quad where |vDisc| = 1 is
 * the limb. Output is premultiplied: solid body, light-only glow.
 */
export const planetShader = (mapped: boolean) => /* glsl */ `
${NOISE}
${mapped ? 'uniform sampler2D uMap;' : SURFACE}
uniform vec3 uSun;
uniform float uSpin;
uniform float uTilt;
uniform float uPixel;
uniform float uGlow;
uniform float uLevel;
uniform float uDay;
uniform vec3 uSky;
varying vec2 vDisc;
void main() {
  float r = length(vDisc);
  float body = smoothstep(uPixel, -uPixel, r - 1.0);
  vec3 n = vec3(vDisc, sqrt(max(0.0, 1.0 - r * r)));
  float ct = cos(uTilt), st = sin(uTilt);
  vec3 m = vec3(ct * n.x + st * n.y, ct * n.y - st * n.x, n.z);
  float cs = cos(uSpin), ss = sin(uSpin);
  m = vec3(cs * m.x + ss * m.z, m.y, cs * m.z - ss * m.x);
  ${mapped
    ? 'vec3 s = texture2D(uMap, vec2(atan(m.x, m.z) / TAU + 0.5, asin(clamp(m.y, -1.0, 1.0)) / (TAU * 0.5) + 0.5)).rgb;'
    : 'vec3 s = surface(m, 210.0);'}
  float sun = dot(n, uSun);
  float day = smoothstep(-0.06, 0.30, sun);
  float land = smoothstep(0.02, 0.30, s.r);
  vec3 ground = mix(vec3(0.015, 0.055, 0.15), mix(vec3(0.07, 0.10, 0.06), vec3(0.24, 0.19, 0.12), s.r), land);
  ground = mix(ground, vec3(0.86, 0.91, 1.0), s.b * 0.82);
  // Squared by hand: pow() of a negative number is undefined, and most of the night side is negative.
  float q = (sun - 0.03) / 0.10;
  float dusk = exp(-q * q);
  vec3 lit = ground * day * 1.1 + vec3(1.0, 0.52, 0.22) * dusk * (0.05 + s.b * 0.20);
  // Night: ocean and cloud barely lift off black; the cities do the work.
  vec3 night = vec3(0.010, 0.016, 0.034) + vec3(0.020, 0.028, 0.048) * s.b + vec3(0.008, 0.010, 0.014) * land;
  float lamp = s.g * (1.0 - 0.75 * s.b);
  night += (vec3(1.0, 0.66, 0.30) * lamp + vec3(1.0, 0.90, 0.72) * lamp * lamp * 0.9) * 1.25;
  vec3 c = lit + night * (1.0 - day);
  // Air: thicker toward the limb, lit past the terminator.
  float air = pow(1.0 - n.z, 2.6);
  float reach = smoothstep(-0.42, 0.55, sun);
  c = mix(c, vec3(0.30, 0.56, 1.0) * (0.10 + 1.15 * reach), air * (0.12 + 0.80 * reach));
  // Outside the limb, the glow falls away in a thin bright line and a wide faint one.
  vec2 rim = vDisc / max(r, 1e-4);
  float rimSun = dot(vec3(rim, 0.0), uSun);
  float rimReach = smoothstep(-0.42, 0.75, rimSun);
  float out1 = max(r - 1.0, 0.0);
  float edge = 1.0 - smoothstep(uGlow * 0.55, uGlow, out1);
  vec3 halo = vec3(0.34, 0.60, 1.0) * (exp(-out1 * 95.0) * 0.95 + exp(-out1 * 22.0) * 0.26) * rimReach;
  halo += vec3(1.0, 0.72, 0.40) * exp(-out1 * 60.0) * pow(max(rimSun, 0.0), 14.0) * 0.85;
  halo *= edge;
  vec3 rgb = mix(halo, c, body);
  float a = max(body, clamp(max(halo.r, max(halo.g, halo.b)), 0.0, 1.0));
  // The light theme is a printed chart, so the planet is an engraved globe:
  // a limb, a graticule, and land in a flat tint.
  float grid = TAU / 24.0;
  float lat = asin(clamp(m.y, -1.0, 1.0)), lon = atan(m.x, m.z);
  float hair = uPixel * 1.1 / sqrt(max(n.z, 0.1));
  float latLine = abs(fract(lat / grid + 0.5) - 0.5) * grid;
  float lonLine = abs(fract(lon / grid + 0.5) - 0.5) * grid * cos(lat);
  float lines = max(smoothstep(hair * 1.6, hair * 0.4, latLine), smoothstep(hair * 1.6, hair * 0.4, lonLine));
  float limb = smoothstep(uPixel * 2.4, uPixel * 0.8, abs(r - 1.0));
  vec3 chart = mix(uSky * vec3(0.975, 0.985, 1.0), uSky * vec3(0.935, 0.945, 0.955), land);
  chart = mix(chart, vec3(0.24, 0.35, 0.54), lines * 0.16);
  float chartA = max(body, limb);
  chart = mix(chart, vec3(0.24, 0.35, 0.54), limb * 0.5);
  rgb = mix(rgb, chart * chartA, uDay);
  a = mix(a, chartA, uDay);
  gl_FragColor = vec4(rgb, a) * uLevel;
}
`;

const norm = ([x, y, z]: Vec3): Vec3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Where the galaxy lies for a camera looking down -z: the core sits at
 * `azimuth`/`elevation` (radians, right and up), and the band climbs to the
 * right at `tilt`. Returns the core, north and along-band axes.
 */
export function galaxyFrame(azimuth: number, elevation: number, tilt: number): [Vec3, Vec3, Vec3] {
  const core = norm([
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    -Math.cos(azimuth) * Math.cos(elevation),
  ]);
  const right = norm(cross(core, [0, 1, 0]));
  const up = cross(right, core);
  const along: Vec3 = norm([0, 1, 2].map((i) => right[i] * Math.cos(tilt) + up[i] * Math.sin(tilt)) as Vec3);
  return [core, norm(cross(along, core)).map((v) => -v) as Vec3, along];
}

export type Star = {
  dir: Vec3;
  /** Relative brightness: 1 is the faintest star drawn, the brightest reach the cap. */
  flux: number;
  rgb: Vec3;
};

// Real star colours, coolest to hottest. Bright stars lean to both ends.
const STAR_RGB: Vec3[] = [
  [1, 0.76, 0.55],
  [1, 0.86, 0.72],
  [1, 0.94, 0.87],
  [0.97, 0.97, 1],
  [0.82, 0.88, 1],
  [0.68, 0.79, 1],
];

/** Small seeded generator: the same page always gets the same sky. */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Stars inside a window of sky. Faint ones vastly outnumber bright ones, as
 * they do when you look up, and most of them crowd toward the galactic plane.
 */
export function starField(count: number, spanX: number, spanY: number, frame: [Vec3, Vec3, Vec3], random: () => number) {
  const stars: Star[] = [];
  let guard = count * 12;
  while (stars.length < count && guard-- > 0) {
    const x = (random() * 2 - 1) * spanX;
    const y = (random() * 2 - 1) * spanY;
    const dir = norm([Math.sin(x) * Math.cos(y), Math.sin(y), -Math.cos(x) * Math.cos(y)]);
    const lat = dot(dir, frame[1]);
    const crowd = 0.3 + 0.7 * Math.exp(-(lat * lat) / 0.045);
    if (random() > crowd) continue;
    const flux = Math.min(60, (random() + 1e-4) ** -0.68);
    const t = random();
    const pick = flux > 9 ? (t < 0.3 ? 0 : t < 0.45 ? 2 : t < 0.7 ? 4 : 5) : Math.floor(t * STAR_RGB.length);
    stars.push({ dir, flux, rgb: STAR_RGB[pick] });
  }
  return stars;
}
