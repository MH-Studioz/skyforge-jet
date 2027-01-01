// SKYFORGE city architecture D: big stone landmarks per city.
// Keywords from the reel: arcade (railway viaduct on arches) and
// gothic architecture (pointed windows, flying buttresses, spires).
// Few meshes: one extruded viaduct, one small instanced cathedral per city.
import * as THREE from 'three';

const STEP = 132;
const st = { built: false, low: false, meshes: 0, feats: { arcade: 0, gothic: 0 } };
window.__cityarch4 = st;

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

// gothic wall: stone with three tall pointed windows (map + glow)
function cathTex() {
  const S = 256;
  const lancet = (g, x, y, w, h) => {
    g.beginPath();
    g.moveTo(x, y + h);
    g.lineTo(x, y + h * 0.34);
    g.quadraticCurveTo(x, y + h * 0.04, x + w / 2, y);
    g.quadraticCurveTo(x + w, y + h * 0.04, x + w, y + h * 0.34);
    g.lineTo(x + w, y + h);
    g.closePath();
  };
  const WIN = [[22, 54, 50, 160], [103, 54, 50, 160], [184, 54, 50, 160]];
  const draw = (glow) => (g) => {
    g.fillStyle = glow ? '#000' : '#a79e8d';
    g.fillRect(0, 0, S, S);
    if (!glow) {
      g.strokeStyle = 'rgba(70,64,54,0.35)'; g.lineWidth = 1.5;
      for (let y = 0; y < S; y += 22) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
      g.fillStyle = 'rgba(60,58,52,0.3)';
      for (let x = 0; x <= S; x += 86) g.fillRect(x - 4, 0, 8, S);
    }
    for (const [x, y, w, h] of WIN) {
      if (glow) {
        lancet(g, x, y, w, h);
        const gr = g.createLinearGradient(0, y, 0, y + h);
        gr.addColorStop(0, '#ffbd72'); gr.addColorStop(1, '#d9863c');
        g.fillStyle = gr; g.fill();
      } else {
        lancet(g, x - 5, y - 5, w + 10, h + 8);
        g.fillStyle = '#6f6859'; g.fill();
        lancet(g, x, y, w, h);
        const gr = g.createLinearGradient(0, y, 0, y + h);
        gr.addColorStop(0, '#ffe6b8'); gr.addColorStop(1, '#c98c52');
        g.fillStyle = gr; g.fill();
        g.strokeStyle = 'rgba(56,50,42,0.7)'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(x + w / 2, y + 6); g.lineTo(x + w / 2, y + h); g.stroke();
        g.beginPath(); g.moveTo(x, y + h * 0.5); g.lineTo(x + w, y + h * 0.5); g.stroke();
      }
    }
  };
  return { map: tex(S, S, draw(false)), glow: tex(S, S, draw(true)) };
}

