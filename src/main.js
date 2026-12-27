import * as THREE from 'three';
import { createWorld, createSky, terrainHeight, SUN_DIR, CITY } from './world.js?v=6';
import { buildJet, ParticleField, makeDrone, makeMissile } from './jet.js?v=6';
import { createGame } from './game.js?v=6';
import { createPost } from './post.js?v=6';
import { createPhysics } from './physics.js?v=6';
import { createAdaptiveResolution } from './scale.js?v=6';
import { createTouchInput } from './touch.js?v=6';

// ---------------------------------------------------------------- renderer
// Phones get a lower pixel cap and a resolution scaler that adapts to the
// measured frame time, so the game keeps a steady frame rate.
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const isSmall = isTouch || window.innerWidth < 820;
const useTouchUI = isSmall;
const MAX_DPR = Math.min(window.devicePixelRatio || 1, isSmall ? 1.25 : 1.75);

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(MAX_DPR);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 2, 60000);

// Start over the coast, looking at the city.
const START_POS = new THREE.Vector3(6200, 1150, -200);
const START_YAW = Math.atan2(-(CITY.x - START_POS.x), -(CITY.z - START_POS.z));
const UP = new THREE.Vector3(0, 1, 0);

function resetJet() {
  jet.group.position.copy(START_POS);
  jet.group.quaternion.setFromAxisAngle(UP, START_YAW);
  camera.position.copy(START_POS).add(new THREE.Vector3(0, 10, 26).applyAxisAngle(UP, START_YAW));
}

// PBR needs an environment: build one from the same sky shader.
{
  const envScene = new THREE.Scene();
  envScene.add(createSky(9000));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.03, 1, 20000);
  scene.environment = rt.texture;
  pmrem.dispose();
}

scene.add(new THREE.HemisphereLight(0xa9caf0, 0x2b3a26, 0.45));
const sunLight = new THREE.DirectionalLight(0xfff2da, 3.1);
sunLight.position.copy(SUN_DIR).multiplyScalar(4000);
scene.add(sunLight);

// ----------------------------------------------------------------- objects
const world = createWorld(scene, { low: isSmall });
const jet = buildJet({ low: isSmall });
scene.add(jet.group);
resetJet();

const particles = new ParticleField(scene, isSmall ? 3000 : 6000);
particles.setViewportHeight(window.innerHeight * renderer.getPixelRatio());

const post = createPost(renderer, scene, camera, { low: isSmall });
const res = createAdaptiveResolution({ renderer, camera, post, particles, maxDpr: MAX_DPR });

// Rapier rigid bodies for explosion debris. It loads in the background, so the
// game starts at once and works even if the physics file does not arrive.
let physics = null;
const worldV = new THREE.Vector3();
const splashV = new THREE.Vector3();
createPhysics({
  scene,
  maxDebris: isSmall ? 24 : 48,
  onSplash: (x, y, z) => particles.spawn(worldV.set(x, Math.max(y, 0), z), splashV.set(0, 26, 0), {
    color: 0xdfefff, life: 0.6, size: 3.4, drag: 1.1, grow: 2.2,
  }),
}).then((p) => { physics = p; }).catch((err) => {
  console.warn('[skyforge] Debris physics is off.', err);
});

// ------------------------------------------------------------------ state
let mode = 'menu';           // menu | play | over
let elapsed = 0;
let warnTimer = 0;

const state = {
  health: 100,
  score: 0,
  missiles: 6,
  flares: 16,
  flaps: false,
  cannonCd: 0,
  missileCd: 0,
  speed: 215,
};

const fx = {
  shake: 0, throttle: 0, gLoad: 0,
  slow: 0, slowScale: 1,
  kick: 0, kickPos: new THREE.Vector3(),
  rudder: 0, flap: 0,
};

const DRONE_COUNT = 8;
const drones = [];

function resetDrone(drone, nearPlayer = false) {
  const base = nearPlayer ? jet.group.position : new THREE.Vector3(0, 0, 0);
  drone.center.set(
    base.x + (Math.random() - 0.5) * 7000,
    620 + Math.random() * 900,
    base.z + (Math.random() - 0.5) * 8000 - 2000
  );
  drone.radius = 500 + Math.random() * 900;
  drone.angle = Math.random() * Math.PI * 2;
  drone.omega = (0.12 + Math.random() * 0.18) * (Math.random() < 0.5 ? -1 : 1);
  drone.bob = Math.random() * 10;
  drone.health = 100;
  drone.alive = true;
  drone.obj.visible = true;
}

for (let i = 0; i < DRONE_COUNT; i++) {
  const d = {
    obj: makeDrone(),
    center: new THREE.Vector3(),
    radius: 800,
    angle: 0,
    omega: 0.15,
    bob: 0,
    health: 100,
    alive: true,
  };
  resetDrone(d);
  scene.add(d.obj);
  drones.push(d);
}

const missiles = [];
for (let i = 0; i < 8; i++) {
  const mesh = makeMissile();
  mesh.visible = false;
  scene.add(mesh);
  missiles.push({ mesh, pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), life: 0, target: null, alive: false });
}

