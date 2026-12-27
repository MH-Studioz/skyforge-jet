import * as THREE from 'three';

// Sun direction shared by the sky, the ocean and the lights.
// Low sun behind the start view, so the coast and the city are front-lit.
export const SUN_DIR = new THREE.Vector3(-0.52, 0.30, 0.80).normalize();
export const CITY = { x: 3600, z: -2800, y: 120, name: 'EAST CITY' };
// The second city sits in the western hills, away from the first one.
export const CITY2 = { x: -4000, z: -4000, y: 74, name: 'WEST CITY' };
// A container port on the south coast: piers, cranes, ships, fuel tanks.
// Its local +X axis points out to sea.
export const HARBOR = (() => {
  const x = -3500, z = -10500;
  const len = Math.hypot(x, z);
  return { x, z, y: 16, name: 'SOUTH PORT', yaw: Math.atan2(-z / len, x / len) };
})();
// An airfield with a runway, and a radar base in the hills.
export const AIRBASE = { x: 5600, z: 1800, y: 200, name: 'AIRBASE', yaw: -0.5 };
export const BASE = { x: -1600, z: 4400, y: 190, name: 'RADAR BASE', yaw: 0.3 };
// A storm cell out at sea: stronger swell, whitecaps and a dark sky.
export const STORM = { x: 5200, z: 4200 };

// Flat ground under each city, the port apron and the two bases.
const SITES = [
  { ...CITY, flatIn: 1500, flatOut: 3000 },
  { ...CITY2, flatIn: 1500, flatOut: 3000 },
  { ...HARBOR, flatIn: 780, flatOut: 1500 },
  { ...AIRBASE, flatIn: 1100, flatOut: 2100 },
  { ...BASE, flatIn: 800, flatOut: 1600 },
];

// ------------------------------------------------------------------ noise
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function fade(t) { return t * t * (3 - 2 * t); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = fade(xf), v = fade(yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}
export function sstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// ------------------------------------------------------------ sea stacks
// Tall rock spires that stand in the water along the coast. Each grid cell
// holds at most one stack, so the function is stable and cheap to sample.
function stackHeight(x, z) {
  const CELL = 1150;
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  let best = 0;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const gx = cx + i, gz = cz + j;
      const r1 = hash2(gx * 1.31 + 7.7, gz * 2.17 - 3.1);
      if (r1 > 0.5) continue;
      const px = (gx + 0.25 + hash2(gx * 3.1, gz * 1.7) * 0.5) * CELL;
      const pz = (gz + 0.25 + hash2(gx * 1.9 + 4.0, gz * 5.3) * 0.5) * CELL;
      const rad = Math.hypot(px, pz);
      if (rad < 7900 || rad > 12300) continue;
      const R = 95 + r1 * 210;
      const d = Math.hypot(x - px, z - pz);
      if (d >= R) continue;
      const t = 1 - d / R;
      const H = 70 + hash2(gx * 7.3, gz * 2.9) * 210;
      // eroded profile: a tapering spire with rock ledges cut into the sides
      const ledge = 0.84 + 0.16 * Math.sin(t * 16 + r1 * 23);
      best = Math.max(best, H * Math.pow(t, 0.6) * ledge);
    }
  }
  return best;
}

// --------------------------------------------------------- ridged terrain
// Ridged fractal: 1 - |noise| turned into sharp mountain crests.
// A domain warp bends the folds, a terrace step cuts cliffs, and sea stacks
// rise from the water along the coast ring.
export function terrainHeight(x, z) {
  const wx = x + (vnoise(x * 0.0009 + 5.2, z * 0.0009 - 8.1) - 0.5) * 950;
  const wz = z + (vnoise(x * 0.0009 - 3.7, z * 0.0009 + 2.6) - 0.5) * 950;
  const S = 0.00062;
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < 6; i++) {
    const n = vnoise(wx * S * freq + 31.7, wz * S * freq - 12.3);
    const ridge = 1 - Math.abs(n * 2 - 1);
    sum += Math.pow(ridge, 2.1) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  const h = sum / norm;

  const island = 1 - sstep(8000, 13800, Math.hypot(x, z));      // sea at the edges
  let y = (h - 0.38) * 1500 * island;

  // cliffs: pull part of the slope toward flat rock shelves with steep faces
  const cliffMask = sstep(0.42, 0.70, vnoise(wx * 0.0033 + 11.0, wz * 0.0033 - 4.0));
  if (cliffMask > 0.001 && island > 0.05) {
    const STEP = 150;
    const q = y / STEP;
    const f = q - Math.floor(q);
    const terraced = (Math.floor(q) + Math.min(1, f / 0.32)) * STEP;
    y += (terraced - y) * cliffMask * 0.72 * island;
  }

  // flat plateaus under both cities and the port
  for (const s of SITES) {
    const b = 1 - sstep(s.flatIn, s.flatOut, Math.hypot(x - s.x, z - s.z));
    if (b > 0) y = y * (1 - b) + s.y * b;
  }

  // sea stacks near the coast
  if (island > 0.02 && y < 260 && Math.hypot(x - HARBOR.x, z - HARBOR.z) > 1700) {
    const st = stackHeight(x, z);
    if (st > 0) y = Math.max(y, st - 8);
  }
  return Math.max(y, -500);
}

