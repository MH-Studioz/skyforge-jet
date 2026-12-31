// Small repairs that run outside the main loop, so a fix never needs a rewrite
// of the big files.
//
// 1. Crash: the jet stayed in the air after "YOU WENT DOWN", so it looked like
//    the plane survived. Hide it when the flight is over.
//
// 2. Spectator: after a crash you can fly the camera around and look at the
//    place where you went down. Drag to look, W A S D to move, Q E for up and
//    down, SHIFT to go faster.
//
// 3. Night: the night palette was so dark that the sky and the hills turned
//    into one black shape. Top the moon light, the sky and the haze up while
//    it is night, so the ground and the horizon stay readable.
//
// 4. Dark faces in the day: faces that point away from the sun got almost no
//    light, so they read as black boxes. Lift the sky light and lighten the
//    bounce colour, soften the ground bump, and lift the few dark grey parts
//    that stood out (flak boxes and smoke).
//
// 5. City plate: the street plate of the city is a bright square with a hard
//    edge, so the city looked laid on the hills. Drape the plate over the
//    ground, fade its rim out and ring the city with small low blocks on the
//    slopes, so the city grows out of the hills.
//
// 6. Debris in the sky: every blast threw dark plates high into the air and
//    they hung there for half a minute. Only show a plate once it is near the
//    ground, and use a lighter metal.
//
// 7. The black thing in the view: the chase camera trailed the plane with a
//    delay, so a turn swung it round to the side of the jet and the plane
//    filled the middle of the screen. Place the chase camera on a fixed, longer
//    arm behind the plane every frame, and give the jet body, the dark trim
//    and the glass a lighter colour.
//
// 8. Smoothness: watch the real frame time and step the heavy screen passes
//    down while the game runs slow, and back up when it runs fast again.
//
// 9. Moving sun: the sun swings slowly across the sky, so the shadows of the
//    city, the port and the jet slide over the ground. The sky, the clouds,
//    the haze and the sea all follow the same sun.
//
// 10. Surf: stronger rolling breakers and a wider, whiter line of foam along
//     the beach, so the waves read from the air.
//
// 11. PBR detail: the metals and walls were flat colour with one roughness
//     value. Give them surface maps: panel seams, rivets and grime on the
//     jet, brushed wear on metal, and a grain and roughness spread on
//     concrete, walls and the land. Every map is drawn in code, so nothing
//     is downloaded.
import * as THREE from 'three';
import { terrainHeight } from './world.js?v=21';

const hold = { mode: '', y: 0 };
let sun = null;
let hemi = null;
let sky = null;
let env = null;
let terrain = null;
let groundDone = false;
let greyDone = false;
let debris = [];
let debrisReady = false;
let renderer = null;
let patched = false;

// ---------------------------------------------------------------- spectator
const spec = { on: false, pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 };
const keys = new Set();
let drag = null;
let lastT = 0;

function startSpec(cam) {
  const m = cam.matrixWorld.elements;
  const dx = -m[8], dy = -m[9], dz = -m[10];
  spec.on = true;
  spec.pos.x = cam.position.x;
  spec.pos.y = cam.position.y;
  spec.pos.z = cam.position.z;
  spec.yaw = Math.atan2(-dx, -dz);
  spec.pitch = Math.max(-1.4, Math.min(1.4, Math.asin(Math.max(-1, Math.min(1, dy)))));
  cam.rotation.order = 'YXZ';
  const hint = document.querySelector('#over .hint.desk');
  if (hint) hint.textContent = 'Fly the camera: drag to look, W A S D to move · Press R or ENTER';
  const th = document.querySelector('#over .hint.touchkeys');
  if (th) th.textContent = 'Drag to look around · Tap FLY AGAIN';
}

function moveSpec(dt) {
  const fast = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 5 : 1;
  const speed = 70 * fast * dt;
  const cp = Math.cos(spec.pitch), sp = Math.sin(spec.pitch);
  const fx = -Math.sin(spec.yaw) * cp, fy = sp, fz = -Math.cos(spec.yaw) * cp;
  const rx = Math.cos(spec.yaw), rz = -Math.sin(spec.yaw);
  let mx = 0, my = 0, mz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) { mx += fx; my += fy; mz += fz; }
  if (keys.has('KeyS') || keys.has('ArrowDown')) { mx -= fx; my -= fy; mz -= fz; }
  if (keys.has('KeyD') || keys.has('ArrowRight')) { mx += rx; mz += rz; }
  if (keys.has('KeyA') || keys.has('ArrowLeft')) { mx -= rx; mz -= rz; }
  if (keys.has('KeyE') || keys.has('Space')) my += 1;
  if (keys.has('KeyQ')) my -= 1;
  const len = Math.hypot(mx, my, mz);
  if (len > 0.0001) {
    spec.pos.x += (mx / len) * speed;
    spec.pos.y += (my / len) * speed;
    spec.pos.z += (mz / len) * speed;
  }
  // never sink into the land
  const floor = terrainHeight(spec.pos.x, spec.pos.z) + 6;
  if (spec.pos.y < floor) spec.pos.y = floor;
}

