// SKYFORGE combat effects layer: bigger explosions, bright cannon tracers,
// thick missile smoke trails and a KILL pop-up. Runs as its own layer on top
// of the game and wraps only what the game already exposes.
import * as THREE from 'three';

const st = {
  built: false, low: false, t: 0, boomHooked: false, prevCd: 0,
  fire: null, ring: null, ember: null, smoke: null, tracers: null,
  missiles: [], mTimer: [], enemyPrev: [], dronePrev: [], gtPrev: [],
  kills: 0, popT: 0, popEl: null, popText: '', popSub: '',
};

// ------------------------------------------------------------- textures
function radialTex(stops, size = 64) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, a] of stops) gr.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeTex() {
  return {
    glow: radialTex([[0, 1], [0.3, 0.55], [0.7, 0.16], [1, 0]]),
    ring: radialTex([[0, 0], [0.55, 0], [0.72, 0.5], [0.84, 1], [0.93, 0.35], [1, 0]]),
    smoke: radialTex([[0, 0.95], [0.45, 0.6], [0.8, 0.2], [1, 0]]),
  };
}

// ------------------------------------------------------------- sprite pool
function makePool(scene, tex, n, additive) {
  const items = [];
  for (let i = 0; i < n; i++) {
    const mat = new THREE.SpriteMaterial({
      map: tex, color: 0xffffff, transparent: true, depthWrite: false, opacity: 0,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false,
      toneMapped: additive,
    });
    const s = new THREE.Sprite(mat);
    s.visible = false;
    s.frustumCulled = false;
    scene.add(s);
    items.push({
      s, mat, life: 0, max: 1, s0: 1, s1: 1, a0: 1, vel: new THREE.Vector3(),
      grav: 0, drag: 0, pw: 1,
    });
  }
  return { items, cur: 0 };
}

function emit(pool, pos, o) {
  if (!pool) return null;
  const it = pool.items[pool.cur];
  pool.cur = (pool.cur + 1) % pool.items.length;
  it.max = it.life = o.life;
  it.s0 = o.s0; it.s1 = o.s1; it.a0 = o.a0 == null ? 1 : o.a0;
  it.pw = o.pw == null ? 1 : o.pw;
  it.vel.set(0, 0, 0);
  if (o.vel) it.vel.copy(o.vel);
  it.grav = o.grav || 0;
  it.drag = o.drag || 0;
  it.s.position.copy(pos);
  it.s.scale.set(o.s0, o.s0, 1);
  it.mat.color.setHex(o.color == null ? 0xffffff : o.color);
  it.mat.opacity = it.a0;
  it.s.visible = true;
  return it;
}

const tmpV = new THREE.Vector3();
function updatePool(pool, dt) {
  if (!pool) return;
  for (const it of pool.items) {
    if (it.life <= 0) continue;
    it.life -= dt;
    if (it.life <= 0) { it.s.visible = false; it.mat.opacity = 0; continue; }
    if (it.drag) it.vel.multiplyScalar(1 - Math.min(0.9, it.drag * dt));
    if (it.grav) it.vel.y -= it.grav * dt;
    it.s.position.addScaledVector(it.vel, dt);
    const k = 1 - it.life / it.max;
    const sc = it.s0 + (it.s1 - it.s0) * k;
    it.s.scale.set(sc, sc, 1);
    const f = it.life / it.max;
    it.mat.opacity = it.a0 * (it.pw === 1 ? f : Math.pow(f, it.pw));
  }
}

