// SKYFORGE arsenal layer: weapons, player help and hit feel.
//
// Runs as its own small layer, so the big game files stay untouched:
//   - A third weapon, the heavy rocket: a wide blast for ground targets
//     (buildings, ships, cranes, bases). It shows a smoke trail and a flame.
//   - A weapon strip on the HUD. Tap a chip, or press 1 / 2 / 3 (F and B also
//     work), to fire the cannon, the homing missile or the heavy rocket.
//   - Player help: a new flight starts with more missiles, flares and heavy
//     rockets; each mission win adds two heavy rockets; the hull repairs
//     itself after a calm spell; the gun pulls a little toward a target while
//     it fires; and the harbour crash test no longer says "crash" at every
//     point above the harbour (it used to kill the jet in about a second).
//   - Hit feel: a red edge pulse and the hull lost when the jet takes a hit,
//     sparks, a smoke trail from a hurt jet, a hit marker when a shot lands,
//     a red marker on a kill, and a camera kick on a hit or a heavy launch.
//
// It reads and calls only what main.js exposes on window.__skyforge.
import * as THREE from 'three';
import { terrainHeight } from './world.js?v=21';

// ---------------------------------------------- weapons, ease, hit feel
const FWD0 = new THREE.Vector3(0, 0, -1);
const wpn = {
  built: false, wasLive: false, hpInit: false, lastHp: 100, lastScore: 0, lastDone: 0,
  lastHurt: 0, lowBeep: false, heavyCd: 0, shake: 0, hurtT: 0, dmgT: 0,
  hitT: 0, hitKill: false, toastT: 0, smokeT: 0,
  keys: new Set(), chips: null, cnts: null, mark: null, hurtEl: null, toastEl: null,
  dmgEl: null, fireBtn: null, hotUntil: [0, 0, 0],
  rockets: [], puffs: [], smoke: [], glow: [], madeSmoke: 0, madeGlow: 0,
  eHp: [], eAlive: [], dHp: [], dAlive: [],
};

const WPN_CSS = `
#wpnBar {
  position: absolute; left: 50%; bottom: 58px; transform: translateX(-50%);
  display: flex; gap: 8px; pointer-events: none; z-index: 1;
}
.wchip {
  pointer-events: auto; touch-action: manipulation; display: flex; align-items: center; gap: 7px;
  font: inherit; font-size: 8.5px; letter-spacing: 0.16em; font-weight: 500;
  padding: 6px 10px; color: #bfe2f4; background: rgba(6, 16, 26, 0.6);
  border: 1px solid rgba(120, 210, 255, 0.25); box-shadow: none; transform: none;
  cursor: pointer; transition: background 0.12s, border-color 0.12s, opacity 0.12s;
}
.wchip b { font-size: 8px; color: #06121c; background: #8fdcff; padding: 1px 4px; font-weight: 600; letter-spacing: 0.05em; }
.wchip i { font-style: normal; }
.wchip span { color: #ffd08a; font-weight: 600; letter-spacing: 0.05em; }
.wchip:hover { transform: none; box-shadow: none; background: rgba(30, 80, 110, 0.65); }
.wchip:active { transform: translateY(1px); }
.wchip.hot { background: rgba(110, 208, 255, 0.85); color: #04121c; border-color: #d6f3ff; }
.wchip.hot b { background: #04212e; color: #9fe4ff; }
.wchip.hot span { color: #04212e; }
.wchip.empty { opacity: 0.38; }
#hitMark {
  position: absolute; left: 50%; top: 50%; width: 46px; height: 46px; margin: -23px 0 0 -23px;
  opacity: 0; pointer-events: none;
}
#hitMark span {
  position: absolute; width: 12px; height: 2px; background: #ffffff;
  box-shadow: 0 0 8px rgba(255, 255, 255, 0.9);
}
#hitMark span:nth-child(1) { left: 2px; top: 3px; transform: rotate(45deg); }
#hitMark span:nth-child(2) { right: 2px; top: 3px; transform: rotate(-45deg); }
#hitMark span:nth-child(3) { left: 2px; bottom: 3px; transform: rotate(-45deg); }
#hitMark span:nth-child(4) { right: 2px; bottom: 3px; transform: rotate(45deg); }
#hitMark.kill span { background: #ff5a3c; box-shadow: 0 0 10px rgba(255, 90, 60, 0.95); width: 16px; }
#hurtFx {
  position: absolute; inset: 0; opacity: 0; pointer-events: none;
  background: radial-gradient(circle at 50% 50%, rgba(255, 40, 20, 0) 40%, rgba(255, 40, 20, 0.55) 100%);
}
#wpnToast {
  position: absolute; left: 50%; top: calc(50% + 44px); transform: translateX(-50%);
  font-size: 9.5px; letter-spacing: 0.22em; color: #ffe3a0; white-space: nowrap;
  text-shadow: 0 0 10px rgba(0, 0, 0, 0.9); opacity: 0; pointer-events: none;
}
#dmgTxt {
  position: absolute; right: 0; top: -3px; font-size: 10px; letter-spacing: 0.1em;
  color: #ff6a4a; text-shadow: 0 0 8px rgba(255, 60, 30, 0.7); opacity: 0; white-space: nowrap;
}
@media (pointer: coarse), (max-width: 820px) {
  #wpnBar { left: 10px; top: 43%; bottom: auto; transform: none; flex-direction: column; gap: 6px; align-items: flex-start; }
  .wchip { padding: 5px 8px; font-size: 7.5px; gap: 5px; letter-spacing: 0.1em; }
  .wchip b { display: none; }
  #hitMark { width: 38px; height: 38px; margin: -19px 0 0 -19px; }
  #hitMark span { width: 10px; }
  #wpnToast { top: calc(50% + 36px); font-size: 8.5px; }
}
`;

