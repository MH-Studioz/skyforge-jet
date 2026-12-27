import * as THREE from 'three';
import {
  SUN_DIR, CITY, CITY2, HARBOR, AIRBASE, BASE, STORM,
  sstep, rng, terrainHeight,
  createSky, createOcean, createTerrain, createFoliage,
} from './world.js?v=26';
import { createCity } from './world-city.js?v=26';

// ---------------------------------------------------------------- harbour
// A container terminal on the coast. Local space: +X across the quay,
// +Z points out to sea. The whole group turns to face the water.
function createHarbor() {
  const rand = rng(77);
  const group = new THREE.Group();
  group.position.set(HARBOR.x, 0, HARBOR.z);
  group.rotation.y = HARBOR.yaw;

  const cos = Math.cos(HARBOR.yaw), sin = Math.sin(HARBOR.yaw);
  const toWorld = (lx, lz) => ({
    x: HARBOR.x + lx * cos + lz * sin,
    z: HARBOR.z - lx * sin + lz * cos,
  });

  const concrete = new THREE.MeshStandardMaterial({ color: 0x51544f, roughness: 0.95, metalness: 0.03 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3c4240, roughness: 0.86, metalness: 0.1 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb8652a, roughness: 0.52, metalness: 0.62 });
  const rust = new THREE.MeshStandardMaterial({ color: 0x4a5259, roughness: 0.8, metalness: 0.35 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x8a929a, roughness: 0.7, metalness: 0.35 });

  function box(w, h, d, mat, x, y, z, ry = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    group.add(m);
    return m;
  }

  const DECK = HARBOR.y;

  // apron, quay wall and the three piers that reach into the water
  box(980, 10, 700, concrete, 0, DECK - 5, 0);
  box(14, 40, 700, dark, 486, DECK - 20, 0);
  for (const lz of [-240, 0, 240]) {
    box(270, 7, 40, concrete, 620, DECK - 3, lz);
    for (const lx of [520, 620, 720]) {
      for (const side of [-1, 1]) {
        const pile = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 46, 8), rust);
        pile.position.set(lx, DECK - 26, lz + side * 15);
        group.add(pile);
      }
    }
  }

  // warehouses
  const sheds = [];
  for (const lx of [-340, -140]) {
    for (const lz of [-250, -80, 90, 260]) {
      box(180, 38, 120, rust, lx, DECK + 19, lz);
      box(186, 4, 126, roofMat, lx, DECK + 39, lz);
      sheds.push({ lx, lz });
    }
  }

  // fuel tanks, the best thing to hit
  const tanks = [];
  for (let i = 0; i < 3; i++) {
    const lx = 250 + i * 62, lz = 310;
    const t = new THREE.Mesh(new THREE.CylinderGeometry(26, 26, 42, 16), new THREE.MeshStandardMaterial({
      color: 0xd8d4c4, roughness: 0.6, metalness: 0.3,
    }));
    t.position.set(lx, DECK + 21, lz);
    group.add(t);
    const w = toWorld(lx, lz);
    tanks.push({ mesh: t, lx, lz, x: w.x, z: w.z, y: DECK + 42, alive: true });
  }

  // gantry cranes along the quay
  const cranes = [];
  for (const lz of [-260, -40, 180, 300]) {
    const c = new THREE.Group();
    c.position.set(430, DECK, lz);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(12, 96, 12), steel);
      leg.position.set(0, 48, side * 26);
      c.add(leg);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(22, 14, 80), steel);
    beam.position.set(0, 100, 0);
    c.add(beam);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(150, 10, 16), steel);
    boom.position.set(62, 104, 0);
    c.add(boom);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(20, 18, 18), roofMat);
    cabin.position.set(-10, 84, 0);
    c.add(cabin);
    group.add(c);
    const w = toWorld(430, lz);
    cranes.push({ group: c, lz, x: w.x, z: w.z, y: DECK + 96, alive: true });
  }

  // container yard: rows of coloured boxes, up to four high
  const PALETTE = [0xb24a3a, 0x2f6a9c, 0x3f7a54, 0xc08a32, 0x7a4a86, 0x9aa3a8];
  const binfo = [];
  for (let col = 0; col < 12; col++) {
    for (let row = 0; row < 10; row++) {
      const lx = -20 + col * 34;
      const lz = -330 + row * 62;
      if (sheds.some((s) => Math.abs(lx - s.lx) < 110 && Math.abs(lz - s.lz) < 80)) continue;
      const stack = 1 + Math.floor(rand() * 4);
      for (let s = 0; s < stack; s++) {
        binfo.push({ lx, lz, sy: s, color: PALETTE[Math.floor(rand() * PALETTE.length)] });
      }
    }
  }
  const cGeo = new THREE.BoxGeometry(30, 9.4, 12);
  const cMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.35 });
  const cMesh = new THREE.InstancedMesh(cGeo, cMat, binfo.length);
  cMesh.frustumCulled = false;
  const cm = new THREE.Matrix4();
  const cq = new THREE.Quaternion();
  const cp = new THREE.Vector3();
  const cs = new THREE.Vector3(1, 1, 1);
  const cCol = new THREE.Color();
  const containers = [];
  binfo.forEach((b, i) => {
    cp.set(b.lx, DECK + 4.7 + b.sy * 9.4, b.lz);
    cm.compose(cp, cq, cs);
    cMesh.setMatrixAt(i, cm);
    cMesh.setColorAt(i, cCol.setHex(b.color));
    const w = toWorld(b.lx, b.lz);
    containers.push({
      index: i, mesh: cMesh, x: w.x, z: w.z, y: DECK + 9 + b.sy * 9.4,
      lx: b.lx, lz: b.lz, sy: b.sy, dead: false,
    });
  });
  cMesh.instanceMatrix.needsUpdate = true;
  if (cMesh.instanceColor) cMesh.instanceColor.needsUpdate = true;
  group.add(cMesh);

  // two cargo ships moored at the piers
  const ships = [];
  for (const lz of [-320, 320]) {
    const s = new THREE.Group();
    s.position.set(650, 0, lz);
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x2b3238, roughness: 0.7, metalness: 0.4 });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(340, 26, 74), hullMat);
    hull.position.y = 3;
    s.add(hull);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(37, 60, 4), hullMat);
    bow.rotation.x = Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.scale.set(1, 1, 0.5);
    bow.position.set(200, 3, 0);
    s.add(bow);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(50, 52, 56), roofMat);
    bridge.position.set(-120, 42, 0);
    s.add(bridge);
    for (let i = 0; i < 5; i++) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(26, 9, 12), new THREE.MeshStandardMaterial({
        color: PALETTE[i % PALETTE.length], roughness: 0.75, metalness: 0.3,
      }));
      crate.position.set(-40 + i * 32, 21, 0);
      s.add(crate);
    }
    group.add(s);
    const w = toWorld(650, lz);
    ships.push({ group: s, x: w.x, z: w.z, y: 60, alive: true, mat: hullMat });
  }

  // ------------------------------------------------------------ damage
  const burns = [];
  let kills = 0;

  function killContainer(c) {
    c.dead = true;
    cp.set(c.lx, DECK + 3 + c.sy * 9.4, c.lz);
    cs.set(1, 0.3, 1);
    cm.compose(cp, cq, cs);
    c.mesh.setMatrixAt(c.index, cm);
    c.mesh.instanceMatrix.needsUpdate = true;
    c.mesh.setColorAt(c.index, cCol.setRGB(0.16, 0.14, 0.13));
    if (c.mesh.instanceColor) c.mesh.instanceColor.needsUpdate = true;
    kills++;
    if (!burns.includes(c)) {
      burns.push({ x: c.x, y: c.y, z: c.z, w: 26, d: 12, h: 40 });
    }
  }

  function damageAt(point, radius, power) {
    const out = [];
    const near = (x, z, y, r) => {
      const dx = x - point.x, dz = z - point.z, dy = y - point.y;
      return Math.hypot(dx, dy, dz) < r;
    };

    for (const c of containers) {
      if (c.dead) continue;
      const reach = 20 + radius * 0.3;
      if (near(c.x, c.z, c.y, reach)) {
        killContainer(c);
        out.push({ x: c.x, y: c.y, z: c.z, size: 10, collapse: true });
      }
    }

    for (const c of cranes) {
      if (!c.alive || !near(c.x, c.z, c.y, radius * 0.7)) continue;
      c.alive = false;
      c.group.visible = false;
      kills++;
      burns.push({ x: c.x, y: c.y, z: c.z, w: 40, d: 40, h: 90 });
      out.push({ x: c.x, y: c.y, z: c.z, size: 26, collapse: true });
    }

    for (const t of tanks) {
      if (!t.alive || !near(t.x, t.z, t.y, radius * 0.8)) continue;
      t.alive = false;
      t.mesh.visible = false;
      kills++;
      burns.push({ x: t.x, y: t.y, z: t.z, w: 50, d: 50, h: 60 });
      out.push({ x: t.x, y: t.y, z: t.z, size: 30, collapse: true });
    }

    for (const s of ships) {
      if (!s.alive || !near(s.x, s.z, 20, radius * 1.1)) continue;
      s.alive = false;
      s.mat.color.multiplyScalar(0.35);
      kills++;
      burns.push({ x: s.x, y: 40, z: s.z, w: 200, d: 60, h: 120 });
      out.push({ x: s.x, y: 30, z: s.z, size: 34, collapse: true });
    }

    return out;
  }

  // Local test: the apron and the sheds are solid, so the jet can crash here.
  function hitTest(pos) {
    const dx = pos.x - HARBOR.x, dz = pos.z - HARBOR.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    if (Math.abs(lx) > 500 || Math.abs(lz) > 360) return false;
    if (pos.y <= DECK + 12 && pos.y > DECK - 14) return true;   // the deck
    for (const s of sheds) {
      if (Math.abs(lx - s.lx) < 95 && Math.abs(lz - s.lz) < 65 && pos.y < DECK + 42) return true;
    }
    for (const c of cranes) {
      if (!c.alive) continue;
      if (Math.abs(lx - 430) < 90 && Math.abs(lz - c.lz) < 90 && pos.y < DECK + 100) return true;
    }
    return true;
  }

  return {
    group, burns, damageAt, hitTest,
    name: HARBOR.name, x: HARBOR.x, z: HARBOR.z, y: HARBOR.y,
    update() {},
    get kills() { return kills; },
  };
}

