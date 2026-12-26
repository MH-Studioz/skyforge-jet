import * as THREE from 'three';
import { createWorld, createSky, terrainHeight, SUN_DIR, CITY } from './world.js';
import { buildJet, ParticleField, makeDrone, makeMissile } from './jet.js';
import { createGame } from './game.js';
import { createPost } from './post.js';

// ---------------------------------------------------------------- renderer
// Phones get a lower pixel cap and a resolution scaler that adapts to the
// measured frame time, so the game keeps a steady frame rate.
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const isSmall = isTouch || window.innerWidth < 820;
const useTouchUI = isSmall;
const MAX_DPR = Math.min(window.devicePixelRatio || 1, isSmall ? 1.25 : 1.75);
let renderScale = 1;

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

// ------------------------------------------------------------------ state
let mode = 'menu';           // menu | play | over
let elapsed = 0;
let warnTimer = 0;

const state = {
  health: 100,
  score: 0,
  missiles: 6,
  cannonCd: 0,
  missileCd: 0,
  speed: 260,
};

const fx = { shake: 0, throttle: 0 };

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
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

// ----------------------------------------------------------- touch input
const touchIn = { pitch: 0, roll: 0, fire: false, boost: false };

{
  const stick = document.getElementById('stick');
  const knob = document.getElementById('knob');
  const radius = () => stick.clientWidth * 0.42;

  let stickId = null;
  const moveStick = (e) => {
    const r = stick.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const lim = radius();
    const len = Math.hypot(dx, dy);
    if (len > lim) { dx *= lim / len; dy *= lim / len; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    touchIn.roll = THREE.MathUtils.clamp(-dx / lim, -1, 1);
    touchIn.pitch = THREE.MathUtils.clamp(-dy / lim, -1, 1);
  };

  stick.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    moveStick(e);
  });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId === stickId) moveStick(e);
  });
  const releaseStick = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    knob.style.transform = '';
    touchIn.roll = 0;
    touchIn.pitch = 0;
  };
  stick.addEventListener('pointerup', releaseStick);
  stick.addEventListener('pointercancel', releaseStick);

  const bindHold = (id, on, off) => {
    const el = document.getElementById(id);
    const down = (e) => { e.preventDefault(); el.classList.add('on'); on(); };
    const up = () => { el.classList.remove('on'); off(); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
  };
  bindHold('btnFire', () => { touchIn.fire = true; }, () => { touchIn.fire = false; });
  bindHold('btnBoost', () => { touchIn.boost = true; }, () => { touchIn.boost = false; });
  bindHold('btnMsl', () => { game.fireMissile(); }, () => {});
}

document.addEventListener('touchmove', (e) => {
  if (e.target === canvas) e.preventDefault();
}, { passive: false });

// ------------------------------------------------------------------- HUD
const ui = {
  hud: document.getElementById('hud'),
  start: document.getElementById('start'),
  over: document.getElementById('over'),
  spd: document.getElementById('spd'),
  alt: document.getElementById('alt'),
  msl: document.getElementById('msl'),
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
  state.cannonCd = 0;
  state.missileCd = 0;
  state.speed = 280;
  fx.shake = 0;

  resetJet();

  for (const d of drones) resetDrone(d, true);
  for (const m of missiles) { m.alive = false; m.mesh.visible = false; }
  particles.clear();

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
  jet, particles, drones, missiles, state, keys, touchIn, fx,
  getElapsed: () => elapsed,
  getMode: () => mode,
  showWarn: (text, seconds) => showWarn(text, seconds),
  endGame: () => endGame(),
  resetDrone: (d, near) => resetDrone(d, near),
});

// ------------------------------------------------------------------ camera
const camGoal = new THREE.Vector3();
const camLook = new THREE.Vector3();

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

  ui.spd.textContent = String(Math.round(state.speed * 4.2));
  ui.alt.textContent = String(Math.round(jet.group.position.y));
  ui.score.textContent = String(state.score);
  ui.msl.textContent = String(state.missiles);

  const h = Math.max(0, state.health);
  ui.hullbar.style.width = `${h}%`;
  ui.hullWrap.classList.toggle('low', h < 40);
}

// ------------------------------------------------- adaptive resolution
// Watch the frame time. If frames get slow, draw fewer pixels; if there is
// headroom, draw more. This keeps the game smooth on phones.
let frameAcc = 0, frameCount = 0;

function applySize() {
  const dpr = MAX_DPR * renderScale;
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  post.setPixelRatio(dpr);
  post.setSize(window.innerWidth, window.innerHeight);
  particles.setViewportHeight(window.innerHeight * dpr);
}

function adaptResolution(dt) {
  frameAcc += dt;
  frameCount++;
  if (frameAcc < 1.2) return;
  const avg = frameAcc / frameCount;
  frameAcc = 0;
  frameCount = 0;
  let next = renderScale;
  if (avg > 0.024) next = Math.max(0.6, renderScale - 0.1);
  else if (avg < 0.0165) next = Math.min(1, renderScale + 0.05);
  if (Math.abs(next - renderScale) < 0.01) return;
  renderScale = next;
  applySize();
}

// --------------------------------------------------------------- main loop
const clock = new THREE.Clock();
const sunScreen = new THREE.Vector2();
const sunProjected = new THREE.Vector3();
const tmpE = new THREE.Euler(0, 0, 0, 'XYZ');
const tmpQ = new THREE.Quaternion();
const fwd = new THREE.Vector3();

function menuFlight(dt) {
  // attract mode: a slow lazy turn
  tmpE.set(Math.sin(elapsed * 0.35) * 0.12 * dt, 0, Math.sin(elapsed * 0.21) * 0.5 * dt, 'XYZ');
  jet.group.quaternion.multiply(tmpQ.setFromEuler(tmpE)).normalize();
  state.speed = 260;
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
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  if (mode === 'menu') {
    menuFlight(dt);
  } else if (mode === 'play') {
    game.updateFlight(dt);
    updateHud(dt);
    adaptResolution(dt);
  } else {
    // over: the camera holds still, the explosion plays out
    jet.group.position.y -= 40 * dt;
  }

  if (mode !== 'over') game.emitExhaust(dt);

  game.updateDrones(dt);
  game.updateMissiles(dt);
  particles.update(dt);
  world.update(elapsed, camera);
  updateCamera(dt);

  // sun on screen, for the god rays
  sunProjected.copy(SUN_DIR).multiplyScalar(20000).add(camera.position).project(camera);
  sunScreen.set(sunProjected.x * 0.5 + 0.5, sunProjected.y * 0.5 + 0.5);
  const sunVisible = sunProjected.z < 1 && Math.abs(sunProjected.x) < 1.6 && Math.abs(sunProjected.y) < 1.6;

  post.render(sunScreen, sunVisible);
}

addEventListener('resize', () => {
  // let a slow device settle at a smaller buffer after a rotation
  renderScale = Math.max(renderScale, 0.85);
  applySize();
});

tick();

// expose for quick console checks
window.__skyforge = { scene, camera, renderer, state, jet, game };
