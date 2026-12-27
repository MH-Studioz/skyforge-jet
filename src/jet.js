import * as THREE from 'three';

// ------------------------------------------------------------ particle pool
// One Points object, a fixed pool, additive soft dots.
export class ParticleField {
  constructor(scene, max = 6000) {
    this.max = max;
    this.cursor = 0;
    this.time = 0;
    this.wind = new Float32Array(max);

    this.positions = new Float32Array(max * 3);
    this.colors = new Float32Array(max * 3);
    this.sizes = new Float32Array(max);
    this.alphas = new Float32Array(max);

    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.lifeMax = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.baseSize = new Float32Array(max);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));

    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 500 } },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uScale;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aAlpha > 0.001 ? aSize * uScale / max(-mv.z, 1.0) : 0.0;
        }`,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d) * 2.0;
          if (r > 1.0) discard;
          float a = pow(1.0 - r, 1.7) * vAlpha;
          gl_FragColor = vec4(vColor, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });

    this.geo = geo;
    this.live = 0;
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.material = mat;
  }

  setViewportHeight(px) {
    this.material.uniforms.uScale.value = px * 0.5;
  }

  spawn(pos, vel, opts = {}) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;

    const p = i * 3;
    this.positions[p] = pos.x;
    this.positions[p + 1] = pos.y;
    this.positions[p + 2] = pos.z;
    this.vel[p] = vel.x;
    this.vel[p + 1] = vel.y;
    this.vel[p + 2] = vel.z;

    const col = opts.color || 0xffffff;
    this.colors[p] = ((col >> 16) & 255) / 255;
    this.colors[p + 1] = ((col >> 8) & 255) / 255;
    this.colors[p + 2] = (col & 255) / 255;

    const life = opts.life ?? 1;
    this.life[i] = life;
    this.lifeMax[i] = life;
    this.drag[i] = opts.drag ?? 0.6;
    this.grow[i] = opts.grow ?? 0;
    this.baseSize[i] = opts.size ?? 1;
    this.sizes[i] = this.baseSize[i];
    this.alphas[i] = opts.alpha ?? 1;
    this.wind[i] = opts.wind ? 1 : 0;
    this.live++;
  }

  update(dt) {
    // Nothing alive: skip the whole loop and the buffer uploads.
    if (this.live <= 0) return;
    this.time += dt;
    const now = this.time;
    const pos = this.positions, vel = this.vel;
    let live = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.alphas[i] = 0; continue; }
      live++;

      const p = i * 3;
      // smoke in a cross wind curls and twists as it rises
      if (this.wind[i] > 0) {
        const x = pos[p], y = pos[p + 1], z = pos[p + 2];
        vel[p] += Math.sin(y * 0.055 + now * 2.1 + z * 0.03) * 26 * dt;
        vel[p + 1] += (1.8 + Math.sin(x * 0.04 + now * 1.3) * 1.2) * 6 * dt;
        vel[p + 2] += Math.cos(y * 0.05 - now * 1.7 + x * 0.03) * 26 * dt;
      }
      const damp = 1 - Math.min(this.drag[i] * dt, 1);
      vel[p] *= damp;
      vel[p + 1] *= damp;
      vel[p + 2] *= damp;

      pos[p] += vel[p] * dt;
      pos[p + 1] += vel[p + 1] * dt;
      pos[p + 2] += vel[p + 2] * dt;

      const t = this.life[i] / this.lifeMax[i];
      this.alphas[i] = t * t;
      this.sizes[i] = this.baseSize[i] * (1 + this.grow[i] * (1 - t));
    }
    this.live = live;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
    this.alphas.fill(0);
    this.live = 0;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}

// --------------------------------------------------------------- vapor
// A ribbon behind each wing tip. The fragment shader ray-marches the ribbon,
// so the trail reads as a soft volume instead of a flat card.
const vaporVert = `
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;

