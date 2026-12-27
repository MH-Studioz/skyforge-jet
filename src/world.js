import * as THREE from 'three';

// Sun direction shared by the sky, the ocean and the lights.
// Low sun behind the start view, so the coast and the city are front-lit.
export const SUN_DIR = new THREE.Vector3(-0.52, 0.30, 0.80).normalize();
export const CITY = { x: 3600, z: -2800, y: 120 };
// A storm cell out at sea: stronger swell, whitecaps and a dark sky.
export const STORM = { x: 5200, z: 4200 };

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
  const flat = sstep(1500, 3000, Math.hypot(x - CITY.x, z - CITY.z)); // city plateau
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

  y = y * flat + CITY.y * (1 - flat);

  // sea stacks near the coast
  if (island > 0.02 && y < 260) {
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
uniform vec2 uStorm;
uniform sampler2D uCoast;
varying vec3 vWorldPos;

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
  g += d * cos(dot(p, d) * f + t * s + 5.2) * f * a;
  d = normalize(vec2( 0.8, -0.6)); f = 0.4200; s = 4.40; a = 0.045;
  g += d * cos(dot(p, d) * f + t * s + 2.4) * f * a;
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
  grad += whirl(p, uTime, vec2(3800.0, 5600.0), 420.0);
  grad += whirl(p, uTime, vec2(-5600.0, -3200.0), 340.0);
  vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 R = reflect(-V, N);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);

  // the storm cell darkens the water under it
  vec3 deep = mix(uDeep, uDeep * vec3(0.45, 0.52, 0.60), clamp((swell - 1.0) * 0.45, 0.0, 0.8));
  vec3 skyRefl = mix(uHorizon, uSkyColor, clamp(R.y * 1.4, 0.0, 1.0));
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
  w += wake(p, uTime, vec2(1800.0, 5400.0), normalize(vec2(1.0, 0.18)), 9.0, 26000.0);
  w += wake(p, uTime, vec2(-6200.0, 2600.0), normalize(vec2(0.6, -1.0)), 7.0, 28000.0);
  w += wake(p, uTime, vec2(5200.0, 7600.0), normalize(vec2(-1.0, 0.12)), 11.0, 32000.0);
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
// Trees that bend away from the jet when it passes low over them.
const BEND_RADIUS = 420;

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
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const rand = rng(seed);

  const GRID_X = style === 2 ? 8 : 10;
  const GRID_Y = 12;
  const cw = S / GRID_X;
  const ch = S / GRID_Y;

  g.fillStyle = style === 1 ? '#b7ae9e' : style === 2 ? '#5f6772' : '#99a5b3';
  g.fillRect(0, 0, S, S);

  // concrete grain
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(0,0,0,${0.015 + rand() * 0.045})`;
    g.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2);
  }
  // rain streaks down the wall
  for (let i = 0; i < 24; i++) {
    const x = rand() * S;
    const grd = g.createLinearGradient(x, 0, x, S);
    grd.addColorStop(0, 'rgba(24,30,38,0.16)');
    grd.addColorStop(1, 'rgba(24,30,38,0)');
    g.fillStyle = grd;
    g.fillRect(x, 0, 1 + rand() * 3, S);
  }

  for (let y = 0; y < GRID_Y; y++) {
    // floor slab
    g.fillStyle = 'rgba(16,20,26,0.30)';
    g.fillRect(0, y * ch + ch - 1.6, S, 1.6);
    for (let x = 0; x < GRID_X; x++) {
      const px = x * cw + 1.4;
      const py = y * ch + 1.7;
      const w = cw - 2.8;
      const h = ch - 3.6;
      const r = rand();
      g.fillStyle = style === 2 ? '#26313d' : '#31445a';
      g.fillRect(px, py, w, h);
      if (r < 0.3) {
        g.fillStyle = rand() < 0.72
          ? `rgba(255,212,148,${0.5 + rand() * 0.45})`
          : `rgba(178,222,255,${0.45 + rand() * 0.4})`;
        g.fillRect(px, py, w, h);
      } else if (r < 0.46) {
        g.fillStyle = 'rgba(252,238,206,0.34)';   // half-closed blinds
        g.fillRect(px, py, w, h * 0.45);
      }
      g.fillStyle = 'rgba(255,255,255,0.20)';     // sky reflection on glass
      g.fillRect(px, py, w * 0.42, 1.4);
      g.strokeStyle = 'rgba(10,14,20,0.75)';
      g.lineWidth = 1;
      g.strokeRect(px - 0.5, py - 0.5, w + 1, h + 1);
    }
  }

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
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
      emissive: new THREE.Color(0x1b2634),
      emissiveIntensity: 0.5,
    });

    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.frustumCulled = false;
    list.forEach((b, i) => {
      b.mesh = mesh;
      b.index = i;
      b.health = 100;
      b.char = 0;
      b.fall = -1;
      b.shade = 0.72 + ((i * 37) % 29) / 100;
      p.set(b.x, CITY.y - 8, b.z);
      s.set(b.w, b.h, b.d);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      tint.setRGB(b.shade, b.shade * 0.98, b.shade * 0.95);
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

  const beacons = makeBeacons(tops);
  group.add(beacons.points);

  // ------------------------------------------------------------ damage
  const burns = [];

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

  function update(dt) {
    for (let i = burns.length - 1; i >= 0; i--) {
      const b = burns[i];
      if (!b.burning || b.h <= 8) burns.splice(i, 1);
    }
    for (const b of blocks) {
      if (b.fall < 0) continue;
      if (b.afterH === undefined) b.afterH = b.h;
      b.fall += dt;
      const t = Math.min(1, b.fall / 2.2);
      const ease = t * t;
      b.h = Math.max(7, b.afterH * (1 - ease * 0.95));
      applyMatrix(b);
      if (t >= 1) { b.fall = -1; b.burning = false; }
    }
  }

  return { group, beacons, blocks, burns, damageAt, hitTest, update };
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
  const COUNT = low ? 200 : 460;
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
  const city = createCity();
  const clouds = createClouds(low);
  const haze = createHaze(low);

  scene.add(sky, ocean, terrain, foliage.mesh, city.group, clouds, haze);
  scene.fog = new THREE.FogExp2(0xb3cbe0, 0.000032);
  const fogBase = 0.000032;

  return {
    terrainHeight,
    city,
    weather: () => 0,
    update(elapsed, camera, jetPos, dt = 0.016) {
      sky.position.copy(camera.position);
      ocean.material.uniforms.uTime.value = elapsed;
      clouds.material.uniforms.uHeight.value = elapsed;
      haze.material.uniforms.uHeight.value = elapsed;
      city.beacons.material.uniforms.uTime.value = elapsed;
      city.update(dt);
      // ground haze thickens when you fly low
      const lowAir = 1 - sstep(150, 1600, camera.position.y);
      scene.fog.density = fogBase + 0.000042 * lowAir;
      foliage.update(jetPos);
    },
  };
}