function placeSpec(cam) {
  cam.position.set(spec.pos.x, spec.pos.y, spec.pos.z);
  cam.rotation.order = 'YXZ';
  cam.rotation.set(spec.pitch, spec.yaw, 0);
  if (cam.fov !== 66) {
    cam.fov = 66;
    cam.updateProjectionMatrix();
  }
}

function watchInput(draw) {
  const el = draw.domElement;
  window.addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (spec.on && (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD')) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  el.addEventListener('pointerdown', (e) => {
    if (!spec.on) return;
    drag = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointermove', (e) => {
    if (!spec.on || !drag) return;
    spec.yaw -= (e.clientX - drag.x) * 0.0035;
    spec.pitch -= (e.clientY - drag.y) * 0.0035;
    spec.pitch = Math.max(-1.45, Math.min(1.45, spec.pitch));
    drag = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointerup', () => { drag = null; });
  window.addEventListener('pointercancel', () => { drag = null; });
}

// The game sets the camera just before every draw, so take our place there.
// The old chase camera followed with a delay. In a turn it swung round to the
// side of the plane, and the plane filled the screen with a dark shape. Put
// the camera on a fixed arm behind and above the plane each frame, further
// back than before, so the plane stays small and never crosses the lens.
const CHASE_UP = 6.5;
const CHASE_BACK = 40;
const LOOK_UP = 2;
const LOOK_AHEAD = -110;
const chasePos = new THREE.Vector3();
const chaseLook = new THREE.Vector3();

function placeChase(sf, cam) {
  const jet = sf.jet && sf.jet.group;
  if (!jet) return;
  chasePos.set(0, CHASE_UP, CHASE_BACK).applyQuaternion(jet.quaternion).add(jet.position);
  chaseLook.set(0, LOOK_UP, LOOK_AHEAD).applyQuaternion(jet.quaternion).add(jet.position);
  cam.position.copy(chasePos);
  cam.up.set(0, 1, 0).applyQuaternion(jet.quaternion);
  cam.lookAt(chaseLook);
}

function patchRender(r) {
  if (patched) return;
  patched = true;
  const draw = r.render.bind(r);
  r.render = function (scene, cam) {
    // only the flight camera: the look passes draw with their own camera, and
    // moving that one turns the screen black
    const sf = window.__skyforge;
    if (sf && cam === sf.camera) {
      if (spec.on) placeSpec(cam);
      else if (sf.mode === 'play') placeChase(sf, cam);
    }
    draw(scene, cam);
  };
  watchInput(r);
}

// ---------------------------------------------------------------------- jet
// The player jet is dark metal with a dark glass canopy. From below and behind
// it mirrors the ground, so it turns into a black shape. Lift the body and the
// trim, and let the glass hold a little sky.
let jetDone = false;
function lightenJet() {
  if (jetDone) return;
  const sf = window.__skyforge;
  const group = sf && sf.jet && sf.jet.group;
  if (!group) return;
  jetDone = true;
  group.traverse((o) => {
    const m = o.material;
    if (!m || !m.color) return;
    const h = m.color.getHex();
    if (h === 0x8a95a2) {
      m.color.setHex(0xbcc6d2);
      m.metalness = 0.34;
      m.roughness = 0.46;
      m.envMapIntensity = 2.4;
    } else if (h === 0x1d2228) {
      m.color.setHex(0x5c6773);
      m.metalness = 0.4;
      m.envMapIntensity = 2.2;
    } else if (h === 0x16303f) {
      m.color.setHex(0x3d7296);
      m.metalness = 0.1;
      m.envMapIntensity = 2.6;
    }
    m.needsUpdate = true;
  });
}

// ------------------------------------------------------------------- lights
function findLights(scene) {
  for (const o of scene.children) {
    if (o.isDirectionalLight) sun = o;
    else if (o.isHemisphereLight) hemi = o;
    else if (o.isMesh && o.material && o.material.uniforms && o.material.uniforms.uZenith) sky = o;
    else if (o.isPoints && o.material && o.material.uniforms && o.material.uniforms.uLit) env = o;
    else if (o.isMesh && o.material && o.material.bumpMap && o.material.vertexColors) terrain = o;
  }
}

function night(renderer, scene) {
  if (!sun) findLights(scene);
  if (!sun) return false;
  // The night light is the only blue one, so it is easy to spot.
  const c = sun.color;
  if (!(c.b > c.r + 0.15)) return false;
  if (sun.intensity < 0.85) sun.intensity = 0.85;
  if (hemi) {
    if (hemi.intensity < 0.6) hemi.intensity = 0.6;
    hemi.color.setHex(0x4a6090);
    hemi.groundColor.setHex(0x1a2436);
  }
  if (renderer.toneMappingExposure < 1.18) renderer.toneMappingExposure = 1.18;
  if (scene.fog && scene.fog.color.getHex() === 0x0c1524) scene.fog.color.setHex(0x1a2b45);
  if (scene.environmentIntensity < 0.55) scene.environmentIntensity = 0.55;
  if (sky) {
    const u = sky.material.uniforms;
    u.uZenith.value.setHex(0x0b1a34);
    u.uHorizon.value.setHex(0x2a4166);
  }
  if (env) {
    const u = env.material.uniforms;
    if (u.uLit) u.uLit.value.setHex(0x5d7094);
    if (u.uShadow) u.uShadow.value.setHex(0x263248);
  }
  return true;
}

// Day or storm: no face of the land may fall to black.
function daylight(renderer) {
  if (!hemi) return;
  if (hemi.intensity < 1.05) hemi.intensity = 1.05;
  hemi.groundColor.setHex(0x6d7c5e);
  if (renderer.toneMappingExposure < 1.08) renderer.toneMappingExposure = 1.08;
}

function softenGround() {
  if (!terrain || groundDone) return;
  groundDone = true;
  const m = terrain.material;
  if (m.map) m.map.repeat.set(96, 96);
  if (m.bumpMap) m.bumpMap.repeat.set(96, 96);
  m.bumpScale = 0.18;
  m.needsUpdate = true;
}

// The few small dark grey parts that look like floating black boxes.
function lightenGrey(scene) {
  if (greyDone) return;
  let found = 0;
  scene.traverse((o) => {
    const m = o.material;
    if (!m || !m.color) return;
    const h = m.color.getHex();
    if (h === 0x42463d) { m.color.setHex(0x757a68); found++; }
    else if (h === 0x35302b) { m.color.setHex(0x6b635a); found++; }
  });
  if (found > 0) greyDone = true;
}

// --------------------------------------------------------------------- city
// The city sits on a flat plateau, and its street plate was a flat square that
// ended in mid air where the plateau slopes away. Drawn over the ground, faded
// at the rim, and ringed by small low blocks on the slopes, the city reads as
// part of the land.
function fadeMap(src) {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  // uv run 0..1 across the 3000 m plate, so a rim radius of 0.5 is 1500 m
  const grd = g.createRadialGradient(S / 2, S / 2, S * 0.36, S / 2, S / 2, S * 0.5);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(0.64, '#dcdcdc');
  grd.addColorStop(1, '#000000');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  const t = src.clone();
  t.image = cv;
  t.needsUpdate = true;
  return t;
}

// Rebuild the flat street plate as a grid that follows the ground height.
function drapeRoads(roads, site) {
  const S = 3000, SEG = 40;
  const g = new THREE.PlaneGeometry(S, S, SEG, SEG);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i), lz = pos.getZ(i);
    pos.setY(i, terrainHeight(site.x + lx, site.z + lz) + 1.3);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  if (roads.geometry) roads.geometry.dispose();
  roads.geometry = g;
  roads.position.set(site.x, 0, site.z);
}

function seedRng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// A ring of small low blocks on the slopes around the city.
function addOutskirts(c, idx) {
  const rand = seedRng(1301 + idx * 97);
  const N = 150;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.04 });
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.frustumCulled = false;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  const tones = [0xb7ab96, 0xa9a49a, 0xc2b6a0, 0x9a9f9f, 0xb0a18e];
  for (let i = 0; i < N; i++) {
    const a = rand() * Math.PI * 2;
    const r = 1430 + Math.pow(rand(), 1.4) * 430;
    const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
    const y = terrainHeight(x, z);
    const w = 22 + rand() * 34, d = 20 + rand() * 30, h = 10 + rand() * 26;
    p.set(x, y - 3, z);
    q.setFromAxisAngle(up, -a + (rand() - 0.5) * 0.5);
    s.set(w, h + 3, d);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    col.setHex(tones[i % tones.length]);
    mesh.setColorAt(i, col);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.receiveShadow = true;
  c.group.add(mesh);
}