// gable roof prism (base 1 x 1, ridge height 1 along local x)
function gableGeo() {
  const pos = [], nor = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const tri = (A, B, C) => {
    a.set(...A); b.set(...B); c.set(...C);
    b.sub(a); c.sub(a); b.cross(c).normalize();
    for (const p of [A, B, C]) { pos.push(p[0], p[1], p[2]); nor.push(b.x, b.y, b.z); }
  };
  const quad = (A, B, C, D) => { tri(A, B, C); tri(A, C, D); };
  const x = 0.5, z = 0.5;
  quad([-x, 0, z], [x, 0, z], [x, 1, 0], [-x, 1, 0]);
  quad([x, 0, -z], [-x, 0, -z], [-x, 1, 0], [x, 1, 0]);
  tri([x, 0, z], [x, 0, -z], [x, 1, 0]);
  tri([-x, 0, -z], [-x, 0, z], [-x, 1, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

// railway viaduct: a row of arches on piers, one extruded piece
function arcadeGeo(bays) {
  const P = 34, OP = 11, SPR = 10, H = 26, L = bays * P;
  const sh = new THREE.Shape();
  sh.moveTo(0, 0); sh.lineTo(L, 0); sh.lineTo(L, H); sh.lineTo(0, H); sh.lineTo(0, 0);
  for (let i = 0; i < bays; i++) {
    const cx = (i + 0.5) * P;
    const h = new THREE.Path();
    h.moveTo(cx - OP, 0.02);
    h.lineTo(cx - OP, SPR);
    h.absarc(cx, SPR, OP, Math.PI, 0, true);
    h.lineTo(cx + OP, 0.02);
    h.closePath();
    sh.holes.push(h);
  }
  return new THREE.ExtrudeGeometry(sh, { depth: 4, bevelEnabled: false, curveSegments: 6 });
}

// ------------------------------------------------------------------ build
function build(sf) {
  st.low = Math.min(window.innerWidth, window.innerHeight) < 820 || matchMedia('(pointer: coarse)').matches;
  const low = st.low;
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xb8ae99, roughness: 0.88, metalness: 0.04 });
  const darkStone = new THREE.MeshStandardMaterial({ color: 0xa79e8c, roughness: 0.86, metalness: 0.03 });
  const slateMat = new THREE.MeshStandardMaterial({ color: 0x3a4452, roughness: 0.66, metalness: 0.25 });
  const spireGeo = new THREE.ConeGeometry(1, 1, 8); spireGeo.translate(0, 0.5, 0);
  const gGeo = gableGeo();
  const C = cathTex();
  const cathMat = new THREE.MeshStandardMaterial({
    map: C.map, emissiveMap: C.glow, emissive: 0xffb070, emissiveIntensity: 0.85,
    roughness: 0.84, metalness: 0.04,
  });

  const cities = sf.world.cities || [];
  for (let ci = 0; ci < cities.length; ci++) {
    const c = cities[ci];
    const GY = c.y + 1.5;
    const blocks = c.blocks || [];
    const rand = rng((c.x * 5 + c.z * 11 + 17) | 0);

    // 7. arcade: a railway viaduct on arches over a city street
    const bays = low ? 6 : 10, P = 34, H = 26, L = bays * P;
    const kLine = ci === 0 ? 2 : 1;
    const zLine = c.z + kLine * STEP;
    const viaduct = new THREE.Mesh(arcadeGeo(bays), stoneMat);
    viaduct.position.set(c.x - L / 2, GY, zLine - 2);
    c.group.add(viaduct); st.meshes++;
    const deck = GY + H;
    const road = inst(c.group, boxBase, stoneMat, 3);
    put(road, 0, c.x, deck, zLine, L - 4, 0.7, 5.0);
    put(road, 1, c.x, deck, zLine + 1.25, L - 4, 0.5, 0.45);
    put(road, 2, c.x, deck, zLine - 1.25, L - 4, 0.5, 0.45);
    col4.setHex(0x45413c); road.setColorAt(0, col4);
    col4.setHex(0x9aa0a6); road.setColorAt(1, col4); road.setColorAt(2, col4);
    road.instanceMatrix.needsUpdate = true;
    if (road.instanceColor) road.instanceColor.needsUpdate = true;
    st.feats.arcade += 1;

    // 8. gothic architecture: cathedral with pointed windows, buttresses, spires
    const R = ci === 0 ? 1380 : 1150;
    const LAND = [[-300, 220], [460, -360], [150, 560], [-600, -280]];
    const free = [];
    for (let ix = -12; ix <= 12; ix++) for (let iz = -12; iz <= 12; iz++) {
      const x = c.x + 66 + ix * STEP, z = c.z + 66 + iz * STEP;
      const dist = Math.hypot(x - c.x, z - c.z);
      if (dist < 330 || dist > R * 0.66) continue;
      if (blocks.some((b) => Math.abs(b.x - x) < 100 && Math.abs(b.z - z) < 100)) continue;
      if (LAND.some((l) => Math.abs(x - (c.x + l[0])) < 150 && Math.abs(z - (c.z + l[1])) < 150)) continue;
      free.push([x, z]);
    }
    if (free.length) {
      const pick = free[Math.floor(rand() * free.length)];
      const g = new THREE.Group();
      g.position.set(pick[0], GY, pick[1]);
      c.group.add(g); st.meshes++;
      const body = inst(g, boxBase, cathMat, 6);
      put(body, 0, 0, 0, 0, 40, 30, 96);            // nave
      put(body, 1, -13.5, 0, 44, 17, 62, 17);       // west tower L
      put(body, 2, 13.5, 0, 44, 17, 62, 17);        // west tower R
      put(body, 3, 0, 0, -8, 16, 50, 16);           // crossing tower
      put(body, 4, 0, 0, -8, 62, 26, 18);           // transept
      put(body, 5, 0, 0, -55, 22, 24, 14);          // apse
      body.instanceMatrix.needsUpdate = true;
      const roofs = inst(g, gGeo, slateMat, 2);
      put(roofs, 0, 0, 30, 0, 96, 13, 41, 0, Math.PI / 2, 0);
      put(roofs, 1, 0, 26, -8, 62, 9, 19);
      roofs.instanceMatrix.needsUpdate = true;
      const spires = inst(g, spireGeo, slateMat, 3);
      put(spires, 0, -13.5, 62, 44, 11, 42, 11);
      put(spires, 1, 13.5, 62, 44, 11, 42, 11);
      put(spires, 2, 0, 50, -8, 12, 46, 12);
      spires.instanceMatrix.needsUpdate = true;
      // flying buttresses: a pier outside, a strut down from the high wall
      const per = low ? 4 : 7;
      const butt = inst(g, boxBase, darkStone, per * 4);
      let bi = 0;
      for (const s of [-1, 1]) {
        for (let j = 0; j < per; j++) {
          const z = -34 + j * (68 / (per - 1));
          put(butt, bi++, s * 27, 0, z, 2.6, 20, 2.6);
          put(butt, bi++, s * 23.5, 25, z, 12.2, 1.8, 2.2, 0, 0, -s * 0.96);
        }
      }
      butt.instanceMatrix.needsUpdate = true;
      st.feats.gothic += 1;
    }
  }
  st.built = true;
  console.info('[skyforge] city architecture D:', JSON.stringify(st.feats));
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
    try { build(sf); } catch (e) { st.built = true; console.warn('[skyforge] city arch D failed', e); }
  }
}
requestAnimationFrame(frame);
