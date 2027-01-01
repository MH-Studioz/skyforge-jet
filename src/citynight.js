// SKYFORGE city night layer: random extra lit windows at night, glowing
// billboards on tall towers, and small boats that sail and leave white wakes.
// Runs as its own layer; the big game files stay untouched.
import * as THREE from 'three';

const st = {
  built: false, low: false, t: 0, env: '', spec: null,
  winU: { value: 0 }, mats: [], ads: [], panels: [], boats: [],
};

// ------------------------------------------------------------------ windows
function patchCity(sf) {
  const seen = new Set();
  for (const c of sf.world.cities || []) {
    c.group.traverse((o) => {
      const m = o.material;
      if (!m || !m.emissiveMap || seen.has(m)) return;
      seen.add(m);
      st.mats.push(m);
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (shader, renderer) => {
        if (typeof prev === 'function') prev.call(m, shader, renderer);
        shader.uniforms.uNwAmt = st.winU;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vNwP;')
          .replace('#include <begin_vertex>', [
            '#include <begin_vertex>',
            '  vec4 nwP = vec4(transformed, 1.0);',
            '#ifdef USE_INSTANCING',
            '  nwP = instanceMatrix * nwP;',
            '#endif',
            '  nwP = modelMatrix * nwP;',
            '  vNwP = nwP.xyz;',
          ].join('\n'));
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uNwAmt;\nvarying vec3 vNwP;')
          .replace('#include <emissivemap_fragment>', [
            '#include <emissivemap_fragment>',
            '  if (uNwAmt > 0.001) {',
            '    vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz);',
            '    if (abs(wn.y) < 0.5) {',
            '      float u = abs(wn.x) > 0.5 ? vNwP.z : vNwP.x;',
            '      vec2 cell = vec2(u / 5.4, (vNwP.y - 60.0) / 3.6);',
            '      vec2 id = floor(cell);',
            '      vec2 f = fract(cell);',
            '      float face = dot(wn, vec3(13.1, 0.0, 29.7));',
            '      float h = fract(sin(dot(id + face, vec2(127.1, 311.7))) * 43758.5453);',
            '      float h2 = fract(sin(dot(id, vec2(269.5, 183.3)) + face) * 43758.5453);',
            '      float wx = smoothstep(0.22, 0.30, f.x) * (1.0 - smoothstep(0.70, 0.78, f.x));',
            '      float wy = smoothstep(0.26, 0.34, f.y) * (1.0 - smoothstep(0.68, 0.76, f.y));',
            '      float lit = step(0.70, h) * (0.35 + 0.65 * step(0.35, h2));',
            '      vec3 wc = mix(vec3(1.0, 0.72, 0.40), vec3(1.0, 0.90, 0.70), h2);',
            '      totalEmissiveRadiance += wc * (lit * wx * wy * uNwAmt * 2.6);',
            '    }',
            '  }',
          ].join('\n'));
      };
      m.needsUpdate = true;
    });
  }
}

// ---------------------------------------------------------------- billboards
const AD_DEFS = [
  ['SKYFORGE', '#0b1a3a', '#1f6fd0', '#ffd166', 'FLY FREE'],
  ['NOVA', '#3a0a1e', '#d0206a', '#ffe0f0', 'COLA'],
  ['PULSE', '#062b29', '#0bb5a5', '#eafffb', 'ENERGY'],
  ['AURA', '#2a1240', '#8b3fe0', '#ffd8ff', 'MOBILE'],
  ['JETFUEL', '#3a1505', '#ff7a1a', '#fff2d8', 'GO FAST'],
  ['ORBIT', '#0a2a14', '#3cd06a', '#f0ffe8', 'AIRLINES'],
];

