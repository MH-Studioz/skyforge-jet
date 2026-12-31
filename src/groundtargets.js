// SKYFORGE ground targets: army vehicles parked on the city streets and
// junctions (tanks, armoured trucks, mobile AA), so the city ground has
// something to fight. They blow up through the normal blast path, burn with
// smoke, pay a small score bonus, and show on the radar as ground contacts.
//
// Wraps each city's damageAt(), so no game file changes. Three instanced
// meshes per city hold every part (hull, turret, barrel): three draw calls.
import * as THREE from 'three';

const STEP = 132;
const list = [];
const cities = [];
const state = { kills: 0, built: false };

function seedRng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function addTargets(sf, c) {
  const rand = seedRng((c.x * 11 + c.z * 3 + 5) | 0);
  const blocks = c.blocks || [];
  if (!blocks.length) return;
  const want = 8;
  const spots = [];
  for (let k = 0; k < want; k++) {
    const b = blocks[Math.floor((k + 0.5) * blocks.length / want)];
    const lx = b.x - c.x, lz = b.z - c.z;
    // road lines sit on multiples of STEP; park in a lane beside the block
    const bx = Math.round(lx / STEP) * STEP;
    const lane = rand() < 0.5 ? 7 : -7;
    let x = bx + lane;
    let z = lz + (rand() - 0.5) * 44;
    if (Math.abs(x) > 1420) x *= 0.9;
    if (Math.abs(z) > 1420) z *= 0.9;
    spots.push({ x: c.x + x, z: c.z + z, yaw: rand() * Math.PI * 2, kind: k % 3 });
  }
  const n = spots.length;

  const hullGeo = new THREE.BoxGeometry(1, 1, 1);
  const turretGeo = new THREE.BoxGeometry(1, 1, 1);
  const barrelGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
  barrelGeo.rotateZ(-Math.PI / 2);
  const hullMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.25 });
  const turretMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.3 });
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0x2c3029, roughness: 0.55, metalness: 0.55 });
  const hull = new THREE.InstancedMesh(hullGeo, hullMat, n);
  const turret = new THREE.InstancedMesh(turretGeo, turretMat, n);
  const barrel = new THREE.InstancedMesh(barrelGeo, barrelMat, n);
  hull.frustumCulled = turret.frustumCulled = barrel.frustumCulled = false;
  c.group.add(hull, turret, barrel);

  const camo = [0x586047, 0x4b5642, 0x8a7c5c, 0x5f5a44, 0x3f4a3c, 0x7d7358];
  const col = new THREE.Color();
  const gy = c.y + 1.5;
  const parts = [];
  const up = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(0, 0, 1);

  for (let i = 0; i < n; i++) {
    const sp = spots[i];
    const yq = new THREE.Quaternion().setFromAxisAngle(up, sp.yaw);
    // [hull scale/y, turret scale/x/y, barrel scale/x/y/roll]
    let hs, hy, ts, tx, ty, bs, bx, by, roll;
    if (sp.kind === 0) {           // main battle tank
      hs = [7.2, 2.0, 3.6]; hy = 1.05; ts = [3.7, 1.3, 2.9]; tx = -0.25; ty = 2.7;
      bs = [5.8, 0.34, 0.34]; bx = 3.0; by = 2.82; roll = 0;
    } else if (sp.kind === 1) {    // armoured truck
      hs = [6.3, 2.5, 3.0]; hy = 1.3; ts = [1.9, 0.95, 2.0]; tx = -0.6; ty = 3.05;
      bs = [2.6, 0.24, 0.24]; bx = 1.3; by = 3.1; roll = 0;
    } else {                       // mobile AA gun
      hs = [6.5, 2.2, 3.1]; hy = 1.15; ts = [2.5, 1.5, 2.5]; tx = 0.2; ty = 2.95;
      bs = [4.8, 0.42, 0.42]; bx = 2.2; by = 3.75; roll = 0.85;
    }
    const hue = camo[Math.floor(rand() * camo.length)];
    col.setHex(hue);
    hull.setColorAt(i, col);
    col.setHex(hue).multiplyScalar(0.88);
    turret.setColorAt(i, col);
    parts.push({ sp, yq, hs, hy, ts, tx, ty, bs, bx, by, roll });
  }
  if (hull.instanceColor) hull.instanceColor.needsUpdate = true;
  if (turret.instanceColor) turret.instanceColor.needsUpdate = true;

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const tq = new THREE.Quaternion();
  function write(i, alive) {
    const t = parts[i];
    const k = alive ? 1 : 0.0001;
    p.set(t.sp.x, gy + t.hy * k, t.sp.z);
    s.set(t.hs[0] * k, t.hs[1] * k, t.hs[2] * k);
    m.compose(p, t.yq, s);
    hull.setMatrixAt(i, m);
    // turret offset in the target's local frame
    const lx = t.tx, lz = 0;
    const wx = t.sp.x + lx * Math.cos(t.sp.yaw) + lz * Math.sin(t.sp.yaw);
    const wz = t.sp.z - lx * Math.sin(t.sp.yaw) + lz * Math.cos(t.sp.yaw);
    p.set(wx, gy + t.ty * k, wz);
    s.set(t.ts[0] * k, t.ts[1] * k, t.ts[2] * k);
    m.compose(p, t.yq, s);
    turret.setMatrixAt(i, m);
    // barrel, pitched up for AA
    const cw = Math.cos(t.sp.yaw), sw = Math.sin(t.sp.yaw);
    const ox = t.bx, oz = 0;
    p.set(t.sp.x + ox * cw + oz * sw, gy + t.by * k, t.sp.z - ox * sw + oz * cw);
    q.copy(t.yq).multiply(tq.setFromAxisAngle(Z, t.roll));
    s.set(t.bs[0] * k, t.bs[1] * k, t.bs[2] * k);
    m.compose(p, q, s);
    barrel.setMatrixAt(i, m);
  }
  function flush() {
    hull.instanceMatrix.needsUpdate = true;
    turret.instanceMatrix.needsUpdate = true;
    barrel.instanceMatrix.needsUpdate = true;
  }
  for (let i = 0; i < n; i++) {
    write(i, true);
    const sp = spots[i];
    list.push({
      x: sp.x, y: gy + 2, z: sp.z, alive: true, city: c,
      kind: sp.kind === 0 ? 'TANK' : sp.kind === 1 ? 'APC' : 'AA',
      i,
    });
  }
  flush();

  // Hook the city's blast handler: any explosion near a target kills it.
  const origDamage = c.damageAt;
  function damageSelf(i, sf) {
    const g = list.find((t) => t.city === c && t.i === i);
    if (!g || !g.alive) return null;
    g.alive = false;
    write(i, false);
    flush();
    state.kills++;
    if (sf && sf.state) sf.state.score = (sf.state.score || 0) + 100;
    c.burns.push({ x: g.x, y: gy + 2, z: g.z, w: 30, d: 24, h: 16 });
    return { x: g.x, y: gy + 3, z: g.z, size: 15, collapse: true };
  }
  c.damageAt = function (point, radius, power) {
    const out = origDamage ? origDamage.call(c, point, radius, power) : [];
    const sf = window.__skyforge;
    const reach = radius * 0.85 + 7;
    for (let i = 0; i < parts.length; i++) {
      const g = list.find((t) => t.city === c && t.i === i);
      if (!g || !g.alive) continue;
      const d = Math.hypot(point.x - g.x, point.y - (gy + 2), point.z - g.z);
      if (d < reach) {
        const hit = damageSelf(i, sf);
        if (hit) out.push(hit);
      }
    }
    return out;
  };
  cities.push({ c, n, hull, turret, barrel, damageSelf });
}

function attach(sf) {
  for (const c of sf.world.cities || []) {
    try { addTargets(sf, c); } catch (e) { console.warn('[skyforge] ground targets failed', e); }
  }
  state.built = true;
  window.__groundTargets = list;
  console.info('[skyforge] ground targets on:', list.length);
}

let tries = 0;
const wait = setInterval(() => {
  tries++;
  const sf = window.__skyforge;
  if (sf && sf.world && sf.world.cities) {
    clearInterval(wait);
    try { attach(sf); } catch (e) { console.warn('[skyforge] ground targets failed', e); }
  } else if (tries > 400) clearInterval(wait);
}, 70);
window.__groundState = state;
