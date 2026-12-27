import * as THREE from 'three';
import { createWorld, createSky, terrainHeight, SUN_DIR, CITY } from './world.js?v=25';
import { buildJet, ParticleField, makeDrone, makeMissile, makeEnemy, glowSprite } from './jet.js?v=25';
import { createSound } from './sound.js?v=25';
import { createGame } from './game.js?v=25';
import { createPost } from './post.js?v=25';
import { createPhysics } from './physics.js?v=25';
import { createAdaptiveResolution } from './scale.js?v=25';
import { createTouchInput } from './touch.js?v=25';
import { createWeather } from './weather.js?v=25';
import { createHostiles } from './hostiles.js?v=25';

// ---------------------------------------------------------------- renderer
// Phones get a lower pixel cap and a resolution scaler that adapts to the
// measured frame time, so the game keeps a steady frame rate.
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const isSmall = isTouch || window.innerWidth < 820;
const useTouchUI = isSmall;
const MAX_DPR = Math.min(window.devicePixelRatio || 1, isSmall ? 1.0 : 1.5);

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(MAX_DPR);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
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

const hemi = new THREE.HemisphereLight(0xa9caf0, 0x2b3a26, 0.45);
scene.add(hemi);
const sunLight = new THREE.DirectionalLight(0xfff2da, 3.1);
sunLight.position.copy(SUN_DIR).multiplyScalar(4000);
scene.add(sunLight);

// Soft area shadows on desktop only: one shadow map that follows the jet.
if (!isSmall) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  const sc = sunLight.shadow.camera;
  sc.left = -1400; sc.right = 1400; sc.top = 1400; sc.bottom = -1400;
  sc.near = 200; sc.far = 9000;
  sunLight.shadow.bias = -0.0007;
  sunLight.shadow.radius = 3;
  scene.add(sunLight.target);
}

// ----------------------------------------------------------------- objects
const world = createWorld(scene, { low: isSmall });
const jet = buildJet({ low: isSmall });
if (!isSmall) jet.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
scene.add(jet.group);
resetJet();

const particles = new ParticleField(scene, isSmall ? 1400 : 5000);
particles.setViewportHeight(window.innerHeight * renderer.getPixelRatio());

const post = createPost(renderer, scene, camera, { low: isSmall });

// Storm rain and lightning, and the flak guns at the port and the bases.
const weather = createWeather(scene, { low: isSmall });
const hostiles = createHostiles(scene, [
  { group: world.harbor.group, spots: [[-380, 34, -320], [-380, 34, 300], [420, 34, -150]] },
  { group: world.airbase.group, spots: [[-430, 214, 150], [430, 214, 120], [-500, 214, 470]] },
  { group: world.base.group, spots: [[240, 206, 120], [-320, 206, 210], [220, 206, -230]] },
]);

// Planar water reflection: the scene is drawn once more from a mirrored camera
// into a small buffer. Desktop only, and only every few frames.
let reflectRT = null;
const reflectCam = new THREE.PerspectiveCamera();
const reflectMatrix = new THREE.Matrix4();
const reflectTarget = new THREE.Vector3();
const biasMatrix = new THREE.Matrix4().set(
  0.5, 0, 0, 0.5,
  0, 0.5, 0, 0.5,
  0, 0, 0.5, 0.5,
  0, 0, 0, 1
);
if (!isSmall) {
  reflectRT = new THREE.WebGLRenderTarget(448, 448, { type: THREE.HalfFloatType });
}

function renderReflection() {
  if (!reflectRT || camera.position.y < 6) return;
  reflectCam.copy(camera);
  reflectCam.position.set(camera.position.x, -camera.position.y, camera.position.z);
  reflectTarget.set(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position);
  reflectCam.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
  reflectCam.up.y *= -1;
  reflectCam.lookAt(reflectTarget.x, -reflectTarget.y, reflectTarget.z);
  reflectCam.updateMatrixWorld();
  reflectCam.projectionMatrix.copy(camera.projectionMatrix);
  reflectCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  reflectMatrix.copy(biasMatrix)
    .multiply(reflectCam.projectionMatrix)
    .multiply(reflectCam.matrixWorldInverse);

  const prev = renderer.getRenderTarget();
  world.ocean.visible = false;
  renderer.setRenderTarget(reflectRT);
  renderer.clear();
  renderer.render(scene, reflectCam);
  renderer.setRenderTarget(prev);
  world.ocean.visible = true;
  world.setReflection(reflectRT.texture, reflectMatrix);
}
const res = createAdaptiveResolution({
  renderer, camera, post, particles,
  maxDpr: MAX_DPR,
  startScale: isSmall ? 0.75 : 1,
});