const vaporFrag = (steps) => `
uniform float uTime;
uniform float uIntensity;
uniform vec3 uColor;
varying vec2 vUv;
varying vec3 vWorld;

float hash(vec3 p) {
  return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash(i);
  float n100 = hash(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
}

void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWorld - ro);

  // ray-march the vapor volume
  float acc = 0.0;
  for (int i = 0; i < ${steps}; i++) {
    float s = (float(i) + 0.5) / float(${steps});
    vec3 p = vWorld + rd * (s * 14.0 - 7.0);
    p.z += uTime * 45.0;
    acc += noise3(p * 0.085);
  }
  acc /= float(${steps});
  acc = smoothstep(0.42, 0.86, acc);

  float along = pow(vUv.y, 1.4);
  float edge = 1.0 - abs(vUv.x - 0.5) * 2.0;
  float a = acc * along * smoothstep(0.0, 0.45, edge) * uIntensity * 0.9;

  gl_FragColor = vec4(uColor, a);
}`;

function vaporRibbonMaterial(low) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1 },
      uColor: { value: new THREE.Color(0xeaf6ff) },
    },
    vertexShader: vaporVert,
    fragmentShader: vaporFrag(low ? 6 : 10),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
}

function makeRibbon(material, width, length, x, y, z) {
  const geo = new THREE.PlaneGeometry(width, length, 1, 20);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z + length * 0.5);
  mesh.frustumCulled = false;
  return mesh;
}

// ---------------------------------------------------------------- jet
function wingGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0.7, 2.4);
  s.lineTo(7.0, 0.4);
  s.lineTo(7.0, -1.1);
  s.lineTo(0.7, -2.6);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.24, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -0.12, 0);
  return geo;
}

function tailGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-1.5, 0);
  s.lineTo(1.6, 0);
  s.lineTo(1.2, 2.5);
  s.lineTo(-0.5, 2.5);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: false });
  geo.rotateY(Math.PI / 2);
  return geo;
}

// Soft round glow, used for the navigation lights and the beacons.
let glowTex = null;
export function glowSprite(color, size) {
  if (!glowTex) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.3, 'rgba(255,255,255,0.45)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    glowTex = new THREE.CanvasTexture(cv);
    glowTex.colorSpace = THREE.SRGBColorSpace;
  }
  const mat = new THREE.SpriteMaterial({
    map: glowTex, color, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0.95, fog: false,
  });
  const s = new THREE.Sprite(mat);
  s.scale.setScalar(size);
  return s;
}

