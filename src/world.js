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
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float up = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.55));
  float sd = max(dot(d, uSunDir), 0.0);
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
  // planar reflection of the scene above the water, rendered by the game
  if (uReflMix > 0.001) {
    vec2 ruv = clamp(vReflect.xy / max(vReflect.w, 1e-4), 0.0, 1.0);
    vec3 planar = texture2D(tReflect, ruv).rgb;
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

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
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
        gl_PointSize = clamp((14.0 + vOn * 26.0) * uScale / max(-mv.z, 1.0), 2.0, 64.0);
      }`,
    fragmentShader: `
      varying float vOn;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r > 1.0) discard;
        float a = pow(1.0 - r, 2.0) * (0.25 + vOn * 0.95);
        gl_FragColor = vec4(vec3(1.0, 0.22, 0.14) * (1.0 + vOn * 2.2), a);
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

function createCity(site = CITY) {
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

// ---------------------------------------------------------------- harbour
// A container terminal on the coast. Local space: +X across the quay,
// +Z points out to sea. The whole group turns to face the water.
function createHarbor() {
  const rand = rng(77);
  const group = new THREE.Group();
  group.position.set(HARBOR.x, 0, HARBOR.z);
  group.rotation.y = HARBOR.yaw;

  const cos = Math.cos(HARBOR.yaw), sin = Math.sin(HARBOR.yaw);
  const toWorld = (lx, lz) => ({
    x: HARBOR.x + lx * cos + lz * sin,
    z: HARBOR.z - lx * sin + lz * cos,
  });

  const concrete = new THREE.MeshStandardMaterial({ color: 0x51544f, roughness: 0.95, metalness: 0.03 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3c4240, roughness: 0.86, metalness: 0.1 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb8652a, roughness: 0.52, metalness: 0.62 });
  const rust = new THREE.MeshStandardMaterial({ color: 0x4a5259, roughness: 0.8, metalness: 0.35 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x8a929a, roughness: 0.7, metalness: 0.35 });

  function box(w, h, d, mat, x, y, z, ry = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    group.add(m);
    return m;
  }

  const DECK = HARBOR.y;

  // apron, quay wall and the three piers that reach into the water
  box(980, 10, 700, concrete, 0, DECK - 5, 0);
  box(14, 40, 700, dark, 486, DECK - 20, 0);
  for (const lz of [-240, 0, 240]) {
    box(270, 7, 40, concrete, 620, DECK - 3, lz);
    for (const lx of [520, 620, 720]) {
      for (const side of [-1, 1]) {
        const pile = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 46, 8), rust);
        pile.position.set(lx, DECK - 26, lz + side * 15);
        group.add(pile);
      }
    }
  }

  // warehouses
  const sheds = [];
  for (const lx of [-340, -140]) {
    for (const lz of [-250, -80, 90, 260]) {
      box(180, 38, 120, rust, lx, DECK + 19, lz);
      box(186, 4, 126, roofMat, lx, DECK + 39, lz);
      sheds.push({ lx, lz });
    }
  }

  // fuel tanks, the best thing to hit
  const tanks = [];
  for (let i = 0; i < 3; i++) {
    const lx = 250 + i * 62, lz = 310;
    const t = new THREE.Mesh(new THREE.CylinderGeometry(26, 26, 42, 16), new THREE.MeshStandardMaterial({
      color: 0xd8d4c4, roughness: 0.6, metalness: 0.3,
    }));
    t.position.set(lx, DECK + 21, lz);
    group.add(t);
    const w = toWorld(lx, lz);
    tanks.push({ mesh: t, lx, lz, x: w.x, z: w.z, y: DECK + 42, alive: true });
  }

  // gantry cranes along the quay
  const cranes = [];
  for (const lz of [-260, -40, 180, 300]) {
    const c = new THREE.Group();
    c.position.set(430, DECK, lz);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(12, 96, 12), steel);
      leg.position.set(0, 48, side * 26);
      c.add(leg);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(22, 14, 80), steel);
    beam.position.set(0, 100, 0);
    c.add(beam);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(150, 10, 16), steel);
    boom.position.set(62, 104, 0);
    c.add(boom);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(20, 18, 18), roofMat);
    cabin.position.set(-10, 84, 0);
    c.add(cabin);
    group.add(c);
    const w = toWorld(430, lz);
    cranes.push({ group: c, lz, x: w.x, z: w.z, y: DECK + 96, alive: true });
  }

  // container yard: rows of coloured boxes, up to four high
  const PALETTE = [0xb24a3a, 0x2f6a9c, 0x3f7a54, 0xc08a32, 0x7a4a86, 0x9aa3a8];
  const binfo = [];
  for (let col = 0; col < 12; col++) {
    for (let row = 0; row < 10; row++) {
      const lx = -20 + col * 34;
      const lz = -330 + row * 62;
      if (sheds.some((s) => Math.abs(lx - s.lx) < 110 && Math.abs(lz - s.lz) < 80)) continue;
      const stack = 1 + Math.floor(rand() * 4);
      for (let s = 0; s < stack; s++) {
        binfo.push({ lx, lz, sy: s, color: PALETTE[Math.floor(rand() * PALETTE.length)] });
      }
    }
  }
  const cGeo = new THREE.BoxGeometry(30, 9.4, 12);
  const cMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.35 });
  const cMesh = new THREE.InstancedMesh(cGeo, cMat, binfo.length);
  cMesh.frustumCulled = false;
  const cm = new THREE.Matrix4();
  const cq = new THREE.Quaternion();
  const cp = new THREE.Vector3();
  const cs = new THREE.Vector3(1, 1, 1);
  const cCol = new THREE.Color();
  const containers = [];
  binfo.forEach((b, i) => {
    cp.set(b.lx, DECK + 4.7 + b.sy * 9.4, b.lz);
    cm.compose(cp, cq, cs);
    cMesh.setMatrixAt(i, cm);
    cMesh.setColorAt(i, cCol.setHex(b.color));
    const w = toWorld(b.lx, b.lz);
    containers.push({
      index: i, mesh: cMesh, x: w.x, z: w.z, y: DECK + 9 + b.sy * 9.4,
      lx: b.lx, lz: b.lz, sy: b.sy, dead: false,
    });
  });
  cMesh.instanceMatrix.needsUpdate = true;
  if (cMesh.instanceColor) cMesh.instanceColor.needsUpdate = true;
  group.add(cMesh);

  // two cargo ships moored at the piers
  const ships = [];
  for (const lz of [-320, 320]) {
    const s = new THREE.Group();
    s.position.set(650, 0, lz);
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x2b3238, roughness: 0.7, metalness: 0.4 });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(340, 26, 74), hullMat);
    hull.position.y = 3;
    s.add(hull);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(37, 60, 4), hullMat);
    bow.rotation.x = Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.scale.set(1, 1, 0.5);
    bow.position.set(200, 3, 0);
    s.add(bow);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(50, 52, 56), roofMat);
    bridge.position.set(-120, 42, 0);
    s.add(bridge);
    for (let i = 0; i < 5; i++) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(26, 9, 12), new THREE.MeshStandardMaterial({
        color: PALETTE[i % PALETTE.length], roughness: 0.75, metalness: 0.3,
      }));
      crate.position.set(-40 + i * 32, 21, 0);
      s.add(crate);
    }
    group.add(s);
    const w = toWorld(650, lz);
    ships.push({ group: s, x: w.x, z: w.z, y: 60, alive: true, mat: hullMat });
  }

  // ------------------------------------------------------------ damage
  const burns = [];
  let kills = 0;

  function killContainer(c) {
    c.dead = true;
    cp.set(c.lx, DECK + 3 + c.sy * 9.4, c.lz);
    cs.set(1, 0.3, 1);
    cm.compose(cp, cq, cs);
    c.mesh.setMatrixAt(c.index, cm);
    c.mesh.instanceMatrix.needsUpdate = true;
    c.mesh.setColorAt(c.index, cCol.setRGB(0.16, 0.14, 0.13));
    if (c.mesh.instanceColor) c.mesh.instanceColor.needsUpdate = true;
    kills++;
    if (!burns.includes(c)) {
      burns.push({ x: c.x, y: c.y, z: c.z, w: 26, d: 12, h: 40 });
    }
  }

  function damageAt(point, radius, power) {
    const out = [];
    const near = (x, z, y, r) => {
      const dx = x - point.x, dz = z - point.z, dy = y - point.y;
      return Math.hypot(dx, dy, dz) < r;
    };

    for (const c of containers) {
      if (c.dead) continue;
      const reach = 20 + radius * 0.3;
      if (near(c.x, c.z, c.y, reach)) {
        killContainer(c);
        out.push({ x: c.x, y: c.y, z: c.z, size: 10, collapse: true });
      }
    }

    for (const c of cranes) {
      if (!c.alive || !near(c.x, c.z, c.y, radius * 0.7)) continue;
      c.alive = false;
      c.group.visible = false;
      kills++;
      burns.push({ x: c.x, y: c.y, z: c.z, w: 40, d: 40, h: 90 });
      out.push({ x: c.x, y: c.y, z: c.z, size: 26, collapse: true });
    }

    for (const t of tanks) {
      if (!t.alive || !near(t.x, t.z, t.y, radius * 0.8)) continue;
      t.alive = false;
      t.mesh.visible = false;
      kills++;
      burns.push({ x: t.x, y: t.y, z: t.z, w: 50, d: 50, h: 60 });
      out.push({ x: t.x, y: t.y, z: t.z, size: 30, collapse: true });
    }

    for (const s of ships) {
      if (!s.alive || !near(s.x, s.z, 20, radius * 1.1)) continue;
      s.alive = false;
      s.mat.color.multiplyScalar(0.35);
      kills++;
      burns.push({ x: s.x, y: 40, z: s.z, w: 200, d: 60, h: 120 });
      out.push({ x: s.x, y: 30, z: s.z, size: 34, collapse: true });
    }

    return out;
  }

  // Local test: the apron and the sheds are solid, so the jet can crash here.
  function hitTest(pos) {
    const dx = pos.x - HARBOR.x, dz = pos.z - HARBOR.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    if (Math.abs(lx) > 500 || Math.abs(lz) > 360) return false;
    if (pos.y <= DECK + 12 && pos.y > DECK - 14) return true;   // the deck
    for (const s of sheds) {
      if (Math.abs(lx - s.lx) < 95 && Math.abs(lz - s.lz) < 65 && pos.y < DECK + 42) return true;
    }
    for (const c of cranes) {
      if (!c.alive) continue;
      if (Math.abs(lx - 430) < 90 && Math.abs(lz - c.lz) < 90 && pos.y < DECK + 100) return true;
    }
    return true;
  }

  return {
    group, burns, damageAt, hitTest,
    name: HARBOR.name, x: HARBOR.x, z: HARBOR.z, y: HARBOR.y,
    update() {},
    get kills() { return kills; },
  };
}