// Rapier rigid bodies for explosion debris. It loads in the background, so the
// game starts at once and works even if the physics file does not arrive.
let physics = null;
const worldV = new THREE.Vector3();
const splashV = new THREE.Vector3();
if (!isSmall) createPhysics({
  scene,
  maxDebris: isSmall ? 16 : 40,
  onSplash: (x, y, z) => particles.spawn(worldV.set(x, Math.max(y, 0), z), splashV.set(0, 26, 0), {
    color: 0xdfefff, life: 0.6, size: 3.4, drag: 1.1, grow: 2.2,
  }),
}).then((p) => { physics = p; }).catch((err) => {
  console.warn('[skyforge] Debris physics is off.', err);
});

// ------------------------------------------------------------------ state
let mode = 'menu';           // menu | brief | play | paused | medal | over
let freeFly = false;         // no mission goal, just fly and shoot
let elapsed = 0;
let warnTimer = 0;
let radioTimer = 0;
let lastMission = 0;
let bannerTimer = 0;

// Saved progress and settings. If the browser blocks storage the game still
// runs, it just forgets between visits.
const SAVE_KEY = 'skyforge.save.v1';
const LOW_DPR = 0.7;
const save = { mission: 0, best: 0, sound: true, low: false };
try {
  const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
  if (raw && typeof raw === 'object') {
    if (Number.isFinite(raw.mission)) save.mission = Math.max(0, Math.floor(raw.mission));
    if (Number.isFinite(raw.best)) save.best = Math.max(0, Math.floor(raw.best));
    if (typeof raw.sound === 'boolean') save.sound = raw.sound;
    if (typeof raw.low === 'boolean') save.low = raw.low;
  }
} catch (e) { /* storage is off */ }

function writeSave() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* storage is off */ }
}

function applyQuality() {
  res.setMaxDpr(save.low ? LOW_DPR : MAX_DPR);
}

const sound = createSound();
applyQuality();

// A bright marker over the current goal, so the mission is easy to find.
const goalMark = glowSprite(0xffc355, 300);
goalMark.visible = false;
scene.add(goalMark);

// ------------------------------------------------------------- time of day
// Three palettes. Night lifts the city windows and cools the light; the storm
// brings rain, thicker fog and lightning.
const ENV = {
  day: { sun: 3.1, sunColor: 0xfff2da, hemi: 0.45, sky: 0xa9caf0, ground: 0x2b3a26, expo: 1.02, fog: 0xb3cbe0, fogD: 0.000032, zenith: 0x173a72, horizon: 0xadc8e0, sunTint: 0xffe3b4, windows: 0.6, wall: 0xffffff, emissive: 0x24303f, envI: 1, cloudLit: 0xfff2df, cloudShadow: 0x7d94ad, atmo: 1, cloudDens: 1 },
  night: { sun: 0.2, sunColor: 0x9db4e8, hemi: 0.1, sky: 0x24314c, ground: 0x080c14, expo: 1.05, fog: 0x0c1524, fogD: 0.00005, zenith: 0x03060e, horizon: 0x0e1c30, sunTint: 0xc8d8ff, windows: 1.5, wall: 0x2b3a52, emissive: 0xffffff, envI: 0.25, cloudLit: 0x33405c, cloudShadow: 0x141c2b, atmo: 0.22, cloudDens: 0.85 },
  storm: { sun: 1.0, sunColor: 0xcdd6e4, hemi: 0.34, sky: 0x74828f, ground: 0x232b26, expo: 0.98, fog: 0x8d99a4, fogD: 0.0001, zenith: 0x2b3543, horizon: 0x68737d, sunTint: 0xe8eef6, windows: 1.2, wall: 0xffffff, emissive: 0x24303f, envI: 0.6, cloudLit: 0x9aa4af, cloudShadow: 0x4e5762, atmo: 0.55, cloudDens: 1.4 },
};
let envKind = 'day';
const skyMesh = scene.children.find((o) => o.isMesh && o.material && o.material.uniforms && o.material.uniforms.uZenith);
const skyU = skyMesh.material.uniforms;
const cloudMesh = scene.children.find((o) => o.isPoints && o.material && o.material.uniforms && o.material.uniforms.uLit);