const cityDone = new Set();
function fixCity(c, idx) {
  if (!c || !c.group || cityDone.has(c)) return;
  let roads = null;
  c.group.traverse((o) => {
    if (roads) return;
    if (o.isMesh && !o.isInstancedMesh && o.material && o.material.map &&
      o.geometry && o.geometry.type === 'PlaneGeometry') roads = o;
  });
  if (!roads) return;
  cityDone.add(c);
  const m = roads.material;
  m.alphaMap = fadeMap(m.map);
  m.transparent = true;
  m.depthWrite = false;
  m.alphaTest = 0.02;
  m.color.multiplyScalar(0.86);
  m.needsUpdate = true;
  try { drapeRoads(roads, c); } catch (e) { /* keep the flat plate if this fails */ }
  try { addOutskirts(c, idx); } catch (e) { /* no ring, the city still shows */ }
}

function fixCities() {
  const sf = window.__skyforge;
  const world = sf && sf.world;
  if (!world) return;
  const cities = world.cities || (world.city ? [world.city] : []);
  for (let i = 0; i < cities.length; i++) fixCity(cities[i], i);
}

// ------------------------------------------------------------------- debris
// True for a broken plate from an explosion.
function isPlate(o) {
  const m = o.material;
  if (!m || !m.color) return false;
  return m.color.getHex() === 0x2a2f35 || (m.emissive && m.emissive.getHex() === 0xff5a1e);
}