// ------------------------------------------------------------------ sky
const skyVert = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const skyFrag = `
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uStormDir;
uniform float uAtmo;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float up = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.55));
  float sd = max(dot(d, uSunDir), 0.0);

  // Atmospheric scattering. The air path is long at the horizon, so the sky
  // there is pale and dense; overhead it is thin and blue. The Mie term is
  // the soft halo that wraps the sun.
  float airMass = 1.0 / (up + 0.14);
  float rayPhase = 0.62 + 0.38 * sd * sd;
  vec3 rayleigh = mix(uZenith, vec3(0.42, 0.62, 1.0), 0.35);
  col += rayleigh * rayPhase * 0.020 * airMass * uAtmo;
  col = mix(col, uHorizon * 1.04, (1.0 - smoothstep(0.0, 0.30, up)) * 0.10 * uAtmo);
  float mie = pow(sd, 9.0);
  col += uSunColor * mie * 0.07 * uAtmo;

  col += uSunColor * pow(sd, 6.0) * 0.20;             // sky glow
  col += uSunColor * pow(sd, 220.0) * 1.1;            // bright core
  col += uSunColor * smoothstep(0.99935, 0.99975, sd) * 7.0; // disc
  float band = pow(1.0 - abs(d.y), 12.0);
  col = mix(col, uHorizon * 1.28, band * 0.55);       // haze at the horizon
  // dark storm wall low on the horizon, toward the storm cell
  float st = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), uStormDir), 0.0);
  col = mix(col, col * vec3(0.50, 0.56, 0.66), pow(st, 2.5) * 0.72 * smoothstep(-0.02, 0.42, d.y));
  gl_FragColor = vec4(col, 1.0);
}`;

export function createSky(radius = 42000) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: SUN_DIR.clone() },
      uZenith: { value: new THREE.Color(0x173a72) },
      uHorizon: { value: new THREE.Color(0xadc8e0) },
      uSunColor: { value: new THREE.Color(0xffe3b4) },
      uStormDir: { value: new THREE.Vector3(STORM.x, 0, STORM.z).normalize() },
      uAtmo: { value: 1 },
    },
    vertexShader: skyVert,
    fragmentShader: skyFrag,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 20), mat);
  sky.frustumCulled = false;
  return sky;
}

// ---------------------------------------------------------------- ocean
const oceanVert = `
uniform mat4 uReflect;
varying vec3 vWorldPos;
varying vec4 vReflect;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vReflect = uReflect * wp;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const oceanFrag = `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uDeep;
uniform vec3 uHorizon;
uniform vec2 uStorm;
uniform sampler2D uCoast;
uniform sampler2D tReflect;
uniform float uReflMix;
varying vec3 vWorldPos;
varying vec4 vReflect;

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

// Wave spectrum: a sum of directional waves. Returns the surface slope.
// The amplitudes grow with the swell factor, which is high near the storm.
vec2 waveGrad(vec2 p, float t, float swell) {
  vec2 g = vec2(0.0);
  vec2 d; float f, s, a;

  d = normalize(vec2( 1.0,  0.35)); f = 0.0110; s = 1.10; a = 0.55;
  g += d * cos(dot(p, d) * f + t * s) * f * a;
  d = normalize(vec2(-0.65, 0.75)); f = 0.0240; s = 1.60; a = 0.34;
  g += d * cos(dot(p, d) * f + t * s + 1.7) * f * a;
  d = normalize(vec2( 0.25, 1.0)); f = 0.0520; s = 2.20; a = 0.20;
  g += d * cos(dot(p, d) * f + t * s + 3.1) * f * a;
  d = normalize(vec2(-1.0, -0.2)); f = 0.1500; s = 3.10; a = 0.10;
#ifndef LOW
  g += d * cos(dot(p, d) * f + t * s + 5.2) * f * a;
  d = normalize(vec2( 0.8, -0.6)); f = 0.4200; s = 4.40; a = 0.045;
  g += d * cos(dot(p, d) * f + t * s + 2.4) * f * a;
#endif
  return g * swell;
}

// Whirlpool: spiral slope that pulls the surface around a center.
vec2 whirl(vec2 p, float t, vec2 c, float R) {
  vec2 d = p - c;
  float r = length(d);
  if (r > R) return vec2(0.0);
  float k = 1.0 - r / R;
  k *= k;
  vec2 tang = vec2(-d.y, d.x) / max(r, 1.0);
  float ph = atan(d.y, d.x) * 3.0 + r * 0.03 - t * 1.7;
  return (tang * sin(ph) * 1.5 - (d / max(r, 1.0)) * 0.7) * k;
}

// Ship wake: a foam trail that spreads into a V behind a moving boat.
float wake(vec2 p, float t, vec2 start, vec2 dir, float speed, float span) {
  vec2 perp = vec2(-dir.y, dir.x);
  vec2 q = p - start;
  float behind = mod(dot(q, dir) - t * speed, span);
  float side = dot(q, perp);
  float spread = 9.0 + behind * 0.17;
  float core = (1.0 - smoothstep(spread * 0.25, spread, abs(side))) * exp(-behind / 300.0);
  float arm = (1.0 - smoothstep(6.0, 18.0, abs(abs(side) - spread))) * exp(-behind / 230.0) * 0.75;
  float n = vnoise2(p * 0.035 + t * 0.5);
  return (core * (0.5 + n * 0.7) + arm * (0.35 + n * 0.6)) * smoothstep(0.0, 24.0, behind);
}