// ---------------------------------------------------------------- outposts
// One builder for the airfield and the radar base. Each building can be a
// solid obstacle, a mission target, or both.
function createOutpost(cfg, build) {
  const group = new THREE.Group();
  group.position.set(cfg.x, 0, cfg.z);
  group.rotation.y = cfg.yaw || 0;
  const cos = Math.cos(cfg.yaw || 0), sin = Math.sin(cfg.yaw || 0);
  const toWorld = (lx, lz) => ({ x: cfg.x + lx * cos + lz * sin, z: cfg.z - lx * sin + lz * cos });

  const burns = [];
  const targets = [];
  let kills = 0;

  const ctx = {
    cfg,
    group,
    /** add a box; solid = blocks the jet, target = counts for missions */
    add(w, h, d, mat, lx, ly, lz, opts = {}) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(lx, ly, lz);
      if (opts.ry) m.rotation.y = opts.ry;
      group.add(m);
      const wpos = toWorld(lx, lz);
      const t = {
        mesh: m, lx, lz, x: wpos.x, z: wpos.z, y: ly,
        hx: w / 2, hy: h / 2, hz: d / 2,
        alive: true, solid: !!opts.solid, target: !!opts.target,
        burnH: Math.max(20, h), burnW: w,
      };
      if (t.solid || t.target) targets.push(t);
      return m;
    },
  };
  build(ctx);

  function damageAt(point, radius) {
    const out = [];
    for (const t of targets) {
      if (!t.alive) continue;
      const dx = Math.max(Math.abs(point.x - t.x) - t.hx, 0);
      const dz = Math.max(Math.abs(point.z - t.z) - t.hz, 0);
      const dy = Math.max(Math.abs(point.y - t.y) - t.hy, 0);
      if (Math.hypot(dx, dy, dz) > 18 + radius * 0.24) continue;
      t.alive = false;
      t.mesh.visible = false;
      kills++;
      burns.push({ x: t.x, y: t.y + t.hy, z: t.z, w: t.burnW, d: t.burnW, h: t.burnH });
      out.push({ x: t.x, y: t.y + t.hy, z: t.z, size: 18, collapse: true });
    }
    return out;
  }

  function hitTest(pos) {
    const dx = pos.x - cfg.x, dz = pos.z - cfg.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    for (const t of targets) {
      if (!t.alive || !t.solid) continue;
      if (Math.abs(lx - t.lx) < t.hx + 2 && Math.abs(lz - t.lz) < t.hz + 2 &&
          pos.y > t.y - t.hy && pos.y < t.y + t.hy) return true;
    }
    return false;
  }

  return {
    group, burns, damageAt, hitTest, update() {},
    name: cfg.name, x: cfg.x, z: cfg.z, y: cfg.y,
    get kills() { return kills; },
  };
}