function fixDebris(renderer, scene) {
  if (!debrisReady) {
    for (const o of scene.children) if (o.isMesh && isPlate(o)) debris.push(o);
    if (debris.length === 0) return;
    debrisReady = true;
    for (const o of debris) {
      if (o.material.color.getHex() === 0x2a2f35) o.material.color.setHex(0x50565e);
      else o.material.emissive.setHex(0xff7b34);
    }
  }
  // A plate high in the air looks like a black box that is just there. Keep it
  // out of sight until it comes down near the ground.
  for (const o of debris) {
    if (!o.visible) continue;
    const p = o.position;
    if (p.y > terrainHeight(p.x, p.z) + 35) o.visible = false;
  }
}

// ------------------------------------------------------------- smoothness
// The full picture runs nine screen passes. On a slow machine that costs the
// frame rate, so watch the real frame time and step the picture down while it
// runs slow: first the small lens passes, then the bloom and the god rays,
// then the screen space light passes, then a lower draw resolution. Step back
// up when the frames are fast again.
const perf = {
  acc: 0, n: 0, level: 0, good: 0, last: 0,
  dprCap: 1.35, lastPR: 1, hooked: false, extrasHooked: false, shadow0: 0,
};
let origSetPR = null;
let origCompSetPR = null;
const DPR_CAPS = [1.35, 1.0, 0.85, 0.7];

// A clamping setter keeps a uniform in range whoever writes it last.
function capUniform(u, key, top) {
  let v = Math.min(Number(u[key].value) || 0, top());
  Object.defineProperty(u[key], 'value', {
    configurable: true,
    get() { return v; },
    set(n) { v = Math.min(Number(n) || 0, top()); },
  });
  u[key].value = v;
}

function hookExtras() {
  const ex = window.__skyforgeExtras2;
  const look = ex && ex.look && ex.look.uniforms;
  if (!look || perf.extrasHooked) return;
  perf.extrasHooked = true;
  const L = () => perf.level;
  capUniform(look, 'uSsr', () => (L() < 1 ? 9 : L() < 2 ? 0.09 : 0));
  capUniform(look, 'uAo', () => (L() < 1 ? 9 : L() < 2 ? 0.42 : 0));
  capUniform(look, 'uDof', () => (L() < 1 ? 9 : 0));
}

function hookPerf(sf) {
  if (perf.hooked) return;
  const r = sf.renderer, comp = sf.post && sf.post.composer;
  if (!r || !comp) return;
  perf.hooked = true;
  perf.lastPR = r.getPixelRatio();
  origSetPR = r.setPixelRatio.bind(r);
  origCompSetPR = comp.setPixelRatio.bind(comp);
  r.setPixelRatio = (v) => { perf.lastPR = v; origSetPR(Math.min(v, perf.dprCap)); };
  comp.setPixelRatio = (v) => { perf.lastPR = v; origCompSetPR(Math.min(v, perf.dprCap)); };
  origSetPR(Math.min(perf.lastPR, perf.dprCap));
  r.setSize(window.innerWidth, window.innerHeight);
}

function reapplyDpr(sf) {
  const r = sf.renderer, comp = sf.post && sf.post.composer;
  if (!r || !comp || !origSetPR) return;
  origSetPR(Math.min(perf.lastPR, perf.dprCap));
  origCompSetPR(Math.min(perf.lastPR, perf.dprCap));
  r.setSize(window.innerWidth, window.innerHeight);
}

