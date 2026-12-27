import * as THREE from 'three';
import { terrainHeight } from './world.js?v=6';
import { glowSprite } from './jet.js?v=6';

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
  const upv = new THREE.Vector3(0, 1, 0);
  const flares = [];
  const shocks = [];
  const hitPos = new THREE.Vector3();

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
    // fireball, white core, sparks and slow dust
    spawnBurst(pos, 46, 0xffb45a, 90 * scale, 4.2 * scale);
    spawnBurst(pos, 26, 0xffffff, 55 * scale, 3.0 * scale);
    spawnBurst(pos, 40, 0x3a3a3a, 26 * scale, 7.5 * scale);
    spawnBurst(pos, 30, 0xfff4c6, 190 * scale, 1.5 * scale);
    spawnBurst(pos, 34, 0x6b6257, 40 * scale, 9 * scale);
    if (env.debris) env.debris(pos, scale);

    // an expanding shockwave that washes out and dies
    if (env.scene) {
      const ring = glowSprite(0xffe9c2, 8 * scale);
      ring.position.copy(pos);
      env.scene.add(ring);
      shocks.push({ sprite: ring, t: 0, scale });
    }

    // the blast reaches the city: charred walls, fires and collapsed blocks
    if (env.city) {
      const hits = env.city.damageAt(pos, 190 * scale, 70 * scale);
      for (const h of hits) {
        hitPos.set(h.x, h.y, h.z);
        spawnBurst(hitPos, 18, 0xffc070, 60 * scale, 3.2 * scale);
        spawnBurst(hitPos, 12, 0xfff0c8, 130, 1.6);
        if (h.collapse) {
          hitPos.y += 14;
          spawnBurst(hitPos, 30, 0x8a8175, 46, 6.5);
          env.fx.shake = Math.min(1, env.fx.shake + 0.5);
        }
      }
    }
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

  function toggleFlaps() {
    state.flaps = !state.flaps;
    env.showWarn(state.flaps ? 'FLAPS DOWN' : 'FLAPS UP', 0.9);
  }

  // Decoy flares: bright hot dots that fall away and leave smoke trails.
  // Missiles that touch one burst on the flare, not on the jet.
  function launchFlares() {
    if (state.flares <= 0) { env.showWarn('NO FLARES', 0.9); return; }
    state.flares = Math.max(0, state.flares - 4);
    jetForward();
    const rightV = new THREE.Vector3(1, 0, 0).applyQuaternion(jet.group.quaternion);
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Vector3().copy(jet.group.position).addScaledVector(fwd, 3);
      p.x += (Math.random() - 0.5) * 4;
      p.y -= 1.4;
      p.z += (Math.random() - 0.5) * 4;
      const sprite = glowSprite(0xffb45a, 5.5);
      sprite.position.copy(p);
      if (env.scene) env.scene.add(sprite);

      flares.push({
        pos: p,
        sprite,
        // they keep most of the jet's speed at first, so they hang in view
        // behind the tail, then drag slows them and they fall away
        vel: new THREE.Vector3(
          fwd.x * state.speed * 0.99 + rightV.x * (i - 1.5) * 5 + (Math.random() - 0.5) * 3,
          -1 - Math.random() * 2,
          fwd.z * state.speed * 0.99 + rightV.z * (i - 1.5) * 5 + (Math.random() - 0.5) * 3
        ),
        life: 3.4 + Math.random() * 0.8,
      });
      particles.spawn(p, tmpV.set(0, 0, 0), {
        color: 0xfff0c0, life: 0.5, size: 4.6, drag: 0.6, grow: 1.2,
      });
    }
    env.showWarn('FLARES OUT', 0.8);
  }

  function updateFx(dt) {
    for (let i = shocks.length - 1; i >= 0; i--) {
      const s = shocks[i];
      s.t += dt;
      const k = s.t / 0.8;
      if (k >= 1) {
        if (s.sprite.parent) s.sprite.parent.remove(s.sprite);
        s.sprite.material.dispose();
        shocks.splice(i, 1);
        continue;
      }
      const r = (16 + k * 130) * s.scale;
      s.sprite.scale.set(r, r, r);
      s.sprite.material.opacity = 0.5 * (1 - k) * (1 - k);
    }
  }

  function updateFlares(dt) {
    for (let i = flares.length - 1; i >= 0; i--) {
      const f = flares[i];
      f.life -= dt;
      if (f.life <= 0) {
        if (f.sprite && f.sprite.parent) f.sprite.parent.remove(f.sprite);
        if (f.sprite) f.sprite.material.dispose();
        flares.splice(i, 1);
        continue;
      }
      f.vel.y -= 14 * dt;
      f.vel.multiplyScalar(1 - Math.min(0.15 * dt, 1));
      f.pos.addScaledVector(f.vel, dt);
      if (f.sprite) {
        f.sprite.position.copy(f.pos);
        f.sprite.material.opacity = Math.min(1, f.life * 1.4) * (0.75 + 0.25 * Math.sin(f.life * 30));
      }
      particles.spawn(f.pos, tmpV.set(0, 0, 0), {
        color: 0xffe2a0, life: 0.28, size: 7.0, drag: 2,
      });
      particles.spawn(f.pos, tmpV.set(0, 0, 0), {
        color: 0xffffff, life: 0.16, size: 3.4, drag: 2,
      });
      if (Math.random() < 0.55) {
        particles.spawn(f.pos, tmpV.set(0, 0, 0), {
          color: 0x9a9a9a, life: 0.9, size: 2.4, drag: 0.9, grow: 2.4, wind: true,
        });
      }
    }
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

    // Bank control with a limit: holding A or D rolls to about 60 degrees and
    // stops there. With no input the wings level out again.
    right.set(1, 0, 0).applyQuaternion(jet.group.quaternion);
    const bankNow = Math.asin(Math.max(-1, Math.min(1, right.y)));
    const rollRate = rollIn * 1.7 - bankNow * 1.6;

    tmpE.set(pitchIn * 0.95 * dt, yawIn * 0.55 * dt, rollRate * dt, 'XYZ');
    jet.group.quaternion.multiply(tmpQ.setFromEuler(tmpE)).normalize();

    // Bank to turn, like a real aircraft: when a wing is down the nose walks
    // around the horizon. This is what makes A/D and the arrow keys turn.
    right.set(1, 0, 0).applyQuaternion(jet.group.quaternion);
    if (Math.abs(right.y) > 0.015) {
      const turnRate = right.y * 1.05 * Math.min(1, state.speed / 230);
      jet.group.quaternion.premultiply(tmpQ.setFromAxisAngle(upv, turnRate * dt)).normalize();
    }

    // Speeds are in metres per second. A fighter cruises near 215 m/s
    // (about 775 km/h) and reaches about 520 m/s (1870 km/h) with the
    // afterburner. A steep climb bleeds speed, as it does in real flight,
    // and lowered flaps slow the jet down for a tight turn.
    jetForward();
    const climb = Math.max(0, fwd.y);
    const flapDrag = state.flaps ? 0.68 : 1;
    const targetSpeed = (boosting ? 520 : 215) * (1 - 0.3 * climb) * flapDrag;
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

    if (env.city && env.city.hitTest(pos)) hitGround(55, 'BUILDING IMPACT');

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

    // control surfaces move with the input, so the rudder and flaps show
    env.fx.rudder += (yawIn - env.fx.rudder) * (1 - Math.exp(-dt * 9));
    env.fx.flap += ((state.flaps ? 1 : 0) - env.fx.flap) * (1 - Math.exp(-dt * 5));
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
      // a flare in the path takes the hit instead of the jet
      for (const f of flares) {
        if (m.pos.distanceTo(f.pos) < 45) { boom = true; break; }
      }
      if (!boom && m.target && m.target.alive && m.pos.distanceTo(m.target.obj.position) < 60) {
        damageDrone(m.target, 120);
        boom = true;
      }
      if (!boom && env.city && env.city.hitTest(m.pos)) boom = true;
      if (m.life <= 0 || m.pos.y < terrainHeight(m.pos.x, m.pos.z) + 5) boom = true;

      if (boom) {
        m.alive = false;
        m.mesh.visible = false;
        explode(m.pos, 0.9);
      }
    }
  }

  return {
    explode, fireCannon, fireMissile, updateFlight, emitExhaust,
    updateDrones, updateMissiles, updateFlares, updateFx,
    toggleFlaps, launchFlares,
    get flares() { return flares; },
  };
}