function setText(el, s) {
  if (el && el.textContent !== s) el.textContent = s;
}

function toast(text, secs) {
  if (wpn.toastEl) wpn.toastEl.textContent = text;
  wpn.toastT = secs || 1.1;
}

function buildWpnUi() {
  if (wpn.built) return;
  const hud = document.getElementById('hud');
  if (!hud) return;
  wpn.built = true;
  const st = document.createElement('style');
  st.id = 'wpnStyle';
  st.textContent = WPN_CSS;
  document.head.appendChild(st);

  const bar = document.createElement('div');
  bar.id = 'wpnBar';
  const defs = [['1', 'CANNON', '\u221e'], ['F', 'MISSILE', '0'], ['B', 'HEAVY', '0']];
  const tips = ['Cannon: space or 1', 'Homing missile: F or 2', 'Heavy rocket, best on the ground: B or 3'];
  for (let i = 0; i < defs.length; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wchip';
    b.dataset.w = String(i);
    b.title = tips[i];
    b.innerHTML = '<b>' + defs[i][0] + '</b><i>' + defs[i][1] + '</i><span>' + defs[i][2] + '</span>';
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      sfxInit();
      fireWeapon(i);
    });
    bar.appendChild(b);
  }
  hud.appendChild(bar);
  wpn.chips = Array.prototype.slice.call(bar.children);
  wpn.cnts = wpn.chips.map((c) => c.querySelector('span'));

  const mk = document.createElement('div');
  mk.id = 'hitMark';
  mk.innerHTML = '<span></span><span></span><span></span><span></span>';
  hud.appendChild(mk);
  wpn.mark = mk;

  const hf = document.createElement('div');
  hf.id = 'hurtFx';
  hud.insertBefore(hf, hud.firstChild);
  wpn.hurtEl = hf;

  const tt = document.createElement('div');
  tt.id = 'wpnToast';
  hud.appendChild(tt);
  wpn.toastEl = tt;

  const bl = hud.querySelector('.hud-bl');
  if (bl) {
    const d = document.createElement('span');
    d.id = 'dmgTxt';
    bl.appendChild(d);
    wpn.dmgEl = d;
  }
  wpn.fireBtn = document.getElementById('btnFire');
}

// ------------------------------------------------------------- tiny synth
// A few short sounds for the new weapons and the hit markers. The game keeps
// its own sound module; this one follows the same sound on/off setting.
const sfx = { ctx: null, master: null, noise: null };