// A runway, hangars, a tower and parked jets.
function createAirbase() {
  const tarmac = new THREE.MeshStandardMaterial({ color: 0x33363a, roughness: 0.95, metalness: 0.02 });
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xd8d8cf, roughness: 0.8 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x5d6660, roughness: 0.85, metalness: 0.1 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x7a8288, roughness: 0.7, metalness: 0.3 });
  const jetMat = new THREE.MeshStandardMaterial({ color: 0x6c747c, roughness: 0.5, metalness: 0.6 });

  return createOutpost(AIRBASE, (o) => {
    const y = AIRBASE.y;
    // runway and taxiway
    o.add(1600, 2, 90, tarmac, 0, y - 1, 0);
    for (let i = -13; i <= 13; i++) o.add(30, 1, 3, lineMat, i * 58, y + 0.2, 0);
    o.add(420, 2, 50, tarmac, -120, y - 1, 190);
    o.add(320, 2, 240, tarmac, -120, y - 1, 330);

    // hangars and the tower
    for (const lx of [-260, -60, 140]) {
      o.add(150, 46, 100, wallMat, lx, y + 23, 330, { solid: true, target: true });
      o.add(158, 8, 108, roofMat, lx, y + 48, 330, { solid: true });
    }
    o.add(36, 80, 36, wallMat, 330, y + 40, 330, { solid: true, target: true });
    o.add(44, 14, 44, roofMat, 330, y + 84, 330, { solid: true });

    // parked jets
    for (let i = 0; i < 5; i++) {
      const lx = -180 + i * 80;
      const lz = 470;
      const body = o.add(6, 5, 34, jetMat, lx, y + 6, lz, { target: true });
      body.rotation.y = 0;
      o.add(46, 2, 12, jetMat, lx, y + 5, lz, { target: false });
      o.add(2, 14, 12, jetMat, lx, y + 12, lz + 12);
    }

    // fuel tanks at the side of the apron
    for (let i = 0; i < 2; i++) {
      o.add(34, 30, 34, roofMat, 430, y + 15, 200 - i * 60, { target: true });
    }
  });
}

