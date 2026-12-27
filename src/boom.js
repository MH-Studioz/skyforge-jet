import * as THREE from 'three';

// Explosion visuals: a white flash, three growing fireballs, an expanding
// shockwave ring and dark smoke.
//
// The fireballs are real spheres with a hot shader, so a blast reads as a ball
// of fire instead of a puff of flat dots. The smoke uses soft sprites with
// normal blending: with additive blending a dark colour adds almost nothing,
// so the old smoke was invisible.
export function createBoom(scene, opts = {}) {
  const maxBalls = opts.balls ?? 12;
  const maxPuffs = opts.puffs ?? 30;

  const FIRE_VERT = `
    varying vec3 vN;
    varying vec3 vV;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal);
      vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`;

  const FIRE_FRAG = `
    uniform float uTime;
    uniform float uSeed;
    uniform float uHeat;
    uniform float uAlpha;
    varying vec3 vN;
    varying vec3 vV;
    void main() {
      float ndv = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
      float flick = 0.74 + 0.26 * sin(uTime * 26.0 + uSeed + vN.y * 9.0);
      vec3 hot = vec3(1.0, 0.97, 0.86);
      vec3 mid = vec3(1.0, 0.52, 0.12);
      vec3 cool = vec3(0.34, 0.08, 0.02);
      vec3 col = mix(hot, mid, smoothstep(0.85, 0.4, uHeat));
      col = mix(col, cool, smoothstep(0.4, 0.04, uHeat));
      float a = (0.18 + 0.82 * pow(ndv, 1.3)) * flick * uAlpha;
      gl_FragColor = vec4(col * (0.78 + 0.5 * uHeat), a);
    }`;

  const balls = [];
  const geo = new THREE.IcosahedronGeometry(1, 3);
  for (let i = 0; i < maxBalls; i++) {
    const uniforms = {
      uTime: { value: 0 },
      uSeed: { value: 0 },
      uHeat: { value: 1 },
      uAlpha: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: FIRE_VERT,
      fragmentShader: FIRE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    balls.push({ mesh, uniforms, t: 0, life: 1, r0: 1, r1: 2 });
  }

  // hollow ring for the blast wave: clear in the middle, bright at the rim
  let ringTex = null;
  function makeRingSprite(color, size) {
    if (!ringTex) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      const g = cv.getContext('2d');
      const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grd.addColorStop(0, 'rgba(255,255,255,0)');
      grd.addColorStop(0.62, 'rgba(255,255,255,0)');
      grd.addColorStop(0.8, 'rgba(255,255,255,0.85)');
      grd.addColorStop(0.92, 'rgba(255,255,255,0.25)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 128);
      ringTex = new THREE.CanvasTexture(cv);
      ringTex.colorSpace = THREE.SRGBColorSpace;
    }
    const mat = new THREE.SpriteMaterial({
      map: ringTex, color, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0.8, fog: false,
    });
    const s = new THREE.Sprite(mat);
    s.scale.setScalar(size);
    return s;
  }

  // soft grey puffs for the smoke and the dust
  const puffs = [];
  {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 3, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,0.9)');
    grd.addColorStop(0.5, 'rgba(255,255,255,0.5)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    for (let i = 0; i < maxPuffs; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex, color: 0x333333, transparent: true, depthWrite: false,
        opacity: 0, fog: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      scene.add(sp);
      puffs.push({ sp, vel: new THREE.Vector3(), t: 0, life: 1, size: 1, grow: 2 });
    }
  }

  const flashes = [];
  const rings = [];
  const smokeCols = [0x2c2823, 0x3d3831, 0x4f4840, 0x655d54];
  const off = new THREE.Vector3();
  const shot = new THREE.Vector3();
  let cursor = 0;
  let puffCursor = 0;
  let time = 0;

  function addBall(pos, scale, core) {
    const b = balls[cursor];
    cursor = (cursor + 1) % maxBalls;
    b.t = 0;
    b.life = (core ? 0.62 : 0.95) + Math.random() * 0.3;
    b.r0 = (core ? 7 : 10) * scale;
    b.r1 = (core ? 26 : 46) * scale * (0.85 + Math.random() * 0.4);
    off.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
      .multiplyScalar(core ? 4 : 18 * scale);
    b.mesh.position.copy(pos).add(off);
    b.mesh.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
    b.mesh.visible = true;
    b.uniforms.uSeed.value = Math.random() * 60;
    b.uniforms.uHeat.value = 1;
    b.uniforms.uAlpha.value = 0;
  }

  function spawnPuff(pos, vel, life, size, color) {
    const p = puffs[puffCursor];
    puffCursor = (puffCursor + 1) % maxPuffs;
    p.t = 0;
    p.life = life;
    p.size = size * 0.45;
    p.grow = 3.2;
    p.vel.copy(vel);
    p.sp.position.copy(pos);
    p.sp.material.color.setHex(color ?? 0x3a3530);
    p.sp.material.rotation = Math.random() * 6.28;
    p.sp.material.opacity = 0.85;
    p.sp.scale.setScalar(p.size);
    p.sp.visible = true;
  }

  function smokeAt(pos, count, speed, size, life, color) {
    for (let i = 0; i < count; i++) {
      shot.set(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5)
        .normalize()
        .multiplyScalar(speed * (0.25 + Math.random()));
      spawnPuff(
        pos, shot,
        life * (0.65 + Math.random() * 0.7),
        size * (0.65 + Math.random() * 0.8),
        color ?? smokeCols[i % smokeCols.length]
      );
    }
  }

  function burst(pos, scale = 1) {
    addBall(pos, scale, true);
    addBall(pos, scale, false);
    addBall(pos, scale, false);

    // a hard white flash for the first frames
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: ballGlow(), color: 0xfff4d2, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0.9, fog: false,
    }));
    flash.position.copy(pos);
    flash.scale.setScalar(30 * scale);
    scene.add(flash);
    flashes.push({ sprite: flash, t: 0, life: 0.26, size: 78 * scale });

    const ring = makeRingSprite(0xffe3a8, 20 * scale);
    ring.position.copy(pos);
    scene.add(ring);
    rings.push({ sprite: ring, t: 0, scale });

    smokeAt(pos, 30, 46 * scale, 14 * scale, 3.0);
    smokeAt(pos, 10, 30, 9 * scale, 2.0, 0x8f877a);
  }

  let glowTex = null;
  function ballGlow() {
    if (!glowTex) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const g = cv.getContext('2d');
      const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(0.35, 'rgba(255,255,255,0.5)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
      glowTex = new THREE.CanvasTexture(cv);
      glowTex.colorSpace = THREE.SRGBColorSpace;
    }
    return glowTex;
  }

  function drop(list, i, sprite) {
    if (sprite.parent) sprite.parent.remove(sprite);
    sprite.material.dispose();
    list.splice(i, 1);
  }

  function update(dt) {
    time += dt;

    for (const b of balls) {
      if (!b.mesh.visible) continue;
      b.t += dt;
      const k = b.t / b.life;
      if (k >= 1) { b.mesh.visible = false; continue; }
      const grow = 1 - Math.pow(1 - k, 2);
      const r = b.r0 + (b.r1 - b.r0) * grow;
      b.mesh.scale.set(r, r * 0.9, r);
      b.mesh.position.y += 12 * dt;
      b.uniforms.uTime.value = time;
      b.uniforms.uHeat.value = Math.pow(1 - k, 1.4);
      b.uniforms.uAlpha.value =
        Math.min(1, k / 0.07) * (1 - Math.max(0, (k - 0.45) / 0.55));
    }

    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      f.t += dt;
      const k = f.t / f.life;
      if (k >= 1) { drop(flashes, i, f.sprite); continue; }
      f.sprite.scale.setScalar(f.size * (0.45 + 1.1 * k));
      f.sprite.material.opacity = 0.9 * (1 - k) * (1 - k);
    }

    for (let i = rings.length - 1; i >= 0; i--) {
      const s = rings[i];
      s.t += dt;
      const k = s.t / 0.8;
      if (k >= 1) { drop(rings, i, s.sprite); continue; }
      const r = (24 + k * 190) * s.scale;
      s.sprite.scale.set(r, r, r);
      s.sprite.material.opacity = 0.75 * (1 - k) * (1 - k);
    }

    for (const p of puffs) {
      if (!p.sp.visible) continue;
      p.t += dt;
      const k = p.t / p.life;
      if (k >= 1) { p.sp.visible = false; continue; }
      p.vel.multiplyScalar(1 - Math.min(0.9 * dt, 1));
      p.vel.y += 3 * dt;
      p.sp.position.addScaledVector(p.vel, dt);
      const r = p.size * (1 + p.grow * (1 - Math.pow(1 - k, 2)));
      p.sp.scale.setScalar(r);
      p.sp.material.opacity = 0.85 * Math.min(1, k / 0.06) * Math.pow(1 - k, 1.4);
    }
  }

  function clear() {
    for (const b of balls) b.mesh.visible = false;
    for (const p of puffs) { p.sp.visible = false; p.sp.material.opacity = 0; }
    for (let i = flashes.length - 1; i >= 0; i--) drop(flashes, i, flashes[i].sprite);
    for (let i = rings.length - 1; i >= 0; i--) drop(rings, i, rings[i].sprite);
  }

  return { burst, smokeAt, update, clear };
}
