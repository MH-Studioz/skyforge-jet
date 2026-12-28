import * as THREE from 'three';
import { CITY, hash2, rng } from './world.js?v=26';

function facadeTexture(seed, style) {
  // 512 texels, not 256: from the air the windows stay sharp instead of
  // turning into grey mush
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  // second sheet: only the lit rooms, so they glow warm on their own
  const gv = document.createElement('canvas');
  gv.width = gv.height = S;
  const eg = gv.getContext('2d');
  eg.fillStyle = '#000000';
  eg.fillRect(0, 0, S, S);
  const rand = rng(seed);

  const GRID_X = style === 2 ? 7 : 9;
  const GRID_Y = 16;
  const cw = S / GRID_X;
  const ch = S / GRID_Y;

  g.fillStyle = style === 1 ? '#c4b8a4' : style === 2 ? '#6d7784' : '#a6b1be';
  g.fillRect(0, 0, S, S);

  // soft vertical shading: brighter at the top, dirtier near the street
  const vg = g.createLinearGradient(0, 0, 0, S);
  vg.addColorStop(0, 'rgba(255,255,255,0.08)');
  vg.addColorStop(0.55, 'rgba(255,255,255,0)');
  vg.addColorStop(1, 'rgba(12,16,22,0.18)');
  g.fillStyle = vg;
  g.fillRect(0, 0, S, S);

  for (let y = 0; y < GRID_Y; y++) {
    const fy = y * ch;
    // spandrel band under each floor
    g.fillStyle = 'rgba(20,24,30,0.42)';
    g.fillRect(0, fy, S, ch * 0.15);
    g.fillStyle = 'rgba(255,255,255,0.07)';
    g.fillRect(0, fy + ch * 0.15, S, 1);

    for (let x = 0; x < GRID_X; x++) {
      const wx = x * cw + cw * 0.16;
      const wy = fy + ch * 0.26;
      const ww = cw * 0.68;
      const wh = ch * 0.60;
      const r = rand();

      // glass: sky reflection at the top, dark room below
      const gg = g.createLinearGradient(0, wy, 0, wy + wh);
      if (r < 0.13) {
        gg.addColorStop(0, '#ffedc4');
        gg.addColorStop(1, '#dfa560');
      } else if (r < 0.22) {
        gg.addColorStop(0, '#e2f2ff');
        gg.addColorStop(1, '#7fa6c4');
      } else {
        // unlit glass stays dark, so the lit rooms carry the sparkle
        const sky = style === 2 ? 46 : 58;
        gg.addColorStop(0, `rgb(${sky + 34},${sky + 44},${sky + 58})`);
        gg.addColorStop(0.5, `rgb(${sky + 6},${sky + 12},${sky + 22})`);
        gg.addColorStop(1, `rgb(${sky - 10},${sky - 4},${sky + 8})`);
      }
      g.fillStyle = gg;
      g.fillRect(wx, wy, ww, wh);

      // the same window on the glow sheet: warm offices and cool lobbies
      if (r < 0.13) {
        eg.fillStyle = 'rgb(255, 196, 122)';
        eg.fillRect(wx, wy, ww, wh);
      } else if (r < 0.22) {
        eg.fillStyle = 'rgb(150, 198, 255)';
        eg.fillRect(wx, wy, ww, wh);
      } else if (r > 0.985) {
        eg.fillStyle = 'rgb(255, 232, 180)';
        eg.fillRect(wx, wy, ww, wh * 0.7);
      }

      // half-pulled blind
      if (r > 0.64 && r < 0.72) {
        g.fillStyle = 'rgba(242,234,216,0.48)';
        g.fillRect(wx, wy, ww, wh * 0.4);
      }

      // frame and a thin highlight on the head of the glass
      g.strokeStyle = 'rgba(18,22,28,0.55)';
      g.lineWidth = Math.max(1, cw * 0.06);
      g.strokeRect(wx, wy, ww, wh);
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(wx, wy, ww, Math.max(1, ch * 0.05));
    }
  }

  // short grime runs under some sills, not random speckle
  for (let i = 0; i < 70; i++) {
    const x = Math.floor(rand() * GRID_X) * cw + cw * 0.5;
    const y = Math.floor(rand() * GRID_Y) * ch + ch * 0.86;
    g.fillStyle = `rgba(26,30,36,${0.05 + rand() * 0.07})`;
    g.fillRect(x, y, 1.5 + rand() * 2, ch * (0.12 + rand() * 0.35));
  }

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 16;

  const tg = new THREE.CanvasTexture(gv);
  tg.colorSpace = THREE.SRGBColorSpace;
  tg.wrapS = tg.wrapT = THREE.RepeatWrapping;
  tg.anisotropy = 16;

  return { map: t, glow: tg };
}

