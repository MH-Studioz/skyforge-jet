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

  // Distance to the beach, from the coast table. The water shallows out over
  // the last few hundred metres, so the swell steepens and breaks there.
  float ang = atan(p.y, p.x) / 6.2831853 + 0.5;
  vec2 cc = texture2D(uCoast, vec2(ang, 0.5)).rg;
  float shore = (cc.r * 65280.0 + cc.g * 255.0) / 65535.0 * 15000.0;
  float off = length(p) - shore;
  float shoal = 1.0 - smoothstep(0.0, 420.0, off);
  float depthK = 1.0 - smoothstep(0.0, 300.0, off);

  // shoaling: the same swell with taller, sharper crests as it nears the sand
  vec2 grad = waveGrad(p, uTime, swell) * (1.0 + shoal * shoal * 1.35);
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
  float n = vnoise2(p * 0.012 + uTime * 0.30) * 0.6 + vnoise2(p * 0.045 - uTime * 0.45) * 0.4;
  float n2 = vnoise2(p * 0.190 + uTime * 0.95);
  float wash = smoothstep(0.0, 50.0, off) * (1.0 - smoothstep(70.0, 330.0, off));
  float lines = smoothstep(0.35, 0.85, sin(off * 0.042 - uTime * 1.35 + n * 5.0) * 0.5 + n * 0.75);
  float foam = wash * lines;

  // Breakers: crests roll toward the sand and turn white as the water thins.
  float ph = off * 0.0075 + uTime * 0.42 + n * 0.9;
  float band = pow(0.5 + 0.5 * sin(ph * 6.2831853), 5.0);
  foam += band * depthK * (0.55 + n2 * 0.6) * 1.15;
#ifndef LOW
  // white lace left behind each breaking crest
  float lace = smoothstep(0.35, 0.95, band + n2 * 0.55 - 0.25);
  foam += lace * depthK * 0.55;
#endif
  // the thin lip of water that runs up the sand
  float lip = smoothstep(-30.0, 6.0, off) * (1.0 - smoothstep(10.0, 46.0, off)) * (0.55 + n * 0.6);
  foam += lip;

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
  col = mix(col, vec3(0.93, 0.97, 1.0), foam * 0.92);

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
  // a far tighter repeat: rock, sand and grass now keep grain from the air
  t.repeat.set(180, 180);
  t.anisotropy = 16;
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
    bumpScale: 0.6,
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


// The city, the harbour, the outposts and the world builder live in their own
// module so each file stays a size that is easy to edit.
export { rng, hash2, vnoise, createOcean, createTerrain, createFoliage };
export { createCity } from './world-city.js?v=26';
export { createWorld } from './world-scene.js?v=26';