function adTexture(def) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 256, 128);
  gr.addColorStop(0, def[1]);
  gr.addColorStop(1, def[2]);
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 128);
  g.globalAlpha = 0.22;
  g.fillStyle = '#ffffff';
  g.beginPath(); g.arc(210, 26, 54, 0, 6.3); g.fill();
  g.beginPath(); g.arc(30, 118, 40, 0, 6.3); g.fill();
  g.globalAlpha = 1;
  g.strokeStyle = def[3]; g.lineWidth = 4;
  g.strokeRect(7, 7, 242, 114);
  g.fillStyle = def[3];
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 44px "Chakra Petch", "Barlow", Arial, sans-serif';
  g.fillText(def[0], 128, 54, 226);
  g.font = '700 18px "Barlow", Arial, sans-serif';
  g.globalAlpha = 0.85;
  g.fillText(def[4], 128, 96, 200);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildBillboards(sf) {
  for (let i = 0; i < AD_DEFS.length; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: adTexture(AD_DEFS[i]), color: 0xffffff, toneMapped: false, fog: true, side: THREE.FrontSide,
    });
    st.ads.push(mat);
  }
  const perCity = st.low ? 3 : 5;
  const faces = st.low ? 1 : 2;
  const geo = new THREE.PlaneGeometry(1, 1);
  let adN = 0;
  for (const c of sf.world.cities || []) {
    const blocks = (c.blocks || []).filter((b) => b.h > 150).sort((a, b) => b.h - a.h);
    const pick = blocks.slice(0, perCity);
    for (const b of pick) {
      const y0 = c.y - 8;
      const bw = Math.min(b.w * 0.82, 46);
      const bh = Math.min(15, bw * 0.5);
      const cy = y0 + b.h * 0.74;
      for (let f = 0; f < faces; f++) {
        const mat = st.ads[adN++ % st.ads.length];
        const mesh = new THREE.Mesh(geo, mat);
        if (f === 0) {
          mesh.position.set(b.x, cy, b.z + b.d / 2 + 0.6);
          mesh.scale.set(bw, bh, 1);
        } else {
          mesh.position.set(b.x + b.w / 2 + 0.6, cy, b.z);
          mesh.rotation.y = Math.PI / 2;
          mesh.scale.set(Math.min(b.d * 0.82, 46), bh, 1);
        }
        sf.scene.add(mesh);
        st.panels.push({ mesh, mat, block: b });
      }
    }
  }
}

// ------------------------------------------------------------ boats + wakes
const BOAT_LINES = [
  // start x, z; dir x, z; speed; span (matches the sea wake lines)
  [1800, 5400, 1.0, 0.18, 9, 26000],
  [-6200, 2600, 0.6, -1.0, 7, 28000],
  [5200, 7600, -1.0, 0.12, 11, 32000],
];
const WAKE_N = 22;