// ---------------------------------------------------------------- outposts
// One builder for the airfield and the radar base. Each building can be a
// solid obstacle, a mission target, or both.
function createOutpost(cfg, build) {
  const group = new THREE.Group();
  group.position.set(cfg.x, 0, cfg.z);
  group.rotation.y = cfg.yaw || 0;
  const cos = Math.cos(cfg.yaw || 0), sin = Math.sin(cfg.yaw || 0);
  const toWorld = (lx, lz) => ({ x: cfg.x + lx * cos + lz * sin, z: cfg.z - lx * sin + lz * cos });

  const burns = [];
  const targets = [];
  let kills = 0;

  const ctx = {
    cfg,
    group,
    /** add a box; solid = blocks the jet, target = counts for missions */
    add(w, h, d, mat, lx, ly, lz, opts = {}) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(lx, ly, lz);
      if (opts.ry) m.rotation.y = opts.ry;
      group.add(m);
      const wpos = toWorld(lx, lz);
      const t = {
        mesh: m, lx, lz, x: wpos.x, z: wpos.z, y: ly,
        hx: w / 2, hy: h / 2, hz: d / 2,
        alive: true, solid: !!opts.solid, target: !!opts.target,
        burnH: Math.max(20, h), burnW: w,
      };
      if (t.solid || t.target) targets.push(t);
      return m;
    },
  };
  build(ctx);

  function damageAt(point, radius) {
    const out = [];
    for (const t of targets) {
      if (!t.alive) continue;
      const dx = Math.max(Math.abs(point.x - t.x) - t.hx, 0);
      const dz = Math.max(Math.abs(point.z - t.z) - t.hz, 0);
      const dy = Math.max(Math.abs(point.y - t.y) - t.hy, 0);
      if (Math.hypot(dx, dy, dz) > 18 + radius * 0.24) continue;
      t.alive = false;
      t.mesh.visible = false;
      kills++;
      burns.push({ x: t.x, y: t.y + t.hy, z: t.z, w: t.burnW, d: t.burnW, h: t.burnH });
      out.push({ x: t.x, y: t.y + t.hy, z: t.z, size: 18, collapse: true });
    }
    return out;
  }

  function hitTest(pos) {
    const dx = pos.x - cfg.x, dz = pos.z - cfg.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    for (const t of targets) {
      if (!t.alive || !t.solid) continue;
      if (Math.abs(lx - t.lx) < t.hx + 2 && Math.abs(lz - t.lz) < t.hz + 2 &&
          pos.y > t.y - t.hy && pos.y < t.y + t.hy) return true;
    }
    return false;
  }

  return {
    group, burns, damageAt, hitTest, update() {},
    name: cfg.name, x: cfg.x, z: cfg.z, y: cfg.y,
    get kills() { return kills; },
  };
}

