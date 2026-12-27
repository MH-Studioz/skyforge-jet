import * as THREE from 'three';
import { terrainHeight } from './world.js?v=20';

// Real rigid-body physics for the debris of an explosion, with Rapier
// (https://github.com/dimforge/rapier). The module loads the WebAssembly build
// from a CDN. If that fails, it returns null and the game keeps playing without
// debris, so a slow network can never break the page.

const RAPIER_URL = 'https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.21.0/dist/rapier.mjs';

const TERRAIN_SIZE = 30000;   // same square as the terrain mesh
const GRID = 120;             // samples per side for the collision mesh
const WATER_Y = 1.5;          // debris under this line is gone
const GRAVITY = -24;          // a little stronger than Earth, to look right
const STEP = 1 / 60;

export async function createPhysics(opts = {}) {
  const { scene, maxDebris = 48, onSplash } = opts;

  let RAPIER;
  try {
    const mod = await import(RAPIER_URL);
    RAPIER = mod.default ?? mod;
    await RAPIER.init();
  } catch (err) {
    console.warn('[skyforge] Rapier did not load, debris is off.', err);
    return null;
  }

  const world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
  world.timestep = STEP;

  // ---- ground: one static triangle mesh built from the terrain function
  {
    const half = TERRAIN_SIZE / 2;
    const step = TERRAIN_SIZE / GRID;
    const verts = new Float32Array((GRID + 1) * (GRID + 1) * 3);
    let p = 0;
    for (let j = 0; j <= GRID; j++) {
      for (let i = 0; i <= GRID; i++) {
        const x = -half + i * step;
        const z = -half + j * step;
        verts[p++] = x;
        verts[p++] = Math.max(terrainHeight(x, z), -400);
        verts[p++] = z;
      }
    }
    const idx = [];
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const a = i + j * (GRID + 1);
        const b = a + 1;
        const c = a + GRID + 1;
        const d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const ground = world.createCollider(
      RAPIER.ColliderDesc.trimesh(verts, new Uint32Array(idx)).setFriction(0.9)
    );
    ground.setRestitution(0.2);
  }

  // ---- debris pieces, made once and reused
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f35, metalness: 0.85, roughness: 0.45, envMapIntensity: 1.2,
    flatShading: true,
  });
  const hotMat = new THREE.MeshStandardMaterial({
    color: 0x241a14, metalness: 0.7, roughness: 0.55,
    emissive: new THREE.Color(0xff5a1e), emissiveIntensity: 0.55, flatShading: true,
  });
  // A drone is about 20 m across, so its broken pieces read at 3 to 6 m.
  const geos = [
    new THREE.BoxGeometry(3.6, 0.7, 5.2),
    new THREE.BoxGeometry(2.2, 1.0, 3.0),
    new THREE.BoxGeometry(4.8, 0.6, 2.4),
  ];

  const items = [];
  const cursor = { i: 0 };

  for (let i = 0; i < maxDebris; i++) {
    const mesh = new THREE.Mesh(geos[i % geos.length], i % 3 === 0 ? hotMat : plateMat);
    mesh.visible = false;
    mesh.frustumCulled = true;
    scene.add(mesh);

    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(0, -30000, 0)
        .setLinearDamping(0.02)
        .setAngularDamping(0.25)
        .setCcdEnabled(false)
    );
    body.sleep();
    const collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(1.7, 0.35, 2.0)
        .setRestitution(0.34)
        .setFriction(0.85)
        .setDensity(2.4),
      body
    );
    items.push({ mesh, body, collider, live: false, life: 0 });
  }

  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();

  function burst(pos, scale = 1) {
    const count = Math.max(3, Math.min(items.length, Math.round(4 + 4 * scale)));
    for (let n = 0; n < count; n++) {
      const it = items[cursor.i];
      cursor.i = (cursor.i + 1) % items.length;

      // a random spin, then a push away from the explosion
      q.setFromEuler(new THREE.Euler(
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2
      ));
      v.set(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5)
        .normalize()
        .multiplyScalar((28 + Math.random() * 46) * Math.min(scale, 1.8));

      it.body.setTranslation({ x: pos.x, y: pos.y, z: pos.z }, true);
      it.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      it.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
      it.body.setAngvel({
        x: (Math.random() - 0.5) * 9,
        y: (Math.random() - 0.5) * 9,
        z: (Math.random() - 0.5) * 9,
      }, true);
      it.body.wakeUp();

      const s = 0.7 + Math.random() * 0.8;
      it.mesh.scale.setScalar(s);
      it.mesh.visible = true;
      it.live = true;
      it.life = 26;
    }
  }

  function park(it) {
    it.live = false;
    it.mesh.visible = false;
    it.body.setTranslation({ x: 0, y: -30000, z: 0 }, false);
    it.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    it.body.sleep();
  }

  let acc = 0;

  function update(dt) {
    acc = Math.min(acc + dt, 0.2);
    let n = 0;
    while (acc >= STEP && n < 4) {
      world.step();
      acc -= STEP;
      n++;
    }

    for (const it of items) {
      if (!it.live) continue;
      it.life -= dt;

      const t = it.body.translation();
      const r = it.body.rotation();

      if (t.y < WATER_Y) {
        if (onSplash) onSplash(t.x, t.y, t.z);
        park(it);
        continue;
      }
      if (it.life <= 0) { park(it); continue; }

      it.mesh.position.set(t.x, t.y, t.z);
      it.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }
  }

  function reset() {
    for (const it of items) if (it.live) park(it);
    acc = 0;
  }

  return { burst, update, reset, world, get live() { return items.filter((i) => i.live).length; } };
}
