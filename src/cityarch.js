// SKYFORGE city architecture A: roof shapes on the existing blocks.
// Keywords from the reel: stepped massing, gable roof, mansard roof.
// One instanced mesh per effect per city. A piece hides itself when its
// block is destroyed. Game files stay untouched.
import * as THREE from 'three';

const st = {
  built: false, low: false, meshes: 0, dirty: null, lastCheck: 0, watch: [],
  feats: { stepped: 0, gable: 0, mansard: 0 },
};
window.__cityarch = st;

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function tex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const boxBase = (() => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); return g; })();
const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler();
const p4 = new THREE.Vector3(), s4 = new THREE.Vector3(), col4 = new THREE.Color();

function put(mesh, i, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  e4.set(rx, ry, rz); q4.setFromEuler(e4); p4.set(x, y, z); s4.set(sx, sy, sz);
  m4.compose(p4, q4, s4); mesh.setMatrixAt(i, m4);
}
function inst(group, geo, mat, n) {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
  mesh.count = n; mesh.frustumCulled = false;
  group.add(mesh); st.meshes++;
  return mesh;
}
function watch(mesh, i, blocks, x, y, z) {
  st.watch.push({ mesh, i, blocks, x, y, z, gone: false });
  if (!st.dirty) st.dirty = new Set();
  st.dirty.add(mesh);
}

// ------------------------------------------------------------- textures
function facadeTex() {
  const S = 256, cols = 6, rows = 10;
  const r = rng(77), lit = [];
  for (let i = 0; i < cols * rows; i++) lit.push(r());
  const draw = (glow) => (g) => {
    g.fillStyle = glow ? '#000' : '#b3aca0';
    g.fillRect(0, 0, S, S);
    const cw = S / cols, ch = S / rows;
    for (let y = 0; y < rows; y++) {
      if (!glow) { g.fillStyle = 'rgba(22,26,32,0.4)'; g.fillRect(0, y * ch, S, ch * 0.12); }
      for (let x = 0; x < cols; x++) {
        const v = lit[y * cols + x];
        const wx = x * cw + cw * 0.2, wy = y * ch + ch * 0.28, ww = cw * 0.6, wh = ch * 0.5;
        if (glow) {
          if (v < 0.16) { g.fillStyle = '#ffc478'; g.fillRect(wx, wy, ww, wh); }
          else if (v < 0.26) { g.fillStyle = '#9ec6ff'; g.fillRect(wx, wy, ww, wh); }
        } else {
          g.fillStyle = v < 0.26 ? '#ffe2b0' : '#3c4a5c';
          g.fillRect(wx, wy, ww, wh);
        }
      }
    }
  };
  return { map: tex(S, S, draw(false)), glow: tex(S, S, draw(true)) };
}

// slate roof atlas: column 0 plain (top cap), columns 1..4 slope faces
function mansardTex() {
  const T = 128;
  return tex(T * 5, T, (g) => {
    const wins = [0, 2, 1, 1, 2];
    for (let i = 0; i < 5; i++) {
      const x = i * T;
      const gr = g.createLinearGradient(0, 0, 0, T);
      gr.addColorStop(0, '#4c5665'); gr.addColorStop(1, '#2d343f');
      g.fillStyle = gr; g.fillRect(x, 0, T, T);
      g.strokeStyle = 'rgba(14,17,23,0.5)'; g.lineWidth = 2;
      for (let y = 0; y < T; y += 16) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + T, y); g.stroke(); }
      g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1;
      for (let y = 8; y < T; y += 16) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + T, y); g.stroke(); }
      const n = wins[i];
      for (let k = 0; k < n; k++) {
        const ww = T * 0.2, wx = x + T * (0.22 + k * 0.4), wy = T * 0.3, wh = T * 0.44;
        g.fillStyle = '#1b212a'; g.fillRect(wx - 5, wy - 7, ww + 10, wh + 12);
        g.fillStyle = (k + i) % 3 ? '#ffdca4' : '#9fc8ff';
        g.fillRect(wx, wy, ww, wh);
        g.fillStyle = '#1b212a';
        g.fillRect(wx + ww * 0.44, wy, ww * 0.12, wh);
        g.fillRect(wx, wy + wh * 0.46, ww, wh * 0.07);
      }
    }
  });
}