// ------------------------------------------------------------------ input
const keys = new Set();

addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (mode !== 'play' && (e.code === 'Enter' || e.code === 'Space')) startGame();
  else if (e.code === 'KeyR') startGame();
  if (mode === 'play' && !e.repeat) {
    if (e.code === 'KeyV') game.toggleFlaps();
    else if (e.code === 'KeyG') game.launchFlares();
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

// ----------------------------------------------------------- touch input
const touchIn = createTouchInput({
  canvas,
  fireMissile: () => game.fireMissile(),
  toggleFlaps: () => game.toggleFlaps(),
  launchFlares: () => game.launchFlares(),
});

// ------------------------------------------------------------------- HUD
const ui = {
  hud: document.getElementById('hud'),
  start: document.getElementById('start'),
  over: document.getElementById('over'),
  spd: document.getElementById('spd'),
  mach: document.getElementById('mach'),
  alt: document.getElementById('alt'),
  msl: document.getElementById('msl'),
  flares: document.getElementById('flares'),
  flapl: document.getElementById('flapl'),
  score: document.getElementById('score'),
  hullbar: document.getElementById('hullbar'),
  hullWrap: document.querySelector('.bar'),
  warn: document.getElementById('warn'),
  finalScore: document.getElementById('finalScore'),
  touch: document.getElementById('touch'),
};

document.getElementById('startBtn').addEventListener('click', startGame);
document.getElementById('againBtn').addEventListener('click', startGame);

function startGame() {
  mode = 'play';
  state.health = 100;
  state.score = 0;
  state.missiles = 6;
  state.flares = 16;
  state.flaps = false;
  state.cannonCd = 0;
  state.missileCd = 0;
  state.speed = 215;
  fx.shake = 0;
  fx.slow = 0;
  fx.slowScale = 1;
  fx.kick = 0;
  fx.gLoad = 0;
  fx.rudder = 0;
  fx.flap = 0;

  resetJet();

  for (const d of drones) resetDrone(d, true);
  for (const m of missiles) { m.alive = false; m.mesh.visible = false; }
  particles.clear();
  if (physics) physics.reset();

  ui.start.classList.add('hidden');
  ui.over.classList.add('hidden');
  ui.hud.classList.remove('hidden');
  ui.touch.classList.toggle('hidden', !useTouchUI);
}

function endGame() {
  mode = 'over';
  ui.finalScore.textContent = String(state.score);
  ui.over.classList.remove('hidden');
  ui.hud.classList.add('hidden');
  ui.touch.classList.add('hidden');
}

function showWarn(text, seconds = 1.2) {
  ui.warn.textContent = text;
  ui.warn.classList.add('on');
  warnTimer = seconds;
}

// ------------------------------------------------------------- simulation
const game = createGame({
  scene, jet, particles, drones, missiles, state, keys, touchIn, fx,
  city: world.city,
  debris: (pos, scale) => { if (physics) physics.burst(pos, scale); },
  getElapsed: () => elapsed,
  getMode: () => mode,
  showWarn: (text, seconds) => showWarn(text, seconds),
  endGame: () => endGame(),
  resetDrone: (d, near) => resetDrone(d, near),
});

// ------------------------------------------------------------------ camera
const camGoal = new THREE.Vector3();
const camLook = new THREE.Vector3();
const kickDir = new THREE.Vector3();

function updateCamera(dt) {
  camGoal.set(0, 4.4, 23).applyQuaternion(jet.group.quaternion).add(jet.group.position);
  camera.position.lerp(camGoal, 1 - Math.exp(-dt * 4.5));

  camLook.set(0, 2.4, -70).applyQuaternion(jet.group.quaternion).add(jet.group.position);
  camera.up.set(0, 1, 0).applyQuaternion(jet.group.quaternion);
  camera.lookAt(camLook);

  const shake = fx.shake * 1.6 + fx.throttle * 0.16;
  camera.position.x += (Math.random() - 0.5) * shake;
  camera.position.y += (Math.random() - 0.5) * shake;
  fx.shake = Math.max(0, fx.shake - dt * 2.2);

  // short kick away from an explosion, with a little roll
  if (fx.kick > 0.001) {
    kickDir.copy(camera.position).sub(fx.kickPos);
    if (kickDir.lengthSq() < 1) kickDir.set(0, 0, 1);
    kickDir.normalize();
    camera.position.addScaledVector(kickDir, fx.kick * 4.5);
    camera.rotateZ(Math.sin(elapsed * 38) * fx.kick * 0.05);
    fx.kick = Math.max(0, fx.kick - dt * 2.6);
  }

  const fov = 62 + fx.throttle * 6 + Math.min(state.speed, 600) * 0.02;
  camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 3));
  camera.updateProjectionMatrix();
}