// Red beacons on the tallest towers, blinking out of step.
function makeBeacons(tops) {
  const n = tops.length;
  const positions = new Float32Array(n * 3);
  const phases = new Float32Array(n);
  tops.forEach((t, i) => {
    positions[i * 3] = t.x;
    positions[i * 3 + 1] = t.y;
    positions[i * 3 + 2] = t.z;
    phases[i] = (i * 0.37) % 1;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 900 } },
    vertexShader: `
      attribute float aPhase;
      uniform float uTime;
      uniform float uScale;
      varying float vOn;
      void main() {
        float ph = fract(uTime * 0.55 + aPhase);
        vOn = 1.0 - smoothstep(0.0, 0.22, abs(ph - 0.5));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((10.0 + vOn * 14.0) * uScale / max(-mv.z, 1.0), 2.0, 32.0);
      }`,
    fragmentShader: `
      varying float vOn;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r > 1.0) discard;
        float a = pow(1.0 - r, 2.0) * (0.10 + vOn * 0.55);
        gl_FragColor = vec4(vec3(1.0, 0.22, 0.14) * (1.0 + vOn * 1.1), a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return { points: pts, material: mat };
}

// Window sheets keep a real-world size: short blocks and towers use a
// different texture repeat, so the windows never stretch into stripes.
const CITY_BANDS = [
  { max: 120, rx: 1.7, ry: 1.5 },
  { max: 280, rx: 2.4, ry: 2.9 },
  { max: 1e9, rx: 3.0, ry: 4.4 },
];

// One tile of city street: a road cross at the tile centre, with sidewalk,
// lane paint and asphalt grain. The tile repeats over the whole city.
function roadTexture() {
  // 512 texels: lane paint and kerbs read cleanly from altitude
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#8b877e';
  g.fillRect(0, 0, S, S);

  // pavement slabs between the roads: few and soft, because fine lines
  // turned into white noise when the street was seen from the air
  g.strokeStyle = 'rgba(40,42,44,0.12)';
  g.lineWidth = 1.5;
  for (let i = 0; i < S; i += 64) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(S, i); g.stroke();
  }
  // a soft tone change across each block face, so it is not one flat sheet
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(${i % 3 ? 255 : 0},${i % 3 ? 255 : 0},${i % 3 ? 255 : 0},0.035)`;
    g.fillRect(Math.random() * S, Math.random() * S, 40 + Math.random() * 90, 30 + Math.random() * 70);
  }

  const ROAD = 104;
  const a = (S - ROAD) / 2;
  g.fillStyle = '#42464c';
  g.fillRect(a, 0, ROAD, S);
  g.fillRect(0, a, S, ROAD);
  // kerbs
  g.fillStyle = '#a8a49b';
  g.fillRect(a - 5, 0, 5, S);
  g.fillRect(a + ROAD, 0, 5, S);
  g.fillRect(0, a - 5, S, 5);
  g.fillRect(0, a + ROAD, S, 5);
  // lane paint: a solid centre pair with dashes beside it
  g.fillStyle = 'rgba(238,232,208,0.55)';
  for (let d = 0; d < S; d += 52) {
    g.fillRect(S / 2 - 3, d, 6, 26);
    g.fillRect(d, S / 2 - 3, 26, 6);
  }
  g.fillStyle = 'rgba(238,232,208,0.3)';
  g.fillRect(S / 2 - ROAD * 0.28, 0, 3, S);
  g.fillRect(S / 2 + ROAD * 0.28, 0, 3, S);
  g.fillRect(0, S / 2 - ROAD * 0.28, S, 3);
  g.fillRect(0, S / 2 + ROAD * 0.28, S, 3);
  // stop bars and a zebra crossing at the junction
  g.fillStyle = 'rgba(238,232,208,0.34)';
  for (let k = 0; k < 5; k++) {
    g.fillRect(S / 2 + 14 + k * 12, a - 34, 7, 22);
    g.fillRect(S / 2 - 14 - k * 12 - 7, a + ROAD + 12, 7, 22);
    g.fillRect(a - 34, S / 2 + 14 + k * 12, 22, 7);
    g.fillRect(a + ROAD + 12, S / 2 - 14 - k * 12 - 7, 22, 7);
  }
  // a little grime, kept coarse so it does not sparkle at a low angle
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (let i = 0; i < 40; i++) {
    const along = Math.random() < 0.5;
    g.fillRect(along ? a + ROAD * 0.22 : Math.random() * S,
      along ? Math.random() * S : a + ROAD * 0.22, along ? ROAD * 0.16 : 3, along ? 26 : ROAD * 0.16);
  }
  g.fillStyle = 'rgba(255,255,255,0.035)';
  for (let i = 0; i < 90; i++) {
    g.fillRect(a + Math.random() * ROAD, Math.random() * S, 6, 6);
    g.fillRect(Math.random() * S, a + Math.random() * ROAD, 6, 6);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 16;
  return t;
}

