// SKYFORGE radar, drawn like a War Thunder scope: a green phosphor PPI with a
// range scale, bearing ticks, a rotating sweep, and contacts drawn as proper
// symbols (bandits with heading leaders, drones, flak, flares, ground
// targets, the mission goal). It replaces the old plain circle.
//
// It only reads window.__skyforge, so no game file changes. One small 2D
// canvas at ~24 frames per second; hidden on the menu.
import * as THREE from 'three';

const RANGE = 5000;
const css = `
#hud #radar {
  left: 20px; top: 50%; width: 176px; height: 176px; padding: 0;
  border-radius: 50%; background: transparent; border: 0; box-shadow: none;
  opacity: 0.97; filter: drop-shadow(0 8px 18px rgba(0, 0, 0, 0.55));
}
#hud #radar > canvas:not(#wtrCv) { display: none !important; }
#hud #radar .rh, #hud #radar .rf { display: none !important; }
#wtrCv { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
@media (max-width: 820px), (pointer: coarse) {
  #hud #radar {
    display: block !important; left: 12px; top: calc(266px + env(safe-area-inset-top));
    width: 104px; height: 104px; transform: none;
  }
  #hud .radio { top: calc(378px + env(safe-area-inset-top)); }
}
`;

const fwd = new THREE.Vector3();
const right = new THREE.Vector3();
const rel = new THREE.Vector3();
const goalPos = new THREE.Vector3();
const gunPos = new THREE.Vector3();

let wrap = null, cv = null, ctx = null, ready = false;
let hitBearing = 0, hitTimer = 0;

function addStyle() {
  if (document.getElementById('wtStyle')) return;
  const s = document.createElement('style');
  s.id = 'wtStyle';
  s.textContent = css;
  document.head.appendChild(s);
}

// The tactical layer owns the hit timer. Mirror its bearing into this scope by
// reading the red arc element it rotates every frame.
function readHit() {
  const ring = document.getElementById('hitRing');
  if (!ring || ring.style.opacity === '' || parseFloat(ring.style.opacity) <= 0) { hitTimer = 0; return; }
  const m = /rotate\((-?[0-9.]+)rad\)/.exec(ring.style.transform || '');
  if (m) hitBearing = parseFloat(m[1]);
  hitTimer = parseFloat(ring.style.opacity) || 0;
}

function boot() {
  addStyle();
  wrap = document.getElementById('radar');
  if (!wrap) return false;
  if (!document.getElementById('wtrCv')) {
    cv = document.createElement('canvas');
    cv.id = 'wtrCv';
    wrap.appendChild(cv);
  } else {
    cv = document.getElementById('wtrCv');
  }
  ctx = cv.getContext('2d');
  ready = true;
  return true;
}

