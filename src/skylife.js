// SKYFORGE sky life layer: sunset light for missions 5 and 6, birds over the
// coast and wingtip vapour trails on hard turns. Runs as its own small layer
// on top of the game, so no big game file changes.
import * as THREE from 'three';

const st = {
  built: false, low: false, active: false, t: 0, flocks: [], sun: null, hemi: null,
  skyU: null, cloudU: null, oceanU: null, sunMats: [], cityMats: [],
  bloom: null, grade: null, fogPass: null, wrap: false,
  dir: new THREE.Vector3(-0.66, 0.088, -0.75).normalize(),
};

// Sunset colours: low orange sun, pink horizon, deep blue zenith, warm haze.
const SS = {
  sun: 2.35, sunC: 0xff8f4a, hemi: 0.6, hemiC: 0xffb48f, hemiG: 0x40302c, expo: 1.09,
  zen: 0x1d2f6b, hor: 0xff9a5e, sunT: 0xff7a30, atmo: 1.25,
  cLit: 0xffb07a, cShad: 0x584a72, cSun: 0xff9a52, cDens: 1.0,
  seaSun: 0xffb066, seaSky: 0x2c3a70, seaHor: 0xff9a60, seaDeep: 0x150f26, seaShal: 0x6a5560,
  fog: 0xe8a47c, fogSun: 0xffb070, fogC: 0xe8a47c,
  win: 1.1, bloom: 0.68, bloomLow: 0.46, th: 0.84, thLow: 1.05, sat: 1.3, satLow: 1.2,
};

const SUNSET_MISSIONS = { 5: true, 6: true };

// ------------------------------------------------------------------ sunset
function applySunset(sf) {
  const p = SS;
  const jetPos = sf.jet && sf.jet.group ? sf.jet.group.position : null;
  const d = st.dir;
  if (st.sun && jetPos) {
    st.sun.color.setHex(p.sunC);
    st.sun.intensity = p.sun;
    st.sun.position.copy(jetPos).addScaledVector(d, 4000);
    if (st.sun.target) {
      st.sun.target.position.copy(jetPos);
      if (st.sun.target.updateMatrixWorld) st.sun.target.updateMatrixWorld();
    }
  }
  if (st.hemi) {
    st.hemi.color.setHex(p.hemiC);
    st.hemi.groundColor.setHex(p.hemiG);
    st.hemi.intensity = p.hemi;
  }
  sf.renderer.toneMappingExposure = p.expo;
  if (st.skyU) {
    if (st.skyU.uSunDir) st.skyU.uSunDir.value.copy(d);
    st.skyU.uZenith.value.setHex(p.zen);
    st.skyU.uHorizon.value.setHex(p.hor);
    st.skyU.uSunColor.value.setHex(p.sunT);
    if (st.skyU.uAtmo) st.skyU.uAtmo.value = p.atmo;
  }
  if (st.cloudU) {
    if (st.cloudU.uLit) st.cloudU.uLit.value.setHex(p.cLit);
    if (st.cloudU.uShadow) st.cloudU.uShadow.value.setHex(p.cShad);
    if (st.cloudU.uSunColor) st.cloudU.uSunColor.value.setHex(p.cSun);
    if (st.cloudU.uDens) st.cloudU.uDens.value = p.cDens;
  }
  for (const m of st.sunMats) {
    const u = m.uniforms;
    if (u.uSunDir) u.uSunDir.value.copy(d);
  }
  if (st.oceanU) {
    const u = st.oceanU;
    if (u.uSunColor) u.uSunColor.value.setHex(p.seaSun);
    if (u.uSkyColor) u.uSkyColor.value.setHex(p.seaSky);
    if (u.uHorizon) u.uHorizon.value.setHex(p.seaHor);
    if (u.uDeep) u.uDeep.value.setHex(p.seaDeep);
    if (u.uShallow) u.uShallow.value.setHex(p.seaShal);
  }
  if (sf.scene.fog) sf.scene.fog.color.setHex(p.fogC);
  if (st.bloom) {
    st.bloom.strength = st.low ? p.bloomLow : p.bloom;
    st.bloom.threshold = st.low ? p.thLow : p.th;
  }
  if (st.grade) st.grade.uniforms.uSat.value = st.low ? p.satLow : p.sat;
  if (st.fogPass) {
    st.fogPass.uniforms.uFogColor.value.setHex(p.fog);
    st.fogPass.uniforms.uSunColor.value.setHex(p.fogSun);
  }
  // windows begin to glow warm as the light drops
  for (const m of st.cityMats) {
    m.emissive.setHex(0xffa35a);
    m.emissiveIntensity = p.win;
  }
}