// Radar dish, launchers, tanks and barracks.
function createBase() {
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x5a5f4e, roughness: 0.9, metalness: 0.05 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x4b5044, roughness: 0.85 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x4e5a4a, roughness: 0.6, metalness: 0.5 });
  const dome = new THREE.MeshStandardMaterial({ color: 0xdfe4e6, roughness: 0.35, metalness: 0.2 });

  return createOutpost(BASE, (o) => {
    const y = BASE.y;
    o.add(900, 2, 760, new THREE.MeshStandardMaterial({ color: 0x4a4b42, roughness: 0.95 }), 0, y - 1, 0);

    // barracks
    for (const lx of [-300, -120, 60]) {
      for (const lz of [-240, -60]) {
        o.add(150, 34, 70, wallMat, lx, y + 17, lz, { solid: true, target: true });
        o.add(156, 6, 76, roofMat, lx, y + 37, lz, { solid: true });
      }
    }

    // radar tower with a dish
    o.add(44, 66, 44, metal, 250, y + 33, -230, { solid: true, target: true });
    const dish = new THREE.Mesh(new THREE.SphereGeometry(30, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), dome);
    dish.rotation.x = -1.1;
    dish.position.set(250, y + 86, -230);
    o.group.add(dish);

    // launchers and tanks
    for (let i = 0; i < 4; i++) {
      o.add(16, 12, 40, metal, 240, y + 8, 60 + i * 70, { solid: true, target: true });
    }
    for (let i = 0; i < 3; i++) {
      o.add(40, 18, 60, metal, -330, y + 10, 210 + i * 80, { solid: true, target: true });
    }
  });
}