// A runway, hangars, a tower and parked jets.
function createAirbase() {
  const tarmac = new THREE.MeshStandardMaterial({ color: 0x33363a, roughness: 0.95, metalness: 0.02 });
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xd8d8cf, roughness: 0.8 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x5d6660, roughness: 0.85, metalness: 0.1 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x7a8288, roughness: 0.7, metalness: 0.3 });
  const jetMat = new THREE.MeshStandardMaterial({ color: 0x6c747c, roughness: 0.5, metalness: 0.6 });

  return createOutpost(AIRBASE, (o) => {
    const y = AIRBASE.y;
    // runway and taxiway
    o.add(1600, 2, 90, tarmac, 0, y - 1, 0);
    for (let i = -13; i <= 13; i++) o.add(30, 1, 3, lineMat, i * 58, y + 0.2, 0);
    o.add(420, 2, 50, tarmac, -120, y - 1, 190);
    o.add(320, 2, 240, tarmac, -120, y - 1, 330);

    // hangars and the tower
    for (const lx of [-260, -60, 140]) {
      o.add(150, 46, 100, wallMat, lx, y + 23, 330, { solid: true, target: true });
      o.add(158, 8, 108, roofMat, lx, y + 48, 330, { solid: true });
    }
    o.add(36, 80, 36, wallMat, 330, y + 40, 330, { solid: true, target: true });
    o.add(44, 14, 44, roofMat, 330, y + 84, 330, { solid: true });

    // parked jets
    for (let i = 0; i < 5; i++) {
      const lx = -180 + i * 80;
      const lz = 470;
      const body = o.add(6, 5, 34, jetMat, lx, y + 6, lz, { target: true });
      body.rotation.y = 0;
      o.add(46, 2, 12, jetMat, lx, y + 5, lz, { target: false });
      o.add(2, 14, 12, jetMat, lx, y + 12, lz + 12);
    }

    // fuel tanks at the side of the apron
    for (let i = 0; i < 2; i++) {
      o.add(34, 30, 34, roofMat, 430, y + 15, 200 - i * 60, { target: true });
    }
  });
}