function draw(now, sf) {
  if (!ctx || !wrap) return;
  const box = wrap.clientWidth || 176;
  if (box < 10) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const px = Math.round(box * dpr);
  if (cv.width !== px || cv.height !== px) { cv.width = px; cv.height = px; }
  const S = box, c = S / 2, R = c - 3.5;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, S, S);

  const ph = 0.7 + (S - 104) / 72 * 0.3; // scale line weights up on desktop
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.clip();

  // phosphor screen: deep green-black with a soft glow at the centre
  const bg = ctx.createRadialGradient(c, c, R * 0.05, c, c, R);
  bg.addColorStop(0, 'rgba(18, 58, 40, 0.94)');
  bg.addColorStop(0.62, 'rgba(7, 28, 20, 0.94)');
  bg.addColorStop(1, 'rgba(2, 10, 8, 0.96)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);

  // range rings: 1 km steps, brighter at 2.5 and 5 km
  for (let km = 1; km <= 5; km++) {
    const rr = R * (km / 5);
    ctx.beginPath();
    ctx.arc(c, c, rr, 0, Math.PI * 2);
    ctx.lineWidth = km === 5 ? 1.4 * ph : km === 2.5 ? 1.0 : 0.8;
    ctx.strokeStyle = km === 5 ? 'rgba(120,255,170,0.42)' : 'rgba(110,240,160,0.17)';
    ctx.stroke();
  }
  // cross hairs
  ctx.strokeStyle = 'rgba(110,240,160,0.12)';
  ctx.lineWidth = 0.8 * ph;
  ctx.beginPath();
  ctx.moveTo(c, c - R); ctx.lineTo(c, c + R);
  ctx.moveTo(c - R, c); ctx.lineTo(c + R, c);
  ctx.stroke();
  // 45 degree spokes
  ctx.strokeStyle = 'rgba(110,240,160,0.07)';
  ctx.beginPath();
  for (let k = 0; k < 4; k++) {
    const a = Math.PI * 0.25 + k * Math.PI * 0.5;
    ctx.moveTo(c + Math.cos(a) * R * 0.14, c + Math.sin(a) * R * 0.14);
    ctx.lineTo(c + Math.cos(a) * R, c + Math.sin(a) * R);
  }
  ctx.stroke();

  // sweep wedge + bright leading line
  const ang = (now * 0.0013) % (Math.PI * 2) - Math.PI / 2;
  const trail = 0.9;
  if (ctx.createConicGradient) {
    const cg = ctx.createConicGradient(ang - trail, c, c);
    cg.addColorStop(0, 'rgba(110,255,170,0)');
    cg.addColorStop(trail / (Math.PI * 2) * 0.7, 'rgba(110,255,170,0.045)');
    cg.addColorStop(trail / (Math.PI * 2), 'rgba(140,255,190,0.26)');
    cg.addColorStop(1, 'rgba(110,255,170,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, R, ang - trail, ang);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(170,255,200,0.55)';
  ctx.lineWidth = 1.2 * ph;
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.lineTo(c + Math.cos(ang) * R, c + Math.sin(ang) * R);
  ctx.stroke();

  // contacts --------------------------------------------------------
  const jetPos = sf.jet.group.position;
  const q = sf.jet.group.quaternion;
  fwd.set(0, 0, -1).applyQuaternion(q);
  right.set(1, 0, 0).applyQuaternion(q);
  const k = (R - 10) / RANGE;

  const place = (pos) => {
    rel.copy(pos).sub(jetPos);
    const x = rel.dot(right), y = rel.dot(fwd);
    let bx = c + x * k, by = c - y * k;
    const rr = Math.hypot(bx - c, by - c);
    let edge = false;
    if (rr > R - 10) {
      bx = c + ((bx - c) * (R - 10)) / rr;
      by = c + ((by - c) * (R - 10)) / rr;
      edge = true;
    }
    return { x: bx, y: by, edge, alt: rel.y };
  };
  const mark = (pos, color, kind, heading) => {
    const p = place(pos);
    ctx.globalAlpha = p.edge ? 0.55 : 1;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    if (kind === 'enemy') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(heading || 0);
      ctx.beginPath();
      ctx.moveTo(0, -5.2);
      ctx.lineTo(4.0, 4.0);
      ctx.lineTo(0, 2.0);
      ctx.lineTo(-4.0, 4.0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (kind === 'drone') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-2.2, -2.2, 4.4, 4.4);
      ctx.restore();
    } else if (kind === 'flak') {
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 3); ctx.lineTo(p.x + 3, p.y); ctx.lineTo(p.x, p.y + 3); ctx.lineTo(p.x - 3, p.y);
      ctx.closePath();
      ctx.stroke();
    } else if (kind === 'ground') {
      // ground target: small square with a base bar, like a tank mark
      ctx.fillRect(p.x - 2.8, p.y - 2.8, 5.6, 5.6);
      ctx.fillRect(p.x - 4.2, p.y + 3.4, 8.4, 1.4);
    } else if (kind === 'goal') {
      const r = 4.2 + Math.sin(now * 0.006) * 1.1;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x - r - 3, p.y); ctx.lineTo(p.x - r, p.y);
      ctx.moveTo(p.x + r, p.y); ctx.lineTo(p.x + r + 3, p.y);
      ctx.moveTo(p.x, p.y - r - 3); ctx.lineTo(p.x, p.y - r);
      ctx.moveTo(p.x, p.y + r); ctx.lineTo(p.x, p.y + r + 3);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  // mission goal
  let goal = null;
  if (!sf.freeFly && sf.game && typeof sf.game.objectivePos === 'function') {
    try { goal = sf.game.objectivePos(goalPos); } catch (e) { goal = null; }
  }
  if (goal) mark(goal, '#ffd166', 'goal');

  // ground targets (groundtargets layer)
  for (const g of window.__groundTargets || []) {
    if (g.alive) mark(g, '#ffa63d', 'ground');
  }
  // flares
  if (sf.game && sf.game.flares) for (const f of sf.game.flares) mark(f.pos, '#ffe08a', 'dot');
  // flak guns
  if (sf.hostiles && sf.hostiles.group) {
    for (const g of sf.hostiles.group.children) {
      if (!g.visible) continue;
      g.getWorldPosition(gunPos);
      if (gunPos.distanceTo(jetPos) < 5200) mark(gunPos, 'rgba(160,220,190,0.8)', 'flak');
    }
  }
  // drones
  for (const d of sf.drones || []) if (d.alive) mark(d.obj.position, '#ffb24a', 'drone');
  // enemy jets with heading leaders
  for (const e of sf.enemies || []) {
    if (!e.alive) continue;
    rel.copy(e.dir || fwd);
    const heading = Math.atan2(rel.dot(right), rel.dot(fwd));
    mark(e.obj.position, '#ff4a30', 'enemy', heading);
  }

  // where the last hit came from: red arc on the rim
  readHit();
  if (hitTimer > 0) {
    ctx.globalAlpha = Math.min(1, hitTimer);
    ctx.strokeStyle = '#ff5a3c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, R - 4, -Math.PI / 2 + hitBearing - 0.18, -Math.PI / 2 + hitBearing + 0.18);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // own aircraft: pale green silhouette, always nose-up
  ctx.fillStyle = '#d8ffe6';
  ctx.strokeStyle = '#d8ffe6';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(c, c - 7.5);            // nose
  ctx.lineTo(c + 1.3, c - 1.0);
  ctx.lineTo(c + 6.8, c + 2.0);      // right wing
  ctx.lineTo(c + 6.8, c + 3.4);
  ctx.lineTo(c + 1.4, c + 2.2);
  ctx.lineTo(c + 1.6, c + 5.2);
  ctx.lineTo(c + 3.2, c + 6.4);      // right tail
  ctx.lineTo(c + 3.2, c + 7.4);
  ctx.lineTo(c, c + 6.4);
  ctx.lineTo(c - 3.2, c + 7.4);
  ctx.lineTo(c - 3.2, c + 6.4);
  ctx.lineTo(c - 1.6, c + 5.2);      // left tail
  ctx.lineTo(c - 1.4, c + 2.2);
  ctx.lineTo(c - 6.8, c + 3.4);
  ctx.lineTo(c - 6.8, c + 2.0);      // left wing
  ctx.lineTo(c - 1.3, c - 1.0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // bezel, bearing ticks, range labels
  ctx.strokeStyle = 'rgba(130, 255, 180, 0.75)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(80, 180, 120, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(c, c, R - 3.2, 0, Math.PI * 2);
  ctx.stroke();
  for (let d = 0; d < 360; d += 10) {
    const a = (d * Math.PI) / 180 - Math.PI / 2;
    const big = d % 30 === 0;
    const r0 = R - (big ? 7.5 : 5), r1 = R - 3.6;
    ctx.strokeStyle = big ? 'rgba(160,255,200,0.8)' : 'rgba(120,240,170,0.4)';
    ctx.lineWidth = big ? 1.3 : 0.9;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
    ctx.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
    ctx.stroke();
  }
  const fs = Math.max(8, Math.round(S * 0.058));
  ctx.font = `600 ${fs}px "Chakra Petch", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(3, 12, 9, 0.82)';
  ctx.fillText('5 KM', c, c + R * 0.55);
  ctx.fillStyle = 'rgba(170, 255, 200, 0.92)';
  ctx.fillText('5 KM', c, c + R * 0.55 - 0.5);
  ctx.font = `600 ${Math.max(7, Math.round(S * 0.048))}px "Chakra Petch", monospace`;
  ctx.fillStyle = 'rgba(150, 240, 185, 0.7)';
  ctx.fillText('RADAR', c, c - R * 0.62);
}

let acc = 0, last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const sf = window.__skyforge;
  if (!sf || !sf.jet) return;
  if (!ready) {
    if (!document.getElementById('radar')) return;
    if (!boot()) return;
  }
  const hud = document.getElementById('hud');
  const visible = sf.mode === 'play' && hud && !hud.classList.contains('hidden');
  if (wrap) wrap.style.visibility = visible ? 'visible' : 'hidden';
  if (!visible) return;
  acc += dt;
  if (acc < 0.042) return;
  acc = 0;
  try { draw(now, sf); } catch (e) { /* never stop the game loop */ }
}

let tries = 0;
const wait = setInterval(() => {
  tries++;
  const sf = window.__skyforge;
  if (sf && sf.jet && document.getElementById('radar')) {
    clearInterval(wait);
    try { if (boot()) requestAnimationFrame(loop); } catch (e) { console.warn('[skyforge] wt radar failed', e); }
  } else if (tries > 500) clearInterval(wait);
}, 60);
window.__wtradar = { range: RANGE };
