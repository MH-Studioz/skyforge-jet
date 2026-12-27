import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Extra graphics layers for SKYFORGE.
//   * texture splatting on the ground (grass / rock / sand / snow)
//   * Rayleigh + Mie sky scattering (per-wavelength)
//   * wave function collapse for a small old-town district
//   * interior mapping: windows show lit rooms, not flat glass
//   * wingtip vortices, a transonic vapor cone, engine shock diamonds
// Image based lighting, crepuscular rays and quaternion rotation are already
// in main.js and post.js; this file leaves them alone.
// ---------------------------------------------------------------------------

function hashed(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// A tileable grey noise sprite, used as one splat layer.
function noiseTexture(seed, size = 128, cells = 16) {
  const rand = hashed(seed);
  const g = [];
  for (let i = 0; i <= cells * cells; i++) g.push(rand());
  const at = (x, y) => g[(y % cells) * cells + (x % cells)];

  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, fy = (y / size) * cells;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
      const n = (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
      const v = 0.30 + n * 0.55 + rand() * 0.15;
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(Math.min(1, v) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ------------------------------------------------------- texture splatting
// One extra texture lookup per layer, blended by height. The ground keeps its
// baked colours and gains close-up surface: grass fibre, rock grain, sand
// ripple, snow sparkle.
function splatGround(scene) {
  let terrain = null;
  let best = 0;
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.geometry) return;
    const mat = o.material;
    if (!mat || !mat.vertexColors || !o.geometry.attributes.color) return;
    const n = o.geometry.attributes.position.count;
    if (n > best) { best = n; terrain = o; }
  });
  if (!terrain) return null;

  const grass = noiseTexture(11, 128, 24);
  const rock = noiseTexture(29, 128, 10);
  const sand = noiseTexture(47, 128, 40);

  const mat = terrain.material;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tGrass = { value: grass };
    shader.uniforms.tRock = { value: rock };
    shader.uniforms.tSand = { value: sand };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSplatUv;\nvarying float vSplatY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSplatUv = uv;\n  vSplatY = (modelMatrix * vec4(transformed, 1.0)).y;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', [
        '#include <common>',
        'uniform sampler2D tGrass;',
        'uniform sampler2D tRock;',
        'uniform sampler2D tSand;',
        'varying vec2 vSplatUv;',
        'varying float vSplatY;',
      ].join('\n'))
      .replace('#include <map_fragment>', [
        '#include <map_fragment>',
        '  float sy = vSplatY;',
        '  float wSand = 1.0 - smoothstep(12.0, 44.0, sy);',
        '  float wSnow = smoothstep(600.0, 790.0, sy);',
        '  float wRock = smoothstep(270.0, 470.0, sy) * (1.0 - wSnow);',
        '  float wGrass = max(0.0, 1.0 - wSand - wRock - wSnow);',
        '  float fib = texture2D(tGrass, vSplatUv * 260.0).r;',
        '  float grain = texture2D(tRock, vSplatUv * 90.0).r;',
        '  float ripple = texture2D(tSand, vSplatUv * 190.0).r;',
        '  float splat = fib * wGrass + grain * wRock + ripple * wSand + 0.85 * wSnow;',
        '  splat /= max(wGrass + wRock + wSand + wSnow, 0.001);',
        '  diffuseColor.rgb *= 0.62 + splat * 0.80;',
      ].join('\n'));
  };
  mat.needsUpdate = true;
  return terrain;
}

