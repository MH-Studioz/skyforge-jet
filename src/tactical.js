import * as THREE from 'three';
import { glowSprite } from './jet.js?v=28';

// Tactical layer for SKYFORGE: a small heading-up radar, red markers that
// show every enemy jet (on screen or off screen) and every drone, and a red
// arc that points to the place a hit came from.
//
// It only reads what main.js already exposes on window.__skyforge, so the
// big game files stay untouched. Everything is drawn in the DOM or on one
// small canvas, and it updates at 15-30 frames per second, not every frame.

// ------------------------------------------------------------------- state
const fwd = new THREE.Vector3();
const right = new THREE.Vector3();
const rel = new THREE.Vector3();
const wp = new THREE.Vector3();
const camDir = new THREE.Vector3();
const proj = new THREE.Vector3();
const gunPos = new THREE.Vector3();

let hitTimer = 0;
let hitBearing = 0;
let hitLabel = 'HIT';
let hitWord = '';

// Called from game.js and hostiles.js when the jet takes damage.
// pos: world point of the burst (or null), label: what hit us.
window.__skyforgeHit = (pos, label) => {
  const sf = window.__skyforge;
  if (!sf || !sf.jet) return;
  hitLabel = label || 'HIT';
  hitTimer = 1.8;
  hitBearing = 0;
  hitWord = 'BELOW';
  if (pos && pos.isVector3) {
    const q = sf.jet.group.quaternion;
    fwd.set(0, 0, -1).applyQuaternion(q);
    right.set(1, 0, 0).applyQuaternion(q);
    rel.copy(pos).sub(sf.jet.group.position);
    hitBearing = Math.atan2(rel.dot(right), rel.dot(fwd));
    const deg = (hitBearing * 180) / Math.PI;
    const flat = Math.hypot(pos.x - sf.jet.group.position.x, pos.z - sf.jet.group.position.z);
    if (flat < 30 && pos.y < sf.jet.group.position.y) hitWord = 'BELOW';
    else if (Math.abs(deg) < 45) hitWord = 'AHEAD';
    else if (Math.abs(deg) > 135) hitWord = 'BEHIND';
    else hitWord = deg > 0 ? 'RIGHT' : 'LEFT';
  }
  if (txt) txt.textContent = `${hitLabel} - ${hitWord}`;
  if (ring) ring.classList.add('on');
  if (flash) flash.classList.add('on');
};

