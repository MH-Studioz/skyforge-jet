import * as THREE from 'three';

// Sun direction shared by the sky, the ocean and the lights.
// Low sun behind the start view, so the coast and the city are front-lit.
export const SUN_DIR = new THREE.Vector3(-0.52, 0.30, 0.80).normalize();
export const CITY = { x: 3600, z: -2800, y: 120 };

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

// --------------------------------------------------------- ridged terrain
// Ridged fractal: 1 - |noise| turned into sharp mountain crests.
export function terrainHeight(x, z) {
  const S = 0.00062;
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < 6; i++) {
    const n = vnoise(x * S * freq + 31.7, z * S * freq - 12.3);
    const ridge = 1 - Math.abs(n * 2 - 1);
    sum += Math.pow(ridge, 2.1) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  const h = sum / norm;

  const island = 1 - sstep(8000, 13800, Math.hypot(x, z));      // sea at the edges
  const flat = sstep(1500, 3000, Math.hypot(x - CITY.x, z - CITY.z)); // city plateau
  let y = (h - 0.38) * 1500 * island;
  y = y * flat + CITY.y * (1 - flat);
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
  gl_FragColor = vec4(col, 1.0);
}`;

export function createSky(radius = 42000) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: SUN_DIR.clone() },
      uZenith: { value: new THREE.Color(0x173a72) },
      uHorizon: { value: new THREE.Color(0xadc8e0) },
      uSunColor: { value: new THREE.Color(0xffe3b4) },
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
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const oceanFrag = `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uDeep;
uniform vec3 uHorizon;
varying vec3 vWorldPos;

// Wave spectrum: a sum of directional waves. Returns the surface slope.
vec2 waveGrad(vec2 p, float t) {
  vec2 g = vec2(0.0);
  vec2 d; float f, s, a;

  d = normalize(vec2( 1.0,  0.35)); f = 0.0110; s = 1.10; a = 0.55;
  g += d * cos(dot(p, d) * f + t * s) * f * a;
  d = normalize(vec2(-0.65, 0.75)); f = 0.0240; s = 1.60; a = 0.34;
  g += d * cos(dot(p, d) * f + t * s + 1.7) * f * a;
  d = normalize(vec2( 0.25, 1.0)); f = 0.0520; s = 2.20; a = 0.20;
  g += d * cos(dot(p, d) * f + t * s + 3.1) * f * a;
  d = normalize(vec2(-1.0, -0.2)); f = 0.1500; s = 3.10; a = 0.10;
  g += d * cos(dot(p, d) * f + t * s + 5.2) * f * a;
  d = normalize(vec2( 0.8, -0.6)); f = 0.4200; s = 4.40; a = 0.045;
  g += d * cos(dot(p, d) * f + t * s + 2.4) * f * a;
  return g;
}

void main() {
  vec2 p = vWorldPos.xz;
  vec2 grad = waveGrad(p, uTime);
  vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 R = reflect(-V, N);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);

  vec3 skyRefl = mix(uHorizon, uSkyColor, clamp(R.y * 1.4, 0.0, 1.0));
  vec3 col = mix(uDeep, skyRefl, clamp(0.05 + fres * 0.95, 0.0, 1.0));

  float spec = pow(max(dot(R, uSunDir), 0.0), 140.0);
  col += uSunColor * spec * 6.0;

  // glitter on the short waves
  float glint = pow(max(dot(N, normalize(uSunDir + V)), 0.0), 400.0);
  col += uSunColor * glint * 2.0;

  float dist = length(cameraPosition - vWorldPos);
  col = mix(col, uHorizon, smoothstep(9000.0, 30000.0, dist) * 0.85);

  gl_FragColor = vec4(col, 1.0);
}`;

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
    },
    vertexShader: oceanVert,
    fragmentShader: oceanFrag,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  mesh.frustumCulled = false;
  return mesh;
}

// -------------------------------------------------------------- terrain
function createTerrain(low) {
  const SIZE = 30000, SEG = low ? 200 : 300;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const sand = new THREE.Color(0xcfba8d);
  const grass = new THREE.Color(0x3f6231);
  const rock = new THREE.Color(0x5f5a51);
  const snow = new THREE.Color(0xf1f6fb);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = terrainHeight(x, z);
    pos.setY(i, y);

    if (y < 26) c.copy(sand);
    else if (y < 460) c.copy(grass).lerp(rock, sstep(300, 460, y));
    else c.copy(rock).lerp(snow, sstep(640, 800, y));
    c.offsetHSL(0, 0, (hash2(x * 0.01, z * 0.01) - 0.5) * 0.05);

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
function createFoliage(low) {
  const rand = rng(7);
  const COUNT = low ? 1200 : 2600;
  const geo = new THREE.ConeGeometry(1, 1, 6, 1);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x2d4728, roughness: 0.92, metalness: 0.0, flatShading: true,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  let n = 0, guard = 0;
  while (n < COUNT && guard < COUNT * 14) {
    guard++;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 8500;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const y = terrainHeight(x, z);
    if (y < 45 || y > 640) continue;
    if (Math.hypot(x - CITY.x, z - CITY.z) < 1900) continue;

    const h = 24 + rand() * 34;
    p.set(x, y - 2, z);
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    s.set(h * 0.30, h, h * 0.30);
    m.compose(p, q, s);
    mesh.setMatrixAt(n, m);
    n++;
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  return mesh;
}

// ----------------------------------------------------------------- city
function windowTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = '#8b95a2';
  g.fillRect(0, 0, 64, 64);
  const rand = rng(3);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const r = rand();
      g.fillStyle = r < 0.12 ? '#ffe2ad' : r < 0.5 ? '#39485a' : '#6d7987';
      g.fillRect(x * 4 + 1, y * 4 + 1, 2, 2);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function createCity() {
  const rand = rng(21);
  const N = 21, STEP = 132;
  const blocks = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x = CITY.x + (i - N / 2) * STEP + (rand() - 0.5) * 22;
      const z = CITY.z + (j - N / 2) * STEP + (rand() - 0.5) * 22;
      if (Math.hypot(x - CITY.x, z - CITY.z) > 1380) continue;
      if (rand() < 0.24) continue;
      blocks.push({
        x, z,
        w: 46 + rand() * 40,
        d: 46 + rand() * 40,
        h: 55 + Math.pow(rand(), 2.3) * 430,
      });
    }
  }

  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const tex = windowTexture();
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    color: 0xb9c4d0,
    metalness: 0.35,
    roughness: 0.55,
    emissiveMap: tex,
    emissive: new THREE.Color(0x243449),
    emissiveIntensity: 0.35,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, blocks.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  blocks.forEach((b, i) => {
    p.set(b.x, CITY.y - 8, b.z);
    s.set(b.w, b.h, b.d);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  return mesh;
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
  a *= 0.42;
  vec3 col = mix(uShadow, uLit, clamp(vShade * 0.75 + n * 0.35, 0.0, 1.0));
  gl_FragColor = vec4(col, a);
}`;

function createClouds(low) {
  const rand = rng(5);
  const COUNT = low ? 850 : 1700;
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
  const city = createCity();
  const clouds = createClouds(low);

  scene.add(sky, ocean, terrain, foliage, city, clouds);
  scene.fog = new THREE.FogExp2(0xb3cbe0, 0.000032);

  return {
    terrainHeight,
    weather: () => 0,
    update(elapsed, camera) {
      sky.position.copy(camera.position);
      ocean.material.uniforms.uTime.value = elapsed;
      clouds.material.uniforms.uHeight.value = elapsed;
    },
  };
}