export function buildJet(opts = {}) {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x8a95a2, metalness: 0.72, roughness: 0.34, envMapIntensity: 1.6,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1d2228, metalness: 0.9, roughness: 0.42, envMapIntensity: 1.1,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xb63b34, metalness: 0.5, roughness: 0.4,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x16303f, metalness: 0.2, roughness: 0.05,
    transparent: true, opacity: 0.72, envMapIntensity: 2.2,
    emissive: new THREE.Color(0x0d3a4c), emissiveIntensity: 0.55,
  });

  // fuselage (forward is -Z)
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.76, 9.2, 20), bodyMat);
  fus.rotation.x = -Math.PI / 2;
  group.add(fus);

  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.9, 3.4, 20), bodyMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -6.3;
  group.add(nose);

  const tailCone = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.56, 2.4, 20), darkMat);
  tailCone.rotation.x = -Math.PI / 2;
  tailCone.position.z = 5.8;
  group.add(tailCone);

  // cockpit
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.72, 18, 14), glassMat);
  canopy.scale.set(1, 0.72, 2.4);
  canopy.position.set(0, 0.66, -2.6);
  group.add(canopy);

  // lit cockpit: instrument glow and a small HUD light, warm against dusk
  const cockpitMat = new THREE.MeshBasicMaterial({
    color: 0x5fdcff, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.34), cockpitMat);
  panel.rotation.x = -Math.PI / 2 + 0.35;
  panel.position.set(0, 0.52, -2.2);
  group.add(panel);
  const hudTint = new THREE.MeshBasicMaterial({
    color: 0xffb347, transparent: true, opacity: 0.45,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const hudLine = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.05), hudTint);
  hudLine.position.set(0, 0.62, -2.35);
  hudLine.rotation.x = -0.5;
  group.add(hudLine);
  const cockpitLamp = glowSprite(0x8fe6ff, 1.5);
  cockpitLamp.position.set(0, 0.78, -2.3);
  group.add(cockpitLamp);

  // wings
  const wingGeo = wingGeometry();
  const wingR = new THREE.Mesh(wingGeo, bodyMat);
  wingR.position.set(0.2, -0.1, 0.4);
  group.add(wingR);

  const wingL = new THREE.Mesh(wingGeo, bodyMat);
  wingL.scale.x = -1;
  wingL.position.set(-0.2, -0.1, 0.4);
  group.add(wingL);

  // wing stripes
  const stripeGeo = new THREE.BoxGeometry(0.9, 0.08, 2.2);
  for (const side of [-1, 1]) {
    const stripe = new THREE.Mesh(stripeGeo, trimMat);
    stripe.position.set(side * 4.6, 0.06, 0.6);
    stripe.rotation.y = side * 0.42;
    group.add(stripe);
  }

  // tails
  const tailGeo = tailGeometry();
  for (const side of [-1, 1]) {
    const fin = new THREE.Mesh(tailGeo, bodyMat);
    fin.position.set(side * 0.95, 0.15, 3.6);
    fin.rotation.z = side * 0.16;
    group.add(fin);

    const stab = new THREE.Mesh(wingGeo, bodyMat);
    stab.scale.set(side * 0.42, 0.42, 0.42);
    stab.position.set(side * 0.6, 0, 4.2);
    group.add(stab);
  }

  // intakes
  for (const side of [-1, 1]) {
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.62, 2.6), darkMat);
    intake.position.set(side * 0.82, -0.18, -0.8);
    group.add(intake);
  }

  // engines + flames
  const flames = [];
  for (const side of [-1, 1]) {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.5, 1.2, 16), darkMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(side * 0.52, 0, 6.4);
    group.add(nozzle);

    const core = new THREE.Mesh(new THREE.CircleGeometry(0.38, 16), new THREE.MeshBasicMaterial({ color: 0x8fd8ff }));
    core.position.set(side * 0.52, 0, 6.95);
    core.rotation.y = Math.PI;
    group.add(core);

    const flameGeo = new THREE.ConeGeometry(0.4, 3.6, 14, 1, true);
    flameGeo.rotateX(Math.PI / 2);
    flameGeo.translate(0, 0, 1.8);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0x7fc4ff, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(side * 0.52, 0, 6.9);
    group.add(flame);
    flames.push(flame);
  }

  // ---- lights: red port, green starboard, white tail strobe, nose light
  const navLights = [];
  const navRed = glowSprite(0xff3a2a, 1.7);
  navRed.position.set(-6.9, 0.06, 0.5);
  group.add(navRed);
  navLights.push(navRed);
  const navGreen = glowSprite(0x35ff7a, 1.7);
  navGreen.position.set(6.9, 0.06, 0.5);
  group.add(navGreen);
  navLights.push(navGreen);

  const strobe = glowSprite(0xffffff, 2.6);
  strobe.position.set(0, 0.5, 5.4);
  group.add(strobe);

  const noseLamp = glowSprite(0xfff0cc, 1.6);
  noseLamp.position.set(0, -0.35, -6.2);
  group.add(noseLamp);

  // ---- moving control surfaces: rudder and flaps
  const rudderPivot = new THREE.Group();
  rudderPivot.position.set(0, 1.15, 5.45);
  const rudder = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.5, 0.9), bodyMat);
  rudder.position.z = 0.45;
  rudderPivot.add(rudder);
  group.add(rudderPivot);

  const flaps = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 4.0, -0.14, 1.5);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.07, 0.66), bodyMat);
    panel.position.z = 0.33;
    pivot.add(panel);
    group.add(pivot);
    flaps.push(pivot);
  }

  // vapor
  const vaporMat = vaporRibbonMaterial(!!opts.low);
  const vapor = new THREE.Group();
  vapor.add(makeRibbon(vaporMat, 3.4, 34, 5.6, -0.1, 0.6));
  vapor.add(makeRibbon(vaporMat, 3.4, 34, -5.6, -0.1, 0.6));
  group.add(vapor);

  return {
    group,
    vapor,
    vaporMaterial: vaporMat,
    nozzleLocal: [new THREE.Vector3(0.52, 0, 7.2), new THREE.Vector3(-0.52, 0, 7.2)],
    setThrottle(t) {
      for (const f of flames) {
        f.scale.set(0.7 + t * 0.6, 0.7 + t * 0.6, 0.35 + t * 1.5);
        f.material.opacity = 0.22 + t * 0.55;
      }
    },
    setControls(rudderIn, flapIn) {
      rudderPivot.rotation.y = -rudderIn * 0.45;
      for (const f of flaps) f.rotation.x = flapIn * 0.8;
    },
    update(t) {
      // tail strobe: a bright double flash every second
      const ph = (t * 0.9) % 1;
      strobe.visible = ph < 0.06 || (ph > 0.13 && ph < 0.19);
      // nav lights breathe a little so they read at distance
      for (const l of navLights) {
        l.material.opacity = 0.7 + 0.28 * Math.sin(t * 3.1 + l.position.x);
      }
      cockpitMat.opacity = 0.38 + 0.14 * Math.sin(t * 2.0);
      hudTint.opacity = 0.3 + 0.18 * Math.sin(t * 2.6 + 1.0);
      noseLamp.material.opacity = 0.55 + 0.1 * Math.sin(t * 1.4);
    },
  };
}