function setShadowSize(sf, size) {
  let sunL = null;
  sf.scene.traverse((o) => { if (!sunL && o.isDirectionalLight) sunL = o; });
  if (!sunL || !sunL.shadow) return;
  if (!perf.shadow0) perf.shadow0 = sunL.shadow.mapSize.x;
  const want = Math.min(perf.shadow0, size);
  if (sunL.shadow.mapSize.x === want) return;
  sunL.shadow.mapSize.set(want, want);
  if (sunL.shadow.map) { sunL.shadow.map.dispose(); sunL.shadow.map = null; }
}

function applyPerf(sf) {
  const level = perf.level;
  const comp = sf.post && sf.post.composer;
  if (!comp) return;
  if (!perf.hooked) hookPerf(sf);
  hookExtras();
  for (const p of comp.passes) {
    const u = p.uniforms;
    if (!u) {
      // the bloom pass keeps its strength on the pass, not in a uniform map
      if (p.strength !== undefined && p.setSize) p.enabled = level < 2;
      continue;
    }
    if (u.uFogColor || u.uAmount) continue;                  // haze and speed blur stay
    if (u.uVisible) p.enabled = level < 1;                   // lens flare
    else if (u.uStrength && !u.uSun) p.enabled = level < 1;  // lens streak
    else if (u.uStrength && u.uSun) p.enabled = level < 2;   // god rays
  }
  const ex = window.__skyforgeExtras2;
  if (ex && ex.look) ex.look.enabled = level < 3;
  perf.dprCap = DPR_CAPS[level];
  reapplyDpr(sf);
  setShadowSize(sf, level < 1 ? 1e9 : 1024);
}

function watchPerf(now, sf) {
  const raw = perf.last ? (now - perf.last) / 1000 : 0;
  perf.last = now;
  if (!(raw > 0 && raw < 0.25)) return;
  perf.acc += raw;
  perf.n++;
  if (perf.acc < 2.2) return;
  const avg = perf.acc / perf.n;
  perf.acc = 0;
  perf.n = 0;
  if (avg > 0.0245 && perf.level < 3) {
    perf.level++;
    perf.good = 0;
    applyPerf(sf);
  } else if (avg < 0.0177) {
    perf.good++;
    if (perf.good >= 2 && perf.level > 0) {
      perf.level--;
      perf.good = 0;
      applyPerf(sf);
    }
  } else {
    perf.good = 0;
  }
}

// ------------------------------------------------------- moving sun and surf
const fx = {
  sunHooked: false, surfHooked: false, light: null, mats: [], base: null,
  dir: null, scr: null, vis: true, tmp: null,
};

function hookSun(sf) {
  if (fx.sunHooked || !sf.post || !sf.scene || !sf.camera) return;
  let sunL = null;
  sf.scene.traverse((o) => {
    if (!sunL && o.isDirectionalLight) sunL = o;
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (m && m.uniforms && m.uniforms.uSunDir && !fx.mats.includes(m)) fx.mats.push(m);
    }
  });
  if (!sunL || !fx.mats.length) return;
  fx.sunHooked = true;
  fx.light = sunL;
  fx.base = sunL.position.clone().normalize();
  fx.dir = fx.base.clone();
  fx.scr = sf.post.__sunScreen || new THREE.Vector2(0.5, 0.5);
  fx.tmp = new THREE.Vector3();
  const orig = sf.post.render.bind(sf.post);
  sf.post.render = (sunScreen, sunVisible, elapsed, speed) => {
    moveSun(sf, elapsed || 0);
    if (fx.scr) orig(fx.scr, fx.vis, elapsed, speed);
    else orig(sunScreen, sunVisible, elapsed, speed);
  };
}

function moveSun(sf, elapsed) {
  if (!fx.light || !fx.base) return;
  // A slow swing of about plus/minus 35 degrees, one full pass in about 2 min.
  const a = Math.sin(elapsed * 0.05) * 0.62;
  const ca = Math.cos(a), sa = Math.sin(a);
  const b = fx.base;
  fx.dir.set(b.x * ca + b.z * sa, b.y, -b.x * sa + b.z * ca);
  const jet = sf.jet && sf.jet.group ? sf.jet.group.position : fx.tmp.set(0, 0, 0);
  const tgt = fx.light.target;
  if (tgt) {
    tgt.position.copy(jet);
    if (tgt.updateMatrixWorld) tgt.updateMatrixWorld();
  }
  fx.light.position.copy(jet).addScaledVector(fx.dir, 4000);
  for (const m of fx.mats) m.uniforms.uSunDir.value.copy(fx.dir);
  // Keep the lens flare and god rays on the sun as it moves.
  const cam = sf.camera;
  if (cam && fx.scr) {
    fx.tmp.copy(fx.dir).multiplyScalar(20000).add(cam.position).project(cam);
    fx.scr.set(fx.tmp.x * 0.5 + 0.5, fx.tmp.y * 0.5 + 0.5);
    fx.vis = fx.tmp.z < 1 && Math.abs(fx.tmp.x) < 1.6 && Math.abs(fx.tmp.y) < 1.6;
  }
}

