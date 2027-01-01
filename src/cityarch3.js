// SKYFORGE city architecture C: blocks you can walk under or through.
// Keywords from the reel: courtyard, skybridge.
// A courtyard block reuses the old block as its hit box, so missions and
// blast damage still work. Pieces hide when the block is destroyed.
import * as THREE from 'three';

const STEP = 132;
const st = {
  built: false, low: false, meshes: 0, dirty: null, lastCheck: 0, watch: [],
  feats: { courtyard: 0, skybridge: 0, trees: 0 },
};
window.__cityarch3 = st;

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
  const r = rng(53), lit = [];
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

// enclosed glass walkway: white metal frame, warm lit panes
function tubeTex() {
  const W = 256, H = 96;
  const r = rng(19), v = [];
  for (let i = 0; i < 40; i++) v.push(r());
  const draw = (glow) => (g) => {
    g.fillStyle = glow ? '#000' : '#2b3d50'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 8; i++) {
      const x = i * 32;
      if (!glow) { g.fillStyle = i % 2 ? '#3f5a74' : '#31485e'; g.fillRect(x + 4, 12, 24, H - 24); }
      if (v[i] < 0.62) { g.fillStyle = '#ffd79a'; g.fillRect(x + 6, 16, 20, H - 32); }
    }
    if (!glow) {
      g.fillStyle = '#e6ebef';
      g.fillRect(0, 0, W, 11); g.fillRect(0, H - 11, W, 11);
      for (let i = 0; i <= 8; i++) g.fillRect(i * 32 - 2, 0, 4, H);
    }
  };
  return { map: tex(W, H, draw(false)), glow: tex(W, H, draw(true)) };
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
  const TT = tubeTex();
  const tubeMat = new THREE.MeshStandardMaterial({
    map: TT.map, emissiveMap: TT.glow, emissive: 0xffd9a0, emissiveIntensity: 0.55,
    roughness: 0.35, metalness: 0.5, envMapIntensity: 1.4,
  });
  const grassMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0.02 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.02 });
  const trGeo = new THREE.CylinderGeometry(0.7, 1.0, 5, 5); trGeo.translate(0, 2.5, 0);
  const lfGeo = new THREE.ConeGeometry(4.6, 11, 7); lfGeo.translate(0, 10.5, 0);

  for (const c of sf.world.cities || []) {
    const y0 = c.y - 8, GY = c.y + 1.5;
    const blocks = c.blocks || [];
    const rand = rng((c.x * 5 + c.z * 11 + 17) | 0);
    const trees = [];

    // 8. courtyard: open garden in the middle of a block, wings all around
    const lowBlocks = blocks.filter((b) => b.h >= 46 && b.h <= 100 && b.w >= 56 && b.d >= 56);
    for (let i = lowBlocks.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const t = lowBlocks[i]; lowBlocks[i] = lowBlocks[j]; lowBlocks[j] = t;
    }
    const picks = lowBlocks.slice(0, low ? 2 : 6);
    const noBridge = new Set(picks);
    if (picks.length) {
      let propMesh = null;
      c.group.traverse((o) => {
        if (o.isInstancedMesh && o.material && o.material.color && o.material.color.getHex() === 0xa2aab2) propMesh = o;
      });
      const hide = (mesh, i, b) => {
        m4.makeScale(1e-4, 1e-4, 1e-4); m4.setPosition(b.x, y0, b.z);
        mesh.setMatrixAt(i, m4);
      };
      const wing = inst(c.group, boxBase, facMat, picks.length * 4);
      const lawn = inst(c.group, boxBase, grassMat, picks.length);
      let k = 0;
      picks.forEach((b, i) => {
        // the old box becomes the invisible hit box for the ring block
        hide(b.mesh, b.index, b); hide(b.roofMesh, b.roofIndex, b);
        b.mesh.instanceMatrix.needsUpdate = true;
        b.roofMesh.instanceMatrix.needsUpdate = true;
        if (propMesh && b.propIdx) {
          for (const pi of b.propIdx) hide(propMesh, pi, b);
          propMesh.instanceMatrix.needsUpdate = true;
        }
        const wd = Math.min(b.w, b.d) * 0.24;
        const hue = rand();
        col4.setRGB(b.shade * (0.98 + hue * 0.1), b.shade * (0.99 + hue * 0.03), b.shade * (1.02 - hue * 0.07));
        const parts = [
          [b.x, b.z + (b.d - wd) / 2, b.w, wd],
          [b.x, b.z - (b.d - wd) / 2, b.w, wd],
          [b.x + (b.w - wd) / 2, b.z, wd, b.d - 2 * wd + 0.4],
          [b.x - (b.w - wd) / 2, b.z, wd, b.d - 2 * wd + 0.4],
        ];
        for (const [x, z, sx, sz] of parts) {
          put(wing, k, x, y0, z, sx, b.h, sz);
          wing.setColorAt(k, col4);
          watch(wing, k, [b], x, y0, z);
          k++;
        }
        put(lawn, i, b.x, GY - 0.2, b.z, b.w - 2 * wd, 0.8, b.d - 2 * wd);
        col4.setRGB(0.34 + rand() * 0.1, 0.52 + rand() * 0.12, 0.24 + rand() * 0.08);
        lawn.setColorAt(i, col4);
        watch(lawn, i, [b], b.x, GY - 0.2, b.z);
        const nt = low ? 2 : 4;
        for (let t = 0; t < nt; t++) {
          const rr = Math.min(b.w, b.d) / 2 - wd - 4;
          trees.push({
            b, s: 0.75 + rand() * 0.5,
            x: b.x + (rand() - 0.5) * 2 * rr, y: GY + 0.6,
            z: b.z + (rand() - 0.5) * 2 * rr,
          });
        }
      });
      wing.instanceMatrix.needsUpdate = true;
      if (wing.instanceColor) wing.instanceColor.needsUpdate = true;
      lawn.instanceMatrix.needsUpdate = true;
      if (lawn.instanceColor) lawn.instanceColor.needsUpdate = true;
      st.feats.courtyard += picks.length;
    }

    // 6. skybridge: enclosed walkway between two buildings, high over the street
    const latch = new Map();
    const cell = (b) => Math.round((b.x - c.x - 66) / STEP) + ',' + Math.round((b.z - c.z - 66) / STEP);
    for (const b of blocks) latch.set(cell(b), b);
    const cand = [];
    for (const b of blocks) {
      if (noBridge.has(b)) continue;
      const cx = Math.round((b.x - c.x - 66) / STEP), cz = Math.round((b.z - c.z - 66) / STEP);
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        const nb = latch.get((cx + dx) + ',' + (cz + dz));
        if (!nb || noBridge.has(nb)) continue;
        if (b.h < 70 || nb.h < 70) continue;
        cand.push({ a: b, b: nb, dx });
      }
    }
    cand.sort((p, q) => Math.min(q.a.h, q.b.h) - Math.min(p.a.h, p.b.h));
    const spans = cand.slice(0, low ? 3 : 8);
    if (spans.length) {
      const mesh = inst(c.group, boxBase, tubeMat, spans.length);
      spans.forEach((sp, i) => {
        const a = sp.a, nb = sp.b;
        const y = y0 + Math.min(a.h, nb.h) * (0.52 + rand() * 0.16);
        let x, z, len, rot;
        if (sp.dx) {
          const e1 = a.x + a.w / 2, e2 = nb.x - nb.w / 2;
          len = Math.max(8, e2 - e1 + 12); x = (e1 + e2) / 2; z = (a.z + nb.z) / 2; rot = 0;
        } else {
          const e1 = a.z + a.d / 2, e2 = nb.z - nb.d / 2;
          len = Math.max(8, e2 - e1 + 12); x = (a.x + nb.x) / 2; z = (e1 + e2) / 2; rot = Math.PI / 2;
        }
        put(mesh, i, x, y, z, len, 8, 9, 0, rot, 0);
        const v = 0.86 + rand() * 0.2;
        col4.setRGB(v, v, v);
        mesh.setColorAt(i, col4);
        watch(mesh, i, [a, nb], x, y, z);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      st.feats.skybridge += spans.length;
    }

    if (trees.length) {
      const tm = inst(c.group, trGeo, trunkMat, trees.length);
      const lm = inst(c.group, lfGeo, leafMat, trees.length);
      trees.forEach((t, i) => {
        put(tm, i, t.x, t.y, t.z, t.s, t.s, t.s);
        put(lm, i, t.x, t.y, t.z, t.s, t.s, t.s);
        col4.setRGB(0.26 + rand() * 0.14, 0.5 + rand() * 0.18, 0.2 + rand() * 0.1);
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
  console.info('[skyforge] city architecture C:', JSON.stringify(st.feats));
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
    try { build(sf); } catch (e) { st.built = true; console.warn('[skyforge] city arch C failed', e); }
    return;
  }
  hideDead(now);
}
requestAnimationFrame(frame);