// ------------------------------------------------------------- targets
export function makeDrone() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0x2b3138, metalness: 0.9, roughness: 0.35, envMapIntensity: 1.4,
  });
  const glow = new THREE.MeshBasicMaterial({ color: 0xff4433 });

  const hull = new THREE.Mesh(new THREE.CapsuleGeometry(1.1, 6, 6, 12), mat);
  hull.rotation.x = Math.PI / 2;
  g.add(hull);

  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.28, 2.3), mat);
    wing.position.set(side * 2.9, 0, 0.4);
    wing.rotation.y = side * 0.25;
    g.add(wing);
  }

  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 10), glow);
  eye.position.z = -3.4;
  g.add(eye);

  g.scale.setScalar(1.9);
  return g;
}

// Enemy fighter: dark, red-trimmed, built to read at distance.
export function makeEnemy() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0x3a3f45, metalness: 0.8, roughness: 0.38, envMapIntensity: 1.4,
  });
  const red = new THREE.MeshStandardMaterial({
    color: 0x9c2b23, metalness: 0.5, roughness: 0.45,
  });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.7, 10, 12), mat);
  body.rotation.x = -Math.PI / 2;
  g.add(body);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.9, 3.6, 12), mat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -6.6;
  g.add(nose);

  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.24, 3.2), mat);
    wing.position.set(side * 4.2, -0.1, 0.8);
    wing.rotation.y = side * 0.34;
    g.add(wing);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 0.8), red);
    stripe.position.set(side * 5.6, 0.1, 1.0);
    stripe.rotation.y = side * 0.34;
    g.add(stripe);

    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.6, 2.0), red);
    fin.position.set(side * 1.1, 1.5, 4.2);
    fin.rotation.z = side * 0.2;
    g.add(fin);
  }

  const tail = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.2, 1.6), mat);
  tail.position.set(0, 0.2, 4.6);
  g.add(tail);

  const glow = new THREE.Mesh(
    new THREE.CircleGeometry(0.6, 12),
    new THREE.MeshBasicMaterial({ color: 0xff5a2a })
  );
  glow.position.z = 5.2;
  glow.rotation.y = Math.PI;
  g.add(glow);

  const lamp = glowSprite(0xff4a2a, 4.0);
  lamp.position.set(0, 0.4, 4.8);
  g.add(lamp);

  g.scale.setScalar(1.5);
  return g;
}

export function makeMissile() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 2.6, 10),
    new THREE.MeshStandardMaterial({ color: 0xcfd6dd, metalness: 0.7, roughness: 0.3 })
  );
  body.rotation.x = Math.PI / 2;
  g.add(body);

  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 0.7, 10),
    new THREE.MeshStandardMaterial({ color: 0xc23b34, metalness: 0.6, roughness: 0.4 })
  );
  tip.rotation.x = -Math.PI / 2;
  tip.position.z = -1.6;
  g.add(tip);
  return g;
}