// ------------------------------------------------------------------- style
const CSS = `
#tac { position: absolute; inset: 0; pointer-events: none; }
#radar {
  position: absolute; left: 14px; top: 51%; width: 138px; height: 138px;
  opacity: 0.94;
  transform: translateY(-50%);
  filter: drop-shadow(0 0 12px rgba(0,0,0,0.55));
}
#radar canvas { width: 100%; height: 100%; display: block; }
#radar .rh {
  position: absolute; top: -14px; left: 0; width: 100%; text-align: center;
  font-size: 7.5px; letter-spacing: 0.24em; color: #6fd0ff; opacity: 0.8;
}
#radar .rf {
  position: absolute; bottom: -13px; left: 0; width: 100%; text-align: center;
  font-size: 7.5px; letter-spacing: 0.18em; color: #9fc4dc; opacity: 0.55;
}
#contacts { position: absolute; inset: 0; }
.ct {
  position: absolute; left: 0; top: 0; width: 0; height: 0;
  will-change: transform; opacity: 0.95;
}
.ct i {
  position: absolute; left: 0; top: 0; display: block;
  width: 16px; height: 16px; margin: -8px 0 0 -8px;
  border: 2px solid currentColor; transform: rotate(45deg);
  box-shadow: 0 0 8px rgba(0,0,0,0.75), 0 0 9px currentColor;
}
.ct.off i {
  width: 0; height: 0; margin: -10px 0 0 -12px;
  border-left: 15px solid currentColor;
  border-top: 10px solid transparent; border-bottom: 10px solid transparent;
  border-radius: 0; transform-origin: 13px 10px;
}
.ct.enemy { color: #ff3a1e; }
.ct.drone { color: #ffb24a; }
.ct.enemy i { background: rgba(255, 40, 20, 0.2); }
@keyframes ctPulse {
  0%, 100% { transform: rotate(45deg) scale(1); }
  50% { transform: rotate(45deg) scale(1.22); }
}
.ct.enemy:not(.off) i { animation: ctPulse 0.9s ease-in-out infinite; }
.ct span {
  position: absolute; left: 0; top: 13px; transform: translateX(-50%);
  font-size: 10px; font-weight: 700; letter-spacing: 0.08em; white-space: nowrap;
  color: currentColor; text-shadow: 0 0 5px #000, 0 0 9px #000;
}
.ct.off span { top: -25px; }
.ct.enemy span { color: #ffc0b2; }
.ct.drone span { color: #ffd49a; }
.ct.goal { color: #ffd166; }
.ct.goal i {
  width: 22px; height: 22px; margin: -11px 0 0 -11px; border-width: 2.4px;
  background: rgba(255, 209, 102, 0.2);
}
.ct.goal.off i {
  width: 0; height: 0; margin: -12px 0 0 -14px;
  border-left: 18px solid currentColor;
  border-top: 12px solid transparent; border-bottom: 12px solid transparent;
}
.ct.goal span { color: #ffe3a0; font-size: 11px; top: 15px; }
.ct.goal.off span { top: -28px; }

#hitRing {
  position: absolute; left: 50%; top: 50%; width: 210px; height: 210px;
  margin: -105px 0 0 -105px; border-radius: 50%;
  opacity: 0; transition: opacity 0.18s ease-out;
  background: conic-gradient(from -26deg,
    rgba(255,60,40,0) 0deg, rgba(255,70,45,0.95) 12deg,
    rgba(255,110,70,0.95) 40deg, rgba(255,60,40,0) 52deg,
    rgba(255,60,40,0) 360deg);
  -webkit-mask: radial-gradient(circle at 50% 50%,
    transparent 0 56%, #000 60% 76%, transparent 80%);
  mask: radial-gradient(circle at 50% 50%,
    transparent 0 56%, #000 60% 76%, transparent 80%);
}
#hitRing.on { opacity: 1; }
#hitTxt {
  position: absolute; left: 50%; top: calc(50% + 84px); transform: translateX(-50%);
  font-size: 9.5px; letter-spacing: 0.22em; white-space: nowrap;
  color: #ff7a5c; text-shadow: 0 0 10px rgba(255, 60, 30, 0.9);
  opacity: 0; transition: opacity 0.2s;
}
#hitTxt.on { opacity: 1; }
#hitFlash {
  position: absolute; inset: 0; opacity: 0; transition: opacity 0.18s;
  background: radial-gradient(circle at 50% 50%,
    rgba(255, 40, 20, 0) 46%, rgba(255, 40, 20, 0.42) 100%);
}
#hitFlash.on { opacity: 1; }
@media (max-width: 640px) {
  #radar { left: 8px; width: 112px; height: 112px; top: 57%; }
  #radar .rh { font-size: 7px; }
  #hitRing { width: 176px; height: 176px; margin: -88px 0 0 -88px; }
  #hitTxt { top: calc(50% + 72px); font-size: 8.5px; }
}
`;

let root = null, ring = null, txt = null, flash = null;
let radarCv = null, radarCtx = null, radarScale = 1;
let contactEls = [];
let goalEl = null;
const goalPos = new THREE.Vector3();
let useSmall = false;

function addStyle() {
  if (document.getElementById('tacStyle')) return;
  const s = document.createElement('style');
  s.id = 'tacStyle';
  s.textContent = CSS;
  document.head.appendChild(s);
}

function makeRadar(hud) {
  const wrap = document.createElement('div');
  wrap.id = 'radar';
  const cv = document.createElement('canvas');
  wrap.appendChild(cv);
  const hd = document.createElement('div');
  hd.className = 'rh';
  hd.textContent = 'RADAR';
  wrap.appendChild(hd);
  const rf = document.createElement('div');
  rf.className = 'rf';
  rf.textContent = '5 KM';
  wrap.appendChild(rf);
  hud.appendChild(wrap);

  const contacts = document.createElement('div');
  contacts.id = 'contacts';
  hud.appendChild(contacts);

  ring = document.createElement('div');
  ring.id = 'hitRing';
  txt = document.createElement('div');
  txt.id = 'hitTxt';
  flash = document.createElement('div');
  flash.id = 'hitFlash';

  root = document.createElement('div');
  root.id = 'tac';
  root.appendChild(flash);
  root.appendChild(ring);
  root.appendChild(txt);
  root.appendChild(contacts);
  hud.appendChild(root);

  radarCv = cv;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const box = useSmall ? 112 : 138;
  radarCv.width = Math.round(box * dpr);
  radarCv.height = Math.round(box * dpr);
  radarCtx = radarCv.getContext('2d');
  radarScale = (box / 2 - 8) / 5000;
  return contacts;
}