// -------------------------------------------------------------- explosion
const randDir = new THREE.Vector3();
function bigBoom(sf, pos, scale) {
  const S = Math.max(0.5, Math.min(3, scale || 1));
  const low = st.low;
  // white-hot core flash
  emit(st.fire, pos, { life: 0.16, s0: 42 * S, s1: 92 * S, a0: 1, color: 0xfff6dc, pw: 1.5 });
  emit(st.fire, pos, { life: 0.3, s0: 26 * S, s1: 70 * S, a0: 0.9, color: 0xffd27a, pw: 1.6 });
  // rolling fireballs
  const nFire = low ? 4 : 7;
  for (let i = 0; i < nFire; i++) {
    randDir.set(Math.random() - 0.5, Math.random() * 0.6 - 0.1, Math.random() - 0.5).normalize();
    const p = tmpV.copy(pos).addScaledVector(randDir, (4 + Math.random() * 10) * S).clone();
    const col = i < 2 ? 0xfff0b4 : (i < 5 ? 0xffb24c : 0xff6a22);
    emit(st.fire, p, {
      life: 0.55 + Math.random() * 0.5, s0: (14 + Math.random() * 8) * S, s1: (34 + Math.random() * 16) * S,
      a0: 0.85, color: col, pw: 1.4,
      vel: randDir.clone().multiplyScalar((10 + Math.random() * 24) * S), drag: 1.6, grav: -6,
    });
  }
  // shock ring that races outward
  emit(st.ring, pos, { life: 0.5, s0: 30 * S, s1: 250 * S, a0: 0.78, color: 0xffe9c4, pw: 1.8 });
  if (!low) emit(st.ring, pos, { life: 0.72, s0: 20 * S, s1: 330 * S, a0: 0.34, color: 0xffd9a0, pw: 2.2 });
  // hot embers thrown far, fall under gravity
  const nEmb = low ? 10 : 20;
  for (let i = 0; i < nEmb; i++) {
    randDir.set(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize();
    const sp = (70 + Math.random() * 140) * S;
    emit(st.ember, pos, {
      life: 0.8 + Math.random() * 0.9, s0: (2.2 + Math.random() * 2.4) * S, s1: 0.6 * S,
      a0: 1, color: i % 3 ? 0xffb050 : 0xfff0c0, pw: 1.2,
      vel: randDir.clone().multiplyScalar(sp), grav: 160, drag: 0.7,
    });
  }
}

// Every blast in the game goes through boom.js, which adds one bright flash
// sprite (colour 0xfff4d2) at the blast point and sets its scale to 30*scale.
// Watch scene.add for that sprite: no game code changes, and every blast is
// caught, including drone kills and missile hits.
function hookBoom(sf) {
  if (st.boomHooked) return;
  const sc = sf.scene;
  if (!sc || typeof sc.add !== 'function') return;
  const orig = sc.add.bind(sc);
  sc.add = function () {
    for (let i = 0; i < arguments.length; i++) {
      const o = arguments[i];
      try {
        if (o && o.isSprite && o.material && o.material.color && o.material.map &&
            o.material.opacity === 0.9 && o.material.color.getHex() === 0xfff4d2) {
          bigBoom(sf, o.position, Math.max(0.5, o.scale.x / 30));
        }
      } catch (e) { /* never block a scene add */ }
    }
    return orig.apply(null, arguments);
  };
  st.boomHooked = true;
}

// ----------------------------------------------------------------- tracers
function makeTracers(scene) {
  const n = st.low ? 26 : 40;
  const items = [];
  const geo = new THREE.BoxGeometry(st.low ? 0.4 : 0.26, st.low ? 0.4 : 0.26, 46);
  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffe7a8, transparent: true, opacity: 1, blending: THREE.AdditiveBlending,
      depthWrite: false, fog: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    items.push({ mesh, mat, life: 0, pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1) });
  }
  return { items, cur: 0 };
}

const gunA = new THREE.Vector3(-1.5, -0.4, -5.0);
const gunB = new THREE.Vector3(1.5, -0.4, -5.0);
const fwdV = new THREE.Vector3();
const mpos = new THREE.Vector3();

function fireTracers(sf) {
  if (!st.tracers || !sf.jet || !sf.jet.group) return;
  const g = sf.jet.group;
  fwdV.set(0, 0, -1).applyQuaternion(g.quaternion);
  for (const local of [gunA, gunB]) {
    const it = st.tracers.items[st.tracers.cur];
    st.tracers.cur = (st.tracers.cur + 1) % st.tracers.items.length;
    mpos.copy(local).applyMatrix4(g.matrixWorld);
    it.pos.copy(mpos).addScaledVector(fwdV, 10);
    it.dir.copy(fwdV);
    it.life = 0.8;
    it.mesh.position.copy(it.pos);
    it.mesh.lookAt(tmpV.copy(it.pos).add(fwdV));
    it.mesh.visible = true;
    it.mat.opacity = 1;
    emit(st.fire, mpos, { life: 0.07, s0: 3.5, s1: 7, a0: 0.95, color: 0xffe2a0 });
  }
}