const ROAD_SIZE = 3000;

// A lit shop sign: coloured bars and a block of neon on a dark panel. No real
// words, so it reads as a sign from any distance.
function signTexture(seed) {
  const W = 256, H = 128;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  const rand = rng(seed);
  g.fillStyle = '#0b1016';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = '#22303c';
  g.lineWidth = 6;
  g.strokeRect(3, 3, W - 6, H - 6);

  const cols = ['#ff5a3c', '#ffd166', '#5ad0ff', '#8affc1', '#ff8ad8', '#ffb066'];
  const c1 = cols[Math.floor(rand() * cols.length)];
  const c2 = cols[Math.floor(rand() * cols.length)];

  // neon frame in one colour
  g.strokeStyle = c1;
  g.lineWidth = 4;
  g.strokeRect(14, 14, W - 28, H - 28);

  // a thick bar of the second colour, then letter-like blocks
  g.fillStyle = c2;
  g.fillRect(24, H * 0.55, W - 48, H * 0.16);
  const n = 4 + Math.floor(rand() * 3);
  const bw = (W - 70) / n;
  for (let i = 0; i < n; i++) {
    const x = 34 + i * bw;
    g.fillStyle = i % 2 ? c1 : '#fff2d8';
    g.fillRect(x, H * 0.22, bw * 0.68, H * 0.22);
    g.fillRect(x, H * 0.3, bw * 0.68, H * 0.05);
    if (rand() > 0.5) g.fillRect(x + bw * 0.5, H * 0.22, bw * 0.1, H * 0.22);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Signs hang on the tall blocks. They hide with their block when it comes down.
function makeSigns(site, blocks, rand) {
  const mat = new THREE.MeshBasicMaterial({
    map: signTexture(5),
    transparent: true,
    toneMapped: false,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const geo = new THREE.PlaneGeometry(1, 1);
  const list = [];
  for (const b of blocks) {
    if (b.h < 150) continue;
    if (rand() > 0.5) continue;
    if (list.length >= 64) break;
    const side = Math.floor(rand() * 4);
    const w = Math.min(40, Math.max(18, b.w * 0.75));
    const h = w * 0.44;
    const y = site.y - 8 + b.h * (0.42 + rand() * 0.34);
    let px = b.x, pz = b.z, rot = 0;
    if (side === 0) { px = b.x + b.w / 2 + 1.1; rot = Math.PI / 2; }
    else if (side === 1) { px = b.x - b.w / 2 - 1.1; rot = -Math.PI / 2; }
    else if (side === 2) { pz = b.z + b.d / 2 + 1.1; rot = 0; }
    else { pz = b.z - b.d / 2 - 1.1; rot = Math.PI; }
    list.push({ b, x: px, y, z: pz, rot, w, h });
  }
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  mesh.frustumCulled = false;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();

  function update() {
    for (let i = 0; i < list.length; i++) {
      const sg = list[i];
      const up = sg.b.fall < 0 && sg.b.h > 30;
      p.set(sg.x, sg.y, sg.z);
      q.setFromEuler(e.set(0, sg.rot, 0));
      s.set(up ? sg.w : 0.0001, up ? sg.h : 0.0001, 1);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  update();
  return { mesh, update, count: list.length };
}

// Four landmark towers, taller than anything else, with a crown of light and a
// spire. They give the skyline a shape you can read from far away.
function makeLandmarks(site, baseTex) {
  const group = new THREE.Group();
  const tops = [];
  const specs = [
    { dx: -300, dz: 220, h: 700, w: 76 },
    { dx: 460, dz: -360, h: 610, w: 66 },
    { dx: 150, dz: 560, h: 560, w: 72 },
    { dx: -600, dz: -280, h: 520, w: 62 },
  ];
  const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
  bodyGeo.translate(0, 0.5, 0);
  const crownGeo = new THREE.BoxGeometry(1, 1, 1);
  crownGeo.translate(0, 0.5, 0);
  const spireGeo = new THREE.ConeGeometry(0.5, 1, 8);
  spireGeo.translate(0, 0.5, 0);
  const crownMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false });
  const spireMat = new THREE.MeshStandardMaterial({ color: 0xcfd8e2, metalness: 0.7, roughness: 0.3 });

  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const x = site.x + sp.dx;
    const z = site.z + sp.dz;
    const tex = baseTex[i % 3].map.clone();
    tex.repeat.set(3.4, sp.h / 120);
    tex.needsUpdate = true;
    const glow = baseTex[i % 3].glow.clone();
    glow.repeat.set(3.4, sp.h / 120);
    glow.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: glow,
      emissive: new THREE.Color(0xffb066),
      emissiveIntensity: 1.1,
      metalness: 0.35,
      roughness: 0.38,
      envMapIntensity: 1.4,
    });

    const body = new THREE.Mesh(bodyGeo, mat);
    body.position.set(x, site.y - 8, z);
    body.scale.set(sp.w, sp.h, sp.w);
    group.add(body);

    // stepped top, then the crown light band
    const cap = new THREE.Mesh(bodyGeo, mat);
    cap.position.set(x, site.y - 8 + sp.h, z);
    cap.scale.set(sp.w * 0.62, sp.h * 0.07, sp.w * 0.62);
    group.add(cap);

    const crown = new THREE.Mesh(crownGeo, crownMat);
    crown.position.set(x, site.y - 8 + sp.h * 0.93, z);
    crown.scale.set(sp.w * 1.06, sp.h * 0.012, sp.w * 1.06);
    group.add(crown);

    const spire = new THREE.Mesh(spireGeo, spireMat);
    spire.position.set(x, site.y - 8 + sp.h * 1.07, z);
    spire.scale.set(sp.w * 0.34, sp.h * 0.2, sp.w * 0.34);
    group.add(spire);

    tops.push({ x, y: site.y - 8 + sp.h * 1.27, z });
  }
  return { group, tops };
}


function makeRoads(site) {
  const tex = roadTexture();
  const cells = Math.round(ROAD_SIZE / 132);
  tex.repeat.set(cells, cells);
  const geo = new THREE.PlaneGeometry(ROAD_SIZE, ROAD_SIZE);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0.04 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(site.x, site.y + 1.2, site.z);
  mesh.frustumCulled = false;
  return mesh;
}

// Traffic: little cars that run along the street lanes. One draw call for the
// whole city, and each car only costs a matrix update.
function makeCars(site, count, rand) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.42, metalness: 0.45, emissive: 0x241708, emissiveIntensity: 0.5,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  const cars = [];
  const cols = [0xd9dee3, 0x2b323c, 0xb43b30, 0x2c5f8a, 0xe0c04a, 0x59616a];
  const col = new THREE.Color();
  const HALF = ROAD_SIZE / 2 - 60;

  for (let i = 0; i < count; i++) {
    const alongX = rand() < 0.5;
    const lane = (Math.floor(rand() * 11) - 5) * 132 + 66 + (rand() < 0.5 ? -7 : 7);
    cars.push({
      alongX,
      lane,
      pos: (rand() - 0.5) * HALF * 2,
      dir: rand() < 0.5 ? 1 : -1,
      speed: 12 + rand() * 18,
    });
    col.setHex(cols[i % cols.length]);
    mesh.setColorAt(i, col);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();

  function update(dt) {
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      c.pos += c.dir * c.speed * dt;
      if (c.pos > HALF) c.pos = -HALF;
      else if (c.pos < -HALF) c.pos = HALF;
      const x = site.x + (c.alongX ? c.pos : c.lane);
      const z = site.z + (c.alongX ? c.lane : c.pos);
      p.set(x, site.y + 1.4, z);
      s.set(c.alongX ? 4.6 : 2.0, 1.9, c.alongX ? 2.0 : 4.6);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return { mesh, update };
}

export function createCity(site = CITY, low = false) {
  const CITY = site;
  const rand = rng(CITY.seed ?? 21);
  const N = CITY.n ?? 21, STEP = 132;
  const R = CITY.radius ?? 1380;
  const TOWER = CITY.tower ?? 430;
  const blocks = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x = CITY.x + (i - N / 2) * STEP + (rand() - 0.5) * 22;
      const z = CITY.z + (j - N / 2) * STEP + (rand() - 0.5) * 22;
      if (Math.hypot(x - CITY.x, z - CITY.z) > R) continue;
      if (rand() < 0.24) continue;
      blocks.push({
        x, z,
        w: 46 + rand() * 40,
        d: 46 + rand() * 40,
        h: 55 + Math.pow(rand(), 2.3) * TOWER,
        style: Math.floor(rand() * 3),
      });
    }
  }

  const baseTex = [facadeTexture(3, 0), facadeTexture(7, 1), facadeTexture(11, 2)];
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);

  const groups = new Map();
  for (const b of blocks) {
    let band = 0;
    while (b.h > CITY_BANDS[band].max) band++;
    b.band = band;
    const key = band * 3 + b.style;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  }

  const group = new THREE.Group();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const tint = new THREE.Color();
  const tops = [];
  const litMats = [];

  for (const [key, list] of groups) {
    const band = Math.floor(key / 3);
    const style = key % 3;
    const tex = baseTex[style].map.clone();
    tex.repeat.set(CITY_BANDS[band].rx, CITY_BANDS[band].ry);
    tex.needsUpdate = true;
    const glowTex = baseTex[style].glow.clone();
    glowTex.repeat.set(CITY_BANDS[band].rx, CITY_BANDS[band].ry);
    glowTex.needsUpdate = true;

    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: glowTex,
      color: 0xffffff,
      metalness: 0.3,
      roughness: 0.44,
      envMapIntensity: 1.35,
      emissive: new THREE.Color(0xffb066),
      emissiveIntensity: 0.9,
    });
    litMats.push(mat);

    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.frustumCulled = false;
    list.forEach((b, i) => {
      b.mesh = mesh;
      b.index = i;
      b.health = 100;
      b.char = 0;
      b.fall = -1;
      b.shade = 0.84 + ((i * 37) % 29) / 120;
      p.set(b.x, CITY.y - 8, b.z);
      s.set(b.w, b.h, b.d);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      // a little hue spread, so the skyline is not one flat grey
      const hue = hash2(b.x * 0.013, b.z * 0.017);
      tint.setRGB(b.shade * (0.98 + hue * 0.1), b.shade * (0.99 + hue * 0.03), b.shade * (1.02 - hue * 0.07));
      mesh.setColorAt(i, tint);
      if (b.h > 250) tops.push({ x: b.x, y: CITY.y - 8 + b.h + 7, z: b.z });
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  }

  // dark roof slabs, so the window sheet never shows on the top face
  const roofGeo = new THREE.BoxGeometry(1, 1, 1);
  roofGeo.translate(0, 0.5, 0);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x59636f, metalness: 0.22, roughness: 0.78 });
  const roofMesh = new THREE.InstancedMesh(roofGeo, roofMat, blocks.length);
  roofMesh.frustumCulled = false;
  blocks.forEach((b, i) => {
    b.roofMesh = roofMesh;
    b.roofIndex = i;
    p.set(b.x, CITY.y - 8 + b.h - 0.4, b.z);
    s.set(b.w * 1.04, 1.2, b.d * 1.04);
    m.compose(p, q, s);
    roofMesh.setMatrixAt(i, m);
  });
  roofMesh.instanceMatrix.needsUpdate = true;
  group.add(roofMesh);

  // Rooftop clutter: AC units, vents and antenna masts on the tallest towers.
  // Small boxes break the outline of a plain slab and add scale to the city.
  const propMat = new THREE.MeshStandardMaterial({ color: 0xa2aab2, roughness: 0.7, metalness: 0.3 });
  const propGeo = new THREE.BoxGeometry(1, 1, 1);
  const props = [];
  for (const b of blocks) {
    const n = 1 + Math.floor(Math.abs(hash2(b.x * 0.7, b.z * 0.3)) * 3);
    for (let k = 0; k < n; k++) {
      props.push({
        b,
        dx: (hash2(b.x * 0.11 + k, b.z * 0.07) - 0.5) * b.w * 0.55,
        dz: (hash2(b.z * 0.09 + k * 2.3, b.x * 0.13) - 0.5) * b.d * 0.55,
        w: 8 + hash2(k * 1.7, b.x * 0.01) * 15,
        h: 5 + hash2(b.z * 0.01, k * 2.1) * 8,
        d: 8 + hash2(b.x * 0.02, k) * 15,
      });
    }
    if (b.h > 210) {
      props.push({ b, dx: b.w * 0.18, dz: -b.d * 0.15, w: 2.2, h: 26 + hash2(b.x, b.z) * 36, d: 2.2 });
    }
  }
  const propMesh = new THREE.InstancedMesh(propGeo, propMat, props.length);
  propMesh.frustumCulled = false;
  props.forEach((pr, i) => {
    pr.i = i;
    if (!pr.b.propIdx) pr.b.propIdx = [];
    pr.b.propIdx.push(i);
    p.set(pr.b.x + pr.dx, CITY.y - 8 + pr.b.h + pr.h * 0.5, pr.b.z + pr.dz);
    s.set(pr.w, pr.h, pr.d);
    m.compose(p, q, s);
    propMesh.setMatrixAt(i, m);
  });
  propMesh.instanceMatrix.needsUpdate = true;
  group.add(propMesh);

  // Four landmark towers and the lit shop signs on the tall blocks.
  const landmarks = makeLandmarks(CITY, baseTex);
  group.add(landmarks.group);
  tops.push(...landmarks.tops);
  landmarks.group.traverse((o) => {
    if (o.material && o.material.emissiveMap) litMats.push(o.material);
  });

  const signs = makeSigns(CITY, blocks, rand);
  group.add(signs.mesh);

  const beacons = makeBeacons(tops);
  group.add(beacons.points);

  // streets and traffic under the blocks
  group.add(makeRoads(CITY));
  const traffic = makeCars(CITY, low ? 18 : 54, rng((CITY.seed ?? 21) + 900));
  group.add(traffic.mesh);

  // ------------------------------------------------------------ damage
  const burns = [];
  let destroyed = 0;

  function applyMatrix(b) {
    p.set(b.x, CITY.y - 8, b.z);
    s.set(b.w, b.h, b.d);
    m.compose(p, q, s);
    b.mesh.setMatrixAt(b.index, m);
    b.mesh.instanceMatrix.needsUpdate = true;
    p.set(b.x, CITY.y - 8 + b.h - 0.4, b.z);
    s.set(b.w * 1.04, 1.2, b.d * 1.04);
    m.compose(p, q, s);
    b.roofMesh.setMatrixAt(b.roofIndex, m);
    b.roofMesh.instanceMatrix.needsUpdate = true;
  }

  // A blast chars the nearest blocks, drops their windows dark, and starts a
  // fire. Blocks that take too much damage come down.
  function damageAt(point, radius, power) {
    const out = [];
    for (const b of blocks) {
      const dx = Math.max(Math.abs(point.x - b.x) - b.w * 0.5, 0);
      const dz = Math.max(Math.abs(point.z - b.z) - b.d * 0.5, 0);
      const dy = Math.max(Math.abs(point.y - (CITY.y - 8 + b.h * 0.5)) - b.h * 0.5, 0);
      const dist = Math.hypot(dx, dz, dy);
      if (dist > radius) continue;

      const k = 1 - dist / Math.max(radius, 1);
      b.health -= power * (0.4 + k * 0.9);
      b.char = Math.min(1, b.char + 0.22 + k * 0.5);
      const shade = b.shade * (1 - b.char * 0.82);
      tint.setRGB(shade, shade * 0.94, shade * 0.88);
      b.mesh.setColorAt(b.index, tint);
      if (b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true;

      const top = CITY.y - 8 + b.h;
      if (b.health <= 0 && b.fall < 0) {
        b.fall = 0;
        destroyed++;
        out.push({ x: b.x, y: top - 10, z: b.z, size: b.w * 0.5, collapse: true });
      } else {
        out.push({ x: point.x, y: Math.min(point.y + 16, top - 6), z: point.z, size: 12 + b.h * 0.03, collapse: false });
      }
      if (!b.burning) {
        b.burning = true;
        burns.push(b);
      }
    }
    return out;
  }

  function hitTest(pos) {
    if (Math.abs(pos.x - CITY.x) > 1500 || Math.abs(pos.z - CITY.z) > 1500) return false;
    for (const b of blocks) {
      if (b.fall >= 0 || b.h <= 12) continue;
      if (Math.abs(pos.x - b.x) < b.w * 0.5 + 2 &&
          Math.abs(pos.z - b.z) < b.d * 0.5 + 2 &&
          pos.y > CITY.y - 12 && pos.y < CITY.y - 8 + b.h) return true;
    }
    return false;
  }

  // Rooftop clutter must not hang in the air when its block comes down.
  function hideProps(b) {
    if (!b.propIdx) return;
    for (const i of b.propIdx) {
      p.set(b.x, CITY.y - 8, b.z);
      s.set(0.0001, 0.0001, 0.0001);
      m.compose(p, q, s);
      propMesh.setMatrixAt(i, m);
    }
    propMesh.instanceMatrix.needsUpdate = true;
  }

  function update(dt) {
    traffic.update(dt);
    signs.update();
    // the day and night palettes tint the city walls; put the warm lit
    // windows back on top of that every frame
    for (const mat of litMats) {
      mat.emissive.setHex(0xffb066);
      mat.emissiveIntensity = 0.9;
    }
    for (let i = burns.length - 1; i >= 0; i--) {
      const b = burns[i];
      if (!b.burning || b.h <= 8) burns.splice(i, 1);
    }
    for (const b of blocks) {
      if (b.fall < 0) continue;
      if (b.afterH === undefined) b.afterH = b.h;
      if (!b.propsGone) { b.propsGone = true; hideProps(b); }
      b.fall += dt;
      const t = Math.min(1, b.fall / 2.2);
      const ease = t * t;
      b.h = Math.max(7, b.afterH * (1 - ease * 0.95));
      applyMatrix(b);
      if (t >= 1) { b.fall = -1; b.burning = false; }
    }
  }

  return {
    group, beacons, blocks, burns, damageAt, hitTest, update,
    name: CITY.name, x: CITY.x, z: CITY.z, y: CITY.y,
    get destroyed() { return destroyed; },
  };
}