function wantSunset(sf) {
  try {
    if (sf.mode === 'menu' || sf.mode === 'over') return false;
    const m = sf.game && sf.game.mission;
    return !!(m && SUNSET_MISSIONS[m.number]);
  } catch (e) { return false; }
}

// ------------------------------------------------------------------- birds
function birdTexture() {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 32;
  const g = cv.getContext('2d');
  g.strokeStyle = 'rgba(20,24,30,0.95)';
  g.lineCap = 'round';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(32, 18); g.quadraticCurveTo(20, 4, 3, 12);
  g.moveTo(32, 18); g.quadraticCurveTo(44, 4, 61, 12);
  g.stroke();
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(32, 17); g.lineTo(32, 25);
  g.stroke();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function addFlock(scene, tex, cx, cy, cz, radius, speed, count) {
  const mat = new THREE.SpriteMaterial({
    map: tex, color: 0xffffff, transparent: true, depthWrite: false, opacity: 0.9, fog: true,
  });
  const birds = [];
  for (let i = 0; i < count; i++) {
    const s = new THREE.Sprite(mat);
    s.center.set(0.5, 0.5);
    const base = 10 + Math.random() * 7;
    s.scale.set(base, base * 0.62, 1);
    scene.add(s);
    birds.push({
      s, base,
      a: (i / count) * Math.PI * 2 + Math.random() * 0.5,
      r: radius * (0.55 + Math.random() * 0.75),
      dy: (Math.random() - 0.5) * 70,
      bob: Math.random() * 6.28,
      flap: 7 + Math.random() * 4,
      drift: (Math.random() - 0.5) * 0.06,
    });
  }
  return { cx, cy, cz, radius, speed, birds };
}

function buildBirds(sf) {
  const tex = birdTexture();
  const n = st.low ? 5 : 9;
  const fl = [
    // over the coast near the start, and two more along the shore and port
    addFlock(sf.scene, tex, 4900, 330, -300, 520, 0.16, n),
    addFlock(sf.scene, tex, -2600, 250, -6800, 640, -0.12, n),
    addFlock(sf.scene, tex, 1600, 300, 5200, 560, 0.14, n),
  ];
  st.flocks = fl;
}

function tickBirds(sf, dt) {
  const t = st.t;
  const jp = sf.jet && sf.jet.group ? sf.jet.group.position : null;
  for (const f of st.flocks) {
    const near = !jp || Math.hypot(jp.x - f.cx, jp.z - f.cz) < 11000;
    for (const b of f.birds) {
      b.s.visible = near;
      if (!near) continue;
      b.a += (f.speed + b.drift) * dt;
      const x = f.cx + Math.cos(b.a) * b.r;
      const z = f.cz + Math.sin(b.a) * b.r;
      const y = f.cy + b.dy + Math.sin(t * 0.7 + b.bob) * 9;
      b.s.position.set(x, y, z);
      const beat = Math.abs(Math.sin(t * b.flap + b.bob));
      b.s.scale.set(b.base * (0.38 + 0.62 * beat), b.base * 0.62, 1);
    }
  }
}

// ------------------------------------------------------------ vapour trail
const TRAIL_N = 24;

function trailMat() {
  return new THREE.ShaderMaterial({
    uniforms: { uI: { value: 0 }, uColor: { value: new THREE.Color(0xf4f8ff) } },
    vertexShader: `
      attribute float aA;
      varying float vA;
      varying float vU;
      void main() {
        vA = aA; vU = uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uI;
      uniform vec3 uColor;
      varying float vA;
      varying float vU;
      void main() {
        float edge = 1.0 - abs(vU * 2.0 - 1.0);
        edge = pow(clamp(edge, 0.0, 1.0), 1.6);
        float a = (1.0 - vA) * (1.0 - vA) * edge * uI;
        gl_FragColor = vec4(uColor, a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function makeTrail(scene) {
  const n = TRAIL_N;
  const pos = new Float32Array(n * 2 * 3);
  const age = new Float32Array(n * 2);
  const uv = new Float32Array(n * 2 * 2);
  const idx = [];
  for (let i = 0; i < n; i++) {
    age[i * 2] = age[i * 2 + 1] = i / (n - 1);
    uv[i * 2 * 2] = 0; uv[i * 2 * 2 + 1] = 0;
    uv[i * 2 * 2 + 2] = 1; uv[i * 2 * 2 + 3] = 1;
    if (i < n - 1) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aA', new THREE.BufferAttribute(age, 1));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mat = trailMat();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 5;
  scene.add(mesh);
  const pts = [];
  for (let i = 0; i < n; i++) pts.push(new THREE.Vector3());
  return { mesh, geo, mat, pts, live: 0, inited: false };
}

const tipA = new THREE.Vector3();
const tipB = new THREE.Vector3();
const tanV = new THREE.Vector3();
const sideV = new THREE.Vector3();
const camV = new THREE.Vector3();
const localA = new THREE.Vector3(-5.4, -0.15, 0.4);
const localB = new THREE.Vector3(5.4, -0.15, 0.4);
const rightV = new THREE.Vector3();

function pushTrail(sf, tr, tip, cam) {
  const pts = tr.pts;
  if (!tr.inited) {
    for (let i = 0; i < pts.length; i++) pts[i].copy(tip);
    tr.inited = true;
  } else {
    for (let i = pts.length - 1; i > 0; i--) pts[i].copy(pts[i - 1]);
    pts[0].copy(tip);
  }
  const arr = tr.geo.attributes.position.array;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[Math.min(pts.length - 1, i + 1)];
    const r = pts[Math.max(0, i - 1)];
    tanV.copy(r).sub(q);
    if (tanV.lengthSq() < 1e-6) tanV.set(0, 0, -1);
    tanV.normalize();
    camV.copy(cam.position).sub(p).normalize();
    sideV.crossVectors(tanV, camV);
    if (sideV.lengthSq() < 1e-6) sideV.set(1, 0, 0);
    sideV.normalize();
    const w = 0.9 + 2.6 * (i / (pts.length - 1));
    const k = i * 6;
    arr[k] = p.x + sideV.x * w; arr[k + 1] = p.y + sideV.y * w; arr[k + 2] = p.z + sideV.z * w;
    arr[k + 3] = p.x - sideV.x * w; arr[k + 4] = p.y - sideV.y * w; arr[k + 5] = p.z - sideV.z * w;
  }
  tr.geo.attributes.position.needsUpdate = true;
}

function makeVapour(sf) {
  st.trails = [makeTrail(sf.scene), makeTrail(sf.scene)];
  st.vI = 0;
}

function tickVapour(sf, dt) {
  if (!st.trails || !sf.jet || !sf.jet.group) return;
  const group = sf.jet.group;
  const cam = sf.camera;
  const jetV = sf.jet.vaporMaterial && sf.jet.vaporMaterial.uniforms;
  const g = jetV && jetV.uIntensity ? Math.min(1, jetV.uIntensity.value) : 0;
  rightV.set(1, 0, 0).applyQuaternion(group.quaternion);
  const bank = Math.abs(Math.asin(Math.max(-1, Math.min(1, rightV.y))));
  const spd = (sf.state && sf.state.speed) || 0;
  let want = Math.max(0, (bank - 0.16) / 0.42);
  want = Math.min(1, want + g * 0.45);
  if (spd > 255) want = Math.max(want, Math.min(0.55, (spd - 255) / 160));
  if (sf.mode !== 'play' && sf.mode !== 'paused') want = 0;
  st.vI += (want - st.vI) * Math.min(1, dt * (want > st.vI ? 9 : 5));
  const on = st.vI > 0.08;
  const tips = [tipA.copy(localA), tipB.copy(localB)];
  for (let i = 0; i < 2; i++) {
    const tr = st.trails[i];
    tr.mesh.visible = on;
    tr.mat.uniforms.uI.value = st.vI * 0.78;
    if (!on) { tr.inited = false; continue; }
    tips[i].applyMatrix4(group.matrixWorld);
    pushTrail(sf, tr, tips[i], cam);
  }
}

// -------------------------------------------------------------------- boot
function build(sf) {
  st.low = Math.min(window.innerWidth, window.innerHeight) < 820 ||
    matchMedia('(pointer: coarse)').matches;
  sf.scene.traverse((o) => {
    if (o.isDirectionalLight && !st.sun) st.sun = o;
    if (o.isHemisphereLight && !st.hemi) st.hemi = o;
    const m = o.material;
    if (!m) return;
    if (m.uniforms && m.uniforms.uSunDir) st.sunMats.push(m);
    if (m.uniforms && m.uniforms.uZenith) st.skyU = m.uniforms;
    if (m.uniforms && m.uniforms.uLit && m.uniforms.uShadow) st.cloudU = m.uniforms;
  });
  st.oceanU = sf.world.ocean && sf.world.ocean.material ? sf.world.ocean.material.uniforms : null;
  for (const m of sf.world.cities || []) {
    m.group.traverse((o) => {
      if (o.material && o.material.emissiveMap && !st.cityMats.includes(o.material)) st.cityMats.push(o.material);
    });
  }
  const passes = sf.post && sf.post.composer && sf.post.composer.passes;
  if (passes) {
    for (const p of passes) {
      if (!p) continue;
      if (!st.bloom && typeof p.strength === 'number' && typeof p.threshold === 'number') st.bloom = p;
      if (!p.uniforms) continue;
      if (!st.grade && p.uniforms.uSat && p.uniforms.uVignette) st.grade = p;
      if (!st.fogPass && p.uniforms.uFogColor && p.uniforms.uSunColor) st.fogPass = p;
    }
  }
  try { buildBirds(sf); } catch (e) { st.flocks = []; }
  try { makeVapour(sf); } catch (e) { st.trails = null; }

  // Win over the moving sun and every palette: set the sunset right before
  // each draw of the main scene.
  if (!st.wrap) {
    st.wrap = true;
    const r = sf.renderer;
    const draw = r.render.bind(r);
    r.render = function (scene, cam) {
      if (st.active && scene === sf.scene) {
        try { applySunset(sf); } catch (e) { /* never stop a draw */ }
      }
      return draw(scene, cam);
    };
  }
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
    if (!sf.world || !sf.world.ocean || !sf.scene || !sf.renderer || !sf.post || !sf.post.composer) return;
    if (!window.__worldfx || !window.__worldfx.built) return;
    try { build(sf); } catch (e) { st.built = true; console.warn('[skyforge] sky life failed', e); }
    return;
  }
  const dt = lastT ? Math.min(0.06, (now - lastT) / 1000) : 0.016;
  lastT = now;
  st.t += dt;
  const want = wantSunset(sf);
  if (want !== st.active) {
    st.active = want;
    if (!want && window.__worldfx) window.__worldfx.env = '';
  }
  try { if (st.active) applySunset(sf); } catch (e) { /* keep going */ }
  try { tickBirds(sf, dt); } catch (e) { /* keep going */ }
  try { tickVapour(sf, dt); } catch (e) { /* keep going */ }
}

requestAnimationFrame(frame);
window.__skylife = st;