// ------------------------------------------------ Rayleigh + Mie sky
function skyScatter(scene) {
  const sky = scene.children.find((o) => o.isMesh && o.material && o.material.uniforms && o.material.uniforms.uZenith);
  if (!sky) return null;
  sky.material.fragmentShader = `
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uStormDir;
uniform float uAtmo;
varying vec3 vDir;

void main() {
  vec3 d = normalize(vDir);
  float up = clamp(d.y, 0.0, 1.0);

  // base sky
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.52));

  float mu = dot(d, uSunDir);
  float sd = max(mu, 0.0);

  // Rayleigh scattering: three wavelengths, each scattered by 1/lambda^4.
  // Blue is scattered about thirty times more than red, so the zenith is deep
  // blue and the horizon, seen through a long air path, turns pale.
  float airMass = 1.0 / (up + 0.16);
  float phaseR = 0.72 * (1.0 + mu * mu);
  vec3 betaR = vec3(0.0058, 0.0135, 0.0331);
  vec3 scat = betaR * phaseR * airMass * 2.2 * uAtmo;
  col += scat * (0.34 + 0.5 * sd);

  // Mie scattering: large particles, a soft white halo around the sun,
  // strongest looking straight into it.
  float phaseM = pow(sd, 8.0) * 0.10 + pow(sd, 4.0) * 0.035;
  col += uSunColor * phaseM * airMass * 0.5 * uAtmo;

  // warm light near the horizon on the sun side
  col += uSunColor * 0.05 * uAtmo * sd * (1.0 - smoothstep(0.0, 0.45, up));

  col += uSunColor * pow(sd, 6.0) * 0.17;
  col += uSunColor * pow(sd, 220.0) * 1.1;
  col += uSunColor * smoothstep(0.99935, 0.99975, sd) * 7.0;

  float band = pow(1.0 - abs(d.y), 12.0);
  col = mix(col, uHorizon * 1.28, band * 0.5);

  // dark storm wall low on the horizon, toward the storm cell
  float st = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), uStormDir), 0.0);
  col = mix(col, col * vec3(0.50, 0.56, 0.66), pow(st, 2.5) * 0.72 * smoothstep(-0.02, 0.42, d.y));

  gl_FragColor = vec4(col, 1.0);
}`;
  sky.material.needsUpdate = true;
  return sky;
}

// --------------------------------------------- wave function collapse
// A small grid generator: every cell starts as any tile, then cells collapse
// to one tile and their neighbours lose the tiles that no longer fit. A
// contradiction throws the whole grid away and starts again.
const WFC_TILES = ['plaza', 'low', 'mid', 'tall'];
const WFC_ALLOW = {
  plaza: ['plaza', 'low', 'mid'],
  low: ['plaza', 'low', 'mid', 'tall'],
  mid: ['plaza', 'low', 'mid', 'tall'],
  tall: ['low', 'mid'],
};

function waveCollapse(seed, n) {
  const rand = hashed(seed);
  for (let attempt = 0; attempt < 60; attempt++) {
    const cells = [];
    for (let i = 0; i < n * n; i++) cells.push(WFC_TILES.slice());
    let bad = false;

    for (let step = 0; step < n * n && !bad; step++) {
      // pick the open cell with the fewest options
      let pick = -1;
      let low = 99;
      for (let i = 0; i < cells.length; i++) {
        if (cells[i].length === 1) continue;
        if (cells[i].length < low) { low = cells[i].length; pick = i; }
        else if (cells[i].length === low && rand() < 0.35) pick = i;
      }
      if (pick < 0) break;

      const opts = cells[pick];
      cells[pick] = [opts[Math.floor(rand() * opts.length)]];

      // propagate: neighbours drop tiles that do not touch this one
      const stack = [pick];
      while (stack.length && !bad) {
        const ci = stack.pop();
        const cx = ci % n, cy = Math.floor(ci / n);
        const mine = cells[ci];
        for (let k = 0; k < 4; k++) {
          const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0);
          const ny = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
          if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
          const ni = ny * n + nx;
          const before = cells[ni];
          const keep = before.filter((t) => mine.some((m) => WFC_ALLOW[m].includes(t)));
          if (keep.length === 0) { bad = true; break; }
          if (keep.length !== before.length) {
            cells[ni] = keep;
            stack.push(ni);
          }
        }
      }
    }
    if (bad) continue;

    const out = [];
    for (let i = 0; i < cells.length; i++) {
      const t = cells[i][Math.floor(rand() * cells[i].length)];
      if (t === 'plaza') { out.push(null); continue; }
      const base = t === 'tall' ? 92 : t === 'mid' ? 54 : 24;
      const span = t === 'tall' ? 44 : t === 'mid' ? 18 : 16;
      out.push({ kind: t, h: base + rand() * span });
    }
    return out;
  }
  return new Array(n * n).fill(null);
}

// ----------------------------------------- interior mapping + district
const interiorAttrs = {};