void main() {
  vec2 p = vWorldPos.xz;
  vec2 ds = p - uStorm;
  float swell = 1.0 + 2.8 * exp(-dot(ds, ds) / (2.0 * 3300.0 * 3300.0));

  vec2 grad = waveGrad(p, uTime, swell);
  // Capillary ripples: short crests that give the surface bite up close. They
  // fade out with distance, so a phone never pays for them far away.
  float camDist = length(cameraPosition - vWorldPos);
  float near = 1.0 - smoothstep(240.0, 2400.0, camDist);
  if (near > 0.01) {
    vec2 d1 = normalize(vec2(0.82, 0.57));
    vec2 d2 = normalize(vec2(-0.36, 0.93));
    float ph1 = dot(p, d1) * 0.55 + uTime * 3.4;
    float ph2 = dot(p, d2) * 0.90 - uTime * 4.1;
    grad += (d1 * cos(ph1) * 0.55 + d2 * cos(ph2) * 0.90) * 0.030 * near * swell;
    grad += d2 * cos(dot(p, d2) * 2.10 + uTime * 5.6) * 0.018 * near;
  }
#ifndef LOW
  grad += whirl(p, uTime, vec2(3800.0, 5600.0), 420.0);
  grad += whirl(p, uTime, vec2(-5600.0, -3200.0), 340.0);
#endif
  vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 R = reflect(-V, N);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);

  // the storm cell darkens the water under it
  vec3 deep = mix(uDeep, uDeep * vec3(0.45, 0.52, 0.60), clamp((swell - 1.0) * 0.45, 0.0, 0.8));
  vec3 skyRefl = mix(uHorizon, uSkyColor, clamp(R.y * 1.4, 0.0, 1.0));
  // Planar reflection of the scene above the water, rendered by the game.
  // The swell bends the lookup, so the reflected city wobbles with the sea.
  if (uReflMix > 0.001) {
    vec2 ruv = vReflect.xy / max(vReflect.w, 1e-4);
    ruv += grad * 0.045;
    vec3 planar = texture2D(tReflect, clamp(ruv, 0.0, 1.0)).rgb;
    skyRefl = mix(skyRefl, planar, uReflMix);
  }
  vec3 col = mix(deep, skyRefl, clamp(0.05 + fres * 0.95, 0.0, 1.0));

  float spec = pow(max(dot(R, uSunDir), 0.0), 140.0);
  col += uSunColor * spec * 6.0;

  // glitter on the short waves
  float glint = pow(max(dot(N, normalize(uSunDir + V)), 0.0), 400.0);
  col += uSunColor * glint * 2.0;

  // ---- foam: coast line, ship wakes, storm whitecaps
  float ang = atan(p.y, p.x) / 6.2831853 + 0.5;
  vec2 cc = texture2D(uCoast, vec2(ang, 0.5)).rg;
  float shore = (cc.r * 65280.0 + cc.g * 255.0) / 65535.0 * 15000.0;
  float off = length(p) - shore;
  float n = vnoise2(p * 0.012 + uTime * 0.30) * 0.6 + vnoise2(p * 0.045 - uTime * 0.45) * 0.4;
  float wash = smoothstep(0.0, 50.0, off) * (1.0 - smoothstep(70.0, 330.0, off));
  float lines = smoothstep(0.35, 0.85, sin(off * 0.042 - uTime * 1.35 + n * 5.0) * 0.5 + n * 0.75);
  float foam = wash * lines;

  float w = 0.0;
#ifndef LOW
  w += wake(p, uTime, vec2(1800.0, 5400.0), normalize(vec2(1.0, 0.18)), 9.0, 26000.0);
  w += wake(p, uTime, vec2(-6200.0, 2600.0), normalize(vec2(0.6, -1.0)), 7.0, 28000.0);
  w += wake(p, uTime, vec2(5200.0, 7600.0), normalize(vec2(-1.0, 0.12)), 11.0, 32000.0);