// --------------------------------------------------------------- clouds
const cloudVert = `
attribute float aSize;
attribute float aShade;
uniform float uHeight;
varying float vShade;
varying vec3 vWorld;
void main() {
  vShade = aShade;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * (1400.0 / max(-mv.z, 1.0));
}`;

const cloudFrag = `
uniform vec3 uLit;
uniform vec3 uShadow;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uOpacity;
uniform float uTime;
uniform float uDens;
varying float vShade;
varying vec3 vWorld;
float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
             mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 uv = gl_PointCoord;
  float d = length(uv - 0.5) * 2.0;
  if (d > 1.0) discard;

  // Two drifting noise layers make a lumpy volume, not a soft disc.
  float t = uTime * 0.012;
  float n = n2(uv * 4.5 + vec2(t, -t) + vShade * 11.0) * 0.66
          + n2(uv * 11.0 - vec2(t * 1.7, t) + vShade * 5.0) * 0.34;
  float thick = smoothstep(1.0, 0.05, d);
  // denser cores, thin edges, so a cluster reads as a body of cloud
  float a = thick * smoothstep(0.10, 0.85, n) * 0.38 * uDens;

  // Sun scattering: the puffs that face the sun get a bright silver lining,
  // the others sit in their own shadow. Lower parts of a puff stay darker.
  vec3 dir = normalize(vWorld - cameraPosition);
  float mu = max(dot(dir, uSunDir), 0.0);
  float scatter = pow(mu, 5.0);
  float lift = clamp(uv.y * 1.15, 0.0, 1.0);
  vec3 col = mix(uShadow, uLit, clamp(vShade * 0.7 + n * 0.5, 0.0, 1.0));
  col *= mix(0.60, 1.14, lift);
  col += uSunColor * scatter * 0.5;
  gl_FragColor = vec4(col, a * uOpacity);
}`;