function interiorMaterial(light) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.55,
    metalness: 0.25,
    envMapIntensity: 0.8,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRoomLight = { value: 1 };
    interiorAttrs.light = shader.uniforms.uRoomLight;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', [
        '#include <common>',
        'attribute vec3 aCenter;',
        'attribute vec3 aSize;',
        'varying vec3 vCenter;',
        'varying vec3 vSize;',
        'varying vec3 vWorldPos;',
      ].join('\n'))
      .replace('#include <begin_vertex>', [
        '#include <begin_vertex>',
        '  vCenter = aCenter;',
        '  vSize = aSize;',
        '  vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      ].join('\n'));

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', [
        '#include <common>',
        'varying vec3 vCenter;',
        'varying vec3 vSize;',
        'varying vec3 vWorldPos;',
        'uniform float uRoomLight;',
        'float ihash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      ].join('\n'))
      .replace('#include <map_fragment>', [
        '#include <map_fragment>',
        '  vec3 lp = vWorldPos - vCenter;',
        '  bool xFace = abs(lp.x) / max(vSize.x, 1.0) > abs(lp.z) / max(vSize.z, 1.0);',
        '  float width = xFace ? vSize.z : vSize.x;',
        '  float along = xFace ? lp.z : lp.x;',
        '  float uu = along / max(width, 1.0) + 0.5;',
        '  float vv = (lp.y + vSize.y * 0.5) / max(vSize.y, 1.0);',
        '  float cols = max(2.0, floor(width / 5.5));',
        '  float rows = max(2.0, floor(vSize.y / 4.0));',
        '  vec2 cell = vec2(uu * cols, floor(vv * rows));',
        '  vec2 f = fract(vec2(uu * cols, vv * rows));',
        '  float glass = step(0.14, f.x) * step(f.x, 0.86) * step(0.18, f.y) * step(f.y, 0.80);',
        '  // ray from the eye through the window into a room 5 m deep',
        '  vec3 V = normalize(vWorldPos - cameraPosition);',
        '  vec3 nrm = xFace ? vec3(sign(lp.x), 0.0, 0.0) : vec3(0.0, 0.0, sign(lp.z));',
        '  float depth = 5.0 / max(-dot(V, nrm), 0.15);',
        '  vec3 hit = lp + V * depth;',
        '  float hu = (xFace ? hit.z : hit.x) / 5.0;',
        '  float hv = hit.y / 3.6;',
        '  vec2 room = fract(vec2(hu, hv));',
        '  float into = clamp(-dot(hit - lp, nrm) / 5.0, 0.0, 1.0);',
        '  float on = step(0.42, ihash(cell));',
        '  vec3 wall = mix(vec3(0.055, 0.06, 0.07), vec3(0.30, 0.27, 0.22), room.x);',
        '  wall = mix(wall, vec3(0.045, 0.042, 0.038), step(room.y, 0.22));',
        '  wall = mix(wall, vec3(0.62, 0.55, 0.42), step(0.88, room.y));',
        '  vec3 warm = vec3(1.0, 0.80, 0.52);',
        '  vec3 roomCol = wall + warm * on * (0.55 - into * 0.35);',
        '  vec3 facade = vec3(0.28, 0.30, 0.33);',
        '  vec3 face = mix(facade, roomCol, glass);',
        '  diffuseColor.rgb = face;',
        '  if (lp.y > vSize.y * 0.49) { diffuseColor.rgb = vec3(0.055, 0.06, 0.07); }',
      ].join('\n'))
      .replace('#include <emissivemap_fragment>', [
        '#include <emissivemap_fragment>',
        '  totalEmissiveRadiance += glass * warm * on * 0.45 * uRoomLight;',
      ].join('\n'));
  };
  return mat;
}