function sfxInit() {
  if (sfx.ctx) {
    try { if (sfx.ctx.state === 'suspended') sfx.ctx.resume(); } catch (e) { /* ignore */ }
    return;
  }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    sfx.master = ctx.createGain();
    sfx.master.gain.value = 0.5;
    sfx.master.connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 0.8);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    sfx.noise = buf;
    sfx.ctx = ctx;
  } catch (e) { sfx.ctx = null; }
}

function sfxOn() {
  try { return JSON.parse(localStorage.getItem('skyforge.save.v1') || '{}').sound !== false; } catch (e) { return true; }
}

function sfxTone(freq, dur, gain, type, slide) {
  const ctx = sfx.ctx;
  if (!ctx || ctx.state !== 'running' || !sfxOn()) return;
  try {
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(sfx.master);
    o.start(t);
    o.stop(t + dur + 0.03);
  } catch (e) { /* ignore */ }
}

function sfxNoise(dur, freq, gain, type) {
  const ctx = sfx.ctx;
  if (!ctx || ctx.state !== 'running' || !sfx.noise || !sfxOn()) return;
  try {
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = sfx.noise;
    const f = ctx.createBiquadFilter();
    f.type = type || 'bandpass';
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.35), t + dur);
    f.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(sfx.master);
    src.start(t);
    src.stop(t + dur + 0.03);
  } catch (e) { /* ignore */ }
}

function sfxPlay(name) {
  if (name === 'tick') sfxTone(1500, 0.045, 0.05, 'square');
  else if (name === 'kill') {
    sfxTone(880, 0.07, 0.07, 'triangle');
    setTimeout(() => sfxTone(1320, 0.11, 0.07, 'triangle'), 70);
  } else if (name === 'launch') {
    sfxNoise(0.55, 900, 0.3, 'lowpass');
    sfxTone(160, 0.45, 0.1, 'sawtooth', 55);
  } else if (name === 'soft') {
    sfxNoise(0.4, 600, 0.16, 'lowpass');
    sfxTone(300, 0.3, 0.05, 'sawtooth', 900);
  } else if (name === 'hurt') {
    sfxNoise(0.22, 320, 0.3, 'lowpass');
    sfxTone(110, 0.2, 0.14, 'square', 55);
  } else if (name === 'low') {
    sfxTone(980, 0.09, 0.06, 'square');
    setTimeout(() => sfxTone(980, 0.09, 0.06, 'square'), 150);
  } else if (name === 'empty') {
    sfxTone(200, 0.08, 0.07, 'square', 120);
  }
}

// -------------------------------------------------------------- puff pool
let puffTex = null;
function getPuffTex() {
  if (puffTex) return puffTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 1, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,0.95)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.5)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  puffTex = new THREE.CanvasTexture(cv);
  return puffTex;
}

function makePuffSprite(kind) {
  const sf = window.__skyforge;
  if (!sf || !sf.scene) return null;
  const mat = new THREE.SpriteMaterial({
    map: getPuffTex(), color: 0xffffff, transparent: true, depthWrite: false, opacity: 0.5,
    blending: kind === 'glow' ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const s = new THREE.Sprite(mat);
  s.visible = false;
  s.frustumCulled = false;
  sf.scene.add(s);
  return s;
}

function puff(kind, pos, vel, life, s0, s1, color, alpha, drag) {
  if (wpn.puffs.length >= 96) return;
  const pool = kind === 'smoke' ? wpn.smoke : wpn.glow;
  let sp = pool.pop();
  if (!sp) {
    if (kind === 'smoke') { if (wpn.madeSmoke >= 64) return; wpn.madeSmoke++; }
    else { if (wpn.madeGlow >= 40) return; wpn.madeGlow++; }
    sp = makePuffSprite(kind);
    if (!sp) return;
  }
  sp.visible = true;
  sp.position.copy(pos);
  sp.scale.setScalar(s0);
  sp.material.color.setHex(color);
  sp.material.opacity = alpha;
  wpn.puffs.push({
    kind, sprite: sp, vel: vel.clone(), life, lifeMax: life, s0, s1, a0: alpha,
    drag: drag === undefined ? 1.1 : drag,
  });
}

function updatePuffs(dt) {
  for (let i = wpn.puffs.length - 1; i >= 0; i--) {
    const p = wpn.puffs[i];
    p.life -= dt;
    if (p.life <= 0) {
      p.sprite.visible = false;
      (p.kind === 'smoke' ? wpn.smoke : wpn.glow).push(p.sprite);
      wpn.puffs.splice(i, 1);
      continue;
    }
    p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt));
    p.sprite.position.addScaledVector(p.vel, dt);
    const k = 1 - p.life / p.lifeMax;
    p.sprite.scale.setScalar(p.s0 + (p.s1 - p.s0) * k);
    p.sprite.material.opacity = p.a0 * Math.min(1, (p.life / p.lifeMax) * 1.6);
  }
}

