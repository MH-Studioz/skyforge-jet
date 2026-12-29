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
//    edge, so the city looked laid on the hills. Fade the plate out at its rim
//    and take its brightness down, so the streets melt into the land.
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
import * as THREE from 'three';
import { terrainHeight } from './world.js?v=21';

const hold = { mode: '', y: 0 };
let sun = null;
let hemi = null;
let sky = null;
let env = null;
let terrain = null;
let groundDone = false;
let cityDone = false;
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
function fadeMap(src) {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, S * 0.26, S / 2, S / 2, S * 0.5);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(0.72, '#d8d8d8');
  grd.addColorStop(1, '#000000');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  const t = src.clone();
  t.image = cv;
  t.needsUpdate = true;
  return t;
}

function softenCity() {
  if (cityDone) return;
  const sf = window.__skyforge;
  const world = sf && sf.world;
  if (!world) return;
  const cities = world.cities || (world.city ? [world.city] : []);
  let roads = null;
  for (const c of cities) {
    if (!c || !c.group) continue;
    c.group.traverse((o) => {
      if (roads) return;
      if (o.isMesh && !o.isInstancedMesh && o.material && o.material.map &&
        o.geometry && o.geometry.type === 'PlaneGeometry') roads = o;
    });
  }
  if (!roads) return;
  cityDone = true;
  const m = roads.material;
  m.alphaMap = fadeMap(m.map);
  m.transparent = true;
  m.depthWrite = false;
  m.alphaTest = 0.02;
  m.color.multiplyScalar(0.82);
  m.needsUpdate = true;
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

// --------------------------------------------------------------------- loop
function tick(now) {
  const sf = window.__skyforge;
  const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0.016;
  lastT = now;

  if (sf && sf.renderer) {
    renderer = sf.renderer;
    patchRender(renderer);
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
        softenCity();
      }
      lightenGrey(sf.scene);
      lightenJet();
      fixDebris(sf.renderer, sf.scene);
    } catch (e) {
      // never let a look fix stop the game
    }
  }
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