function applyEnv(kind) {
  if (kind === envKind) return;
  envKind = kind;
  const c = ENV[kind] || ENV.day;
  sunLight.color.setHex(c.sunColor);
  sunLight.intensity = c.sun;
  hemi.color.setHex(c.sky);
  hemi.groundColor.setHex(c.ground);
  hemi.intensity = c.hemi;
  renderer.toneMappingExposure = c.expo;
  scene.environmentIntensity = c.envI;
  scene.fog.color.setHex(c.fog);
  skyU.uZenith.value.setHex(c.zenith);
  skyU.uHorizon.value.setHex(c.horizon);
  skyU.uSunColor.value.setHex(c.sunTint);
  if (skyU.uAtmo) skyU.uAtmo.value = c.atmo;
  if (cloudMesh) {
    const cu = cloudMesh.material.uniforms;
    if (cu.uLit) cu.uLit.value.setHex(c.cloudLit);
    if (cu.uShadow) cu.uShadow.value.setHex(c.cloudShadow);
    if (cu.uSunColor) cu.uSunColor.value.setHex(c.sunTint);
    if (cu.uDens) cu.uDens.value = c.cloudDens;
  }
  for (const city of world.cities) {
    city.group.traverse((o) => {
      const mat = o.material;
      if (mat && mat.emissiveMap) {
        mat.emissiveIntensity = c.windows;
        mat.color.setHex(c.wall);
        mat.emissive.setHex(c.emissive);
      }
    });
  }
  weather.setActive(kind === 'storm');
}