// ------------------------------------------------------------ radar drawing
function drawRadar(sf) {
  if (!radarCtx) return;
  const ctx = radarCtx;
  const w = radarCv.width, h = radarCv.height;
  const dpr = w / (useSmall ? 112 : 138);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const S = useSmall ? 112 : 138;
  const c = S / 2;
  const R = c - 4;
  ctx.clearRect(0, 0, S, S);

  // plate and rings
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(4, 12, 20, 0.66)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(110, 208, 255, 0.42)';
  ctx.stroke();

  ctx.strokeStyle = 'rgba(110, 208, 255, 0.16)';
  for (const k of [0.33, 0.66]) {
    ctx.beginPath();
    ctx.arc(c, c, R * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(c, c - R); ctx.lineTo(c, c + R);
  ctx.moveTo(c - R, c); ctx.lineTo(c + R, c);
  ctx.stroke();

  const jetPos = sf.jet.group.position;
  const q = sf.jet.group.quaternion;
  fwd.set(0, 0, -1).applyQuaternion(q);
  right.set(1, 0, 0).applyQuaternion(q);

  const rim = R - 6;

  const blip = (pos, color, shape, heading, alt) => {
    rel.copy(pos).sub(jetPos);
    const x = rel.dot(right);
    const y = rel.dot(fwd);
    const d = Math.hypot(x, y);
    let px = c + x * radarScale;
    let py = c - y * radarScale;
    let alpha = 1;
    const rr = Math.hypot(px - c, py - c);
    if (rr > rim) {
      px = c + ((px - c) * rim) / rr;
      py = c + ((py - c) * rim) / rr;
      alpha = 0.42;
    }
    ctx.globalAlpha = alpha;
    if (shape === 'tri') {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(heading);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, -4.2);
      ctx.lineTo(3.4, 3.4);
      ctx.lineTo(-3.4, 3.4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (shape === 'diamond') {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = color;
      ctx.fillRect(-2.4, -2.4, 4.8, 4.8);
      ctx.restore();
    } else {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, shape, 0, Math.PI * 2);
      ctx.fill();
    }
    // a bar above/below the blip when it sits far higher or lower
    if (Math.abs(alt) > 250 && d > 60) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      const o = alt > 0 ? -7.5 : 7.5;
      ctx.moveTo(px - 2.5, py + o);
      ctx.lineTo(px + 2.5, py + o);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  // Mission goal first, so it sits under the threats.
  if (typeof sf.game.objectivePos === 'function') {
    const goal = sf.game.objectivePos();
    if (goal) {
      rel.copy(goal).sub(jetPos);
      const gx = rel.dot(right), gy = rel.dot(fwd);
      const gd = Math.hypot(gx, gy);
      if (gd > 30) {
        let px = c + gx * radarScale, py = c - gy * radarScale;
        const rr = Math.hypot(px - c, py - c);
        if (rr > rim) {
          px = c + ((px - c) * rim) / rr;
          py = c + ((py - c) * rim) / rr;
        }
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(px, py, 4 + Math.sin(performance.now() * 0.006) * 1.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }

  // Decoy flares.
  if (sf.game && sf.game.flares) {
    for (const f of sf.game.flares) blip(f.pos, '#ffe08a', 1.6);
  }

  // Flak guns that are awake and near.
  if (sf.hostiles && sf.hostiles.group) {
    for (const g of sf.hostiles.group.children) {
      if (!g.visible) continue;
      g.getWorldPosition(gunPos);
      if (gunPos.distanceTo(jetPos) > 5200) continue;
      blip(gunPos, 'rgba(150, 200, 220, 0.85)', 'diamond');
    }
  }

  // Drones: amber diamonds.
  for (const d of sf.drones || []) {
    if (!d.alive) continue;
    blip(d.obj.position, '#ffb24a', 'diamond', 0, d.obj.position.y - jetPos.y);
  }

  // Enemy jets: red triangles that point where they fly.
  for (const e of sf.enemies || []) {
    if (!e.alive) continue;
    rel.copy(e.dir || fwd);
    const heading = Math.atan2(rel.dot(right), rel.dot(fwd));
    ctx.globalAlpha = 1;
    blip(e.obj.position, '#ff4a30', 'tri', heading, e.obj.position.y - jetPos.y);
  }

  // Last hit: a red mark on the rim in that bearing.
  if (hitTimer > 0) {
    const a = hitBearing;
    ctx.globalAlpha = Math.min(1, hitTimer);
    ctx.strokeStyle = '#ff5a3c';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(c, c, rim - 2, -Math.PI / 2 + a - 0.16, -Math.PI / 2 + a + 0.16);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Own jet: a cyan chevron that always points up.
  ctx.fillStyle = '#9ff0ff';
  ctx.beginPath();
  ctx.moveTo(c, c - 5.5);
  ctx.lineTo(c + 4, c + 4);
  ctx.lineTo(c, c + 1.5);
  ctx.lineTo(c - 4, c + 4);
  ctx.closePath();
  ctx.fill();
}

// --------------------------------------------------------- screen markers
function marginFor(w, h) {
  if (!useSmall) return { l: 46, r: 46, t: 110, b: 60 };
  return { l: 30, r: 112, t: 252, b: 186 };
}

function updateMarkers(sf) {
  const cam = sf.camera;
  const w = window.innerWidth, h = window.innerHeight;
  const m = marginFor(w, h);
  const jetPos = sf.jet.group.position;
  camDir.set(0, 0, -1).applyQuaternion(cam.quaternion);

  const placed = [];
  let i = 0;

  const draw = (el, pos, kind, alive) => {
    if (!el) return;
    if (!alive) { if (el.style.display !== 'none') el.style.display = 'none'; return; }
    const dist = pos.distanceTo(jetPos);
    if (dist > 16000) { el.style.display = 'none'; return; }
    if (el.style.display === 'none') el.style.display = '';

    proj.copy(pos).project(cam);
    rel.copy(pos).sub(cam.position);
    const behind = proj.z > 1 || rel.dot(camDir) < 0;
    if (behind) { proj.x *= -1; proj.y *= -1; }
    let sx = (proj.x * 0.5 + 0.5) * w;
    let sy = (0.5 - proj.y * 0.5) * h;

    let off = behind || sx < m.l || sx > w - m.r || sy < m.t || sy > h - m.b;
    const ang = Math.atan2(sy - h * 0.5, sx - w * 0.5);
    if (off) {
      sx = Math.max(m.l, Math.min(w - m.r, sx));
      sy = Math.max(m.t, Math.min(h - m.b, sy));
    }
    // Two contacts in the same direction must not sit on top of each other.
    for (let k = 0; k < placed.length && k < 8; k++) {
      const p = placed[k];
      if (Math.abs(p[0] - sx) < 44 && Math.abs(p[1] - sy) < 22) sy += 23;
    }
    placed.push([sx, sy]);
    sy = Math.min(sy, h - 24);
    el.style.transform = `translate3d(${sx.toFixed(0)}px, ${sy.toFixed(0)}px, 0)`;
    el.classList.toggle('off', off);
    const inner = el.firstChild;
    if (inner) {
      // on screen the shape keeps its own turn; off screen it points the way
      inner.style.transform = off
        ? `rotate(${((ang * 180) / Math.PI).toFixed(0)}deg)`
        : '';
    }
    const alt = pos.y - jetPos.y;
    const caret = alt > 250 ? ' ^' : alt < -250 ? ' v' : '';
    const num = dist >= 1000 ? (dist / 1000).toFixed(1) + 'k' : Math.round(dist / 10) * 10 + 'm';
    const pre = kind === 'enemy' ? 'JET ' : kind === 'drone' ? 'DRONE ' : kind === 'goal' ? 'TARGET ' : '';
    const label = pre + num + caret;
    const span = el.lastChild;
    if (span && span.textContent !== label) span.textContent = label;
  };

  for (const e of sf.enemies || []) {
    draw(contactEls[i++], e.obj.position, 'enemy', e.alive);
  }
  for (const d of sf.drones || []) {
    draw(contactEls[i++], d.obj.position, 'drone', d.alive);
  }
  // Hide the leftover elements when a list gets shorter.
  for (; i < contactEls.length; i++) contactEls[i].style.display = 'none';

  // The mission goal: a gold diamond that stays on screen as an edge arrow.
  let goal = null;
  if (!sf.freeFly && sf.game && typeof sf.game.objectivePos === 'function') {
    try { goal = sf.game.objectivePos(goalPos); } catch (err) { goal = null; }
  }
  draw(goalEl, goal || goalPos, 'goal', !!goal);
}

// ------------------------------------------------------------------ boot
let ready = false;

function boot(sf) {
  addStyle();
  const hud = document.getElementById('hud');
  if (!hud) return false;
  useSmall = Math.min(window.innerWidth, window.innerHeight) < 820;
  const contacts = makeRadar(hud);
  // A red halo on every bandit: the dark shape reads against sky and city.
  for (const e of sf.enemies || []) {
    try {
      const halo = glowSprite(0xff3a1e, 48);
      halo.material.opacity = 0.32;
      halo.position.set(0, 0.4, 4.8);
      e.obj.add(halo);
      const core = glowSprite(0xff6a3a, 12);
      core.material.opacity = 0.85;
      core.position.set(0, 0.4, 4.8);
      e.obj.add(core);
    } catch (err) {
      void err;
    }
  }
  for (const e of sf.enemies || []) {
    const el = document.createElement('div');
    el.className = 'ct enemy';
    el.innerHTML = '<i></i><span></span>';
    contacts.appendChild(el);
    contactEls.push(el);
  }
  for (const d of sf.drones || []) {
    const el = document.createElement('div');
    el.className = 'ct drone';
    el.innerHTML = '<i></i><span></span>';
    contacts.appendChild(el);
    contactEls.push(el);
  }
  goalEl = document.createElement('div');
  goalEl.className = 'ct goal';
  goalEl.innerHTML = '<i></i><span></span>';
  goalEl.style.display = 'none';
  contacts.appendChild(goalEl);
  ready = true;
  return true;
}

let radarAcc = 0, markAcc = 0, last = performance.now();

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.06, (now - last) / 1000);
  last = now;

  const sf = window.__skyforge;
  if (!sf || !sf.jet || !ready) return;
  const hud = document.getElementById('hud');
  const visible = sf.mode === 'play' && hud && !hud.classList.contains('hidden');

  if (hitTimer > 0) {
    hitTimer -= dt;
    if (ring) {
      ring.style.transform = `rotate(${hitBearing}rad)`;
      ring.style.opacity = String(Math.max(0, Math.min(1, hitTimer)));
    }
    if (flash) flash.style.opacity = String(Math.max(0, Math.min(0.75, hitTimer * 0.45)));
    if (txt) txt.style.opacity = String(Math.max(0, Math.min(1, hitTimer)));
    if (hitTimer <= 0) {
      if (ring) ring.classList.remove('on');
      if (txt) txt.classList.remove('on');
      if (flash) flash.classList.remove('on');
      if (ring) ring.style.opacity = '0';
      if (txt) txt.style.opacity = '0';
      if (flash) flash.style.opacity = '0';
      if (txt) txt.textContent = '';
    } else if (txt && txt.textContent) {
      txt.classList.add('on');
    }
  }

  if (root) root.style.display = visible ? '' : 'none';
  if (!visible) return;

  radarAcc += dt;
  if (radarAcc >= 0.066) { radarAcc = 0; drawRadar(sf); }
  markAcc += dt;
  if (markAcc >= 0.033) { markAcc = 0; updateMarkers(sf); }
}

addStyle();
requestAnimationFrame(loop);

let tries = 0;
const wait = setInterval(() => {
  tries++;
  const sf = window.__skyforge;
  if (sf && sf.jet && sf.enemies && !ready) {
    clearInterval(wait);
    try { boot(sf); } catch (err) { console.warn('[skyforge] tactical failed', err); }
  } else if (tries > 400) {
    clearInterval(wait);
  }
}, 60);