function updateTracers(dt) {
  if (!st.tracers) return;
  for (const it of st.tracers.items) {
    if (it.life <= 0) continue;
    it.life -= dt;
    if (it.life <= 0) { it.mesh.visible = false; continue; }
    it.pos.addScaledVector(it.dir, 1600 * dt);
    it.mesh.position.copy(it.pos);
    it.mat.opacity = Math.min(1, it.life / 0.24);
  }
}

// ------------------------------------------------------------ missile smoke
function findMissiles(sf) {
  const out = [];
  for (const o of sf.scene.children) {
    if (!o.isGroup || o.children.length !== 2) continue;
    const b = o.children[0];
    if (!b.isMesh || !b.geometry || b.geometry.type !== 'CylinderGeometry') continue;
    const par = b.geometry.parameters || {};
    if (par.radiusTop === 0.22) out.push(o);
  }
  st.missiles = out;
  st.mTimer = out.map(() => 0);
}

const backV = new THREE.Vector3();
function updateMissiles(sf, dt) {
  const ms = st.missiles;
  if (!ms || !ms.length) return;
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    if (!m.visible) { st.mTimer[i] = 0; continue; }
    st.mTimer[i] -= dt;
    if (st.mTimer[i] > 0) continue;
    st.mTimer[i] = 0.042;
    backV.set(0, 0, 1).applyQuaternion(m.quaternion);
    mpos.copy(m.position).addScaledVector(backV, 1.4);
    mpos.x += (Math.random() - 0.5) * 0.6;
    mpos.y += (Math.random() - 0.5) * 0.6;
    mpos.z += (Math.random() - 0.5) * 0.6;
    emit(st.smoke, mpos, {
      life: 1.05 + Math.random() * 0.25, s0: 2.6, s1: 13 + Math.random() * 4, a0: 0.72, pw: 1.3,
      color: i % 2 ? 0xe6e6e6 : 0xd2d2d2, vel: backV.clone().multiplyScalar(14), drag: 1.1,
    });
    emit(st.fire, m.position, { life: 0.09, s0: 3.0, s1: 4.6, a0: 0.95, color: 0xffc878 });
  }
}

// --------------------------------------------------------------- kill pop-up
const POP_CSS = `
#cfxKill {
  position: absolute; left: 50%; top: 37%; transform: translate(-50%, -50%);
  pointer-events: none; text-align: center; opacity: 0; white-space: nowrap;
  font-family: 'Chakra Petch', 'Barlow', system-ui, sans-serif;
  z-index: 6;
}
#cfxKill b {
  display: block; font-size: 23px; font-weight: 700; letter-spacing: 0.16em;
  color: #ffe9ae; text-shadow: 0 0 14px rgba(255, 150, 40, 0.95), 0 2px 0 #2a1204, 0 0 4px #000;
}
#cfxKill i {
  display: block; margin-top: 3px; font-style: normal; font-size: 12px; font-weight: 700;
  letter-spacing: 0.22em; color: #ffc25a; text-shadow: 0 0 10px rgba(255, 120, 20, 0.9), 0 0 3px #000;
}
@media (max-width: 640px) { #cfxKill b { font-size: 19px; } #cfxKill i { font-size: 10.5px; } }
`;

function makePop() {
  if (document.getElementById('cfxKill')) { st.popEl = document.getElementById('cfxKill'); return; }
  const style = document.createElement('style');
  style.id = 'cfxStyle';
  style.textContent = POP_CSS;
  document.head.appendChild(style);
  const el = document.createElement('div');
  el.id = 'cfxKill';
  el.innerHTML = '<b></b><i></i>';
  const host = document.getElementById('hud') || document.body;
  host.appendChild(el);
  st.popEl = el;
}

function popup(title, sub) {
  st.popText = title;
  st.popSub = sub || '';
  st.popT = 1.25;
  st.kills++;
  if (!st.popEl) makePop();
  const b = st.popEl.querySelector('b');
  const i = st.popEl.querySelector('i');
  if (b) b.textContent = title;
  if (i) i.textContent = st.popSub;
}

function tickPop(dt) {
  if (!st.popEl) return;
  if (st.popT <= 0) {
    if (st.popEl.style.opacity !== '0') st.popEl.style.opacity = '0';
    return;
  }
  st.popT = Math.max(0, st.popT - dt);
  const k = 1 - st.popT / 1.25;
  const inK = Math.min(1, k / 0.14);
  const outK = Math.min(1, st.popT / 0.35);
  const sc = 1.35 - 0.35 * inK;
  const rise = -14 * k;
  st.popEl.style.opacity = String(Math.min(1, inK * 1.4) * outK);
  st.popEl.style.transform = `translate(-50%, calc(-50% + ${rise.toFixed(1)}px)) scale(${sc.toFixed(3)})`;
}