function clearPuffs() {
  for (const p of wpn.puffs) {
    p.sprite.visible = false;
    (p.kind === 'smoke' ? wpn.smoke : wpn.glow).push(p.sprite);
  }
  wpn.puffs.length = 0;
}

// --------------------------------------------------------- heavy rocket
function makeRocket() {
  const sf = window.__skyforge;
  if (!sf || !sf.scene) return null;
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 3.0, 10),
    new THREE.MeshStandardMaterial({ color: 0xe6ebee, metalness: 0.55, roughness: 0.38 })
  );
  body.rotation.x = Math.PI / 2;
  g.add(body);
  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.36, 1.2, 10),
    new THREE.MeshStandardMaterial({ color: 0xd9482f, metalness: 0.45, roughness: 0.42 })
  );
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -2.1;
  g.add(nose);
  const finMat = new THREE.MeshStandardMaterial({ color: 0x3a444f, metalness: 0.6, roughness: 0.5 });
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.05, 0.95), finMat);
    fin.position.set(Math.cos(a) * 0.55, Math.sin(a) * 0.55, 1.2);
    fin.rotation.z = a;
    g.add(fin);
  }
  const flameGeo = new THREE.ConeGeometry(0.45, 3.6, 10, 1, true);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 1.8);
  const flame = new THREE.Mesh(flameGeo, new THREE.MeshBasicMaterial({
    color: 0xffc070, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  }));
  flame.position.z = 1.55;
  g.add(flame);
  g.visible = false;
  sf.scene.add(g);
  return {
    mesh: g, flame, pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1),
    speed: 0, life: 0, alive: false, trailT: 0,
  };
}

function clearRockets() {
  for (const r of wpn.rockets) {
    r.alive = false;
    r.mesh.visible = false;
  }
}

function flashChip(i) {
  wpn.hotUntil[i] = performance.now() + 170;
}

function fireHeavy() {
  const sf = window.__skyforge;
  if (!sf || sf.mode !== 'play' || !sf.jet) return;
  if (wpn.heavyCd > 0) return;
  const state = sf.state;
  if (!(state.heavy > 0)) {
    toast('NO HEAVY ROCKETS');
    sfxPlay('empty');
    return;
  }
  let r = null;
  for (const x of wpn.rockets) if (!x.alive) { r = x; break; }
  if (!r) {
    if (wpn.rockets.length >= 4) return;
    r = makeRocket();
    if (!r) return;
    wpn.rockets.push(r);
  }
  state.heavy--;
  wpn.heavyCd = 0.85;
  const jet = sf.jet.group;
  r.alive = true;
  r.life = 6;
  r.dir.set(0, 0, -1).applyQuaternion(jet.quaternion).normalize();
  r.speed = Math.max(360, state.speed + 120);
  r.pos.copy(jet.position).addScaledVector(r.dir, 10);
  r.trailT = 0;
  r.mesh.position.copy(r.pos);
  r.mesh.quaternion.copy(jet.quaternion);
  r.mesh.visible = true;
  flashChip(2);
  sfxPlay('launch');
  toast('HEAVY ROCKET AWAY');
  wpn.shake = Math.min(1, wpn.shake + 0.22);
  const v = new THREE.Vector3();
  for (let i = 0; i < 4; i++) {
    v.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
    puff('glow', r.pos, v, 0.3, 3.0, 9.0, 0xffd28a, 0.85, 1.8);
  }
}