function createClouds(low) {
  const rand = rng(5);
  const COUNT = low ? 520 : 1300;
  const positions = new Float32Array(COUNT * 3);
  const sizes = new Float32Array(COUNT);
  const shades = new Float32Array(COUNT);

  let n = 0;
  const CLUSTERS = 34;
  for (let c = 0; c < CLUSTERS; c++) {
    const cx = (rand() - 0.5) * 24000;
    const cz = (rand() - 0.5) * 24000;
    const cy = 2400 + rand() * 1800;
    const r = 380 + rand() * 620;
    const puffs = low ? 22 + Math.floor(rand() * 26) : 40 + Math.floor(rand() * 45);
    for (let p = 0; p < puffs && n < COUNT; p++) {
      positions[n * 3] = cx + (rand() - 0.5) * r * 2.4;
      positions[n * 3 + 1] = cy + (rand() - 0.5) * r * 0.55;
      positions[n * 3 + 2] = cz + (rand() - 0.5) * r * 2.4;
      // wider, overlapping puffs read as one thick body of cloud
      sizes[n] = 300 + rand() * 640;
      shades[n] = 0.25 + rand() * 0.55;
      n++;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aShade', new THREE.BufferAttribute(shades, 1));
  geo.setDrawRange(0, n);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uLit: { value: new THREE.Color(0xfff2df) },
      uShadow: { value: new THREE.Color(0x7d94ad) },
      uSunDir: { value: SUN_DIR.clone() },
      uSunColor: { value: new THREE.Color(0xffe3b4) },
      uHeight: { value: 0 },
      uTime: { value: 0 },
      uDens: { value: 1 },
      uOpacity: { value: 1 },
    },
    vertexShader: cloudVert,
    fragmentShader: cloudFrag,
    transparent: true,
    depthWrite: false,
    fog: false,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}

// ------------------------------------------------------- coastal haze
// Low, wide puffs of sea mist that hug the coast, plus a valley haze layer.
function createHaze(low) {
  const rand = rng(13);
  const COUNT = low ? 130 : 320;
  const positions = new Float32Array(COUNT * 3);
  const sizes = new Float32Array(COUNT);
  const shades = new Float32Array(COUNT);
  let n = 0, guard = 0;
  while (n < COUNT && guard < COUNT * 12) {
    guard++;
    const a = rand() * Math.PI * 2;
    const r = 8000 + rand() * 4200;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const y = terrainHeight(x, z);
    if (y > 160) continue;
    positions[n * 3] = x;
    positions[n * 3 + 1] = Math.max(y, 0) + 15 + rand() * 140;
    positions[n * 3 + 2] = z;
    sizes[n] = 420 + rand() * 620;
    shades[n] = 0.35 + rand() * 0.5;
    n++;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aShade', new THREE.BufferAttribute(shades, 1));
  geo.setDrawRange(0, n);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uLit: { value: new THREE.Color(0xf3f6f8) },
      uShadow: { value: new THREE.Color(0xbfd0dc) },
      uSunDir: { value: SUN_DIR.clone() },
      uSunColor: { value: new THREE.Color(0xffe3b4) },
      uHeight: { value: 0 },
      uTime: { value: 0 },
      uDens: { value: 0.7 },
      uOpacity: { value: 0.62 },
    },
    vertexShader: cloudVert,
    fragmentShader: cloudFrag,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}

// ----------------------------------------------------------------- world
export function createWorld(scene, opts = {}) {
  const low = !!opts.low;
  const sky = createSky();
  const ocean = createOcean(low);
  const terrain = createTerrain(low);
  const foliage = createFoliage(low);
  const city = createCity(CITY, low);
  const city2 = createCity({ ...CITY2, seed: 43, n: 17, tower: 340, radius: 1150 }, low);
  const harbor = createHarbor();
  const airbase = createAirbase();
  const base = createBase();
  const cities = [city, city2];
  const clouds = createClouds(low);
  const haze = createHaze(low);

  scene.add(sky, ocean, terrain, foliage.mesh, clouds, haze);

  // Soft sun shadows on the scene, off on phones to keep the frame rate.
  if (!low) {
    terrain.receiveShadow = true;
    const sites = [...cities.map((c) => c.group), harbor.group, airbase.group, base.group];
    for (const g of sites) {
      g.traverse((o) => {
        if (o.isMesh || o.isInstancedMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
    }
  }

  function setReflection(tex, matrix) {
    const u = ocean.material.uniforms;
    u.tReflect.value = tex;
    u.uReflect.value.copy(matrix);
    u.uReflMix.value = 1;
  }
  for (const c of cities) scene.add(c.group);
  scene.add(harbor.group, airbase.group, base.group);
  scene.fog = new THREE.FogExp2(0xb3cbe0, 0.000032);
  const fogBase = 0.000032;

  return {
    terrainHeight,
    city,
    city2,
    cities,
    harbor,
    airbase,
    base,
    ocean,
    setReflection,
    weather: () => 0,
    update(elapsed, camera, jetPos, dt = 0.016) {
      sky.position.copy(camera.position);
      ocean.material.uniforms.uTime.value = elapsed;
      clouds.material.uniforms.uHeight.value = elapsed;
      clouds.material.uniforms.uTime.value = elapsed;
      haze.material.uniforms.uHeight.value = elapsed;
      haze.material.uniforms.uTime.value = elapsed;
      for (const c of cities) {
        c.beacons.material.uniforms.uTime.value = elapsed;
        c.update(dt);
      }
      // ground haze thickens when you fly low
      const lowAir = 1 - sstep(150, 1600, camera.position.y);
      scene.fog.density = fogBase + 0.000042 * lowAir;
      foliage.update(jetPos);
    },
  };
}
