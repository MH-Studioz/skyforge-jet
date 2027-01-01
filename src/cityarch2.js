// SKYFORGE city architecture B: tower skins and roofs.
// Keywords from the reel: curtain wall, deconstructivism, green roof.
// One instanced mesh per effect per city. A piece hides itself when its
// block is destroyed. Game files stay untouched.
import * as THREE from 'three';

const st = {
  built: false, low: false, meshes: 0, dirty: null, lastCheck: 0, watch: [],
  feats: { curtain: 0, deconstruct: 0, green: 0, trees: 0 },
};
window.__cityarch2 = st;

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function tex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const boxBase = (() => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); return g; })();
const boxMid = new THREE.BoxGeometry(1, 1, 1);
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

// glass curtain wall: blue mirror panes in a thin metal grid, a few lit rooms
function cwTex() {
  const S = 256, cols = 8, rows = 8;
  const r = rng(31), v = [];
  for (let i = 0; i < cols * rows; i++) v.push(r());
  const draw = (glow) => (g) => {
    g.fillStyle = glow ? '#000' : '#22384e'; g.fillRect(0, 0, S, S);
    if (!glow) {
      const gr = g.createLinearGradient(0, 0, S, S);
      gr.addColorStop(0, '#86accc'); gr.addColorStop(0.45, '#3d5f80'); gr.addColorStop(1, '#223a52');
      g.fillStyle = gr; g.fillRect(0, 0, S, S);
    }
    const cw = S / cols, ch = S / rows;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const k = v[y * cols + x];
      if (glow) {
        if (k < 0.13) { g.fillStyle = '#ffc478'; g.fillRect(x * cw + 3, y * ch + 4, cw - 6, ch - 8); }
        else if (k < 0.2) { g.fillStyle = '#a8ccff'; g.fillRect(x * cw + 3, y * ch + 4, cw - 6, ch - 8); }
      } else if (k < 0.2) { g.fillStyle = 'rgba(214,236,255,0.26)'; g.fillRect(x * cw + 2, y * ch + 3, cw - 4, ch - 6); }
    }
    if (!glow) {
      g.fillStyle = '#d2dbe4';
      for (let x = 0; x <= cols; x++) g.fillRect(x * cw - 1.5, 0, 3, S);
      for (let y = 0; y <= rows; y++) g.fillRect(0, y * ch - 1, S, 2);
    }
  };
  return { map: tex(S, S, draw(false)), glow: tex(S, S, draw(true)) };
}

// tilted broken-up volumes for deconstructivism towers
const SHARDS = [
  [0.22, 0.84, -0.1, 0.56, 0.34, 0.5, 0.12, 0.35, 0.24],
  [-0.24, 0.98, 0.14, 0.44, 0.26, 0.48, 0.2, -0.28, -0.2],
  [0.04, 1.22, 0.02, 0.34, 0.24, 0.32, -0.28, 0.55, 0.3],
  [0.46, 0.56, 0.1, 0.24, 0.56, 0.64, 0.06, 0.12, -0.24],
  [-0.36, 0.42, -0.28, 0.3, 0.42, 0.36, -0.12, 0.7, 0.16],
];