const rv = new THREE.Vector3();
function updateRockets(sf, dt, now) {
  for (const r of wpn.rockets) {
    if (!r.alive) continue;
    r.life -= dt;
    r.dir.y -= 0.07 * dt;
    r.dir.normalize();
    r.pos.addScaledVector(r.dir, r.speed * dt);
    r.mesh.position.copy(r.pos);
    r.mesh.quaternion.setFromUnitVectors(FWD0, r.dir);
    r.trailT -= dt;
    if (r.trailT <= 0) {
      r.trailT = 0.028;
      rv.copy(r.dir).multiplyScalar(-30);
      rv.x += (Math.random() - 0.5) * 9;
      rv.y += (Math.random() - 0.5) * 9 + 1.5;
      rv.z += (Math.random() - 0.5) * 9;
      puff('smoke', r.pos, rv, 0.85 + Math.random() * 0.25, 2.4, 9.0, 0x33373d, 0.5, 0.9);
      rv.multiplyScalar(0.2);
      puff('glow', r.pos, rv, 0.14, 4.6, 2.0, 0xffb45a, 0.9, 1.5);
    }
    let hit = false;
    const p = r.pos;
    if (p.y <= terrainHeight(p.x, p.z) + 4) hit = true;
    else if (p.y < 5) hit = true;
    else if (sf.world) {
      const w = sf.world;
      if (w.cities) {
        for (const c of w.cities) if (c.hitTest && c.hitTest(p)) { hit = true; break; }
      }
      if (!hit && w.harbor && w.harbor.hitTest && w.harbor.hitTest(p)) hit = true;
      if (!hit && w.airbase && w.airbase.hitTest && w.airbase.hitTest(p)) hit = true;
      if (!hit && w.base && w.base.hitTest && w.base.hitTest(p)) hit = true;
    }
    if (!hit && r.life <= 0) hit = true;
    if (hit) {
      r.alive = false;
      r.mesh.visible = false;
      try { if (sf.game && sf.game.explode) sf.game.explode(p.clone(), 1.6); } catch (e) { /* the rocket still goes away */ }
    }
  }
}

// -------------------------------------------------------- firing the three
function fireWeapon(i) {
  const sf = window.__skyforge;
  if (!sf || sf.mode !== 'play') return;
  sfxInit();
  if (i === 0) {
    if (sf.game && sf.game.fireCannon) sf.game.fireCannon();
    flashChip(0);
  } else if (i === 1) {
    const before = sf.state.missiles;
    if (sf.game && sf.game.fireMissile) sf.game.fireMissile();
    if (sf.state.missiles < before) {
      flashChip(1);
      sfxPlay('soft');
    } else if (!(sf.state.missiles > 0)) {
      toast('NO MISSILES');
      sfxPlay('empty');
    }
  } else {
    fireHeavy();
  }
}

// A light pull of the nose toward a target ahead while the gun fires, so the
// cannon lands more often on a phone and with a mouse.
const aaF = new THREE.Vector3(), aaD = new THREE.Vector3();
const aaQ = new THREE.Quaternion(), aaT = new THREE.Quaternion();
function aimAssist(sf, dt) {
  const jp = sf.jet.group.position;
  let best = null, bestDot = 0.98;
  const scan = (arr) => {
    for (const t of arr) {
      if (!t.alive) continue;
      aaD.copy(t.obj.position).sub(jp);
      const d = aaD.length();
      if (d < 30 || d > 2000) continue;
      aaD.multiplyScalar(1 / d);
      aaF.set(0, 0, -1).applyQuaternion(sf.jet.group.quaternion);
      const dot = aaF.dot(aaD);
      if (dot > bestDot) { bestDot = dot; best = t; }
    }
  };
  scan(sf.enemies || []);
  scan(sf.drones || []);
  if (!best) return;
  aaD.copy(best.obj.position).sub(jp).normalize();
  aaF.set(0, 0, -1).applyQuaternion(sf.jet.group.quaternion);
  aaQ.setFromUnitVectors(aaF, aaD);
  aaT.copy(sf.jet.group.quaternion).premultiply(aaQ).normalize();
  sf.jet.group.quaternion.slerp(aaT, 1 - Math.exp(-dt * 2.2));
}