const state = {
  health: 100,
  score: 0,
  missiles: 6,
  flares: 16,
  energy: 100,
  boosting: false,
  lock: 0,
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

const DRONE_COUNT = isSmall ? 5 : 8;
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

// ------------------------------------------------------------- enemy jets
const ENEMY_COUNT = 3;
const enemies = [];
const spawnV = new THREE.Vector3();
const spawnLook = new THREE.Vector3();

function resetEnemy(enemy, nearPlayer = false) {
  const base = nearPlayer ? jet.group.position : new THREE.Vector3(0, 0, 0);
  const a = Math.random() * Math.PI * 2;
  const r = 1900 + Math.random() * 1500;
  const x = base.x + Math.cos(a) * r;
  const z = base.z + Math.sin(a) * r;
  const g = terrainHeight(x, z);
  const y = Math.max(g + 320, base.y + (Math.random() - 0.5) * 600);
  enemy.obj.position.set(x, y, z);
  spawnV.set(base.x, base.y, base.z).sub(enemy.obj.position).normalize();
  enemy.dir.copy(spawnV);
  enemy.obj.lookAt(spawnLook.copy(enemy.obj.position).add(spawnV));
  enemy.health = 100;
  enemy.skill = Math.random();
  enemy.cd = 1 + Math.random() * 2;
  enemy.alive = true;
  enemy.obj.visible = true;
}

for (let i = 0; i < ENEMY_COUNT; i++) {
  const obj = makeEnemy();
  obj.userData.enemy = true;
  obj.visible = false;
  const e = {
    obj,
    dir: new THREE.Vector3(0, 0, -1),
    speed: 220,
    health: 100,
    alive: true,
    cd: 0,
    skill: Math.random(),
    phase: Math.random() * 10,
  };
  resetEnemy(e);
  obj.visible = false;
  scene.add(obj);
  enemies.push(e);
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

  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (!e.repeat) togglePause();
    return;
  }
  if (mode === 'menu' || mode === 'over') {
    if ((e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyR') && !e.repeat) startGame();
    return;
  }
  if (mode === 'brief' || mode === 'medal') {
    if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) cardGo();
    return;
  }
  if (e.code === 'KeyO' && !e.repeat) {
    if (mode === 'play' || mode === 'photo') { togglePhoto(); return; }
  }
  if (mode === 'photo') return;
  if (mode === 'paused') return;
  if (mode === 'play' && !e.repeat) {
    if (e.code === 'KeyV') game.toggleFlaps();
    else if (e.code === 'KeyG') game.launchFlares();
    else if (e.code === 'KeyM') setSound(!save.sound);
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
  energybar: document.getElementById('energybar'),
  energyWrap: document.getElementById('energywrap'),
  missionText: document.getElementById('missionText'),
  missionHint: document.getElementById('missionHint'),
  missionProg: document.getElementById('missionProg'),
  missionCount: document.getElementById('missionCount'),
  waypoint: document.getElementById('waypoint'),
  banner: document.getElementById('missionBanner'),
  bannerTitle: document.getElementById('bannerTitle'),
  bannerText: document.getElementById('bannerText'),
  warn: document.getElementById('warn'),
  finalScore: document.getElementById('finalScore'),
  finalMissions: document.getElementById('finalMissions'),
  touch: document.getElementById('touch'),
  startBtn: document.getElementById('startBtn'),
  freshBtn: document.getElementById('freshBtn'),
  bestLine: document.getElementById('bestLine'),
  lock: document.getElementById('lock'),
  radio: document.getElementById('radio'),
  radioText: document.getElementById('radioText'),
  radioWho: document.getElementById('radioWho'),
  flareBtnCnt: document.getElementById('flareBtnCnt'),
  pauseBtn: document.getElementById('pauseBtn'),
  pause: document.getElementById('pause'),
  resumeBtn: document.getElementById('resumeBtn'),
  quitBtn: document.getElementById('quitBtn'),
  soundBtn: document.getElementById('soundBtn'),
  qualityBtn: document.getElementById('qualityBtn'),
  photoBtn: document.getElementById('photoBtn'),
  photoBar: document.getElementById('photoBar'),
  photoSave: document.getElementById('photoSave'),
  photoExit: document.getElementById('photoExit'),
  flash: document.getElementById('flash'),
  card: document.getElementById('card'),
  cardKicker: document.getElementById('cardKicker'),
  cardTitle: document.getElementById('cardTitle'),
  cardHint: document.getElementById('cardHint'),
  cardRows: document.getElementById('cardRows'),
  cardBtn: document.getElementById('cardBtn'),
  freeBtn: document.getElementById('freeBtn'),
  freePauseBtn: document.getElementById('freePauseBtn'),
  pauseMissions: document.getElementById('pauseMissions'),
};

let cardAction = 'fly';

ui.startBtn.addEventListener('click', () => startGame(false));
ui.freshBtn.addEventListener('click', () => startGame(true));
document.getElementById('againBtn').addEventListener('click', () => startGame(false));
ui.cardBtn.addEventListener('click', cardGo);
ui.pauseBtn.addEventListener('click', () => togglePause());
ui.resumeBtn.addEventListener('click', () => togglePause());
ui.quitBtn.addEventListener('click', quitToMenu);
ui.soundBtn.addEventListener('click', () => setSound(!save.sound));
ui.qualityBtn.addEventListener('click', () => {
  save.low = !save.low;
  applyQuality();
  writeSave();
  paintSettings();
});
ui.freeBtn.addEventListener('click', startFreeFly);
ui.freePauseBtn.addEventListener('click', startFreeFly);
ui.photoBtn.addEventListener('click', () => togglePhoto());
ui.photoExit.addEventListener('click', () => togglePhoto(false));
ui.photoSave.addEventListener('click', () => { photoShot = true; });

function setSound(on) {
  save.sound = !!on;
  sound.setMuted(!save.sound);
  writeSave();
  paintSettings();
  if (mode === 'play') showWarn(save.sound ? 'SOUND ON' : 'SOUND OFF', 0.9);
}

function paintSettings() {
  ui.soundBtn.textContent = save.sound ? 'ON' : 'OFF';
  ui.soundBtn.classList.toggle('off', !save.sound);
  ui.qualityBtn.textContent = save.low ? 'LOW' : 'HIGH';
  ui.qualityBtn.classList.toggle('off', save.low);
}

// The start panel remembers the best score and the next mission to fly.
function updateBestLine() {
  const total = game ? game.mission.total : 6;
  const next = Math.min(total, (save.mission | 0) + 1);
  ui.bestLine.textContent = save.best ? `BEST SCORE ${save.best} · NEXT MISSION ${next}` : '';
  ui.startBtn.textContent = save.mission > 0 ? `CONTINUE · MISSION ${next}` : 'START FLIGHT';
  ui.freshBtn.classList.toggle('hidden', !(save.mission > 0));
}

const PLACES = { port: 'SOUTH HARBOUR', west: 'WEST CITY', airbase: 'AIRBASE', base: 'RADAR BASE', air: 'IN THE AIR', city: 'THE CITY' };

// The card before a mission: the goal, the place and what you win.
function showBrief() {
  const m = game.mission;
  const place = m.number === 1 ? 'OVER THE COAST' : (PLACES[m.where] || 'AHEAD');
  ui.cardKicker.textContent = `MISSION ${m.number} OF ${m.total}`;
  ui.cardTitle.textContent = m.text;
  ui.cardHint.textContent = m.hint;
  ui.cardRows.innerHTML =
    `<div><span>GOAL</span><b>${m.need} TARGETS</b></div>` +
    `<div><span>WHERE</span><b>${place}</b></div>` +
    `<div><span>REWARD</span><b>+${m.reward ?? 0} SCORE</b></div>` +
    `<div><span>WIN AMMO</span><b>+2 MSL · +6 FLR · +15 HULL</b></div>`;
  ui.cardBtn.textContent = 'TAKE OFF';
  cardAction = 'fly';
  ui.banner.classList.remove('show');
  bannerTimer = 0;
  lastMission = m.number;
  freeFly = false;
  ui.card.classList.remove('hidden');
  ui.touch.classList.add('hidden');
  mode = 'brief';
}

// The medal card after a mission: score, time and the new ammo.
function showMedal(info) {
  ui.cardKicker.textContent = info.last ? 'ALL MISSIONS DONE' : `MISSION ${info.number} COMPLETE`;
  ui.cardTitle.textContent = info.last ? 'YOU DID IT' : 'WELL DONE';
  ui.cardHint.textContent = info.text;
  const t = Math.round(info.time);
  const time = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  ui.cardRows.innerHTML =
    `<div><span>REWARD</span><b>+${info.reward} SCORE</b></div>` +
    `<div><span>TIME</span><b>${time}</b></div>` +
    `<div><span>MISSIONS DONE</span><b>${info.done} / ${info.total}</b></div>` +
    `<div><span>NEW AMMO</span><b>+2 MSL · +6 FLR · +15 HULL</b></div>`;
  ui.cardBtn.textContent = info.last ? 'FREE FLIGHT' : 'NEXT MISSION';
  cardAction = info.last ? 'finish' : 'next';
  save.mission = info.last ? 0 : info.number;
  save.best = Math.max(save.best, state.score);
  writeSave();
  ui.card.classList.remove('hidden');
  ui.touch.classList.add('hidden');
  mode = 'medal';
}

function cardGo() {
  ui.card.classList.add('hidden');
  if (cardAction === 'next') {
    game.nextMission();
    showBrief();
    return;
  }
  if (cardAction === 'finish') freeFly = true;
  mode = 'play';
  lastMission = game.mission.number;
  bannerTimer = 0;
  ui.banner.classList.remove('show');
  ui.touch.classList.toggle('hidden', !useTouchUI);
}

function togglePause(force) {
  if (mode === 'paused') {
    mode = 'play';
    ui.pause.classList.add('hidden');
    ui.touch.classList.toggle('hidden', !useTouchUI);
    return;
  }
  if (mode !== 'play' || force === false) return;
  mode = 'paused';
  paintPauseMissions();
  keys.clear();
  touchIn.pitch = 0;
  touchIn.roll = 0;
  touchIn.fire = false;
  touchIn.boost = false;
  ui.lock.classList.remove('on');
  ui.pause.classList.remove('hidden');
  ui.touch.classList.add('hidden');
  paintSettings();
}

// Every mission in the pause menu, with a mark on the one you fly now.
function paintPauseMissions() {
  if (!ui.pauseMissions || !game) return;
  const cur = freeFly ? -1 : game.mission.number;
  const done = game.mission.done;
  const nowLbl = document.getElementById('pauseMissionNow');
  if (nowLbl) nowLbl.textContent = freeFly ? 'FREE FLIGHT' : String(cur);
  ui.pauseMissions.innerHTML = game.missions.map((t, i) => {
    const n = i + 1;
    const cls = n === cur ? 'on' : (n <= done ? 'done' : '');
    return `<div class="mRow ${cls}"><b>${n}</b><span>${t}</span></div>`;
  }).join('');
}

// Free flight: no goal, all weapons, the whole map open.
function startFreeFly() {
  startGame(false);
  freeFly = true;
  ui.card.classList.add('hidden');
  ui.pause.classList.add('hidden');
  ui.hud.classList.remove('hidden');
  ui.touch.classList.toggle('hidden', !useTouchUI);
  ui.banner.classList.remove('show');
  mode = 'play';
  showWarn('FREE FLIGHT · NO GOAL', 2);
}

function quitToMenu() {
  mode = 'menu';
  ui.pause.classList.add('hidden');
  ui.card.classList.add('hidden');
  ui.hud.classList.add('hidden');
  ui.touch.classList.add('hidden');
  ui.over.classList.add('hidden');
  ui.start.classList.remove('hidden');
  keys.clear();
  resetJet();
  updateBestLine();
}

function startGame(fromStart = false) {
  if (fromStart) save.mission = 0;
  freeFly = false;
  mode = 'play';
  state.health = 100;
  state.score = 0;
  state.missiles = 6;
  state.flares = 16;
  state.energy = 100;
  state.boosting = false;
  state.flaps = false;
  state.cannonCd = 0;
  state.missileCd = 0;
  state.speed = 215;
  state.lock = 0;
  fx.shake = 0;
  fx.slow = 0;
  fx.slowScale = 1;
  fx.kick = 0;
  fx.gLoad = 0;
  fx.rudder = 0;
  fx.flap = 0;

  resetJet();

  for (const d of drones) resetDrone(d, true);
  for (const e of enemies) resetEnemy(e, true);
  for (const m of missiles) { m.alive = false; m.mesh.visible = false; }
  particles.clear();
  if (physics) physics.reset();
  hostiles.reset();
  cine = null;

  ui.start.classList.add('hidden');
  ui.over.classList.add('hidden');
  ui.hud.classList.remove('hidden');
  sound.start();
  sound.setMuted(!save.sound);
  paintSettings();
  lastMission = 0;
  bannerTimer = 0;
  if (game) {
    game.resetMissions();
    // pick up where the last visit stopped
    const start = Math.min(game.mission.total - 1, save.mission | 0);
    if (start > 0) game.setMission(start);
    showBrief();
  } else {
    ui.touch.classList.toggle('hidden', !useTouchUI);
    mode = 'play';
  }
}

function endGame() {
  mode = 'over';
  ui.finalScore.textContent = String(state.score);
  if (ui.finalMissions) ui.finalMissions.textContent = String(game ? game.mission.done : 0);
  ui.over.classList.remove('hidden');
  ui.hud.classList.add('hidden');
  ui.touch.classList.add('hidden');
  ui.lock.classList.remove('on');
  if (state.score > save.best) { save.best = state.score; writeSave(); }
  updateBestLine();
}

function showWarn(text, seconds = 1.2) {
  ui.warn.textContent = text;
  ui.warn.classList.add('on');
  warnTimer = seconds;
}

// ------------------------------------------------------------- simulation
const game = createGame({
  scene, jet, particles, drones, enemies, missiles, state, keys, touchIn, fx,
  city: world.city,
  cities: world.cities,
  city2: world.city2,
  harbor: world.harbor,
  debris: (pos, scale) => { if (physics) physics.burst(pos, scale); },
  getElapsed: () => elapsed,
  getMode: () => mode,
  showWarn: (text, seconds) => showWarn(text, seconds),
  endGame: () => endGame(),
  resetDrone: (d, near) => resetDrone(d, near),
  resetEnemy: (e, near) => resetEnemy(e, near),
  airbase: world.airbase,
  base: world.base,
  sound,
  hostiles,
  onCinematic: (pos, scale) => startCinematic(pos, scale),
  onMissionComplete: (info) => showMedal(info),
  radio: (text, who = 'CONTROL') => {
    if (mode !== 'play' && mode !== 'brief') return;
    if (ui.radioWho) ui.radioWho.textContent = who;
    ui.radioText.textContent = text;
    ui.radio.classList.add('on');
    radioTimer = 4;
    sound.radio();
  },
});

updateBestLine();
paintSettings();

// ------------------------------------------------------- photo mode + kill cam
const photo = { yaw: 0, pitch: 0.18, dist: 130 };
let photoShot = false;
let cine = null;

// A short cinematic for a big kill: the camera swings around the blast while
// the game runs in slow motion.
function startCinematic(pos, scale) {
  if (cine || mode !== 'play') return;
  cine = { pos: pos.clone(), t: 0, dur: 1.5 + Math.min(0.8, scale * 0.35) };
}

function togglePhoto(force) {
  const want = force === undefined ? mode !== 'photo' : force;
  if (!want) {
    if (mode !== 'photo') return;
    mode = 'play';
    ui.photoBar.classList.add('hidden');
    ui.hud.classList.remove('hidden');
    ui.touch.classList.toggle('hidden', !useTouchUI);
    keys.clear();
    return;
  }
  if (mode !== 'play') return;
  mode = 'photo';
  keys.clear();
  const off = camera.position.clone().sub(jet.group.position);
  photo.dist = Math.max(34, Math.min(420, off.length()));
  photo.yaw = Math.atan2(off.x, off.z);
  photo.pitch = Math.asin(Math.max(-1, Math.min(1, off.y / Math.max(1, off.length()))));
  ui.hud.classList.add('hidden');
  ui.touch.classList.add('hidden');
  ui.pause.classList.add('hidden');
  ui.photoBar.classList.remove('hidden');
}

const photoPos = new THREE.Vector3();
function updatePhotoCamera(dt) {
  const spin = ((keys.has('ArrowLeft') || keys.has('KeyA')) ? 1 : 0) - ((keys.has('ArrowRight') || keys.has('KeyD')) ? 1 : 0);
  const lift = ((keys.has('ArrowUp') || keys.has('KeyW')) ? 1 : 0) - ((keys.has('ArrowDown') || keys.has('KeyS')) ? 1 : 0);
  photo.yaw += (spin * 1.1 + 0.1) * dt;
  photo.pitch = Math.max(-0.5, Math.min(1.15, photo.pitch + lift * 0.7 * dt));
  photoPos.set(
    Math.cos(photo.pitch) * Math.sin(photo.yaw),
    Math.sin(photo.pitch),
    Math.cos(photo.pitch) * Math.cos(photo.yaw)
  ).multiplyScalar(photo.dist).add(jet.group.position);
  camera.position.lerp(photoPos, 1 - Math.exp(-dt * 6));
  camera.up.set(0, 1, 0);
  camera.lookAt(jet.group.position);
  camera.fov += (46 - camera.fov) * (1 - Math.exp(-dt * 4));
  camera.updateProjectionMatrix();
}

// ------------------------------------------------------------------ camera
const camGoal = new THREE.Vector3();
const camLook = new THREE.Vector3();
const kickDir = new THREE.Vector3();

function updateCamera(dt) {
  if (cine) {
    cine.t += dt;
    const k = Math.min(1, cine.t / cine.dur);
    const a = cine.t * 1.6;
    const r = 210 - k * 90;
    camera.position.set(
      cine.pos.x + Math.cos(a) * r,
      cine.pos.y + 55 + k * 40,
      cine.pos.z + Math.sin(a) * r
    );
    camera.up.set(0, 1, 0);
    camera.lookAt(cine.pos);
    camera.fov += (56 - camera.fov) * (1 - Math.exp(-dt * 6));
    camera.updateProjectionMatrix();
    if (k >= 1) cine = null;
    return;
  }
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
  if (bannerTimer > 0) {
    bannerTimer -= dt;
    if (bannerTimer <= 0) ui.banner.classList.remove('show');
  }
  if (radioTimer > 0) {
    radioTimer -= dt;
    if (radioTimer <= 0) ui.radio.classList.remove('on');
  }
  // an enemy has a firing solution: the lock light blinks and beeps once
  if (state.lock > 0) {
    state.lock = Math.max(0, state.lock - dt);
    if (!ui.lock.classList.contains('on')) {
      ui.lock.classList.add('on');
      sound.lock();
    }
  } else if (ui.lock.classList.contains('on')) {
    ui.lock.classList.remove('on');
  }
  if (hudTick < 0.08) return;
  hudTick = 0;

  ui.spd.textContent = String(Math.round(state.speed * 3.6));
  ui.mach.textContent = (state.speed / 340).toFixed(2);
  ui.alt.textContent = String(Math.round(jet.group.position.y));
  ui.score.textContent = String(state.score);
  ui.msl.textContent = String(state.missiles);
  if (ui.flares) ui.flares.textContent = String(state.flares);
  if (ui.flareBtnCnt) ui.flareBtnCnt.textContent = String(state.flares);
  if (ui.flapl) ui.flapl.classList.toggle('on', state.flaps);

  const h = Math.max(0, state.health);
  ui.hullbar.style.width = `${h}%`;
  ui.hullWrap.classList.toggle('low', h < 40);

  const e = Math.max(0, state.energy);
  ui.energybar.style.width = `${e}%`;
  ui.energyWrap.classList.toggle('low', e < 25);

  // mission line and a distance to the goal
  const m = game.mission;
  if (freeFly) {
    ui.missionText.textContent = 'FREE FLIGHT';
    ui.missionHint.textContent = 'No goal. Fly anywhere and shoot what you like.';
    ui.missionCount.textContent = `MISSION ${m.number} / ${m.total} · ${m.done} DONE`;
    ui.missionProg.style.width = '0%';
    ui.waypoint.textContent = 'OPEN MAP · NO TARGET';
    goalMark.visible = false;
  } else {
    ui.missionText.textContent = m.text;
    ui.missionHint.textContent = m.hint;
    ui.missionCount.textContent = `MISSION ${m.number} / ${m.total} · ${m.done} DONE`;
    ui.missionProg.style.width = `${(m.progress / m.need) * 100}%`;
    const goal = game.objectivePos();
    if (goal) {
      const d = goal.distanceTo(jet.group.position);
      ui.waypoint.textContent = d > 1000
        ? `TARGET ${(d / 1000).toFixed(1)} KM`
        : `TARGET ${Math.round(d)} M`;
      goalMark.visible = true;
      goalMark.position.copy(goal);
      const s = 90 + 40 * Math.sin(elapsed * 3) + Math.min(260, d * 0.05);
      goalMark.scale.setScalar(s);
    } else {
      goalMark.visible = false;
    }
    if (m.number !== lastMission) {
      lastMission = m.number;
      showBanner(`MISSION ${m.number} OF ${m.total}`, m.text, m.hint);
    }
  }
}

// Big centre banner when a new mission starts.
function showBanner(title, text, hint) {
  ui.bannerTitle.textContent = title;
  ui.bannerText.textContent = `${text}\n${hint}`;
  ui.banner.classList.add('show');
  bannerTimer = 4.2;
  if (mode === 'play') sound.warn();
}

// --------------------------------------------------------------- main loop
const clock = new THREE.Clock();
let frame = 0;
const sunScreen = new THREE.Vector2();
const sunProjected = new THREE.Vector3();
const tmpE = new THREE.Euler(0, 0, 0, 'XYZ');
const tmpQ = new THREE.Quaternion();
const fwd = new THREE.Vector3();

const smokeV = new THREE.Vector3();
const smokeMove = new THREE.Vector3();
function smokeAt(x, top, z, w, d, h) {
  if (Math.random() < 0.6) {
    smokeV.set(x + (Math.random() - 0.5) * w, top + Math.random() * 18, z + (Math.random() - 0.5) * d);
    smokeMove.set((Math.random() - 0.5) * 8, 13 + Math.random() * 12, (Math.random() - 0.5) * 8);
    particles.spawn(smokeV, smokeMove, {
      color: 0x3d3d3d, life: 2.4, size: 10, drag: 0.15, grow: 4.5, wind: true,
    });
  }
  if (Math.random() < 0.45) {
    smokeV.set(x + (Math.random() - 0.5) * w, top - h + Math.min(h, 80) * Math.random(), z + (Math.random() - 0.5) * d);
    smokeMove.set(0, 20, 0);
    particles.spawn(smokeV, smokeMove, { color: 0xff9b3d, life: 0.55, size: 5, drag: 0.5, grow: 1.6 });
  }
}

// Smoke and fire climb out of the blocks and the port targets that burned.
function cityFx() {
  for (const c of world.cities) {
    for (const b of c.burns) smokeAt(b.x, c.y - 8 + b.h, b.z, b.w, b.d, b.h);
  }
  for (const b of world.harbor.burns) smokeAt(b.x, b.y, b.z, b.w, b.d, b.h);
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
  } else if (mode === 'photo') {
    updatePhotoCamera(rawDt);
  } else if (mode === 'over') {
    // over: the camera holds still, the explosion plays out
    jet.group.position.y -= 40 * dt;
  }
  // brief, medal and paused freeze the jet, but the world keeps moving

  sound.engine(fx.throttle, state.speed);

  // Photo mode freezes the world: the picture stands still and the frame costs
  // less than a normal one, which matters on a phone.
  if (mode !== 'photo') {
    if (mode !== 'over') game.emitExhaust(dt);

    game.updateDrones(dt);
    if (mode === 'play') {
      game.updateEnemies(dt);
      if (!freeFly) game.updateMissions();
      hostiles.update(dt, {
        jetPos: jet.group.position,
        particles,
        sound,
        damage: (amount, text) => game.damagePlayer(amount, text),
      });
    } else {
      hostiles.cull(jet.group.position);
    }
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
  }

  // daylight, night raid or storm run, chosen by the current mission
  const mm = game.mission;
  applyEnv(mode === 'menu' ? 'day' : (mm.night ? 'night' : mm.storm ? 'storm' : 'day'));
  // world.update resets the fog base each frame, so add the palette offset back
  scene.fog.density += ENV[envKind].fogD - 0.000032;
  const strike = weather.update(rawDt, camera, () => sound.thunder());
  if (strike > 0.001) {
    ui.flash.style.opacity = String(Math.min(0.55, strike * 0.5));
    hemi.intensity = ENV[envKind].hemi + strike * 1.6;
  } else if (ui.flash.style.opacity !== '0') {
    ui.flash.style.opacity = '0';
    hemi.intensity = ENV[envKind].hemi;
  }

  if (sunLight.castShadow && mode !== 'menu') {
    sunLight.target.position.copy(jet.group.position);
    sunLight.position.copy(jet.group.position).addScaledVector(SUN_DIR, 4000);
  }
  if (reflectRT && (frame++ % 4 === 0)) renderReflection();

  // Only draw the places that are close enough to see. Each one costs draw
  // calls every frame, and a phone cannot afford all of them at once.
  const jx = jet.group.position.x, jz = jet.group.position.z;
  world.harbor.group.visible = Math.hypot(jx - world.harbor.x, jz - world.harbor.z) < 17000;
  world.airbase.group.visible = Math.hypot(jx - world.airbase.x, jz - world.airbase.z) < 17000;
  world.base.group.visible = Math.hypot(jx - world.base.x, jz - world.base.z) < 17000;
  for (const c of world.cities) {
    c.group.visible = Math.hypot(jx - c.x, jz - c.z) < 18000;
  }
  res.tick(rawDt);

  // sun on screen, for the god rays
  sunProjected.copy(SUN_DIR).multiplyScalar(20000).add(camera.position).project(camera);
  sunScreen.set(sunProjected.x * 0.5 + 0.5, sunProjected.y * 0.5 + 0.5);
  const sunVisible = sunProjected.z < 1 && Math.abs(sunProjected.x) < 1.6 && Math.abs(sunProjected.y) < 1.6;

  post.render(sunScreen, sunVisible, elapsed, state.speed);

  // Photo mode: grab the frame in this same tick, before the browser clears it.
  if (photoShot) {
    photoShot = false;
    try {
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `skyforge-${Date.now()}.png`;
      a.click();
    } catch (err) {
      if (mode === 'photo') showWarn('IMAGE NOT SAVED', 1.6);
    }
  }
}

addEventListener('resize', () => res.onResize());

tick();

// expose for quick console checks
window.__skyforge = {
  scene, camera, renderer, state, jet, game, world, enemies, drones,
  weather, hostiles, applyEnv, togglePhoto, post,
  get physics() { return physics; },
  get mode() { return mode; },
  get freeFly() { return freeFly; },
  get cinematic() { return !!cine; },
};