// ------------------------------------------------------------------ build
function build(sf) {
  st.low = Math.min(window.innerWidth, window.innerHeight) < 820 || matchMedia('(pointer: coarse)').matches;
  const low = st.low;
  const CW = cwTex();
  const cwMat = new THREE.MeshStandardMaterial({
    map: CW.map, emissiveMap: CW.glow, emissive: 0xffc27a, emissiveIntensity: 0.5,
    metalness: 0.82, roughness: 0.16, envMapIntensity: 2.0,
  });
  const dcMat = new THREE.MeshStandardMaterial({
    map: CW.map, emissiveMap: CW.glow, emissive: 0x9fc6ff, emissiveIntensity: 0.32,
    metalness: 0.75, roughness: 0.22, envMapIntensity: 1.8, color: 0xc9d6e4,
  });
  const grassMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0.02 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.02 });
  const trunkGeo = new THREE.CylinderGeometry(0.7, 1.0, 5, 5); trunkGeo.translate(0, 2.5, 0);
  const leafGeo = new THREE.ConeGeometry(4.6, 11, 7); leafGeo.translate(0, 10.5, 0);
  const cap = low ? { cw: 3, dc: 2, gr: 14 } : { cw: 7, dc: 5, gr: 30 };

  for (const c of sf.world.cities || []) {
    const y0 = c.y - 8;
    const blocks = c.blocks || [];
    const rand = rng((c.x * 7 + c.z * 13 + 3) | 0);
    const tallest = new Set(blocks.slice().sort((a, b) => b.h - a.h).slice(0, 6));
    const curtain = [], decon = [], green = [];
    for (const b of blocks) {
      if (b.h >= 120 && !tallest.has(b) && curtain.length < cap.cw) curtain.push(b);
      else if (b.h >= 100 && decon.length < cap.dc) decon.push(b);
      else if (b.h < 180 && green.length < cap.gr) green.push(b);
    }

    // 4. curtain wall: a glass and thin metal skin hung on the tower
    if (curtain.length) {
      const mesh = inst(c.group, boxBase, cwMat, curtain.length);
      curtain.forEach((b, i) => {
        const y = y0 - 1.2;
        put(mesh, i, b.x, y, b.z, b.w + 2.2, b.h + 2.0, b.d + 2.2);
        const v = 0.86 + rand() * 0.16;
        col4.setRGB(v * 0.94, v * 0.98, v);
        mesh.setColorAt(i, col4);
        watch(mesh, i, [b], b.x, y, b.z);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      st.feats.curtain += curtain.length;
    }

    // 5. deconstructivism: tilted broken-up volumes that look on the move
    if (decon.length) {
      const n = low ? 3 : 5, mesh = inst(c.group, boxMid, dcMat, decon.length * n);
      let k = 0;
      for (const b of decon) {
        for (let j = 0; j < n; j++) {
          const s = SHARDS[j];
          const x = b.x + s[0] * b.w, y = y0 + s[1] * b.h, z = b.z + s[2] * b.d;
          put(mesh, k, x, y, z, s[3] * b.w, s[4] * b.h, s[5] * b.d, s[6], s[7], s[8]);
          const v = 0.82 + rand() * 0.3;
          col4.setRGB(v * 0.95, v * 0.98, v);
          mesh.setColorAt(k, col4);
          watch(mesh, k, [b], x, y, z);
          k++;
        }
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      st.feats.deconstruct += decon.length;
    }

    // 6. green roof: soil and grass on the flat roof, with trees
    const slabs = [], trees = [];
    for (const b of green) {
      const sh = b.h < 90 ? 1.6 : 1.2;
      slabs.push({ b, sh });
      const n = low ? 1 : 2 + (rand() < 0.45 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        trees.push({
          b, s: 0.7 + rand() * 0.5,
          x: b.x + (rand() - 0.5) * b.w * 0.6, y: y0 + b.h + 0.75 + sh,
          z: b.z + (rand() - 0.5) * b.d * 0.6,
        });
      }
    }
    if (slabs.length) {
      const mesh = inst(c.group, boxBase, grassMat, slabs.length);
      slabs.forEach((sl, i) => {
        const b = sl.b, y = y0 + b.h + 0.75;
        put(mesh, i, b.x, y, b.z, b.w * 0.93, sl.sh, b.d * 0.93);
        col4.setRGB(0.34 + rand() * 0.16, 0.5 + rand() * 0.18, 0.22 + rand() * 0.1);
        mesh.setColorAt(i, col4);
        watch(mesh, i, [b], b.x, y, b.z);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      st.feats.green += slabs.length;
    }
    if (trees.length) {
      const tm = inst(c.group, trunkGeo, trunkMat, trees.length);
      const lm = inst(c.group, leafGeo, leafMat, trees.length);
      trees.forEach((t, i) => {
        put(tm, i, t.x, t.y, t.z, t.s, t.s, t.s);
        put(lm, i, t.x, t.y, t.z, t.s, t.s, t.s);
        col4.setRGB(0.26 + rand() * 0.16, 0.5 + rand() * 0.2, 0.2 + rand() * 0.12);
        lm.setColorAt(i, col4);
        watch(tm, i, [t.b], t.x, t.y, t.z);
        watch(lm, i, [t.b], t.x, t.y, t.z);
      });
      if (lm.instanceColor) lm.instanceColor.needsUpdate = true;
      tm.instanceMatrix.needsUpdate = true;
      lm.instanceMatrix.needsUpdate = true;
      st.feats.trees += trees.length;
    }
  }
  st.built = true;
  console.info('[skyforge] city architecture B:', JSON.stringify(st.feats));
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
    try { build(sf); } catch (e) { st.built = true; console.warn('[skyforge] city arch B failed', e); }
    return;
  }
  hideDead(now);
}
requestAnimationFrame(frame);