function applyShake(cam) {
  const s = wpn.shake;
  if (!(s > 0.001)) return;
  const a = s * 0.9;
  cam.position.x += (Math.random() - 0.5) * a;
  cam.position.y += (Math.random() - 0.5) * a;
  cam.position.z += (Math.random() - 0.5) * a * 0.5;
  cam.rotateZ((Math.random() - 0.5) * s * 0.04);
}

// ---------------------------------------------------------- damage and hits
function onHurt(sf, lost) {
  wpn.hurtT = Math.min(0.85, 0.42 + lost / 45);
  wpn.shake = Math.min(1, wpn.shake + 0.35 + lost / 55);
  wpn.dmgT = 1.1;
  if (wpn.dmgEl) wpn.dmgEl.textContent = '-' + Math.round(lost) + ' HULL';
  sfxPlay('hurt');
  const jet = sf.jet && sf.jet.group;
  if (!jet) return;
  const v = new THREE.Vector3();
  for (let i = 0; i < 5; i++) {
    v.set((Math.random() - 0.5) * 26, (Math.random() - 0.5) * 26, (Math.random() - 0.5) * 26);
    puff('glow', jet.position, v, 0.3 + Math.random() * 0.2, 2.2, 7.5, 0xffb060, 0.85, 1.8);
  }
}

// Dark smoke off a hurt jet; fire shows when the hull is nearly gone.
function damageSmoke(sf, dt) {
  const state = sf.state;
  const h = state.health;
  if (!(h > 0) || h >= 55) { wpn.smokeT = 0; return; }
  wpn.smokeT -= dt;
  if (wpn.smokeT > 0) return;
  const heavy = h < 28;
  wpn.smokeT = heavy ? 0.035 : 0.07;
  const jet = sf.jet.group;
  const p = new THREE.Vector3(0, 0.15, 6.2).applyQuaternion(jet.quaternion).add(jet.position);
  const back = FWD0.clone().applyQuaternion(jet.quaternion).multiplyScalar(-state.speed * 0.22);
  back.x += (Math.random() - 0.5) * 7;
  back.y += (Math.random() - 0.5) * 5 + 2;
  back.z += (Math.random() - 0.5) * 7;
  puff('smoke', p, back, 1.3 + Math.random() * 0.5, 1.8, heavy ? 10 : 7.5,
    heavy ? 0x26282c : 0x3a3d42, heavy ? 0.62 : 0.42, 0.9);
  if (heavy && Math.random() < 0.5) {
    puff('glow', p, back.clone().multiplyScalar(0.5), 0.3, 2.6, 6, 0xff9a40, 0.75, 1.2);
  }
}

function onHit(pos, kill) {
  wpn.hitT = kill ? 0.4 : 0.18;
  wpn.hitKill = kill;
  if (wpn.mark) wpn.mark.classList.toggle('kill', kill);
  sfxPlay(kill ? 'kill' : 'tick');
  if (kill && pos) {
    const v = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      v.set((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30);
      puff('glow', pos, v, 0.35, 4, 12, 0xffc060, 0.8, 1.4);
    }
  }
}

// Watch the health of the bandits and the drones: a drop means the player's
// shot landed, and a loss means a kill.
function watchTargets(sf) {
  const en = sf.enemies || [];
  const dr = sf.drones || [];
  if (wpn.eHp.length !== en.length) { wpn.eHp = en.map((e) => e.health); wpn.eAlive = en.map((e) => !!e.alive); }
  if (wpn.dHp.length !== dr.length) { wpn.dHp = dr.map((d) => d.health); wpn.dAlive = dr.map((d) => !!d.alive); }
  for (let i = 0; i < en.length; i++) {
    const e = en[i];
    const was = wpn.eAlive[i];
    if (e.alive && e.health < wpn.eHp[i] - 0.5) onHit(e.obj.position, false);
    else if (was && !e.alive) onHit(e.obj.position, true);
    wpn.eHp[i] = e.alive ? e.health : 100;
    wpn.eAlive[i] = !!e.alive;
  }
  for (let i = 0; i < dr.length; i++) {
    const d = dr[i];
    const was = wpn.dAlive[i];
    if (d.alive && d.health < wpn.dHp[i] - 0.5) onHit(d.obj.position, false);
    else if (was && !d.alive) onHit(d.obj.position, true);
    wpn.dHp[i] = d.alive ? d.health : 100;
    wpn.dAlive[i] = !!d.alive;
  }
}

