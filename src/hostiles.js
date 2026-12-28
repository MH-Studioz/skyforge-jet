import * as THREE from 'three';

// Flak guns at the port and the two bases. They track the jet, fire tracer
// bursts and burst shells in the air near it. Each gun can be knocked out by
// an explosion close to it.
//
// A phone has to draw these too, so each gun is ONE mesh with its parts baked
// into one geometry (one draw call per gun, one shared material). Guns far
// away are hidden, so they cost nothing until the jet comes near.
const RANGE = 2900;
const CULL = 6000;

// Bake a list of {geo, matrix, color} into one flat geometry with per-vertex
// colours. No extra module and no per-part draw calls.
function mergeParts(parts) {
  const geos = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    g.applyMatrix4(p.matrix);
    return g;
  });
  let count = 0;
  for (const g of geos) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  let at = 0;
  for (let i = 0; i < geos.length; i++) {
    const g = geos[i];
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, at * 3);
    nor.set(g.attributes.normal.array, at * 3);
    c.setHex(parts[i].color);
    for (let k = 0; k < n; k++) {
      col[(at + k) * 3] = c.r;
      col[(at + k) * 3 + 1] = c.g;
      col[(at + k) * 3 + 2] = c.b;
    }
    at += n;
    g.dispose();
    parts[i].geo.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

function gunGeometry() {
  const m = new THREE.Matrix4();
  const barrel = new THREE.CylinderGeometry(1.7, 2.1, 26, 8);
  barrel.rotateX(Math.PI / 2);
  barrel.translate(0, 16, -12);
  return mergeParts([
    {
      geo: new THREE.CylinderGeometry(12, 15, 9, 10),
      matrix: m.clone().makeTranslation(0, 4.5, 0),
      color: 0x4b4f45,
    },
    {
      geo: new THREE.BoxGeometry(15, 11, 19),
      matrix: m.clone().makeTranslation(0, 14, 0),
      color: 0x42463d,
    },
    { geo: barrel, matrix: new THREE.Matrix4(), color: 0x24282a },
  ]);
}

export function createHostiles(scene, sites) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.72, metalness: 0.45,
  });
  const geometry = gunGeometry();

  const group = new THREE.Group();
  scene.add(group);
  const guns = [];
  const aim = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const muzzle = new THREE.Vector3();
  const fwd = new THREE.Vector3();

  for (const site of sites) {
    for (const s of site.spots) {
      const p = site.group.localToWorld(new THREE.Vector3(s[0], s[1], s[2]));
      const obj = new THREE.Mesh(geometry, material);
      obj.position.copy(p);
      group.add(obj);
      guns.push({
        obj, pos: p.clone(), cd: 1 + Math.random() * 3,
        yaw: Math.random() * Math.PI * 2, alive: true,
      });
    }
  }

  function fire(gun, jetPos, o) {
    gun.cd = 1.7 + Math.random() * 2.3;
    muzzledFrom(gun);

    // aim a little way off the jet, so most bursts are near misses
    aim.copy(jetPos);
    aim.x += (Math.random() - 0.5) * 130;
    aim.y += (Math.random() - 0.5) * 90 + 20;
    aim.z += (Math.random() - 0.5) * 130;

    dir.copy(aim).sub(muzzle).normalize();
    if (o.particles) {
      for (let i = 0; i < 6; i++) {
        const t = 0.04 + i * 0.07;
        const p = muzzle.clone().addScaledVector(dir, 40 + t * 200);
        o.particles.spawn(p, dir.clone().multiplyScalar(1500), {
          color: 0xffe0a0, life: 0.55, size: 3.4, drag: 0.1,
        });
        o.particles.spawn(p, dir.clone().multiplyScalar(1520), {
          color: 0xffffff, life: 0.3, size: 1.6, drag: 0.1,
        });
      }
      o.particles.spawn(muzzle, new THREE.Vector3(0, 6, 0), {
        color: 0xfff0c0, life: 0.35, size: 11, grow: 2.6,
      });
      o.particles.spawn(muzzle, new THREE.Vector3(0, 6, 0), {
        color: 0xffffff, life: 0.22, size: 6, grow: 3,
      });
      // black flak puffs where the shell bursts
      for (let i = 0; i < 3; i++) {
        const p = aim.clone();
        p.x += (Math.random() - 0.5) * 40;
        p.y += (Math.random() - 0.5) * 40;
        p.z += (Math.random() - 0.5) * 40;
        o.particles.spawn(p, new THREE.Vector3(0, 0, 0), {
          color: 0x35302b, life: 1.3, size: 11, drag: 1.4, grow: 4,
        });
        o.particles.spawn(p, new THREE.Vector3(0, 0, 0), {
          color: 0xffa652, life: 0.4, size: 10, grow: 2.6,
        });
        o.particles.spawn(p, new THREE.Vector3(0, 0, 0), {
          color: 0xffffff, life: 0.2, size: 5, grow: 3,
        });
      }
    }
    if (o.sound) o.sound.flak();

    // a burst that lands close enough hurts
    if (aim.distanceTo(jetPos) < 80 && Math.random() < 0.5) {
      if (o.damage) o.damage(3 + Math.random() * 3, 'FLAK HIT');
      // Tell the HUD where the burst came from, so the red arc points at it.
      // After the damage call, so this cue is the last one written.
      if (window.__skyforgeHit) window.__skyforgeHit(aim.clone(), 'FLAK');
    }
  }

  function muzzledFrom(gun) {
    fwd.set(Math.sin(gun.yaw), 0, Math.cos(gun.yaw)).multiplyScalar(-4);
    muzzle.copy(gun.pos).add(fwd);
    muzzle.y += 16;
    return muzzle;
  }

  // hide the guns that are too far away to see
  function cull(jetPos) {
    for (const gun of guns) {
      gun.obj.visible = gun.alive && gun.pos.distanceTo(jetPos) < CULL;
    }
  }

  return {
    group,
    cull,
    get count() { return guns.filter((g) => g.alive).length; },
    update(dt, o) {
      const jetPos = o.jetPos;
      for (const gun of guns) {
        if (!gun.alive) { gun.obj.visible = false; continue; }
        const dx = jetPos.x - gun.pos.x;
        const dz = jetPos.z - gun.pos.z;
        const dist = Math.hypot(dx, dz, jetPos.y - gun.pos.y);
        gun.obj.visible = dist < CULL;
        if (dist > RANGE * 1.35) {
          gun.cd = Math.max(gun.cd, 0.6);
          continue;
        }
        // swing the gun toward the jet
        const want = Math.atan2(-dx, -dz);
        let d = want - gun.yaw;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        gun.yaw += d * Math.min(1, dt * 2.4);
        gun.obj.rotation.y = gun.yaw;

        if (dist > RANGE) continue;
        gun.cd -= dt;
        if (gun.cd <= 0) fire(gun, jetPos, o);
      }
    },
    // an explosion near a gun knocks it out; returns the hit points
    damageAt(point, radius) {
      const out = [];
      for (const gun of guns) {
        if (!gun.alive) continue;
        if (gun.pos.distanceTo(point) > radius + 60) continue;
        gun.alive = false;
        gun.obj.visible = false;
        out.push({ x: gun.pos.x, y: gun.pos.y + 12, z: gun.pos.z });
      }
      return out;
    },
    reset() {
      for (const gun of guns) {
        gun.alive = true;
        gun.obj.visible = true;
        gun.cd = 1 + Math.random() * 3;
      }
    },
  };
}