#endif
  foam += clamp(w, 0.0, 1.0) * 0.95;

  float cap = smoothstep(0.35, 0.95, swell - 1.0) * smoothstep(0.58, 0.86, n);
  foam += cap * 0.85;

  foam = clamp(foam, 0.0, 1.0);
  col = mix(col, vec3(0.84, 0.91, 0.96), foam * 0.85);

  float dist = length(cameraPosition - vWorldPos);
  col = mix(col, uHorizon, smoothstep(9000.0, 30000.0, dist) * 0.85);
  gl_FragColor = vec4(col, 1.0);
}`;

// Shore line per compass angle, packed as 16-bit radius into R,G bytes.
let coastTex = null;
function getCoastTexture() {
  if (coastTex) return coastTex;
  const N = 256;
  const data = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const a = (i / N - 0.5) * Math.PI * 2;
    const dx = Math.cos(a), dz = Math.sin(a);
    let r = 15000;
    for (; r > 4000; r -= 70) {
      if (terrainHeight(dx * r, dz * r) > 1) break;
    }
    const v = Math.round(Math.max(0, Math.min(1, r / 15000)) * 65535);
    data[i * 4] = v >> 8;
    data[i * 4 + 1] = v & 255;
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  coastTex = t;
  return t;
}

function createOcean(low) {
  const geo = new THREE.PlaneGeometry(56000, 56000, low ? 1 : 48, low ? 1 : 48);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIR.clone() },
      uSunColor: { value: new THREE.Color(0xffe3b4) },
      uSkyColor: { value: new THREE.Color(0x173a72) },
      uDeep: { value: new THREE.Color(0x03121f) },
      uHorizon: { value: new THREE.Color(0xa2c2de) },
      uStorm: { value: new THREE.Vector2(STORM.x, STORM.z) },
      uCoast: { value: getCoastTexture() },
      uReflect: { value: new THREE.Matrix4() },
      tReflect: { value: null },
      uReflMix: { value: 0 },
    },
    vertexShader: oceanVert,
    fragmentShader: oceanFrag,
    defines: low ? { LOW: 1 } : {},
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  mesh.frustumCulled = false;
  return mesh;
}

// ------------------------------------------------ erosion detail texture
// A repeating sheet of ridged noise. It is used as the ground colour detail
// and as a bump map, so the rock and the sand get grain from any distance.
function tileNoise(x, y, period) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = fade(xf), v = fade(yf);
  const wrap = (i) => ((i % period) + period) % period;
  const x0 = wrap(xi), x1 = wrap(xi + 1);
  const y0 = wrap(yi), y1 = wrap(yi + 1);
  const a = hash2(x0, y0), b = hash2(x1, y0);
  const c = hash2(x0, y1), d = hash2(x1, y1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

let erosionTex = null;
function getErosionTexture() {
  if (erosionTex) return erosionTex;
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const img = g.createImageData(S, S);
  const freqs = [4, 8, 16, 32, 64];
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const u = px / S, v = py / S;
      let amp = 0.55, sum = 0, norm = 0, gully = 0;
      for (let o = 0; o < freqs.length; o++) {
        const f = freqs[o];
        const n = tileNoise(u * f, v * f, f);
        sum += n * amp;
        gully += (1 - Math.abs(n * 2 - 1)) * amp;
        norm += amp;
        amp *= 0.52;
      }
      sum /= norm; gully /= norm;
      // ridged noise folds into gullies, the soft noise into damp patches
      let val = 0.60 + sum * 0.30 + Math.pow(gully, 1.8) * 0.16;
      val = Math.max(0.42, Math.min(1, val));
      const c8 = Math.round(val * 255);
      const i = (py * S + px) * 4;
      img.data[i] = c8;
      img.data[i + 1] = Math.round(c8 * 0.995);
      img.data[i + 2] = Math.round(c8 * 0.985);
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(56, 56);
  t.anisotropy = 8;
  erosionTex = t;
  return t;
}

// -------------------------------------------------------------- terrain
function createTerrain(low) {
  const SIZE = 30000, SEG = low ? 150 : 280;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const sand = new THREE.Color(0xcfba8d);
  const grass = new THREE.Color(0x3f6231);
  const rock = new THREE.Color(0x5f5a51);
  const snow = new THREE.Color(0xf1f6fb);
  const yard = new THREE.Color(0x6b6860);   // gravel under the port

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = terrainHeight(x, z);
    pos.setY(i, y);

    if (y < 26) c.copy(sand);
    else if (y < 460) c.copy(grass).lerp(rock, sstep(300, 460, y));
    else c.copy(rock).lerp(snow, sstep(640, 800, y));
    // Bare rock shows on the steep faces of the mountains, so a slope reads
    // as stone and a ridge crest reads as snow or grass.
    const hx = terrainHeight(x + 55, z) - terrainHeight(x - 55, z);
    const hz = terrainHeight(x, z + 55) - terrainHeight(x, z - 55);
    const slope = Math.min(1, Math.hypot(hx, hz) / 130);
    c.lerp(rock, slope * 0.8 * sstep(150, 560, y));
    // Strata: darker bands cut across the high rock.
    if (y > 300) {
      const band = vnoise(y * 0.012, Math.hypot(x, z) * 0.0009) - 0.5;
      c.offsetHSL(0, 0, band * 0.11 * sstep(300, 720, y));
    }
    // the port apron sits on gravel, not on beach sand
    const dh = Math.hypot(x - HARBOR.x, z - HARBOR.z);
    if (dh < 1400) c.lerp(yard, (1 - dh / 1400) * 0.85);
    c.offsetHSL((hash2(x * 0.0025, z * 0.0025) - 0.5) * 0.05, 0, (hash2(x * 0.01, z * 0.01) - 0.5) * 0.08);

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const erosion = getErosionTexture();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: erosion,
    bumpMap: erosion,
    bumpScale: 0.35,
    roughness: 0.95,
    metalness: 0.02,
    flatShading: true,
  });
  return new THREE.Mesh(geo, mat);
}

// -------------------------------------------------------------- foliage
// Trees that bend away from the jet when it passes low over them.
const BEND_RADIUS = 420;

function createFoliage(low) {
  const rand = rng(7);
  const COUNT = low ? 600 : 2000;
  const geo = new THREE.ConeGeometry(1, 1, 6, 1);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x2d4728, roughness: 0.92, metalness: 0.0, flatShading: true,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const qy = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const away = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const trees = [];

  let n = 0, guard = 0;
  while (n < COUNT && guard < COUNT * 14) {
    guard++;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 8500;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const y = terrainHeight(x, z);
    if (y < 45 || y > 640) continue;
    if (Math.hypot(x - CITY.x, z - CITY.z) < 1900) continue;
    if (Math.hypot(x - CITY2.x, z - CITY2.z) < 1900) continue;
    if (Math.hypot(x - HARBOR.x, z - HARBOR.z) < 1800) continue;
    if (Math.hypot(x - AIRBASE.x, z - AIRBASE.z) < 1600) continue;
    if (Math.hypot(x - BASE.x, z - BASE.z) < 1200) continue;

    const h = 24 + rand() * 34;
    const rot = rand() * Math.PI * 2;
    p.set(x, y - 2, z);
    qy.setFromAxisAngle(up, rot);
    q.copy(qy);
    s.set(h * 0.30, h, h * 0.30);
    m.compose(p, q, s);
    mesh.setMatrixAt(n, m);
    trees.push({ x, y, z, h, rot, bent: false });
    n++;
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;

  function update(jetPos) {
    let dirty = false;
    for (let i = 0; i < trees.length; i++) {
      const t = trees[i];
      let bend = 0;
      if (jetPos) {
        const dx = t.x - jetPos.x, dz = t.z - jetPos.z;
        const d2 = dx * dx + dz * dz;
        const dy = jetPos.y - t.y;
        if (d2 < BEND_RADIUS * BEND_RADIUS && dy < 320) {
          const d = Math.sqrt(d2) || 1;
          const fall = 1 - d / BEND_RADIUS;
          const low = 1 - Math.min(1, Math.max(0, (dy - 60) / 260));
          bend = 0.85 * fall * fall * low;
          away.set(dx / d, 0, dz / d);
        }
      }
      if (bend < 0.01) {
        if (t.bent) {
          qy.setFromAxisAngle(up, t.rot);
          p.set(t.x, t.y - 2, t.z);
          s.set(t.h * 0.30, t.h, t.h * 0.30);
          m.compose(p, qy, s);
          mesh.setMatrixAt(i, m);
          t.bent = false;
          dirty = true;
        }
        continue;
      }
      axis.crossVectors(up, away).normalize();
      q.setFromAxisAngle(axis, bend);
      qy.setFromAxisAngle(up, t.rot);
      q.multiply(qy);
      p.set(t.x, t.y - 2, t.z);
      s.set(t.h * 0.30, t.h * (1 - bend * 0.18), t.h * 0.30);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      t.bent = true;
      dirty = true;
    }
    if (dirty) mesh.instanceMatrix.needsUpdate = true;
  }

  return { mesh, update };
}

// ---------------------------------------------------------------- city
// Facade sheets drawn in code: floors, mullions, blinds, lit rooms, grime.
// Three styles keep the skyline from looking like one repeated tower.
function facadeTexture(seed, style) {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const rand = rng(seed);

  const GRID_X = style === 2 ? 7 : 9;
  const GRID_Y = 16;
  const cw = S / GRID_X;
  const ch = S / GRID_Y;

  g.fillStyle = style === 1 ? '#b3a998' : style === 2 ? '#5a626d' : '#939fac';
  g.fillRect(0, 0, S, S);

  // soft vertical shading: brighter at the top, dirtier near the street
  const vg = g.createLinearGradient(0, 0, 0, S);
  vg.addColorStop(0, 'rgba(255,255,255,0.08)');
  vg.addColorStop(0.55, 'rgba(255,255,255,0)');
  vg.addColorStop(1, 'rgba(12,16,22,0.18)');
  g.fillStyle = vg;
  g.fillRect(0, 0, S, S);

  for (let y = 0; y < GRID_Y; y++) {
    const fy = y * ch;
    // spandrel band under each floor
    g.fillStyle = 'rgba(20,24,30,0.42)';
    g.fillRect(0, fy, S, ch * 0.15);
    g.fillStyle = 'rgba(255,255,255,0.07)';
    g.fillRect(0, fy + ch * 0.15, S, 1);

    for (let x = 0; x < GRID_X; x++) {
      const wx = x * cw + cw * 0.16;
      const wy = fy + ch * 0.26;
      const ww = cw * 0.68;
      const wh = ch * 0.60;
      const r = rand();

      // glass: sky reflection at the top, dark room below
      const gg = g.createLinearGradient(0, wy, 0, wy + wh);
      if (r < 0.13) {
        gg.addColorStop(0, '#ffedc4');
        gg.addColorStop(1, '#dfa560');
      } else if (r < 0.22) {
        gg.addColorStop(0, '#e2f2ff');
        gg.addColorStop(1, '#7fa6c4');
      } else {
        // unlit glass stays dark, so the lit rooms carry the sparkle
        const sky = style === 2 ? 34 : 44;
        gg.addColorStop(0, `rgb(${sky + 34},${sky + 44},${sky + 58})`);
        gg.addColorStop(0.5, `rgb(${sky + 6},${sky + 12},${sky + 22})`);
        gg.addColorStop(1, `rgb(${sky - 10},${sky - 4},${sky + 8})`);
      }
      g.fillStyle = gg;
      g.fillRect(wx, wy, ww, wh);

      // half-pulled blind
      if (r > 0.64 && r < 0.72) {
        g.fillStyle = 'rgba(242,234,216,0.48)';
        g.fillRect(wx, wy, ww, wh * 0.4);
      }

      // frame and a thin highlight on the head of the glass
      g.strokeStyle = 'rgba(18,22,28,0.55)';
      g.lineWidth = Math.max(1, cw * 0.06);
      g.strokeRect(wx, wy, ww, wh);
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(wx, wy, ww, Math.max(1, ch * 0.05));
    }
  }

  // short grime runs under some sills, not random speckle
  for (let i = 0; i < 70; i++) {
    const x = Math.floor(rand() * GRID_X) * cw + cw * 0.5;
    const y = Math.floor(rand() * GRID_Y) * ch + ch * 0.86;
    g.fillStyle = `rgba(26,30,36,${0.05 + rand() * 0.07})`;
    g.fillRect(x, y, 1.5 + rand() * 2, ch * (0.12 + rand() * 0.35));
  }

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// Red beacons on the tallest towers, blinking out of step.
function makeBeacons(tops) {
  const n = tops.length;
  const positions = new Float32Array(n * 3);
  const phases = new Float32Array(n);
  tops.forEach((t, i) => {
    positions[i * 3] = t.x;
    positions[i * 3 + 1] = t.y;
    positions[i * 3 + 2] = t.z;
    phases[i] = (i * 0.37) % 1;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 900 } },
    vertexShader: `
      attribute float aPhase;
      uniform float uTime;
      uniform float uScale;
      varying float vOn;
      void main() {
        float ph = fract(uTime * 0.55 + aPhase);
        vOn = 1.0 - smoothstep(0.0, 0.22, abs(ph - 0.5));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((10.0 + vOn * 14.0) * uScale / max(-mv.z, 1.0), 2.0, 32.0);
      }`,
    fragmentShader: `
      varying float vOn;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r > 1.0) discard;
        float a = pow(1.0 - r, 2.0) * (0.10 + vOn * 0.55);
        gl_FragColor = vec4(vec3(1.0, 0.22, 0.14) * (1.0 + vOn * 1.1), a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return { points: pts, material: mat };
}