// Stronger surf: tweak the sea shader once, then leave it alone.
function patchSurf(sf) {
  if (fx.surfHooked) return;
  const ocean = sf.world && sf.world.ocean;
  const m = ocean && ocean.material;
  if (!m || !m.fragmentShader) return;
  fx.surfHooked = true;
  let s = m.fragmentShader;
  const rep = (a, b) => { if (s.includes(a)) s = s.split(a).join(b); };
  // taller, sharper waves as the water shallows toward the beach
  rep('vec2 grad = waveGrad(p, uTime, swell) * (1.0 + shoal * shoal * 1.35);',
      'vec2 grad = waveGrad(p, uTime, swell) * (1.0 + shoal * shoal * 1.8);');
  // wider band of wash, more breaker lines and brighter white crests
  rep('float wash = smoothstep(0.0, 50.0, off) * (1.0 - smoothstep(70.0, 330.0, off));',
      'float wash = smoothstep(0.0, 36.0, off) * (1.0 - smoothstep(110.0, 420.0, off));');
  rep('float ph = off * 0.0075 + uTime * 0.42 + n * 0.9;',
      'float ph = off * 0.0125 + uTime * 0.55 + n * 0.9;');
  rep('float band = pow(0.5 + 0.5 * sin(ph * 6.2831853), 5.0);',
      'float band = pow(0.5 + 0.5 * sin(ph * 6.2831853), 3.2);');
  // wider run-up lip of foam on the sand
  rep('float lip = smoothstep(-30.0, 6.0, off) * (1.0 - smoothstep(10.0, 46.0, off)) * (0.55 + n * 0.6);',
      'float lip = smoothstep(-40.0, 8.0, off) * (1.0 - smoothstep(16.0, 78.0, off)) * (0.75 + n * 0.6);');
  rep('foam = clamp(foam, 0.0, 1.0);',
      'foam = clamp(foam * 1.3, 0.0, 1.0);');
  m.fragmentShader = s;
  m.needsUpdate = true;
}

// ------------------------------------------------------------- PBR detail
const pbr = { tex: null, cache: null, jet: false, frame: 0, seen: new WeakSet() };

function stretch(f) {
  let lo = 1, hi = 0;
  for (let i = 0; i < f.length; i++) { if (f[i] < lo) lo = f[i]; if (f[i] > hi) hi = f[i]; }
  const k = 1 / Math.max(1e-6, hi - lo);
  const out = new Float32Array(f.length);
  for (let i = 0; i < f.length; i++) out[i] = (f[i] - lo) * k;
  return out;
}

// Value noise that wraps at the edges, so the map tiles without a seam.
function valueNoise(S, cells, seed) {
  const rand = seedRng(seed);
  const g = new Float32Array(cells * cells);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  const out = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const fy = (y / S) * cells, iy = Math.floor(fy);
    const y0 = iy % cells, y1 = (iy + 1) % cells;
    let ty = fy - iy; ty = ty * ty * (3 - 2 * ty);
    for (let x = 0; x < S; x++) {
      const fx = (x / S) * cells, ix = Math.floor(fx);
      const x0 = ix % cells, x1 = (ix + 1) % cells;
      let tx = fx - ix; tx = tx * tx * (3 - 2 * tx);
      const a = g[y0 * cells + x0], b = g[y0 * cells + x1];
      const c = g[y1 * cells + x0], d = g[y1 * cells + x1];
      const u = a + (b - a) * tx;
      out[y * S + x] = u + (c + (d - c) * tx - u) * ty;
    }
  }
  return out;
}