// ------------------------------------------------------------- geometries
// gable roof: two slopes that meet in a ridge, triangle of wall at each end
function gableGeo() {
  const pos = [], col = [], nor = [];
  const ROOF = [0.5, 0.29, 0.21], WALL = [0.82, 0.78, 0.7];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const tri = (A, B, C, k) => {
    a.set(...A); b.set(...B); c.set(...C);
    b.sub(a); c.sub(a); b.cross(c).normalize();
    for (const p of [A, B, C]) { pos.push(p[0], p[1], p[2]); col.push(k[0], k[1], k[2]); nor.push(b.x, b.y, b.z); }
  };
  const quad = (A, B, C, D, k) => { tri(A, B, C, k); tri(A, C, D, k); };
  const x = 0.5, z = 0.5;
  quad([-x, 0, z], [x, 0, z], [x, 1, 0], [-x, 1, 0], ROOF);
  quad([x, 0, -z], [-x, 0, -z], [-x, 1, 0], [x, 1, 0], ROOF);
  tri([x, 0, z], [x, 0, -z], [x, 1, 0], WALL);
  tri([-x, 0, -z], [-x, 0, z], [-x, 1, 0], WALL);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// mansard roof: steep slate face, flat top, dormer windows in the atlas
function mansardGeo() {
  const b = 0.5, t = 0.34, pos = [], uv = [], idx = [];
  let v = 0;
  const faces = [
    [[-b, b], [b, b], [t, t], [-t, t]],
    [[b, b], [b, -b], [t, -t], [t, t]],
    [[b, -b], [-b, -b], [-t, -t], [t, -t]],
    [[-b, -b], [-b, b], [-t, t], [-t, -t]],
  ];
  faces.forEach((f, fi) => {
    for (let k = 0; k < 4; k++) pos.push(f[k][0], k >= 2 ? 1 : 0, f[k][1]);
    const u0 = (fi + 1) / 5, u1 = (fi + 2) / 5;
    uv.push(u0, 0, u1, 0, u1, 1, u0, 1);
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    v += 4;
  });
  pos.push(-t, 1, -t, -t, 1, t, t, 1, t, t, 1, -t);
  uv.push(0.02, 0.02, 0.18, 0.02, 0.18, 0.98, 0.02, 0.98);
  idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ build
function build(sf) {
  st.low = Math.min(window.innerWidth, window.innerHeight) < 820 || matchMedia('(pointer: coarse)').matches;
  const low = st.low;
  const F = facadeTex();
  const facMat = new THREE.MeshStandardMaterial({
    map: F.map, emissiveMap: F.glow, emissive: 0xffb066, emissiveIntensity: 0.75,
    roughness: 0.62, metalness: 0.18, envMapIntensity: 1.1,
  });
  const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 });
  const manMat = new THREE.MeshStandardMaterial({ map: mansardTex(), roughness: 0.62, metalness: 0.2 });
  const gGeo = gableGeo(), mGeo = mansardGeo();
  const cap = low ? { st: 5, gb: 9, mn: 5 } : { st: 10, gb: 22, mn: 13 };

  for (const c of sf.world.cities || []) {
    const y0 = c.y - 8;
    const blocks = c.blocks || [];
    const rand = rng((c.x * 7 + c.z * 13 + 3) | 0);
    const tallest = new Set(blocks.slice().sort((a, b) => b.h - a.h).slice(0, 6));
    const stepped = [], gable = [], mansard = [];
    for (const b of blocks) {
      if (b.h >= 120 && !tallest.has(b) && stepped.length < cap.st) stepped.push(b);
      else if (b.h < 88 && gable.length < cap.gb) gable.push(b);
      else if (b.h < 170 && mansard.length < cap.mn) mansard.push(b);
    }

    // 1. stepped massing: floor block on floor block, narrower as it rises
    const tiers = [];
    for (const b of stepped) {
      const h1 = Math.max(9, b.h * 0.15), h2 = Math.max(7, b.h * 0.11);
      tiers.push({ b, y: b.h - 3, w: 0.76, h: h1 + 3 });
      tiers.push({ b, y: b.h + h1 - 2, w: 0.5, h: h2 + 2 });
      if (!low && b.h > 230) tiers.push({ b, y: b.h + h1 + h2 - 1, w: 0.28, h: b.h * 0.09 + 1 });
    }
    if (tiers.length) {
      const mesh = inst(c.group, boxBase, facMat, tiers.length);
      tiers.forEach((t, i) => {
        const b = t.b;
        put(mesh, i, b.x, y0 + t.y, b.z, b.w * t.w, t.h, b.d * t.w);
        const v = 0.9 + rand() * 0.14;
        col4.setRGB(v, v * 0.98, v * 0.94);
        mesh.setColorAt(i, col4);
        watch(mesh, i, [b], b.x, y0 + t.y, b.z);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      st.feats.stepped += stepped.length;
    }

    // 2. gable roof on the low houses
    if (gable.length) {
      const mesh = inst(c.group, gGeo, roofMat, gable.length);
      gable.forEach((b, i) => {
        const rh = Math.min(b.w, b.d) * (0.26 + rand() * 0.14);
        const rot = rand() < 0.5 ? 0 : Math.PI / 2;
        const y = y0 + b.h + 0.72;
        put(mesh, i, b.x, y, b.z, (rot ? b.d : b.w) * 1.05, rh, (rot ? b.w : b.d) * 1.05, 0, rot, 0);
        const v = 0.74 + rand() * 0.42;
        col4.setRGB(v, v * (0.86 + rand() * 0.16), v * (0.82 + rand() * 0.24));
        mesh.setColorAt(i, col4);
        watch(mesh, i, [b], b.x, y, b.z);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      st.feats.gable += gable.length;
    }

    // 3. mansard roof: steep slate slope, flat top, windows in it
    if (mansard.length) {
      const mesh = inst(c.group, mGeo, manMat, mansard.length);
      mansard.forEach((b, i) => {
        const mh = 9 + rand() * 7;
        const rot = rand() < 0.5 ? 0 : Math.PI / 2;
        const y = y0 + b.h + 0.72;
        put(mesh, i, b.x, y, b.z, (rot ? b.d : b.w) * 1.03, mh, (rot ? b.w : b.d) * 1.03, 0, rot, 0);
        const v = 0.8 + rand() * 0.3;
        col4.setRGB(v, v, v * 1.04);
        mesh.setColorAt(i, col4);
        watch(mesh, i, [b], b.x, y, b.z);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      st.feats.mansard += mansard.length;
    }
  }
  st.built = true;
  console.info('[skyforge] city architecture A:', JSON.stringify(st.feats));
}

function hideDead(now) {
  if (now - st.lastCheck < 120 || !st.dirty) return;
  st.lastCheck = now;
  let any = false;
  for (const w of st.watch) {
    if (w.gone) continue;
    let dead = false;
    for (const b of w.blocks) if (b.health <= 0 || b.fall >= 0) { dead = true; break; }
    if (!dead) continue;
    w.gone = true;
    m4.makeScale(1e-4, 1e-4, 1e-4); m4.setPosition(w.x, w.y, w.z);
    w.mesh.setMatrixAt(w.i, m4);
    st.dirty.add(w.mesh); any = true;
  }
  if (any) for (const mesh of st.dirty) mesh.instanceMatrix.needsUpdate = true;
}

let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const sf = window.__skyforge;
  if (!sf) return;
  if (!st.built) {
    if (now - last < 150) return;
    last = now;
    if (!sf.world || !sf.world.cities || !sf.scene) return;
    try { build(sf); } catch (e) { st.built = true; console.warn('[skyforge] city arch A failed', e); }
    return;
  }
  hideDead(now);
}
requestAnimationFrame(frame);
