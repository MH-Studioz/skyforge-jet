// SKYFORGE city life: a proper city ground with roads, junctions, zebra
// crossings, kerbs, sidewalks, parks and parking lots, plus streetlights and
// real traffic with head and tail lights at night.
//
// It replaces the old repeating grey street tile with one painted ground map
// per city (drawn once at start), hides the old traffic boxes, and adds only a
// few instanced meshes: lights, lamp heads, car bodies, lamp glow and car
// lights. All of it is light enough for a phone (fewer lamps and cars there).
import * as THREE from 'three';
import { seedRng, glowTex, paintGround, paintFade } from './citypaint.js';

const STEP = 132, WALK = 7;
const state = { cities: [], low: false, t: 0 };

// --------------------------------------------------------------- street kit
function mergeBoxes(parts) {
  const pos = [], nor = [];
  for (const p of parts) {
    const g = new THREE.BoxGeometry(p.w, p.h, p.d).toNonIndexed();
    g.translate(p.x, p.y, p.z);
    const a = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < a.length; i++) { pos.push(a[i]); nor.push(n[i]); }
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  return geo;
}

function makeLights(city, rand, low) {
  // one lamp per street cell, on a road edge: dense enough to line the roads
  const spots = [];
  const cap = low ? 320 : 680;
  const lim = low ? 8 : 11;
  for (let k = -lim; k <= lim && spots.length < cap; k++) {
    for (let j = -lim; j <= lim && spots.length < cap; j++) {
      // lamps along the vertical road at x = k * STEP, every cell
      if (k * k + (j + 0.5) * (j + 0.5) <= lim * lim + 4) {
        const side = ((k + j) & 1) ? 1 : -1;
        spots.push({ x: k * STEP + side * 15.5, z: (j + 0.5) * STEP, dir: side, vert: true });
        if (spots.length >= cap) break;
      }
      // lamps along the horizontal road at z = k * STEP
      if ((j + 0.5) * (j + 0.5) + k * k <= lim * lim + 4) {
        const side2 = ((k + j + 1) & 1) ? 1 : -1;
        spots.push({ x: (j + 0.5) * STEP, z: k * STEP + side2 * 15.5, dir: side2, vert: false });
      }
    }
  }
  const n = spots.length;
  const poleGeo = mergeBoxes([
    { w: 0.34, h: 8.6, d: 0.34, x: 0, y: 4.3, z: 0 },
    { w: 1.9, h: 0.24, d: 0.26, x: 0.85, y: 8.5, z: 0 },
  ]);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b4148, roughness: 0.6, metalness: 0.55 });
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, n);
  poles.frustumCulled = false;
  const headGeo = new THREE.BoxGeometry(1.05, 0.3, 0.52);
  const headMat = new THREE.MeshBasicMaterial({ color: 0xffdca6, toneMapped: false });
  const heads = new THREE.InstancedMesh(headGeo, headMat, n);
  heads.frustumCulled = false;

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const gy = city.y + 1.4;
  const glowPos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const sp = spots[i];
    // arm points at the road centre
    const rot = sp.vert ? (sp.dir > 0 ? Math.PI : 0) : (sp.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
    q.setFromAxisAngle(up, rot);
    p.set(city.x + sp.x, gy, city.z + sp.z);
    m.compose(p, q, s);
    poles.setMatrixAt(i, m);
    const ox = sp.vert ? -sp.dir * 1.65 : 0;
    const oz = sp.vert ? 0 : -sp.dir * 1.65;
    p.set(city.x + sp.x + ox, gy + 8.32, city.z + sp.z + oz);
    m.compose(p, q, s);
    heads.setMatrixAt(i, m);
    glowPos[i * 3] = p.x; glowPos[i * 3 + 1] = p.y - 0.3; glowPos[i * 3 + 2] = p.z;
  }
  poles.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  city.group.add(poles, heads);

  const gg = new THREE.BufferGeometry();
  gg.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
  const glowMat = new THREE.PointsMaterial({
    map: glowTex(), color: 0xffc27a, size: low ? 9 : 7, sizeAttenuation: true,
    transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const glow = new THREE.Points(gg, glowMat);
  glow.frustumCulled = false;
  city.group.add(glow);
  return { glow, glowMat, headMat };
}

function makeTraffic(city, rand, low) {
  // nicer cars than the old slabs: lower body plus a cabin, one draw call
  const count = low ? 40 : 90;
  const bodyGeo = mergeBoxes([
    { w: 4.5, h: 0.72, d: 1.9, x: 0, y: 0.78, z: 0 },
    { w: 2.35, h: 0.64, d: 1.72, x: -0.2, y: 1.44, z: 0 },
  ]);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.5 });
  const mesh = new THREE.InstancedMesh(bodyGeo, mat, count);
  mesh.frustumCulled = false;
  const cols = [0xe4e7ea, 0x20262e, 0xa8382d, 0x2b5f8e, 0xd8b23c, 0x5c646d, 0x8d9298, 0x30503f];
  const col = new THREE.Color();
  const cars = [];
  const lines = [];
  for (let n = -11; n <= 11; n++) lines.push(n * STEP);
  for (let i = 0; i < count; i++) {
    const alongX = rand() < 0.5;
    const line = lines[Math.floor(rand() * lines.length)];
    const lane = (rand() < 0.5 ? -1 : 1) * (rand() < 0.5 ? 3.4 : 9.8);
    const dir = lane > 0 ? -1 : 1;
    cars.push({
      alongX, line, lane, dir,
      off: (rand() - 0.5) * 2 * (low ? 950 : 1400),
      speed: 11 + rand() * 15,
      len: alongX ? 4.5 : 1.9, wid: alongX ? 1.9 : 4.5,
    });
    col.setHex(cols[Math.floor(rand() * cols.length)]);
    mesh.setColorAt(i, col);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  city.group.add(mesh);

  // head and tail lights: two points per car, only drawn at night
  const lp = new Float32Array(count * 2 * 3);
  const lc = new Float32Array(count * 2 * 3);
  for (let i = 0; i < count; i++) {
    lc[i * 6] = 1.0; lc[i * 6 + 1] = 0.93; lc[i * 6 + 2] = 0.78;       // head
    lc[i * 6 + 3] = 1.0; lc[i * 6 + 4] = 0.16; lc[i * 6 + 5] = 0.08;   // tail
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
  lg.setAttribute('color', new THREE.BufferAttribute(lc, 3));
  const lmat = new THREE.PointsMaterial({
    map: glowTex(), vertexColors: true, size: low ? 3.6 : 2.9, sizeAttenuation: true,
    transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const lights = new THREE.Points(lg, lmat);
  lights.frustumCulled = false;
  city.group.add(lights);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const gy = city.y + 1.42;
  function update(dt) {
    for (let i = 0; i < count; i++) {
      const c = cars[i];
      c.off += c.dir * c.speed * dt;
      if (c.off > 1400) c.off = -1400; else if (c.off < -1400) c.off = 1400;
      const x = city.x + (c.alongX ? c.off : c.line + c.lane);
      const z = city.z + (c.alongX ? c.line + c.lane : c.off);
      p.set(x, gy, z);
      q.setFromAxisAngle(up, c.alongX ? (c.dir > 0 ? 0 : Math.PI) : (c.dir > 0 ? -Math.PI / 2 : Math.PI / 2));
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      const ux = c.alongX ? c.dir : 0, uz = c.alongX ? 0 : c.dir;
      lp[i * 6] = x + ux * 2.3; lp[i * 6 + 1] = gy + 0.8; lp[i * 6 + 2] = z + uz * 2.3;
      lp[i * 6 + 3] = x - ux * 2.3; lp[i * 6 + 4] = gy + 0.85; lp[i * 6 + 5] = z - uz * 2.3;
    }
    mesh.instanceMatrix.needsUpdate = true;
    lg.attributes.position.needsUpdate = true;
  }
  update(0);
  return { update, lmat, lights, mesh };
}

// ------------------------------------------------------------------ attach
function fitCity(c, idx, low, fadeTex) {
  let roads = null, oldCars = null;
  c.group.traverse((o) => {
    const m = o.material;
    if (!m) return;
    if (!roads && o.isMesh && !o.isInstancedMesh && m.map && o.geometry && o.geometry.type === 'PlaneGeometry') {
      if (m.alphaMap) roads = o; // wait for wreck.js to drape and fade it
    }
    if (o.isInstancedMesh && m.emissive && m.emissive.getHex() === 0x241708) oldCars = o;
  });
  if (!roads) return false;
  if (oldCars) oldCars.visible = false;

  const m = roads.material;
  m.map = paintGround(c, low ? 1024 : 2048);
  m.alphaMap = fadeTex;
  m.color.setHex(0xffffff);
  m.roughness = 0.9;
  m.metalness = 0.02;
  m.transparent = true;
  m.depthWrite = false;
  m.alphaTest = 0.02;
  m.needsUpdate = true;
  roads.position.x = c.x;
  roads.position.z = c.z;
  if (roads.position.y > 1) roads.position.y = 0;

  const rand = seedRng((c.x * 3 + c.z * 5 + 19) | 0);
  const lights = makeLights(c, rand, low);
  const traffic = makeTraffic(c, rand, low);

  const origUpdate = c.update;
  c.update = function (dt) {
    if (typeof origUpdate === 'function') origUpdate.call(c, dt);
    traffic.update(dt);
    const env = window.__worldfx ? window.__worldfx.env : 'day';
    const dark = env === 'night' || env === 'storm';
    const on = dark ? (env === 'night' ? 1 : 0.55) : 0;
    lights.glowMat.opacity = on * 0.95;
    lights.glow.visible = on > 0.01;
    lights.headMat.color.setHex(dark ? 0xffe6b8 : 0xd8d2c2);
    traffic.lmat.opacity = on * 0.95;
    traffic.lights.visible = on > 0.01;
  };
  state.cities.push({ c, lights, traffic });
  return true;
}

function attach(sf) {
  state.low = Math.min(window.innerWidth, window.innerHeight) < 820 || matchMedia('(pointer: coarse)').matches;
  const fadeTex = paintFade();
  const done = new Set();
  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    let pending = 0;
    for (const c of sf.world.cities || []) {
      if (done.has(c)) continue;
      try {
        if (fitCity(c, done.size, state.low, fadeTex)) done.add(c);
        else pending++;
      } catch (e) { done.add(c); window.__clErr = String(e && e.stack || e); console.warn('[skyforge] city life failed', e); }
    }
    if (pending === 0 || tries > 200) clearInterval(timer);
  }, 80);
  console.info('[skyforge] city life on: ground map, sidewalks, streetlights, traffic');
}

let tries = 0;
const wait = setInterval(() => {
  tries++;
  const sf = window.__skyforge;
  if (sf && sf.world && sf.world.cities) {
    clearInterval(wait);
    try { attach(sf); } catch (e) { window.__clErr = String(e && e.stack || e); console.warn('[skyforge] city life failed', e); }
  } else if (tries > 400) clearInterval(wait);
}, 60);
window.__citylife = state;