function fbm(S, seed, cells, fall) {
  const out = new Float32Array(S * S);
  let amp = 1, tot = 0;
  for (let c = 0; c < cells.length; c++) {
    const n = valueNoise(S, cells[c], seed + c * 131);
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amp;
    tot += amp;
    amp *= fall;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}

function makeTex(S, write, srgb) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const img = g.createImageData(S, S);
  write(img.data);
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function greyWrite(field) {
  return (d) => {
    for (let i = 0; i < field.length; i++) {
      const v = Math.max(0, Math.min(1, field[i])) * 255;
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
      d[i * 4 + 3] = 255;
    }
  };
}

// Turn a height field into a tangent space normal map.
function normalWrite(h, S, k) {
  return (d) => {
    for (let y = 0; y < S; y++) {
      const yu = y === 0 ? S - 1 : y - 1, yd = y === S - 1 ? 0 : y + 1;
      for (let x = 0; x < S; x++) {
        const xl = x === 0 ? S - 1 : x - 1, xr = x === S - 1 ? 0 : x + 1;
        const dx = (h[y * S + xr] - h[y * S + xl]) * k;
        const dy = (h[yd * S + x] - h[yu * S + x]) * k;
        let nx = -dx, ny = dy;
        const l = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const i = (y * S + x) * 4;
        d[i] = (nx * l * 0.5 + 0.5) * 255;
        d[i + 1] = (ny * l * 0.5 + 0.5) * 255;
        d[i + 2] = (l * 0.5 + 0.5) * 255;
        d[i + 3] = 255;
      }
    }
  };
}

function buildPbr() {
  const S = 256;
  const T = {};

  // Grain for walls, concrete and the land: a soft height and a roughness
  // spread, so the surface is not one flat tone under the moving sun.
  const grain = stretch(fbm(S, 11, [8, 16, 32, 64], 0.55));
  const matteH = new Float32Array(S * S);
  const matteF = new Float32Array(S * S);
  for (let i = 0; i < grain.length; i++) {
    matteH[i] = grain[i] * 0.6;
    matteF[i] = 0.62 + grain[i] * 0.38;
  }
  T.matteN = makeTex(S, normalWrite(matteH, S, 3.4));
  T.matteR = makeTex(S, greyWrite(matteF));

  // Brushed metal: a noise field smeared sideways into fine streaks, mixed
  // with a little fine grain.
  const raw = stretch(fbm(S, 29, [16, 64], 0.5));
  const W = 10;
  const streak = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    let sum = 0;
    for (let k = -W; k <= W; k++) sum += raw[y * S + ((k + S) % S)];
    for (let x = 0; x < S; x++) {
      streak[y * S + x] = sum / (2 * W + 1);
      sum += raw[y * S + ((x + W + 1) % S)] - raw[y * S + ((x - W + S) % S)];
    }
  }
  const sN = stretch(streak);
  const fine = stretch(fbm(S, 37, [32, 64], 0.6));
  const metalH = new Float32Array(S * S);
  const metalF = new Float32Array(S * S);
  for (let i = 0; i < metalH.length; i++) {
    const v = sN[i] * 0.75 + fine[i] * 0.25;
    metalH[i] = v * 0.7;
    metalF[i] = 0.66 + v * 0.34;
  }
  T.metalN = makeTex(S, normalWrite(metalH, S, 2.6));
  T.metalR = makeTex(S, greyWrite(metalF));

  // Jet skin: two by two panel seams with rivet lines, a roughness spread
  // and a light grime layer that runs down the fuselage.
  const base = stretch(fbm(S, 71, [8, 32, 64], 0.5));
  const VW = 12;
  const streakV = new Float32Array(S * S);
  for (let x = 0; x < S; x++) {
    let sum = 0;
    for (let k = -VW; k <= VW; k++) sum += base[((k + S) % S) * S + x];
    for (let y = 0; y < S; y++) {
      streakV[y * S + x] = sum / (2 * VW + 1);
      sum += base[((y + VW + 1) % S) * S + x] - base[((y - VW + S) % S) * S + x];
    }
  }
  const sv = stretch(streakV);
  const panelH = new Float32Array(S * S);
  const panelF = new Float32Array(S * S);
  const panelA = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const dy = Math.min(y, Math.abs(y - S / 2), S - y);
    for (let x = 0; x < S; x++) {
      const dx = Math.min(x, Math.abs(x - S / 2), S - x);
      const i = y * S + x;
      const d = Math.min(dx, dy);
      const groove = d < 3 ? 1 - d / 3 : 0;
      const rivet = (dx >= 5 && dx <= 6 && dy > 6 && (y & 15) < 4) ||
                    (dy >= 5 && dy <= 6 && dx > 6 && (x & 15) < 4);
      panelH[i] = 0.55 + (base[i] - 0.5) * 0.06 - groove * 0.42 + (rivet ? 0.2 : 0);
      const rf = 0.74 + base[i] * 0.26 + groove * 0.25 - (rivet ? 0.12 : 0);
      panelF[i] = Math.max(0.5, Math.min(1, rf));
      const a = 0.84 + sv[i] * 0.16 - groove * 0.22 - (rivet ? 0.04 : 0);
      panelA[i] = Math.max(0.55, Math.min(1, a));
    }
  }
  T.panelN = makeTex(S, normalWrite(panelH, S, 5.5));
  T.panelR = makeTex(S, greyWrite(panelF));
  T.panelA = makeTex(S, (d) => {
    for (let i = 0; i < panelA.length; i++) {
      const v = Math.pow(panelA[i], 1 / 2.2) * 255;
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
      d[i * 4 + 3] = 255;
    }
  }, true);

  pbr.cache = new Map();
  return T;
}