// Radar dish, launchers, tanks and barracks.
function createBase() {
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x5a5f4e, roughness: 0.9, metalness: 0.05 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x4b5044, roughness: 0.85 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x4e5a4a, roughness: 0.6, metalness: 0.5 });
  const dome = new THREE.MeshStandardMaterial({ color: 0xdfe4e6, roughness: 0.35, metalness: 0.2 });

  return createOutpost(BASE, (o) => {
    const y = BASE.y;
    o.add(900, 2, 760, new THREE.MeshStandardMaterial({ color: 0x4a4b42, roughness: 0.95 }), 0, y - 1, 0);

    // barracks
    for (const lx of [-300, -120, 60]) {
      for (const lz of [-240, -60]) {
        o.add(150, 34, 70, wallMat, lx, y + 17, lz, { solid: true, target: true });
        o.add(156, 6, 76, roofMat, lx, y + 37, lz, { solid: true });
      }
    }

    // radar tower with a dish
    o.add(44, 66, 44, metal, 250, y + 33, -230, { solid: true, target: true });
    const dish = new THREE.Mesh(new THREE.SphereGeometry(30, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), dome);
    dish.rotation.x = -1.1;
    dish.position.set(250, y + 86, -230);
    o.group.add(dish);

    // launchers and tanks
    for (let i = 0; i < 4; i++) {
      o.add(16, 12, 40, metal, 240, y + 8, 60 + i * 70, { solid: true, target: true });
    }
    for (let i = 0; i < 3; i++) {
      o.add(40, 18, 60, metal, -330, y + 10, 210 + i * 80, { solid: true, target: true });
    }
  });
}