// Push one axis-aligned box into shared arrays. Side faces only carry the
// attributes interior mapping needs.
function pushBox(a, cx, y0, cz, w, h, d) {
  const cy = y0 + h * 0.5;
  const hw = w * 0.5, hd = d * 0.5;
  const faces = [
    { n: [1, 0, 0], q: [[hw, -h / 2, -hd], [hw, -h / 2, hd], [hw, h / 2, hd], [hw, h / 2, -hd]] },
    { n: [-1, 0, 0], q: [[-hw, -h / 2, hd], [-hw, -h / 2, -hd], [-hw, h / 2, -hd], [-hw, h / 2, hd]] },
    { n: [0, 0, 1], q: [[hw, -h / 2, hd], [-hw, -h / 2, hd], [-hw, h / 2, hd], [hw, h / 2, hd]] },
    { n: [0, 0, -1], q: [[-hw, -h / 2, -hd], [hw, -h / 2, -hd], [hw, h / 2, -hd], [-hw, h / 2, -hd]] },
    { n: [0, 1, 0], q: [[-hw, h / 2, -hd], [hw, h / 2, -hd], [hw, h / 2, hd], [-hw, h / 2, hd]] },
  ];
  const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const face of faces) {
    const order = [0, 1, 2, 0, 2, 3];
    for (const k of order) {
      const q = face.q[k];
      a.pos.push(cx + q[0], cy + q[1], cz + q[2]);
      a.nor.push(face.n[0], face.n[1], face.n[2]);
      a.uv.push(uvs[k][0], uvs[k][1]);
      a.center.push(cx, cy, cz);
      a.size.push(w, h, d);
    }
  }
}

function buildDistrict(scene, world) {
  const N = 9;
  const grid = waveCollapse(20261227, N);
  const STEP = 40;
  const cx0 = 4720, cz0 = -1750;
  const a = { pos: [], nor: [], uv: [], center: [], size: [] };
  const heightAt = world && world.terrainHeight ? world.terrainHeight : () => 60;
  let minH = Infinity, maxH = -Infinity;
  let count = 0;

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const tile = grid[j * N + i];
      if (!tile) continue;
      const x = cx0 + (i - N / 2) * STEP;
      const z = cz0 + (j - N / 2) * STEP;
      const base = heightAt(x, z);
      if (!Number.isFinite(base) || base < 8) continue;
      if (Math.hypot(x - 3600, z + 2800) < 1500) continue;
      const w = 20 + (tile.kind === 'tall' ? 6 : 0);
      const d = 20 + (tile.kind === 'mid' ? 4 : 0);
      pushBox(a, x, base - 4, z, w, tile.h + 4, d);
      minH = Math.min(minH, base);
      maxH = Math.max(maxH, base + tile.h);
      count++;
    }
  }
  if (!count) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(a.nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
  geo.setAttribute('aCenter', new THREE.Float32BufferAttribute(a.center, 3));
  geo.setAttribute('aSize', new THREE.Float32BufferAttribute(a.size, 3));

  const mesh = new THREE.Mesh(geo, interiorMaterial(1));
  mesh.frustumCulled = false;
  mesh.name = 'oldTown';
  scene.add(mesh);
  return { mesh, count, minH, maxH, tiles: grid };
}

// --------------------------------------------- jet air effects
function wingVortexMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uIntensity: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      float h1(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      void main() {
        float tail = 1.0 - smoothstep(0.0, 1.0, vUv.y);
        float streak = 0.5 + 0.5 * sin(vUv.x * 18.0 + uTime * 6.0 + vUv.y * 22.0);
        float rim = smoothstep(0.0, 0.45, 1.0 - abs(vUv.x - 0.5) * 2.0);
        float a = uIntensity * tail * (0.10 + 0.32 * streak) * rim * (0.6 + 0.4 * h1(vUv));
        gl_FragColor = vec4(0.88, 0.95, 1.0, a);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
}

function makeVortexRibbon(turns) {
  const geo = new THREE.PlaneGeometry(3.2, 66, 4, 44);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const len = 66;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = (z / len) * Math.PI * 2 * turns;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    pos.setX(i, x * ca - y * sa);
    pos.setY(i, x * sa + y * ca);
    pos.setZ(i, z + len * 0.5);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, wingVortexMaterial());
  mesh.frustumCulled = false;
  return mesh;
}

function vaporConeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uIntensity: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        float band = 0.5 + 0.5 * sin(vUv.y * 30.0 - uTime * 5.0 + vUv.x * 12.566);
        float edge = smoothstep(0.0, 0.30, vUv.y) * (1.0 - smoothstep(0.82, 1.0, vUv.y));
        float a = uIntensity * edge * (0.045 + 0.12 * band);
        gl_FragColor = vec4(0.88, 0.95, 1.0, a);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
}

function shockDiamondMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uPower: { value: 0.6 }, uTime: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uPower;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float diamond = pow(0.5 + 0.5 * cos(vUv.y * 46.0 - uTime * 3.0), 9.0);
        float core = smoothstep(0.0, 0.10, vUv.y) * (1.0 - smoothstep(0.45, 1.0, vUv.y));
        vec3 col = mix(vec3(0.32, 0.58, 1.0), vec3(1.0, 0.95, 0.86), diamond);
        float a = core * (0.05 + 0.38 * diamond) * uPower;
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
}

function jetAir(jet) {
  const vortices = [];
  for (const side of [-1, 1]) {
    const m = makeVortexRibbon(side > 0 ? 3 : -3);
    m.position.set(side * 6.2, -0.15, 4.0);
    jet.group.add(m);
    vortices.push(m);
  }

  // transonic vapor cone, wrapping the fuselage behind the cockpit
  const coneGeo = new THREE.ConeGeometry(2.4, 8.0, 26, 1, true);
  coneGeo.rotateX(-Math.PI / 2);
  const coneMat = vaporConeMaterial();
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.position.set(0, 0.05, -0.4);
  cone.frustumCulled = false;
  jet.group.add(cone);

  // shock diamonds in both exhaust plumes
  const diamonds = [];
  for (const side of [-1, 1]) {
    const g = new THREE.CylinderGeometry(0.18, 0.38, 5.5, 14, 1, true);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, 2.75);
    const mesh = new THREE.Mesh(g, shockDiamondMaterial());
    mesh.position.set(side * 0.52, 0, 6.9);
    mesh.frustumCulled = false;
    jet.group.add(mesh);
    diamonds.push(mesh);
  }
  return { vortices, cone, diamonds };
}

// ------------------------------------------------------------------ boot
function attach(sf) {
  const { scene, jet, state, world } = sf;
  const out = {};

  out.ground = splatGround(scene);
  out.sky = skyScatter(scene);
  out.district = buildDistrict(scene, world);
  out.air = jetAir(jet);

  const cone = out.air.cone;
  const diamonds = out.air.diamonds;
  const vortices = out.air.vortices;
  const jetVapor = jet.vaporMaterial ? jet.vaporMaterial.uniforms : null;
  let t = 0;

  function frame() {
    requestAnimationFrame(frame);
    const dt = 1 / 60;
    t += dt;

    // How hard the jet is pulling: the vapor shader already knows.
    let g = 0;
    if (jetVapor && jetVapor.uIntensity) g = Math.min(1, jetVapor.uIntensity.value);
    const mach = Math.min(1.4, (state.speed || 0) / 340);

    for (const v of vortices) {
      v.material.uniforms.uTime.value = t;
      v.material.uniforms.uIntensity.value = 0.08 + g * 0.62;
    }

    const coneI = Math.max(0, (mach - 0.62) / 0.5) * 0.5 + g * 0.35;
    cone.material.uniforms.uTime.value = t;
    cone.material.uniforms.uIntensity.value = Math.min(0.7, coneI);
    cone.visible = coneI > 0.02;

    const power = 0.30 + mach * 0.40 + g * 0.18;
    for (const d of diamonds) {
      d.material.uniforms.uTime.value = t;
      d.material.uniforms.uPower.value = Math.min(0.9, power);
    }

    if (interiorAttrs.light) {
      interiorAttrs.light.value = 0.55 + mach * 0.2;
    }
  }
  frame();

  return out;
}

// main.js exposes its objects once, at the end of the first script run.
let tries = 0;
const wait = setInterval(() => {
  tries++;
  const sf = window.__skyforge;
  if (sf && sf.jet) {
    clearInterval(wait);
    try {
      window.__skyforgeExtras = attach(sf);
      console.info('[skyforge] extras on: splat, rayleigh, wfc, interior, vortices, cone, diamonds');
    } catch (err) {
      console.warn('[skyforge] extras failed', err);
    }
  } else if (tries > 300) {
    clearInterval(wait);
    console.warn('[skyforge] extras: no game object found');
  }
}, 50);