function texCopy(kind, rx, ry) {
  const key = kind + '|' + rx.toFixed(2) + '|' + ry.toFixed(2);
  let t = pbr.cache.get(key);
  if (!t) {
    t = pbr.tex[kind].clone();
    t.repeat.set(rx, ry);
    t.needsUpdate = true;
    pbr.cache.set(key, t);
  }
  return t;
}

// The player jet: panel seams, rivets, wear and a little grime on the paint.
function dressJet() {
  if (pbr.jet) return;
  const sf = window.__skyforge;
  const group = sf && sf.jet && sf.jet.group;
  if (!group) return;
  if (!pbr.tex) pbr.tex = buildPbr();
  const T = pbr.tex;
  pbr.jet = true;
  group.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (!m || !m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.transparent) return;
    const h = m.color ? m.color.getHex() : 0;
    if (h !== 0xbcc6d2 && h !== 0x5c6773 && h !== 0xb63b34) return;
    if (pbr.seen.has(m) || m.normalMap) return;
    pbr.seen.add(m);
    m.map = T.panelA;
    m.normalMap = T.panelN;
    m.normalScale.set(0.75, 0.75);
    m.roughnessMap = T.panelR;
    m.needsUpdate = true;
  });
}

// World surfaces: walls with a paint sheet get grain in step with the sheet;
// plain metals get brushed wear; plain concrete and paint get the matte grain.
function dressWorld(sf) {
  if (!pbr.tex) pbr.tex = buildPbr();
  sf.scene.traverse((o) => {
    if (!o.isMesh && !o.isInstancedMesh) return;
    const geo = o.geometry;
    if (!geo || !geo.attributes || !geo.attributes.uv) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m || !m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.transparent) continue;
      if (pbr.seen.has(m) || m.uniforms) continue;
      pbr.seen.add(m);
      if (m.map) {
        const rx = m.map.repeat.x || 1, ry = m.map.repeat.y || 1;
        m.roughnessMap = texCopy('matteR', rx, ry);
        m.normalMap = texCopy('matteN', rx, ry);
        m.normalScale.set(0.35, 0.35);
      } else if (!m.normalMap && !m.roughnessMap) {
        const metal = (m.metalness || 0) >= 0.45;
        const rep = metal ? 3 : 6;
        m.roughnessMap = texCopy(metal ? 'metalR' : 'matteR', rep, rep);
        m.normalMap = texCopy(metal ? 'metalN' : 'matteN', rep, rep);
        m.normalScale.set(metal ? 0.4 : 0.5, metal ? 0.4 : 0.5);
      } else continue;
      m.needsUpdate = true;
    }
  });
}

// --------------------------------------------------------------------- loop
function tick(now) {
  const sf = window.__skyforge;
  const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0.016;
  lastT = now;

  if (sf && sf.renderer) {
    renderer = sf.renderer;
    patchRender(renderer);
    if (sf.post && sf.post.composer) {
      try {
        if (!perf.hooked) applyPerf(sf);
        if (!perf.extrasHooked && window.__skyforgeExtras2 && window.__skyforgeExtras2.look) applyPerf(sf);
        watchPerf(now, sf);
      } catch (e) {
        // never let the smoothness governor stop the game
      }
    }
  }

  const state = sf && sf.jet && sf.jet.group;
  if (state) {
    const mode = sf.mode;
    // the jet is gone once the flight is over
    state.visible = mode !== 'over';
    if (mode === 'over') {
      if (hold.mode !== 'over') hold.y = state.position.y;
      if (state.position.y < hold.y) state.position.y = hold.y;
    }
    hold.mode = mode;
  }

  if (sf && sf.mode === 'over') {
    if (!spec.on && sf.camera) startSpec(sf.camera);
    if (spec.on) moveSpec(dt);
  } else if (spec.on) {
    spec.on = false;
  }

  if (sf && sf.scene && sf.renderer) {
    try {
      if (night(sf.renderer, sf.scene)) {
        // night look is set above
      } else {
        daylight(sf.renderer);
        softenGround();
      }
      lightenGrey(sf.scene);
      lightenJet();
      fixDebris(sf.renderer, sf.scene);
      fixCities();
      hookSun(sf);
      patchSurf(sf);
      dressJet();
      pbr.frame++;
      if (pbr.frame % 45 === 1) dressWorld(sf);
    } catch (e) {
      // never let a look fix stop the game
    }
  }
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