// --------------------------------------------------------------- HUD text
let hudTick = 0;
function updateHud(dt) {
  hudTick += dt;
  if (warnTimer > 0) {
    warnTimer -= dt;
    if (warnTimer <= 0) ui.warn.classList.remove('on');
  }
  if (hudTick < 0.08) return;
  hudTick = 0;

  ui.spd.textContent = String(Math.round(state.speed * 3.6));
  ui.mach.textContent = (state.speed / 340).toFixed(2);
  ui.alt.textContent = String(Math.round(jet.group.position.y));
  ui.score.textContent = String(state.score);
  ui.msl.textContent = String(state.missiles);
  if (ui.flares) ui.flares.textContent = String(state.flares);
  if (ui.flapl) ui.flapl.classList.toggle('on', state.flaps);

  const h = Math.max(0, state.health);
  ui.hullbar.style.width = `${h}%`;
  ui.hullWrap.classList.toggle('low', h < 40);
}

// --------------------------------------------------------------- main loop
const clock = new THREE.Clock();
const sunScreen = new THREE.Vector2();
const sunProjected = new THREE.Vector3();
const tmpE = new THREE.Euler(0, 0, 0, 'XYZ');
const tmpQ = new THREE.Quaternion();
const fwd = new THREE.Vector3();

// Smoke and fire climb out of the blocks the blast hit.
const smokeV = new THREE.Vector3();
const smokeMove = new THREE.Vector3();
function cityFx() {
  for (const b of world.city.burns) {
    if (Math.random() < 0.6) {
      smokeV.set(
        b.x + (Math.random() - 0.5) * b.w,
        CITY.y - 8 + b.h + Math.random() * 18,
        b.z + (Math.random() - 0.5) * b.d
      );
      smokeMove.set((Math.random() - 0.5) * 8, 13 + Math.random() * 12, (Math.random() - 0.5) * 8);
      particles.spawn(smokeV, smokeMove, {
        color: 0x3d3d3d, life: 2.4, size: 10, drag: 0.15, grow: 4.5, wind: true,
      });
    }
    if (Math.random() < 0.45) {
      smokeV.set(
        b.x + (Math.random() - 0.5) * b.w,
        CITY.y - 8 + Math.min(b.h, 80) * Math.random(),
        b.z + (Math.random() - 0.5) * b.d
      );
      smokeMove.set(0, 20, 0);
      particles.spawn(smokeV, smokeMove, { color: 0xff9b3d, life: 0.55, size: 5, drag: 0.5, grow: 1.6 });
    }
  }
}

function menuFlight(dt) {
  // attract mode: a slow lazy turn
  tmpE.set(Math.sin(elapsed * 0.35) * 0.12 * dt, 0, Math.sin(elapsed * 0.21) * 0.5 * dt, 'XYZ');
  jet.group.quaternion.multiply(tmpQ.setFromEuler(tmpE)).normalize();
  state.speed = 215;
  fwd.set(0, 0, -1).applyQuaternion(jet.group.quaternion);
  jet.group.position.addScaledVector(fwd, state.speed * dt);
  const g = terrainHeight(jet.group.position.x, jet.group.position.z);
  if (jet.group.position.y < g + 260) {
    jet.group.position.y = g + 600;
  }
  jet.setThrottle(0.35);
  jet.vaporMaterial.uniforms.uIntensity.value = 0.15;
  jet.vaporMaterial.uniforms.uTime.value = elapsed;
}

function tick() {
  requestAnimationFrame(tick);
  const rawDt = Math.min(clock.getDelta(), 0.05);

  // slow motion after an explosion, eased in and out
  const slowTarget = fx.slow > 0 ? 0.32 : 1;
  fx.slowScale += (slowTarget - fx.slowScale) * (1 - Math.exp(-rawDt * 14));
  if (fx.slow > 0) fx.slow = Math.max(0, fx.slow - rawDt);
  const dt = rawDt * fx.slowScale;
  elapsed += dt;

  if (mode === 'menu') {
    menuFlight(dt);
  } else if (mode === 'play') {
    game.updateFlight(dt);
    updateHud(rawDt);
    res.adapt(rawDt);
  } else {
    // over: the camera holds still, the explosion plays out
    jet.group.position.y -= 40 * dt;
  }

  if (mode !== 'over') game.emitExhaust(dt);

  game.updateDrones(dt);
  game.updateMissiles(dt);
  game.updateFlares(dt);
  game.updateFx(rawDt);
  cityFx();
  jet.setControls(fx.rudder, fx.flap);
  particles.update(dt);
  if (physics && mode !== 'menu') physics.update(dt);
  world.update(elapsed, camera, jet.group.position, rawDt);
  jet.update(elapsed);
  updateCamera(rawDt);

  // sun on screen, for the god rays
  sunProjected.copy(SUN_DIR).multiplyScalar(20000).add(camera.position).project(camera);
  sunScreen.set(sunProjected.x * 0.5 + 0.5, sunProjected.y * 0.5 + 0.5);
  const sunVisible = sunProjected.z < 1 && Math.abs(sunProjected.x) < 1.6 && Math.abs(sunProjected.y) < 1.6;

  post.render(sunScreen, sunVisible, elapsed);
}

addEventListener('resize', () => res.onResize());

tick();

// expose for quick console checks
window.__skyforge = {
  scene, camera, renderer, state, jet, game,
  get physics() { return physics; },
};