function syncTargets(sf) {
  const en = sf.enemies || [];
  const dr = sf.drones || [];
  if (wpn.eHp.length !== en.length) { wpn.eHp = en.map((e) => e.health); wpn.eAlive = en.map((e) => !!e.alive); }
  if (wpn.dHp.length !== dr.length) { wpn.dHp = dr.map((d) => d.health); wpn.dAlive = dr.map((d) => !!d.alive); }
  for (let i = 0; i < en.length; i++) { wpn.eHp[i] = en[i].alive ? en[i].health : 100; wpn.eAlive[i] = !!en[i].alive; }
  for (let i = 0; i < dr.length; i++) { wpn.dHp[i] = dr[i].alive ? dr[i].health : 100; wpn.dAlive[i] = !!dr[i].alive; }
}

// Clear sky above the harbour: the crash test only looks at the deck, the
// sheds and the cranes, so a jet above the crane tops is not a crash.
function fixHarbor(sf) {
  const h = sf.world && sf.world.harbor;
  if (!h || h.__hitGuard || typeof h.hitTest !== 'function') return;
  h.__hitGuard = true;
  const orig = h.hitTest.bind(h);
  const top = (h.y || 0) + 112;
  h.hitTest = (pos) => pos.y < top && orig(pos);
}

// -------------------------------------------------------------- frame tick
function combatTick(sf, now, dt) {
  if (!sf) return;
  buildWpnUi();
  fixHarbor(sf);
  const mode = sf.mode;
  const state = sf.state;
  if (!state) return;
  const live = mode === 'play' || mode === 'paused';
  const playing = mode === 'play';

  // A new flight starts with more ammo. Each mission win adds two heavy rockets.
  if (typeof state.heavy !== 'number') state.heavy = 4;
  if (state.score === 0 && state.missiles === 6 && state.flares === 16 && state.health === 100) {
    state.missiles = 8;
    state.flares = 20;
    state.heavy = 4;
    wpn.hpInit = false;
    wpn.fresh = true;
  }
  wpn.lastScore = state.score;
  const done = (sf.game && sf.game.mission && sf.game.mission.done) || 0;
  if (done > wpn.lastDone) {
    state.heavy = Math.min(6, state.heavy + 2);
    toast('+2 HEAVY ROCKETS');
  }
  wpn.lastDone = done;

  if (!live) {
    if (wpn.wasLive) { clearRockets(); clearPuffs(); }
    wpn.wasLive = false;
  } else {
    wpn.wasLive = true;
  }

  // Hull: watch for damage, and repair after a calm spell.
  if (!wpn.hpInit) { wpn.lastHp = state.health; wpn.lastHurt = now; wpn.hpInit = true; }
  if (playing) {
    if (state.health < wpn.lastHp - 0.01) {
      const lost = wpn.lastHp - state.health;
      wpn.lastHurt = now;
      onHurt(sf, lost);
    }
    if (state.health > 0 && state.health < 100 && now - wpn.lastHurt > 4200) {
      state.health = Math.min(100, state.health + 2.4 * dt);
    }
    if (state.health < 30 && state.health > 0 && !wpn.lowBeep) {
      wpn.lowBeep = true;
      sfxPlay('low');
      toast('HULL LOW');
    } else if (state.health > 55) {
      wpn.lowBeep = false;
    }
  }
  wpn.lastHp = state.health;

  if (playing) {
    wpn.heavyCd = Math.max(0, wpn.heavyCd - dt);
    const firing = wpn.keys.has('Space') || (wpn.fireBtn && wpn.fireBtn.classList.contains('on'));
    if (firing) aimAssist(sf, dt);
    watchTargets(sf);
    damageSmoke(sf, dt);
  } else {
    syncTargets(sf);
  }
  if (live) {
    updateRockets(sf, dt, now);
    updatePuffs(dt);
  }

  // Weapon strip, hit marker, hurt edge, toast.
  if (wpn.cnts) {
    setText(wpn.cnts[1], String(Math.max(0, state.missiles | 0)));
    setText(wpn.cnts[2], String(Math.max(0, state.heavy | 0)));
    const t = performance.now();
    wpn.chips[1].classList.toggle('empty', !(state.missiles > 0));
    wpn.chips[2].classList.toggle('empty', !(state.heavy > 0));
    for (let i = 0; i < 3; i++) wpn.chips[i].classList.toggle('hot', wpn.hotUntil[i] > t);
  }
  wpn.shake = Math.max(0, wpn.shake - dt * 2.2);
  wpn.hurtT = Math.max(0, wpn.hurtT - dt * 2.3);
  if (wpn.hurtEl) wpn.hurtEl.style.opacity = String(Math.min(0.85, wpn.hurtT));
  // start a fresh view after a restart so the first frame is not a hit flash
  if (wpn.fresh) { wpn.fresh = false; wpn.hurtT = 0; wpn.dmgT = 0; if (wpn.dmgEl) wpn.dmgEl.style.opacity = '0'; }
  if (wpn.dmgT > 0) {
    wpn.dmgT = Math.max(0, wpn.dmgT - dt);
    if (wpn.dmgEl) wpn.dmgEl.style.opacity = String(Math.min(1, wpn.dmgT * 1.5));
  }
  if (wpn.hitT > 0) {
    wpn.hitT = Math.max(0, wpn.hitT - dt);
    const a = Math.min(1, wpn.hitT * 9);
    const s = 0.85 + Math.max(0, Math.min(1, wpn.hitT * 4)) * 0.45;
    if (wpn.mark) {
      wpn.mark.style.opacity = String(a);
      wpn.mark.style.transform = 'scale(' + s.toFixed(2) + ')';
    }
  } else if (wpn.mark && wpn.mark.style.opacity !== '0') {
    wpn.mark.style.opacity = '0';
  }
  if (wpn.toastT > 0) {
    wpn.toastT = Math.max(0, wpn.toastT - dt);
    if (wpn.toastEl) wpn.toastEl.style.opacity = String(Math.min(1, wpn.toastT * 2.2));
  } else if (wpn.toastEl && wpn.toastEl.style.opacity !== '0') {
    wpn.toastEl.style.opacity = '0';
  }
}