function wakeMat() {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0xf2f7fb) }, uI: { value: 0.6 } },
    vertexShader: `
      attribute float aA;
      varying float vA;
      varying float vU;
      void main() {
        vA = aA; vU = uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uI;
      uniform vec3 uColor;
      varying float vA;
      varying float vU;
      void main() {
        float edge = pow(clamp(1.0 - abs(vU * 2.0 - 1.0), 0.0, 1.0), 1.3);
        float a = (1.0 - vA) * edge * uI;
        gl_FragColor = vec4(uColor, a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide,
  });
}

function makeWake(scene) {
  const n = WAKE_N;
  const pos = new Float32Array(n * 2 * 3);
  const age = new Float32Array(n * 2);
  const uv = new Float32Array(n * 2 * 2);
  const idx = [];
  for (let i = 0; i < n; i++) {
    age[i * 2] = age[i * 2 + 1] = i / (n - 1);
    uv[i * 2 * 2] = 0; uv[i * 2 * 2 + 1] = 0;
    uv[i * 2 * 2 + 2] = 1; uv[i * 2 * 2 + 3] = 1;
    if (i < n - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aA', new THREE.BufferAttribute(age, 1));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mat = wakeMat();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  scene.add(mesh);
  const pts = [];
  for (let i = 0; i < n; i++) pts.push(new THREE.Vector3());
  return { mesh, geo, mat, pts, inited: false };
}

function buildBoats(sf) {
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x2c343c, roughness: 0.6, metalness: 0.3 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.55, metalness: 0.15 });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x9a4a2c, roughness: 0.7, metalness: 0.2 });
  const nBoat = st.low ? 2 : 3;
  for (let i = 0; i < nBoat; i++) {
    const L = BOAT_LINES[i];
    const len = Math.hypot(L[2], L[3]);
    const dx = L[2] / len, dz = L[3] / len;
    const g = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(24, 3.4, 6.4), hullMat);
    hull.position.y = 1.4;
    g.add(hull);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(3.2, 8, 4), hullMat);
    bow.rotation.z = -Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.scale.set(0.72, 1, 1);
    bow.position.set(16, 1.4, 0);
    g.add(bow);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(8, 3.6, 4.8), cabinMat);
    cabin.position.set(-4, 4.9, 0);
    g.add(cabin);
    const stack = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.6, 1.4), deckMat);
    stack.position.set(-7, 8, 0);
    g.add(stack);
    g.rotation.y = Math.atan2(-dz, dx);
    sf.scene.add(g);
    const wake = makeWake(sf.scene);
    st.boats.push({ g, wake, sx: L[0], sz: L[1], dx, dz, speed: L[4], span: L[5], trav: 0 });
  }
}

const wakeTan = new THREE.Vector3();
const wakeSide = new THREE.Vector3();
function tickBoats(dt) {
  for (const b of st.boats) {
    b.trav += b.speed * dt;
    if (b.trav > b.span) { b.trav = 0; b.wake.inited = false; }
    const x = b.sx + b.dx * b.trav;
    const z = b.sz + b.dz * b.trav;
    b.g.position.set(x, 0.4 + Math.sin(st.t * 1.3 + b.sx) * 0.35, z);
    b.g.rotation.z = Math.sin(st.t * 1.1 + b.sz) * 0.025;
    // wake ribbon
    const w = b.wake;
    const pts = w.pts;
    const tip = wakeTan.set(x - b.dx * 11, 0.55, z - b.dz * 11).clone();
    if (!w.inited) {
      for (let i = 0; i < pts.length; i++) pts[i].copy(tip);
      w.inited = true;
    } else if (pts[0].distanceTo(tip) > 6) {
      for (let i = pts.length - 1; i > 0; i--) pts[i].copy(pts[i - 1]);
      pts[0].copy(tip);
    } else {
      pts[0].copy(tip);
    }
    const arr = w.geo.attributes.position.array;
    const sx = -b.dz, sz = b.dx;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const k = i / (pts.length - 1);
      wakeSide.set(sx, 0, sz);
      const wid = 3.2 + 11 * k;
      const o = i * 6;
      arr[o] = p.x + wakeSide.x * wid; arr[o + 1] = p.y; arr[o + 2] = p.z + wakeSide.z * wid;
      arr[o + 3] = p.x - wakeSide.x * wid; arr[o + 4] = p.y; arr[o + 5] = p.z - wakeSide.z * wid;
    }
    w.geo.attributes.position.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ palette
function envNow(sf) {
  try {
    if (sf.mode === 'menu' || sf.mode === 'over') return 'day';
    if (window.__skylife && window.__skylife.active) return 'dusk';
    const m = sf.game && sf.game.mission;
    if (m && m.night) return 'night';
    if (m && m.storm) return 'storm';
  } catch (e) { /* fall through */ }
  return 'day';
}

const WIN_AMT = { day: 0, dusk: 0.55, night: 1.0, storm: 0.28 };
const AD_COL = { day: 0x2a2e35, dusk: 0x9c8474, night: 0xffffff, storm: 0x6a7078 };

function applyEnv(sf, env) {
  st.env = env;
  st.winU.value = WIN_AMT[env] == null ? 0 : WIN_AMT[env];
  const col = AD_COL[env] == null ? 0x2a2e35 : AD_COL[env];
  for (const m of st.ads) m.color.setHex(col);
}

// -------------------------------------------------------------------- boot
function build(sf) {
  st.low = Math.min(window.innerWidth, window.innerHeight) < 820 ||
    matchMedia('(pointer: coarse)').matches;
  try { patchCity(sf); } catch (e) { console.warn('[skyforge] night windows failed', e); }
  try { buildBillboards(sf); } catch (e) { st.panels = []; }
  try { buildBoats(sf); } catch (e) { st.boats = []; }
  applyEnv(sf, envNow(sf));
  st.built = true;
}

let last = 0, lastT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const sf = window.__skyforge;
  if (!sf) return;
  if (!st.built) {
    if (now - last < 150) return;
    last = now;
    if (!sf.world || !sf.world.cities || !sf.scene || !sf.renderer) return;
    try { build(sf); } catch (e) { st.built = true; console.warn('[skyforge] city night failed', e); }
    return;
  }
  const dt = lastT ? Math.min(0.08, (now - lastT) / 1000) : 0.016;
  lastT = now;
  st.t += dt;
  const env = envNow(sf);
  if (env !== st.env) applyEnv(sf, env);
  // hide a sign when its tower is hit and starts to come down
  for (const p of st.panels) {
    const dead = p.block && p.block.health <= 0;
    if (dead !== p.mesh.__dead) { p.mesh.visible = !dead; p.mesh.__dead = dead; }
  }
  try { tickBoats(dt); } catch (e) { /* keep going */ }
}

requestAnimationFrame(frame);
window.__citynight = st;
