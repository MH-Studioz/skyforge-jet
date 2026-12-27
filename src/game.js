import * as THREE from 'three';
import { terrainHeight } from './world.js?v=4';

// Flight model, weapons and targets. Everything shared with the main loop
// comes in through `env`, so this module owns no global state.
//
// env: { jet, particles, drones, missiles, state, keys, touchIn,
//        getElapsed, getMode, fx: { shake, throttle },
//        showWarn, endGame, resetDrone, debris }
export function createGame(env) {
  const { jet, particles, drones, missiles, state, touchIn } = env;
  const held = (...codes) => codes.some((c) => env.keys.has(c));

  const tmpV = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler(0, 0, 0, 'XYZ');
  const worldV = new THREE.Vector3();
  const localUp = new THREE.Vector3();

  function jetForward() {
    return fwd.set(0, 0, -1).applyQuaternion(jet.group.quaternion);
  }

  function spawnBurst(pos, count, color, speed, size) {
    for (let i = 0; i < count; i++) {
      tmpV.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
        .normalize()
        .multiplyScalar(speed * (0.3 + Math.random() * 0.9));
      particles.spawn(pos, tmpV, {
        color,
        life: 0.5 + Math.random() * 0.9,
        size: size * (0.6 + Math.random() * 0.9),
        drag: 1.4,
        grow: 0.8,
      });
    }
  }

  function explode(pos, scale = 1) {
    spawnBurst(pos, 46, 0xffb45a, 90 * scale, 4.2 * scale);
    spawnBurst(pos, 26, 0xffffff, 55 * scale, 3.0 * scale);
    spawnBurst(pos, 40, 0x3a3a3a, 26 * scale, 7.5 * scale);
    if (env.debris) env.debris(pos, scale);
    env.fx.shake = Math.min(1, env.fx.shake + 0.35 * scale);
    // slow motion and a short camera kick when a drone goes up
    env.fx.slow = Math.max(env.fx.slow || 0, 0.45 + 0.28 * scale);
    if (env.fx.kickPos) env.fx.kickPos.copy(pos);
    env.fx.kick = Math.min(1.4, (env.fx.kick || 0) + 0.55 * scale);
  }

  function damageDrone(drone, amount) {
    if (!drone.alive) return;
    drone.health -= amount;
    spawnBurst(drone.obj.position, 8, 0xffd27f, 30, 2.2);
    if (drone.health <= 0) {
      drone.alive = false;
      drone.obj.visible = false;
      explode(drone.obj.position, 1.4);
      state.score += 100;
      setTimeout(() => env.resetDrone(drone, true), 2200);
    }
  }

  function fireCannon() {
    if (state.cannonCd > 0) return;
    state.cannonCd = 0.075;
    jetForward();
    const muzzle = worldV.copy(jet.group.position).addScaledVector(fwd, 9);
    particles.spawn(muzzle, tmpV.copy(fwd).multiplyScalar(1600), {
      color: 0xffe6a0, life: 0.55, size: 1.1, drag: 0.1,
    });

    let best = null, bestDist = 1e9;
    for (const d of drones) {
      if (!d.alive) continue;
      tmpV.copy(d.obj.position).sub(jet.group.position);
      const dist = tmpV.length();
      if (dist > 1600 || dist < 1) continue;
      if (tmpV.normalize().dot(fwd) > 0.996) {
        if (dist < bestDist) { bestDist = dist; best = d; }
      }
    }
    if (best) damageDrone(best, 40);
  }

  function fireMissile() {
    if (state.missileCd > 0 || state.missiles <= 0) return;

    let target = null, bestDist = 1e9;
    for (const d of drones) {
      if (!d.alive) continue;
      const dist = d.obj.position.distanceTo(jet.group.position);
      if (dist < bestDist && dist < 9000) { bestDist = dist; target = d; }
    }
    if (!target) { env.showWarn('NO TARGET'); return; }

    const m = missiles.find((x) => !x.alive);
    if (!m) return;

    state.missileCd = 0.7;
    state.missiles--;
    jetForward();
    m.alive = true;
    m.life = 9;
    m.target = target;
    m.pos.copy(jet.group.position).addScaledVector(fwd, 6);
    m.dir.copy(fwd);
    m.mesh.visible = true;
    m.mesh.position.copy(m.pos);
  }

  function hitGround(dmg, text) {
    state.health -= dmg;
    env.fx.shake = 1;
    env.showWarn(text, 1.4);
    // kick the nose up so the player can recover
    jet.group.quaternion.multiply(tmpQ.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.22));
    if (state.health <= 0) {
      state.health = 0;
      explode(jet.group.position, 2.2);
      env.endGame();
    }
  }

  function updateFlight(dt) {
    const clamp1 = (v) => Math.max(-1, Math.min(1, v));
    const pitchIn = clamp1(((held('KeyW', 'ArrowUp') ? 1 : 0) - (held('KeyS', 'ArrowDown') ? 1 : 0)) + touchIn.pitch);
    const rollIn = clamp1(((held('KeyA', 'ArrowLeft') ? 1 : 0) - (held('KeyD', 'ArrowRight') ? 1 : 0)) + touchIn.roll);
    const yawIn = (held('KeyQ') ? 1 : 0) - (held('KeyE') ? 1 : 0);
    const boosting = held('ShiftLeft', 'ShiftRight') || touchIn.boost;

    // gentle bank-to-level assist when nobody touches the stick
    right.set(1, 0, 0).applyQuaternion(jet.group.quaternion);
    if (rollIn === 0 && env.getMode() === 'play') {
      jet.group.quaternion.multiply(tmpQ.setFromAxisAngle(localUp.set(0, 0, 1), -right.y * dt * 1.1));
    }

    tmpE.set(pitchIn * 0.95 * dt, yawIn * 0.55 * dt, rollIn * 1.9 * dt, 'XYZ');
    jet.group.quaternion.multiply(tmpQ.setFromEuler(tmpE)).normalize();

    // Speeds are in metres per second. A fighter cruises near 215 m/s
    // (about 775 km/h) and reaches about 520 m/s (1870 km/h) with the
    // afterburner. A steep climb bleeds speed, as it does in real flight.
    jetForward();
    const climb = Math.max(0, fwd.y);
    const targetSpeed = (boosting ? 520 : 215) * (1 - 0.3 * climb);
    const spool = boosting ? 0.55 : 0.4;
    state.speed += (targetSpeed - state.speed) * (1 - Math.exp(-dt * spool));

    jet.group.position.addScaledVector(fwd, state.speed * dt);

    const pos = jet.group.position;
    if (pos.y > 4200) pos.y = 4200;

    const r = Math.hypot(pos.x, pos.z);
    if (r > 13500) {
      const k = 13500 / r;
      pos.x *= k;
      pos.z *= k;
      env.showWarn('LEAVING ZONE');
    }

    const ground = terrainHeight(pos.x, pos.z);
    if (ground > 0) {
      if (pos.y < ground + 7) {
        pos.y = ground + 7;
        hitGround(45, 'TERRAIN IMPACT');
      }
    } else if (pos.y < 8) {
      pos.y = 8;
      hitGround(60, 'WATER IMPACT');
    }

    if (env.getMode() === 'play') {
      state.cannonCd = Math.max(0, state.cannonCd - dt);
      state.missileCd = Math.max(0, state.missileCd - dt);
      if (held('Space') || touchIn.fire) fireCannon();
      if (held('KeyF')) fireMissile();
    }

    // afterburner level for visuals
    const want = boosting ? 1 : 0.35;
    env.fx.throttle += (want - env.fx.throttle) * (1 - Math.exp(-dt * 4));
    jet.setThrottle(env.fx.throttle);

    // G load from the control inputs: hard turns pull vapor over the wings
    // even below the speed where the air itself starts to condense.
    const turnLoad = Math.abs(pitchIn) + Math.abs(rollIn) * 0.45 + Math.abs(yawIn) * 0.35;
    const gTarget = turnLoad * (0.45 + Math.min(1, state.speed / 480));
    env.fx.gLoad += (gTarget - env.fx.gLoad) * (1 - Math.exp(-dt * 5));

    const speedVapor = THREE.MathUtils.clamp((state.speed - 230) / 230, 0.06, 1);
    const gVapor = Math.min(0.9, env.fx.gLoad * 0.55);
    jet.vaporMaterial.uniforms.uIntensity.value = Math.min(1.2, speedVapor + gVapor);
    jet.vaporMaterial.uniforms.uTime.value = env.getElapsed();
  }

  function emitExhaust() {
    if (Math.random() >= 0.9) return;
    for (const local of jet.nozzleLocal) {
      worldV.copy(local);
      jet.group.localToWorld(worldV);
      jetForward();
      tmpV.copy(fwd).multiplyScalar(-state.speed * 0.12);
      tmpV.x += (Math.random() - 0.5) * 6;
      tmpV.y += (Math.random() - 0.5) * 6;
      tmpV.z += (Math.random() - 0.5) * 6;
      particles.spawn(worldV, tmpV, {
        color: env.fx.throttle > 0.7 ? 0x9fd0ff : 0xc8b8a0,
        life: 0.22 + Math.random() * 0.25,
        size: 1.1 + env.fx.throttle * 1.6,
        drag: 1.2,
        grow: 1.5,
      });
    }
  }

  function updateDrones(dt) {
    const elapsed = env.getElapsed();
    for (const d of drones) {
      if (!d.alive) continue;
      d.angle += d.omega * dt;
      const x = d.center.x + Math.cos(d.angle) * d.radius;
      const z = d.center.z + Math.sin(d.angle) * d.radius;
      const y = d.center.y + Math.sin(elapsed * 0.6 + d.bob) * 40;
      d.obj.position.set(x, y, z);

      const na = d.angle + 0.2 * Math.sign(d.omega);
      tmpV.set(d.center.x + Math.cos(na) * d.radius, y, d.center.z + Math.sin(na) * d.radius);
      d.obj.lookAt(tmpV);
      d.obj.rotateZ(Math.sin(elapsed * 1.7 + d.bob) * 0.25);
    }
  }

  function updateMissiles(dt) {
    for (const m of missiles) {
      if (!m.alive) continue;
      m.life -= dt;

      if (m.target && m.target.alive) {
        tmpV.copy(m.target.obj.position).sub(m.pos).normalize();
        m.dir.lerp(tmpV, 1 - Math.exp(-dt * 3.2)).normalize();
      }
      m.pos.addScaledVector(m.dir, 620 * dt);
      m.mesh.position.copy(m.pos);
      m.mesh.lookAt(tmpV.copy(m.pos).add(m.dir));

      tmpV.copy(m.dir).multiplyScalar(-90);
      particles.spawn(m.pos, tmpV, {
        color: 0xdadada, life: 0.9, size: 3.2, drag: 0.9, grow: 2.6, wind: true,
      });
      particles.spawn(m.pos, tmpV, {
        color: 0xffcf8a, life: 0.12, size: 2.0, drag: 1.5,
      });

      let boom = false;
      if (m.target && m.target.alive && m.pos.distanceTo(m.target.obj.position) < 60) {
        damageDrone(m.target, 120);
        boom = true;
      }
      if (m.life <= 0 || m.pos.y < terrainHeight(m.pos.x, m.pos.z) + 5) boom = true;

      if (boom) {
        m.alive = false;
        m.mesh.visible = false;
        explode(m.pos, 0.9);
      }
    }
  }

  return { explode, fireCannon, fireMissile, updateFlight, emitExhaust, updateDrones, updateMissiles };
}