function watchKills(sf) {
  if (sf.mode !== 'play') {
    // reset the trackers when a flight is not running
    const en = sf.enemies || [], dr = sf.drones || [], gt = window.__groundTargets || [];
    if (st.enemyPrev.length === en.length) for (let i = 0; i < en.length; i++) st.enemyPrev[i] = !!en[i].alive;
    if (st.dronePrev.length === dr.length) for (let i = 0; i < dr.length; i++) st.dronePrev[i] = !!dr[i].alive;
    if (st.gtPrev.length === gt.length) for (let i = 0; i < gt.length; i++) st.gtPrev[i] = !!gt[i].alive;
    return;
  }
  const en = sf.enemies || [];
  if (st.enemyPrev.length !== en.length) st.enemyPrev = en.map((e) => !!e.alive);
  for (let i = 0; i < en.length; i++) {
    const a = !!en[i].alive;
    if (st.enemyPrev[i] && !a) popup('ENEMY JET DOWN', '+250');
    st.enemyPrev[i] = a;
  }
  const dr = sf.drones || [];
  if (st.dronePrev.length !== dr.length) st.dronePrev = dr.map((d) => !!d.alive);
  for (let i = 0; i < dr.length; i++) {
    const a = !!dr[i].alive;
    if (st.dronePrev[i] && !a) popup('DRONE DOWN', '+100');
    st.dronePrev[i] = a;
  }
  const gt = window.__groundTargets || [];
  if (st.gtPrev.length !== gt.length) st.gtPrev = gt.map((g) => !!g.alive);
  for (let i = 0; i < gt.length; i++) {
    const a = !!gt[i].alive;
    if (st.gtPrev[i] && !a) popup('GROUND TARGET DESTROYED', '+100');
    st.gtPrev[i] = a;
  }
}

// -------------------------------------------------------------------- boot
function build(sf) {
  st.low = Math.min(window.innerWidth, window.innerHeight) < 820 ||
    matchMedia('(pointer: coarse)').matches;
  const tex = makeTex();
  st.fire = makePool(sf.scene, tex.glow, st.low ? 24 : 42, true);
  st.ring = makePool(sf.scene, tex.ring, st.low ? 6 : 10, true);
  st.ember = makePool(sf.scene, tex.glow, st.low ? 34 : 64, true);
  st.smoke = makePool(sf.scene, tex.smoke, st.low ? 44 : 72, false);
  st.tracers = makeTracers(sf.scene);
  try { findMissiles(sf); } catch (e) { st.missiles = []; }
  makePop();
  try { hookBoom(sf); } catch (e) { /* keep going */ }
  const en = sf.enemies || [], dr = sf.drones || [], gt = window.__groundTargets || [];
  st.enemyPrev = en.map((e) => !!e.alive);
  st.dronePrev = dr.map((d) => !!d.alive);
  st.gtPrev = gt.map((g) => !!g.alive);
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
    if (!sf.scene || !sf.jet || !sf.game || !sf.state) return;
    try { build(sf); } catch (e) { st.built = true; console.warn('[skyforge] combat fx failed', e); }
    return;
  }
  const dt = lastT ? Math.min(0.06, (now - lastT) / 1000) : 0.016;
  lastT = now;
  st.t += dt;
  try {
    const cd = sf.state.cannonCd || 0;
    if (sf.mode === 'play' && cd > st.prevCd + 0.02) fireTracers(sf);
    st.prevCd = cd;
  } catch (e) { /* keep going */ }
  try { updateTracers(dt); } catch (e) { /* keep going */ }
  try { updateMissiles(sf, dt); } catch (e) { /* keep going */ }
  try { updatePool(st.fire, dt); } catch (e) { /* keep going */ }
  try { updatePool(st.ring, dt); } catch (e) { /* keep going */ }
  try { updatePool(st.ember, dt); } catch (e) { /* keep going */ }
  try { updatePool(st.smoke, dt); } catch (e) { /* keep going */ }
  try { watchKills(sf); } catch (e) { /* keep going */ }
  try { tickPop(dt); } catch (e) { /* keep going */ }
}

requestAnimationFrame(frame);
window.__combatfx = st;