// --------------------------------------------------------------- clouds
const cloudVert = `
attribute float aSize;
attribute float aShade;
uniform float uHeight;
varying float vShade;
void main() {
  vShade = aShade;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * (1400.0 / max(-mv.z, 1.0));
}`;

const cloudFrag = `
uniform vec3 uLit;
uniform vec3 uShadow;
uniform float uOpacity;
varying float vShade;
float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
             mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 uv = gl_PointCoord;
  float d = length(uv - 0.5) * 2.0;
  if (d > 1.0) discard;
  float n = n2(uv * 5.5 + vShade * 13.0);
  float a = smoothstep(1.0, 0.15, d) * (0.30 + n * 0.80);
  a *= 0.42 * uOpacity;
  vec3 col = mix(uShadow, uLit, clamp(vShade * 0.75 + n * 0.35, 0.0, 1.0));
  gl_FragColor = vec4(col, a);
}`;

function createClouds(low) {
  const rand = rng(5);
  const COUNT = low ? 520 : 1300;
  const positions = new Float32Array(COUNT * 3);
  const sizes = new Float32Array(COUNT);
  const shades = new Float32Array(COUNT);

  let n = 0;
  const CLUSTERS = 34;
  for (let c = 0; c < CLUSTERS; c++) {
    const cx = (rand() - 0.5) * 24000;
    const cz = (rand() - 0.5) * 24000;
    const cy = 2100 + rand() * 1500;
    const r = 380 + rand() * 620;
    const puffs = low ? 22 + Math.floor(rand() * 26) : 40 + Math.floor(rand() * 45);
    for (let p = 0; p < puffs && n < COUNT; p++) {
      positions[n * 3] = cx + (rand() - 0.5) * r * 2.4;
      positions[n * 3 + 1] = cy + (rand() - 0.5) * r * 0.55;
      positions[n * 3 + 2] = cz + (rand() - 0.5) * r * 2.4;
      sizes[n] = 240 + rand() * 520;
      shades[n] = 0.25 + rand() * 0.55;
      n++;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aShade', new THREE.BufferAttribute(shades, 1));
  geo.setDrawRange(0, n);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uLit: { value: new THREE.Color(0xfff2df) },
      uShadow: { value: new THREE.Color(0x7d94ad) },
      uHeight: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: cloudVert,
    fragmentShader: cloudFrag,
    transparent: true,
    depthWrite: false,
    fog: false,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}

// ------------------------------------------------------- coastal haze
// Low, wide puffs of sea mist that hug the coast, plus a valley haze layer.
function createHaze(low) {
  const rand = rng(13);
  const COUNT = low ? 130 : 320;
  const positions = new Float32Array(COUNT * 3);
  const sizes = new Float32Array(COUNT);
  const shades = new Float32Array(COUNT);

  let n = 0, guard = 0;
  while (n < COUNT && guard < COUNT * 12) {
    guard++;
    const a = rand() * Math.PI * 2;
    const r = 8000 + rand() * 4200;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const y = terrainHeight(x, z);
    if (y > 160) continue;
    positions[n * 3] = x;
    positions[n * 3 + 1] = Math.max(y, 0) + 15 + rand() * 140;
    positions[n * 3 + 2] = z;
    sizes[n] = 420 + rand() * 620;
    shades[n] = 0.35 + rand() * 0.5;
    n++;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aShade', new THREE.BufferAttribute(shades, 1));
  geo.setDrawRange(0, n);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uLit: { value: new THREE.Color(0xf3f6f8) },
      uShadow: { value: new THREE.Color(0xbfd0dc) },
      uHeight: { value: 0 },
      uOpacity: { value: 0.62 },
    },
    vertexShader: cloudVert,
    fragmentShader: cloudFrag,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}

// ----------------------------------------------------------------- world
export function createWorld(scene, opts = {}) {
  const low = !!opts.low;
  const sky = createSky();
  const ocean = createOcean(low);
  const terrain = createTerrain(low);
  const foliage = createFoliage(low);
  const city = createCity(CITY);
  const city2 = createCity({ ...CITY2, seed: 43, n: 17, tower: 340, radius: 1150 });
  const harbor = createHarbor();
  const airbase = createAirbase();
  const base = createBase();
  const cities = [city, city2];
  const clouds = createClouds(low);
  const haze = createHaze(low);

  scene.add(sky, ocean, terrain, foliage.mesh, clouds, haze);

  // Soft sun shadows on the scene, off on phones to keep the frame rate.
  if (!low) {
    terrain.receiveShadow = true;
    const sites = [...cities.map((c) => c.group), harbor.group, airbase.group, base.group];
    for (const g of sites) {
      g.traverse((o) => {
        if (o.isMesh || o.isInstancedMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
    }
  }

  function setReflection(tex, matrix) {
    const u = ocean.material.uniforms;
    u.tReflect.value = tex;
    u.uReflect.value.copy(matrix);
    u.uReflMix.value = 1;
  }
  for (const c of cities) scene.add(c.group);
  scene.add(harbor.group, airbase.group, base.group);
  scene.fog = new THREE.FogExp2(0xb3cbe0, 0.000032);
  const fogBase = 0.000032;

  return {
    terrainHeight,
    city,
    city2,
    cities,
    harbor,
    airbase,
    base,
    ocean,
    setReflection,
    weather: () => 0,
    update(elapsed, camera, jetPos, dt = 0.016) {
      sky.position.copy(camera.position);
      ocean.material.uniforms.uTime.value = elapsed;
      clouds.material.uniforms.uHeight.value = elapsed;
      haze.material.uniforms.uHeight.value = elapsed;
      for (const c of cities) {
        c.beacons.material.uniforms.uTime.value = elapsed;
        c.update(dt);
      }
      // ground haze thickens when you fly low
      const lowAir = 1 - sstep(150, 1600, camera.position.y);
      scene.fog.density = fogBase + 0.000042 * lowAir;
      foliage.update(jetPos);
    },
  };
}