// Window sheets keep a real-world size: short blocks and towers use a
// different texture repeat, so the windows never stretch into stripes.
const CITY_BANDS = [
  { max: 120, rx: 1.7, ry: 1.5 },
  { max: 280, rx: 2.4, ry: 2.9 },
  { max: 1e9, rx: 3.0, ry: 4.4 },
];

// One tile of city street: a road cross at the tile centre, with sidewalk,
// lane paint and asphalt grain. The tile repeats over the whole city.
function roadTexture() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#6d6a63';
  g.fillRect(0, 0, S, S);

  // pavement slabs between the roads
  g.strokeStyle = 'rgba(30,32,34,0.35)';
  g.lineWidth = 1;
  for (let i = 0; i < S; i += 16) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(S, i); g.stroke();
  }

  const ROAD = 52;
  const a = (S - ROAD) / 2;
  g.fillStyle = '#2b2d31';
  g.fillRect(a, 0, ROAD, S);
  g.fillRect(0, a, S, ROAD);
  // curbs
  g.fillStyle = '#9a9690';
  g.fillRect(a - 3, 0, 3, S);
  g.fillRect(a + ROAD, 0, 3, S);
  g.fillRect(0, a - 3, S, 3);
  g.fillRect(0, a + ROAD, S, 3);
  // centre paint, dashed
  g.fillStyle = 'rgba(240,232,205,0.75)';
  for (let d = 0; d < S; d += 26) {
    g.fillRect(S / 2 - 1.5, d, 3, 13);
    g.fillRect(d, S / 2 - 1.5, 13, 3);
  }
  // grain in the asphalt
  g.fillStyle = 'rgba(255,255,255,0.03)';
  for (let i = 0; i < 340; i++) {
    g.fillRect(a + Math.random() * ROAD, Math.random() * S, 2, 2);
    g.fillRect(Math.random() * S, a + Math.random() * ROAD, 2, 2);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

const ROAD_SIZE = 3000;

function makeRoads(site) {
  const tex = roadTexture();
  const cells = Math.round(ROAD_SIZE / 132);
  tex.repeat.set(cells, cells);
  const geo = new THREE.PlaneGeometry(ROAD_SIZE, ROAD_SIZE);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0.04 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(site.x, site.y + 1.2, site.z);
  mesh.frustumCulled = false;
  return mesh;
}

// Traffic: little cars that run along the street lanes. One draw call for the
// whole city, and each car only costs a matrix update.
function makeCars(site, count, rand) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.42, metalness: 0.45, emissive: 0x241708, emissiveIntensity: 0.5,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  const cars = [];
  const cols = [0xd9dee3, 0x2b323c, 0xb43b30, 0x2c5f8a, 0xe0c04a, 0x59616a];
  const col = new THREE.Color();
  const HALF = ROAD_SIZE / 2 - 60;

  for (let i = 0; i < count; i++) {
    const alongX = rand() < 0.5;
    const lane = (Math.floor(rand() * 11) - 5) * 132 + 66 + (rand() < 0.5 ? -7 : 7);
    cars.push({
      alongX,
      lane,
      pos: (rand() - 0.5) * HALF * 2,
      dir: rand() < 0.5 ? 1 : -1,
      speed: 12 + rand() * 18,
    });
    col.setHex(cols[i % cols.length]);
    mesh.setColorAt(i, col);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();

  function update(dt) {
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      c.pos += c.dir * c.speed * dt;
      if (c.pos > HALF) c.pos = -HALF;
      else if (c.pos < -HALF) c.pos = HALF;
      const x = site.x + (c.alongX ? c.pos : c.lane);
      const z = site.z + (c.alongX ? c.lane : c.pos);
      p.set(x, site.y + 1.4, z);
      s.set(c.alongX ? 4.6 : 2.0, 1.9, c.alongX ? 2.0 : 4.6);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return { mesh, update };
}

function createCity(site = CITY, low = false) {
  const CITY = site;
  const rand = rng(CITY.seed ?? 21);
  const N = CITY.n ?? 21, STEP = 132;
  const R = CITY.radius ?? 1380;
  const TOWER = CITY.tower ?? 430;
  const blocks = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x = CITY.x + (i - N / 2) * STEP + (rand() - 0.5) * 22;
      const z = CITY.z + (j - N / 2) * STEP + (rand() - 0.5) * 22;
      if (Math.hypot(x - CITY.x, z - CITY.z) > R) continue;
      if (rand() < 0.24) continue;
      blocks.push({
        x, z,
        w: 46 + rand() * 40,
        d: 46 + rand() * 40,
        h: 55 + Math.pow(rand(), 2.3) * TOWER,
        style: Math.floor(rand() * 3),
      });
    }
  }

  const baseTex = [facadeTexture(3, 0), facadeTexture(7, 1), facadeTexture(11, 2)];
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);

  const groups = new Map();
  for (const b of blocks) {
    let band = 0;
    while (b.h > CITY_BANDS[band].max) band++;
    b.band = band;
    const key = band * 3 + b.style;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  }

  const group = new THREE.Group();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const tint = new THREE.Color();
  const tops = [];

  for (const [key, list] of groups) {
    const band = Math.floor(key / 3);
    const style = key % 3;
    const tex = baseTex[style].clone();
    tex.repeat.set(CITY_BANDS[band].rx, CITY_BANDS[band].ry);
    tex.needsUpdate = true;

    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      color: 0xffffff,
      metalness: 0.42,
      roughness: 0.5,
      envMapIntensity: 1.1,
      emissive: new THREE.Color(0x24303f),
      emissiveIntensity: 0.6,
    });

    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.frustumCulled = false;
    list.forEach((b, i) => {
      b.mesh = mesh;
      b.index = i;
      b.health = 100;
      b.char = 0;
      b.fall = -1;
      b.shade = 0.68 + ((i * 37) % 29) / 100;
      p.set(b.x, CITY.y - 8, b.z);
      s.set(b.w, b.h, b.d);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      // a little hue spread, so the skyline is not one flat grey
      const hue = hash2(b.x * 0.013, b.z * 0.017);
      tint.setRGB(b.shade * (0.94 + hue * 0.12), b.shade * (0.97 + hue * 0.04), b.shade * (1.05 - hue * 0.1));
      mesh.setColorAt(i, tint);
      if (b.h > 250) tops.push({ x: b.x, y: CITY.y - 8 + b.h + 7, z: b.z });
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  }

  // dark roof slabs, so the window sheet never shows on the top face
  const roofGeo = new THREE.BoxGeometry(1, 1, 1);
  roofGeo.translate(0, 0.5, 0);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x39414b, metalness: 0.25, roughness: 0.85 });
  const roofMesh = new THREE.InstancedMesh(roofGeo, roofMat, blocks.length);
  roofMesh.frustumCulled = false;
  blocks.forEach((b, i) => {
    b.roofMesh = roofMesh;
    b.roofIndex = i;
    p.set(b.x, CITY.y - 8 + b.h - 0.4, b.z);
    s.set(b.w * 1.04, 1.2, b.d * 1.04);
    m.compose(p, q, s);
    roofMesh.setMatrixAt(i, m);
  });
  roofMesh.instanceMatrix.needsUpdate = true;
  group.add(roofMesh);

  // Rooftop clutter: AC units, vents and antenna masts on the tallest towers.
  // Small boxes break the outline of a plain slab and add scale to the city.
  const propMat = new THREE.MeshStandardMaterial({ color: 0x8a929a, roughness: 0.76, metalness: 0.28 });
  const propGeo = new THREE.BoxGeometry(1, 1, 1);
  const props = [];
  for (const b of blocks) {
    const n = 1 + Math.floor(Math.abs(hash2(b.x * 0.7, b.z * 0.3)) * 3);
    for (let k = 0; k < n; k++) {
      props.push({
        b,
        dx: (hash2(b.x * 0.11 + k, b.z * 0.07) - 0.5) * b.w * 0.55,
        dz: (hash2(b.z * 0.09 + k * 2.3, b.x * 0.13) - 0.5) * b.d * 0.55,
        w: 8 + hash2(k * 1.7, b.x * 0.01) * 15,
        h: 5 + hash2(b.z * 0.01, k * 2.1) * 8,
        d: 8 + hash2(b.x * 0.02, k) * 15,
      });
    }
    if (b.h > 210) {
      props.push({ b, dx: b.w * 0.18, dz: -b.d * 0.15, w: 2.2, h: 26 + hash2(b.x, b.z) * 36, d: 2.2 });
    }
  }
  const propMesh = new THREE.InstancedMesh(propGeo, propMat, props.length);
  propMesh.frustumCulled = false;
  props.forEach((pr, i) => {
    pr.i = i;
    if (!pr.b.propIdx) pr.b.propIdx = [];
    pr.b.propIdx.push(i);
    p.set(pr.b.x + pr.dx, CITY.y - 8 + pr.b.h + pr.h * 0.5, pr.b.z + pr.dz);
    s.set(pr.w, pr.h, pr.d);
    m.compose(p, q, s);
    propMesh.setMatrixAt(i, m);
  });
  propMesh.instanceMatrix.needsUpdate = true;
  group.add(propMesh);

  const beacons = makeBeacons(tops);
  group.add(beacons.points);

  // streets and traffic under the blocks
  group.add(makeRoads(CITY));
  const traffic = makeCars(CITY, low ? 18 : 54, rng((CITY.seed ?? 21) + 900));
  group.add(traffic.mesh);

  // ------------------------------------------------------------ damage
  const burns = [];
  let destroyed = 0;

  function applyMatrix(b) {
    p.set(b.x, CITY.y - 8, b.z);
    s.set(b.w, b.h, b.d);
    m.compose(p, q, s);
    b.mesh.setMatrixAt(b.index, m);
    b.mesh.instanceMatrix.needsUpdate = true;
    p.set(b.x, CITY.y - 8 + b.h - 0.4, b.z);
    s.set(b.w * 1.04, 1.2, b.d * 1.04);
    m.compose(p, q, s);
    b.roofMesh.setMatrixAt(b.roofIndex, m);
    b.roofMesh.instanceMatrix.needsUpdate = true;
  }

  // A blast chars the nearest blocks, drops their windows dark, and starts a
  // fire. Blocks that take too much damage come down.
  function damageAt(point, radius, power) {
    const out = [];
    for (const b of blocks) {
      const dx = Math.max(Math.abs(point.x - b.x) - b.w * 0.5, 0);
      const dz = Math.max(Math.abs(point.z - b.z) - b.d * 0.5, 0);
      const dy = Math.max(Math.abs(point.y - (CITY.y - 8 + b.h * 0.5)) - b.h * 0.5, 0);
      const dist = Math.hypot(dx, dz, dy);
      if (dist > radius) continue;

      const k = 1 - dist / Math.max(radius, 1);
      b.health -= power * (0.4 + k * 0.9);
      b.char = Math.min(1, b.char + 0.22 + k * 0.5);
      const shade = b.shade * (1 - b.char * 0.82);
      tint.setRGB(shade, shade * 0.94, shade * 0.88);
      b.mesh.setColorAt(b.index, tint);
      if (b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true;

      const top = CITY.y - 8 + b.h;
      if (b.health <= 0 && b.fall < 0) {
        b.fall = 0;
        destroyed++;
        out.push({ x: b.x, y: top - 10, z: b.z, size: b.w * 0.5, collapse: true });
      } else {
        out.push({ x: point.x, y: Math.min(point.y + 16, top - 6), z: point.z, size: 12 + b.h * 0.03, collapse: false });
      }
      if (!b.burning) {
        b.burning = true;
        burns.push(b);
      }
    }
    return out;
  }

  function hitTest(pos) {
    if (Math.abs(pos.x - CITY.x) > 1500 || Math.abs(pos.z - CITY.z) > 1500) return false;
    for (const b of blocks) {
      if (b.fall >= 0 || b.h <= 12) continue;
      if (Math.abs(pos.x - b.x) < b.w * 0.5 + 2 &&
          Math.abs(pos.z - b.z) < b.d * 0.5 + 2 &&
          pos.y > CITY.y - 12 && pos.y < CITY.y - 8 + b.h) return true;
    }
    return false;
  }

  // Rooftop clutter must not hang in the air when its block comes down.
  function hideProps(b) {
    if (!b.propIdx) return;
    for (const i of b.propIdx) {
      p.set(b.x, CITY.y - 8, b.z);
      s.set(0.0001, 0.0001, 0.0001);
      m.compose(p, q, s);
      propMesh.setMatrixAt(i, m);
    }
    propMesh.instanceMatrix.needsUpdate = true;
  }

  function update(dt) {
    traffic.update(dt);
    for (let i = burns.length - 1; i >= 0; i--) {
      const b = burns[i];
      if (!b.burning || b.h <= 8) burns.splice(i, 1);
    }
    for (const b of blocks) {
      if (b.fall < 0) continue;
      if (b.afterH === undefined) b.afterH = b.h;
      if (!b.propsGone) { b.propsGone = true; hideProps(b); }
      b.fall += dt;
      const t = Math.min(1, b.fall / 2.2);
      const ease = t * t;
      b.h = Math.max(7, b.afterH * (1 - ease * 0.95));
      applyMatrix(b);
      if (t >= 1) { b.fall = -1; b.burning = false; }
    }
  }

  return {
    group, beacons, blocks, burns, damageAt, hitTest, update,
    name: CITY.name, x: CITY.x, z: CITY.z, y: CITY.y,
    get destroyed() { return destroyed; },
  };
}