window.addEventListener('keydown', (e) => {
  wpn.keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'Digit1') fireWeapon(0);
  else if (e.code === 'Digit2') fireWeapon(1);
  else if (e.code === 'Digit3' || e.code === 'KeyB') fireWeapon(2);
});
window.addEventListener('keyup', (e) => { wpn.keys.delete(e.code); });
window.addEventListener('blur', () => wpn.keys.clear());
window.addEventListener('pointerdown', sfxInit, { passive: true });
window.addEventListener('keydown', sfxInit);

// ------------------------------------------------- camera kick and main loop
// wreck.js sets the chase camera behind the jet inside renderer.render. This
// wrapper goes in first, so the order is: place the chase camera (wreck.js),
// add the kick, then draw.
function hookRender() {
  const sf = window.__skyforge;
  const r = sf && sf.renderer;
  if (!r || hookRender.done) return;
  hookRender.done = true;
  const draw = r.render.bind(r);
  r.render = function (scene, cam) {
    if (sf && cam === sf.camera && sf.mode === 'play' && wpn.shake > 0.001) {
      applyShake(cam);
      wpn.shakeHit = (wpn.shakeHit || 0) + 1;
    }
    return draw(scene, cam);
  };
}

let arLast = 0;
function arTick(now) {
  const dt = arLast ? Math.min(0.05, (now - arLast) / 1000) : 0.016;
  arLast = now;
  try { combatTick(window.__skyforge, now, dt); } catch (e) { /* never let this layer stop the game */ }
  requestAnimationFrame(arTick);
}

hookRender();
requestAnimationFrame(arTick);
window.__arsenal = wpn;
